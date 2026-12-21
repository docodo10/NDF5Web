/**
 * The room itself: the documents the owner publishes, what each license may
 * see of them, and the questions guests send.
 *
 * Whether a document may be opened is decided here, on the server, on every
 * request. A document outside a license's folders or above its level is
 * answered exactly like a document that does not exist. Every opening is
 * written to the log with a code that the reader's page prints in the
 * watermark, so that a photograph of the screen leads back to one opening.
 */
import type { AdminDocument, DocKind, DownloadedCopy, Level, PortalRoom, Protection, PublishInput, RoomDocument, RoomFolder, RoomQuestion } from "../access/contract";
import { CSRF_HEADER, LIMITS, SIZE_HEADER } from "../access/contract";
import { asLang, Check, isRecord, parse } from "./check";
import { byIds, HttpError, limit, link, logEvent, personLabel, readNote, refuse, sendMail, tally, writeNote, type Ctx } from "./core";
import { randomBytes, randomId } from "./crypto";
import { MAX_BOUND, type DocumentRow, type FolderRow, type LicenseRow, type MessageRow } from "./db";
import { licenseView, raiseAlert } from "./auth";

const ID = /^[A-Za-z0-9_-]{1,80}$/;
/** How many folders the room keeps. Far more than a vault has; few enough that writing them all stays within one request's allowance. */
const MAX_FOLDERS = 400;
/** The log's words for a document being read. */
export const OPENINGS = ["document.opened", "document.downloaded"];
const KINDS: DocKind[] = ["pdf", "docx", "xlsx", "pptx", "txt", "csv", "image"];
const STRENGTH: Record<Protection, number> = { standard: 0, view: 1, high: 2 };
const blobKey = (id: string) => `doc/${id}`;
/** The PDF the owner saved from a Word document: what a guest who downloads it receives, with their name on every page. */
const pdfKey = (id: string) => `pdf/${id}`;
const pdfNote = (id: string) => `pdf:${id}`;
export interface PdfVersion {
  size: number;
  sha256: string;
  at: string;
}
/** Set when the owner wants guests' copies of a document to keep searchable text rather than be burned into pictures. */
const copiesNote = (id: string) => `copies:${id}`;
const searchableCopies = async (ctx: Ctx, id: string) => (await readNote<string | null>(ctx.db, copiesNote(id), null)) === "searchable";
const pdfVersionOf = (ctx: Ctx, id: string) => readNote<PdfVersion | null>(ctx.db, pdfNote(id), null);

/** Forgets a document's PDF version: its Word file changed, or it left the room. */
async function dropPdfVersion(ctx: Ctx, id: string): Promise<boolean> {
  if (!(await pdfVersionOf(ctx, id))) return false;
  await ctx.db.remove("settings", { key: pdfNote(id) });
  await ctx.deps.blobs.remove(pdfKey(id));
  return true;
}

export const strongest = (...levels: Protection[]): Protection => levels.reduce((a, b) => (STRENGTH[b] > STRENGTH[a] ? b : a), "standard");

const folderView = (row: FolderRow): RoomFolder => ({ id: row.id, parentId: row.parent_id, name: row.name, code: row.code, index: row.idx, sort: row.sort });

const documentView = (row: DocumentRow, protection = row.protection as Protection): RoomDocument => ({
  id: row.id, folderId: row.folder_id, name: row.name, ext: row.ext, kind: row.kind as DocKind, mime: row.mime, size: row.size, sha256: row.sha256, pages: row.pages, level: row.level as Level, protection,
  publishedAt: row.published_at, updatedAt: row.updated_at,
});

/* ------------------------------------------------------------- Visibility */

/** The folders a license opens, subfolders included; null when it opens them all. */
function scope(license: LicenseRow, folders: FolderRow[]): Set<string> | null {
  const listed = parse<string[]>(license.folders, ["*"]);
  if (listed.includes("*")) return null;
  const children = new Map<string, string[]>();
  for (const f of folders) if (f.parent_id) children.set(f.parent_id, [...(children.get(f.parent_id) ?? []), f.id]);
  const open = new Set<string>();
  const walk = (id: string) => {
    if (open.has(id)) return;
    open.add(id);
    for (const child of children.get(id) ?? []) walk(child);
  };
  listed.forEach(walk);
  return open;
}

const visible = (doc: DocumentRow, license: LicenseRow, open: Set<string> | null) => doc.stored === 1 && doc.level <= license.level && (open === null || open.has(doc.folder_id));

/** What applies to one document for one license: the stricter of the two, and never less than "read only" when the license forbids downloads. */
const protectionFor = (doc: DocumentRow, license: LicenseRow) => strongest(doc.protection as Protection, license.protection as Protection, license.allow_download ? "standard" : "view");

/* ----------------------------------------------------------------- Guests */

export async function room(ctx: Ctx): Promise<PortalRoom> {
  const { license, person } = ctx;
  if (!license || !person) throw refuse.unauthorized();
  const folders = await ctx.db.find("folders", {}, { orderBy: [["sort", "asc"], ["name", "asc"]] });
  const open = scope(license, folders);
  const documents = (await ctx.db.find("documents", {}, { orderBy: [["name", "asc"]] })).filter((d) => visible(d, license, open));
  // Only the folders that hold something this license may see, and the folders above them: the shape of the rest is not shown.
  const byId = new Map(folders.map((f) => [f.id, f]));
  const shown = new Set<string>();
  for (const d of documents) for (let f = byId.get(d.folder_id); f && !shown.has(f.id); f = f.parent_id ? byId.get(f.parent_id) : undefined) shown.add(f.id);
  const since = person.seen_before_at;
  return {
    license: licenseView(license, ctx.iso),
    folders: folders.filter((f) => shown.has(f.id)).map(folderView),
    documents: documents.map((d) => documentView(d, protectionFor(d, license))),
    fresh: since ? documents.filter((d) => d.updated_at > since).map((d) => d.id) : [],
    questions: await questionsOf(ctx, { person_id: person.id }, (d) => visible(d, license, open)),
  };
}

const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A short code for one opening of one document: "7K2M-Q4XD". */
function openingCode(): string {
  const chars = Array.from(randomBytes(8), (b) => CODE_ALPHABET[b & 31]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Hands a document's bytes to a guest whose license opens it, and records the opening. */
export async function openDocument(ctx: Ctx): Promise<Response> {
  const { license, person } = ctx;
  if (!license || !person) throw refuse.unauthorized();
  // Only the room's own page can ask for a document: an address typed or followed in a tab does not carry this header.
  // The bytes would otherwise show outside the viewer, without its watermark; and a link planted elsewhere could make a guest's browser open one.
  if (ctx.req.headers.get(CSRF_HEADER) !== "1") throw refuse.forbidden("documents are opened from the room");
  await limit(ctx, "open", license.id, 600, 3600);
  const doc = await ctx.db.get("documents", { id: ctx.params.id });
  const target = doc ? { type: "document", id: doc.id, label: `${doc.name}.${doc.ext}` } : undefined;
  // The owner's own ceiling on what one license opens in a day: past it nothing more opens until tomorrow, however valid the license.
  const cap = (await ctx.settings()).security.maxOpensPerDay;
  if (cap > 0) {
    const today = await tally(ctx, `opens-day:${license.id}`, 86_400);
    if (today > cap) {
      if (today === cap + 1) await raiseAlert(ctx, "open_cap", personLabel(person), { limit: cap, license: license.number }, { type: "license", id: license.id, label: license.number });
      throw new HttpError(429, "rate_limited", "the day's limit of documents is reached", { retryAfter: 86_400 - (Math.floor(ctx.now / 1000) % 86_400) });
    }
  }
  if (!doc || !visible(doc, license, scope(license, await ctx.db.find("folders")))) {
    if (doc) await logEvent(ctx, { action: "document.refused", severity: "notice", target, detail: { level: doc.level, licenseLevel: license.level } });
    throw refuse.notFound();
  }
  const download = ctx.url.searchParams.get("download") === "1";
  if (download && protectionFor(doc, license) !== "standard") {
    await logEvent(ctx, { action: "document.download_refused", severity: "notice", target });
    throw refuse.forbidden("this document can only be read");
  }
  // A Word document leaves the room as a PDF: the owner's own when there is one; otherwise the page sets one from the Word file.
  const version = download && doc.kind === "docx" ? await pdfVersionOf(ctx, doc.id) : null;
  const asPdf = version ? await ctx.deps.blobs.get(pdfKey(doc.id)) : null;
  const blob = asPdf ?? (await ctx.deps.blobs.get(blobKey(doc.id)));
  if (!blob) throw new HttpError(404, "unavailable", "the document's content is missing");
  const code = openingCode();
  const searchable = download && (await searchableCopies(ctx, doc.id));
  await logEvent(ctx, { action: download ? "document.downloaded" : "document.opened", target, detail: { code, license: license.number, ...(download && doc.kind === "docx" && { as: asPdf ? "owner_pdf" : "pdf" }), ...(searchable && { searchable: true }) } });
  await ctx.db.update("documents", { id: doc.id }, { opens: { add: 1 }, last_opened_at: ctx.iso });
  const settings = await ctx.settings();
  if ((await tally(ctx, `opens:${license.id}`, 3600)) === settings.security.alertOpensPerHour) {
    await raiseAlert(ctx, "many_opens", personLabel(person), { count: settings.security.alertOpensPerHour, license: license.number }, { type: "license", id: license.id, label: license.number });
  }
  const name = encodeURIComponent(`${doc.name}.${asPdf ? "pdf" : doc.ext}`);
  return new Response(blob.body, {
    headers: {
      "content-type": asPdf ? "application/pdf" : doc.mime || "application/octet-stream",
      "content-length": String(blob.size),
      "content-disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${name}`,
      // Never kept by a cache, never run as a page, never read by another site.
      "cache-control": "no-store, private",
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'",
      "cross-origin-resource-policy": "same-origin",
      "x-opening-code": code,
      ...(searchable && { "x-copy-searchable": "1" }),
    },
  });
}

/**
 * How long one opening of a document stayed in front of the reader: the page
 * counts the seconds it is on screen, and says so when the document closes
 * or the page is put aside. It is kept only for an opening this server handed
 * to this person, and never for longer than the time since that opening.
 */
export async function reportReading(ctx: Ctx): Promise<{ ok: true }> {
  const { license, person } = ctx;
  if (!license || !person) throw refuse.unauthorized();
  const check = new Check();
  const code = check.text(ctx.body, "code", { max: 20, required: true });
  const seconds = check.int(ctx.body, "seconds", { min: 1, max: 6 * 3600 });
  if (!check.ok) throw refuse.invalid(check.fields);
  await limit(ctx, "reading", license.id, 240, 3600);
  const doc = await ctx.db.get("documents", { id: ctx.params.id });
  if (!doc || !visible(doc, license, scope(license, await ctx.db.find("folders")))) throw refuse.notFound();
  const codeOf = (detail: string) => parse<{ code?: unknown; seconds?: unknown }>(detail, {});
  const opening = (await ctx.db.find("events", { action: "document.opened", target_id: doc.id, actor_id: person.id })).find((e) => codeOf(e.detail).code === code);
  if (!opening) throw refuse.notFound();
  const already = (await ctx.db.find("events", { action: "document.read", target_id: doc.id, actor_id: person.id }))
    .map((e) => codeOf(e.detail))
    .reduce((sum, d) => sum + (d.code === code && typeof d.seconds === "number" ? d.seconds : 0), 0);
  const counted = Math.min(seconds, Math.floor((ctx.now - Date.parse(opening.at)) / 1000) + 5 - already);
  if (counted < 1) return { ok: true };
  await logEvent(ctx, { action: "document.read", target: { type: "document", id: doc.id, label: `${doc.name}.${doc.ext}` }, detail: { code, seconds: counted, reportedBy: "page" } });
  return { ok: true };
}

/** What the reader's page noticed during a consultation. It is the page that says so: noted as such, and never relied on alone. */
export async function reportSignal(ctx: Ctx): Promise<{ ok: true }> {
  const { license, person } = ctx;
  if (!license || !person) throw refuse.unauthorized();
  const check = new Check();
  const kind = check.oneOf(ctx.body, "kind", ["capture", "print"] as const);
  const code = check.text(ctx.body, "code", { max: 20 });
  if (!check.ok) throw refuse.invalid(check.fields);
  await limit(ctx, "signal", license.id, 60, 3600);
  const doc = await ctx.db.get("documents", { id: ctx.params.id });
  // Nothing can be reported about a document the license does not open: it answers as one that does not exist, and nothing is put on record.
  if (!doc || !visible(doc, license, scope(license, await ctx.db.find("folders")))) throw refuse.notFound();
  const target = { type: "document", id: doc.id, label: `${doc.name}.${doc.ext}` };
  await logEvent(ctx, { action: kind === "capture" ? "document.capture_key" : "document.print", severity: "warning", target, detail: { code, reportedBy: "page" } });
  if (kind === "capture") await raiseAlert(ctx, "capture_key", personLabel(person), { document: target.label, code }, target);
  return { ok: true };
}

/* -------------------------------------------------------------- Questions */

/** `reach` is for a guest's own list: a document that has since moved out of their license's reach is no longer named. */
async function questionsOf(ctx: Ctx, where: { person_id?: string }, reach?: (doc: DocumentRow) => boolean): Promise<RoomQuestion[]> {
  const rows = await ctx.db.find("messages", where, { orderBy: [["created_at", "desc"]], limit: 300 });
  const people = new Map((await byIds(ctx.db, "people", rows.map((r) => r.person_id))).map((p) => [p.id, p]));
  const docs = new Map((await byIds(ctx.db, "documents", rows.map((r) => r.document_id))).map((d) => [d.id, d]));
  return rows.map((r: MessageRow) => {
    const found = r.document_id ? docs.get(r.document_id) : undefined;
    const doc = found && (!reach || reach(found)) ? found : undefined;
    return {
      id: r.id, personId: r.person_id, personName: people.get(r.person_id)?.name ?? "", personEmail: people.get(r.person_id)?.email ?? "", kind: r.kind as RoomQuestion["kind"], subject: r.subject, body: r.body, documentId: reach ? (doc?.id ?? null) : r.document_id,
      documentName: doc ? `${doc.name}.${doc.ext}` : "", createdAt: r.created_at, status: r.status as RoomQuestion["status"], answer: r.answer, answeredAt: r.answered_at,
    };
  });
}

/** A guest writes to the owner: a question, about a document or not, or a request for more time. */
export async function askQuestion(ctx: Ctx): Promise<RoomQuestion[]> {
  const { license, person } = ctx;
  if (!license || !person) throw refuse.unauthorized();
  const check = new Check();
  const kind = check.oneOf(ctx.body, "kind", ["question", "extension"] as const, "question");
  const subject = check.text(ctx.body, "subject", { max: LIMITS.subject, min: 2, required: true });
  const body = check.text(ctx.body, "body", { max: LIMITS.body, required: kind === "question", min: kind === "question" ? 2 : 0, lines: true });
  const documentId = check.text(ctx.body, "documentId", { max: 80 });
  if (!check.ok) throw refuse.invalid(check.fields);
  await limit(ctx, "ask", person.id, 10, 86_400);
  // A question can only be attached to a document its sender may see.
  const doc = documentId ? await ctx.db.get("documents", { id: documentId }) : null;
  const attached = doc && visible(doc, license, scope(license, await ctx.db.find("folders"))) ? doc.id : null;
  const id = randomId("msg");
  await ctx.db.insert("messages", { id, person_id: person.id, kind, subject, body, document_id: attached, created_at: ctx.iso, status: "open", answer: "", answered_at: null });
  await logEvent(ctx, { action: "question.asked", target: { type: "question", id, label: subject }, detail: { kind } });
  const settings = await ctx.settings();
  if (settings.mail.notifyQuestions) await sendMail(ctx, "owner.question", ctx.config.ownerEmail, settings.mail.ownerLang, { name: person.name || person.email, email: person.email, subject, message: body.slice(0, 800), link: link(ctx.config, "access-questions") });
  const open = scope(license, await ctx.db.find("folders"));
  return questionsOf(ctx, { person_id: person.id }, (d) => visible(d, license, open));
}

export const listQuestions = (ctx: Ctx) => questionsOf(ctx, {});

export async function answerQuestion(ctx: Ctx): Promise<RoomQuestion[]> {
  const row = await ctx.db.get("messages", { id: ctx.params.id });
  if (!row) throw refuse.notFound();
  const check = new Check();
  const answer = check.text(ctx.body, "answer", { max: LIMITS.body, min: 1, required: true, lines: true });
  if (!check.ok) throw refuse.invalid(check.fields);
  await ctx.db.update("messages", { id: row.id }, { status: "answered", answer, answered_at: ctx.iso });
  await logEvent(ctx, { action: "question.answered", target: { type: "question", id: row.id, label: row.subject } });
  const person = await ctx.db.get("people", { id: row.person_id });
  if (person) await sendMail(ctx, "question.answered", person.email, asLang(person.lang), { name: person.name, subject: row.subject, message: answer, link: link(ctx.config, "signin") });
  return questionsOf(ctx, {});
}

export async function closeQuestion(ctx: Ctx): Promise<RoomQuestion[]> {
  if (!(await ctx.db.update("messages", { id: ctx.params.id, status: "open" }, { status: "closed" }))) throw refuse.conflict();
  await logEvent(ctx, { action: "question.closed", target: { type: "question", id: ctx.params.id, label: "" } });
  return questionsOf(ctx, {});
}

/* ------------------------------------------------------------------ Owner */

/** Brings the room's folders in line with the vault's. A folder that left the vault stays for as long as it holds a document. */
export async function syncFolders(ctx: Ctx): Promise<{ folders: RoomFolder[] }> {
  const check = new Check();
  const seen = new Set<string>();
  const incoming = check.list(ctx.body, "folders", MAX_FOLDERS, (item, i) => {
    const c = new Check();
    const id = isRecord(item) && typeof item.id === "string" && ID.test(item.id) ? item.id : "";
    const parent = isRecord(item) && typeof item.parentId === "string" && ID.test(item.parentId) ? item.parentId : null;
    if (!id || seen.has(id)) check.fail(`folders.${i}.id`, id ? "duplicate" : "required");
    seen.add(id);
    const row: FolderRow = { id, parent_id: parent, name: c.text(item, "name", { max: 160, required: true }), code: c.text(item, "code", { max: 20 }), idx: c.text(item, "index", { max: 4 }), sort: c.int(item, "sort", { min: 0, max: 100_000, fallback: i }) };
    for (const [name, problem] of Object.entries(c.fields)) check.fail(`folders.${i}.${name}`, problem);
    return row;
  });
  if (!check.ok) throw refuse.invalid(check.fields);
  const current = new Map((await ctx.db.find("folders")).map((f) => [f.id, f]));
  // A parent that is not in the list would leave the folder hanging.
  const wanted = incoming.map((row) => ({ ...row, parent_id: row.parent_id && seen.has(row.parent_id) && row.parent_id !== row.id ? row.parent_id : null }));
  // Only what differs is written, and many folders go in one statement: the vault sends its whole tree at every publication.
  const differs = (row: FolderRow) => {
    const now = current.get(row.id);
    return !now || now.parent_id !== row.parent_id || now.name !== row.name || now.code !== row.code || now.idx !== row.idx || now.sort !== row.sort;
  };
  await ctx.db.upsert("folders", wanted.filter(differs));
  // A folder the vault no longer has stays for as long as a published document sits in it.
  const used = new Set((await ctx.db.find("documents")).map((d) => d.folder_id));
  const gone = [...current.keys()].filter((id) => !seen.has(id) && !used.has(id));
  for (let i = 0; i < gone.length; i += MAX_BOUND) await ctx.db.remove("folders", { id: { in: gone.slice(i, i + MAX_BOUND) } });
  const kept = [...current.values()].filter((f) => !seen.has(f.id) && used.has(f.id));
  return { folders: [...wanted, ...kept].sort((a, b) => a.sort - b.sort).map(folderView) };
}

function readPublish(body: unknown): { value: PublishInput; check: Check } {
  const check = new Check();
  const value: PublishInput = {
    folderId: check.text(body, "folderId", { max: 80, required: true }),
    name: check.text(body, "name", { max: 200, required: true }),
    ext: check.text(body, "ext", { max: 10, required: true }).toLowerCase().replace(/[^a-z0-9]/g, ""),
    kind: check.oneOf(body, "kind", KINDS),
    mime: check.text(body, "mime", { max: 120 }),
    size: check.int(body, "size", { min: 1, max: LIMITS.document }),
    sha256: check.text(body, "sha256", { max: 64, required: true }).toLowerCase(),
    pages: check.int(body, "pages", { min: 0, max: 100_000, fallback: 0 }),
    level: check.oneOf(body, "level", [1, 2, 3] as const),
    protection: check.oneOf(body, "protection", ["standard", "view", "high"] as const),
  };
  if (value.sha256 && !/^[0-9a-f]{64}$/.test(value.sha256)) check.fail("sha256", "fingerprint");
  if (value.mime && !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(value.mime)) check.fail("mime", "type");
  return { value, check };
}

/** Publishes a document, or changes how a published one is filed and protected. Its bytes follow in a second request. */
export async function publishDocument(ctx: Ctx): Promise<{ document: RoomDocument; needsContent: boolean }> {
  const id = ctx.params.id;
  if (!ID.test(id)) throw refuse.invalid({ id: "required" });
  const { value, check } = readPublish(ctx.body);
  if (check.ok && !(await ctx.db.get("folders", { id: value.folderId }))) check.fail("folderId", "choice");
  if (!check.ok) throw refuse.invalid(check.fields);
  const existing = await ctx.db.get("documents", { id });
  const columns = { folder_id: value.folderId, name: value.name, ext: value.ext, kind: value.kind, mime: value.mime, size: value.size, sha256: value.sha256, pages: value.pages, level: value.level, protection: value.protection, updated_at: ctx.iso };
  // New bytes are expected whenever the fingerprint is not the one already held.
  const same = existing?.sha256 === value.sha256 && existing.stored === 1;
  if (existing) await ctx.db.update("documents", { id }, { ...columns, stored: same ? 1 : 0, ...(same && { updated_at: existing.updated_at }) });
  else await ctx.db.insert("documents", { id, ...columns, published_at: ctx.iso, stored: 0, opens: 0, last_opened_at: null });
  // A PDF saved from the old Word file no longer matches the new one.
  const pdfDropped = existing && !same ? await dropPdfVersion(ctx, id) : false;
  await logEvent(ctx, { action: existing ? "document.changed" : "document.published", target: { type: "document", id, label: `${value.name}.${value.ext}` }, detail: { level: value.level, protection: value.protection, newContent: !same, ...(pdfDropped && { pdfVersionRemoved: true }) } });
  return { document: documentView((await ctx.db.get("documents", { id }))!), needsContent: !same };
}

/** Receives a document's bytes. They are checked against the fingerprint announced when it was published; anything else is refused. */
export async function storeDocument(ctx: Ctx): Promise<{ stored: true }> {
  const doc = await ctx.db.get("documents", { id: ctx.params.id });
  if (!doc) throw refuse.notFound();
  // The transport's own count when there is one; what the page announced otherwise (the demonstration has no transport).
  const length = Number(ctx.req.headers.get("content-length") ?? ctx.req.headers.get(SIZE_HEADER) ?? "");
  if (!ctx.req.body || !Number.isFinite(length) || length !== doc.size) throw new HttpError(400, "invalid", "the size does not match what was announced", { fields: { size: "mismatch" } });
  if (length > LIMITS.document) throw new HttpError(413, "too_large");
  try {
    await ctx.deps.blobs.put(blobKey(doc.id), ctx.req.body, { type: doc.mime || "application/octet-stream", sha256: doc.sha256, size: doc.size });
  } catch {
    throw new HttpError(400, "invalid", "the content does not match its fingerprint", { fields: { sha256: "mismatch" } });
  }
  await ctx.db.update("documents", { id: doc.id }, { stored: 1, updated_at: ctx.iso });
  return { stored: true };
}

export async function unpublishDocument(ctx: Ctx): Promise<{ ok: true }> {
  const doc = await ctx.db.get("documents", { id: ctx.params.id });
  if (!doc) throw refuse.notFound();
  await ctx.db.remove("documents", { id: doc.id });
  await ctx.deps.blobs.remove(blobKey(doc.id));
  await dropPdfVersion(ctx, doc.id);
  await ctx.db.remove("settings", { key: copiesNote(doc.id) });
  await logEvent(ctx, { action: "document.unpublished", target: { type: "document", id: doc.id, label: `${doc.name}.${doc.ext}` } });
  return { ok: true };
}

/**
 * The owner gives the PDF they saved from a Word document. Guests who may
 * download it receive this PDF, with their name on every page, rather than
 * one the page sets from the Word file. Its bytes are the request's body; the
 * fingerprint comes in the address and is checked as they are stored.
 */
export async function storePdfVersion(ctx: Ctx): Promise<{ pdfVersion: { size: number; at: string } }> {
  const doc = await ctx.db.get("documents", { id: ctx.params.id });
  if (!doc) throw refuse.notFound();
  if (doc.kind !== "docx") throw refuse.invalid({ kind: "choice" });
  const sha256 = (ctx.url.searchParams.get("sha256") ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw refuse.invalid({ sha256: "fingerprint" });
  const length = Number(ctx.req.headers.get("content-length") ?? ctx.req.headers.get(SIZE_HEADER) ?? "");
  if (!ctx.req.body || !Number.isFinite(length) || length < 5) throw refuse.invalid({ size: "required" });
  if (length > LIMITS.document) throw new HttpError(413, "too_large");
  const bytes = await ctx.req.arrayBuffer();
  if (bytes.byteLength !== length) throw new HttpError(400, "invalid", "the size does not match what was announced", { fields: { size: "mismatch" } });
  // A PDF starts with its own mark: anything else would reach guests as a broken file.
  if (new TextDecoder().decode(new Uint8Array(bytes, 0, 5)) !== "%PDF-") throw refuse.invalid({ file: "type" });
  try {
    await ctx.deps.blobs.put(pdfKey(doc.id), bytes, { type: "application/pdf", sha256, size: length });
  } catch {
    throw new HttpError(400, "invalid", "the content does not match its fingerprint", { fields: { sha256: "mismatch" } });
  }
  const version: PdfVersion = { size: length, sha256, at: ctx.iso };
  await writeNote(ctx.db, pdfNote(doc.id), version, ctx.iso);
  await logEvent(ctx, { action: "document.pdf_attached", target: { type: "document", id: doc.id, label: `${doc.name}.${doc.ext}` }, detail: { size: length } });
  return { pdfVersion: { size: length, at: ctx.iso } };
}

/** Whether guests' copies of a document keep searchable text (true) or are burned into pictures with a hidden mark (false, the default). */
export async function setCopies(ctx: Ctx): Promise<{ searchableCopies: boolean }> {
  const doc = await ctx.db.get("documents", { id: ctx.params.id });
  if (!doc) throw refuse.notFound();
  const check = new Check();
  const searchable = check.bool(ctx.body, "searchable");
  if (!check.ok) throw refuse.invalid(check.fields);
  if (searchable === (await searchableCopies(ctx, doc.id))) return { searchableCopies: searchable };
  if (searchable) await writeNote(ctx.db, copiesNote(doc.id), "searchable", ctx.iso);
  else await ctx.db.remove("settings", { key: copiesNote(doc.id) });
  await logEvent(ctx, { action: "document.copies_changed", target: { type: "document", id: doc.id, label: `${doc.name}.${doc.ext}` }, detail: { searchable } });
  return { searchableCopies: searchable };
}

export async function removePdfVersion(ctx: Ctx): Promise<{ ok: true }> {
  const doc = await ctx.db.get("documents", { id: ctx.params.id });
  if (!doc) throw refuse.notFound();
  if (await dropPdfVersion(ctx, doc.id)) await logEvent(ctx, { action: "document.pdf_removed", target: { type: "document", id: doc.id, label: `${doc.name}.${doc.ext}` } });
  return { ok: true };
}

const pdfVersionView = (v: PdfVersion | null | undefined) => (v ? { size: v.size, at: v.at } : null);

/**
 * Every copy guests have downloaded, with its number: what a leaked page is
 * compared with to find whose copy it was. Newest first.
 */
export async function listDownloads(ctx: Ctx): Promise<{ downloads: DownloadedCopy[] }> {
  const events = await ctx.db.find("events", { action: "document.downloaded" }, { orderBy: [["seq", "desc"]], limit: 20_000 });
  const people = new Map((await byIds(ctx.db, "people", events.map((e) => e.actor_id))).map((p) => [p.id, p]));
  const downloads: DownloadedCopy[] = [];
  for (const e of events) {
    const code = parse<{ code?: unknown }>(e.detail, {}).code;
    if (typeof code !== "string" || !code) continue;
    const person = people.get(e.actor_id);
    downloads.push({ code, at: e.at, documentId: e.target_id, document: e.target, personId: e.actor_id, name: person?.name ?? e.actor, email: person?.email ?? "", company: person?.company ?? "" });
  }
  return { downloads };
}

export async function listDocuments(ctx: Ctx): Promise<{ documents: AdminDocument[]; folders: RoomFolder[] }> {
  const rows = await ctx.db.find("documents", {}, { orderBy: [["name", "asc"]] });
  const notes = new Map<string, string>();
  const keys = rows.flatMap((r) => [copiesNote(r.id), ...(r.kind === "docx" ? [pdfNote(r.id)] : [])]);
  for (let i = 0; i < keys.length; i += MAX_BOUND) for (const n of await ctx.db.find("settings", { key: { in: keys.slice(i, i + MAX_BOUND) } })) notes.set(n.key, n.value);
  // How many different people opened each one, counted by the database from the log: the entries themselves stay there.
  const readers = new Map((await ctx.db.group("events", "target_id", { action: { in: OPENINGS } }, { distinct: "actor_id" })).map((g) => [g.key, g.distinct]));
  return {
    documents: rows.map((r) => ({ ...documentView(r), opens: r.opens, lastOpenedAt: r.last_opened_at, readers: readers.get(r.id) ?? 0, stored: r.stored === 1, pdfVersion: pdfVersionView(parse<PdfVersion | null>(notes.get(pdfNote(r.id)), null)), searchableCopies: parse<string | null>(notes.get(copiesNote(r.id)), null) === "searchable" })),
    folders: (await ctx.db.find("folders", {}, { orderBy: [["sort", "asc"]] })).map(folderView),
  };
}
