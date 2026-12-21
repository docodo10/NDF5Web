import { describe, expect, it } from "vitest";
import type { AccessSettings, AdminDocument, PortalRoom, RoomQuestion } from "@/access/contract";
import { sha256Bytes } from "@/server/crypto";
import { DAY, MINUTE, OWNER, world, type World } from "./helpers";

const GUEST = "guest@studio.test";
const FOLDERS = [
  { id: "root", parentId: null, name: "NDF Saga", code: "", index: "", sort: 0 },
  { id: "start", parentId: "root", name: "Start Here", code: "", index: "00", sort: 1 },
  { id: "legal", parentId: "root", name: "Legal", code: "", index: "06", sort: 2 },
  { id: "legal-deals", parentId: "legal", name: "Deals", code: "", index: "", sort: 3 },
  { id: "finance", parentId: "root", name: "Finance", code: "", index: "05", sort: 4 },
];

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

async function publish(w: World, id: string, over: Record<string, unknown> = {}, content = `content of ${id}`): Promise<void> {
  const token = await w.owner();
  const data = bytes(content);
  const meta = { folderId: "start", name: id, ext: "txt", kind: "txt", mime: "text/plain", size: data.byteLength, sha256: await sha256Bytes(data), pages: 1, level: 1, protection: "standard", ...over };
  const put = await w.call<{ needsContent: boolean }>("PUT", `/api/admin/documents/${id}`, meta, { token });
  if (put.status !== 200) throw new Error(JSON.stringify(put.body));
  if (put.body.needsContent) {
    const stored = await w.call("PUT", `/api/admin/documents/${id}/content`, undefined, { token, raw: data });
    if (stored.status !== 200) throw new Error(JSON.stringify(stored.body));
  }
}

async function setUp(typeId = "type_guest", terms?: Record<string, unknown>): Promise<{ w: World; token: string }> {
  const w = await world();
  await w.call("PUT", "/api/admin/folders", { folders: FOLDERS }, { token: await w.owner() });
  await w.approved(GUEST, typeId, terms);
  const { token } = await w.signIn(GUEST);
  await w.call("POST", "/api/portal/agreements", { versions: { terms: "sample", nda: "sample" } }, { token });
  return { w, token };
}

const roomOf = async (w: World, token: string) => (await w.call<PortalRoom>("GET", "/api/portal/room", undefined, { token })).body;
const open = (w: World, token: string, id: string, query = "") => w.call("GET", `/api/portal/documents/${id}/content${query}`, undefined, { token });

describe("publishing", () => {
  it("takes a document's details, then its bytes, and refuses bytes that are not the ones announced", async () => {
    const w = await world();
    const token = await w.owner();
    await w.call("PUT", "/api/admin/folders", { folders: FOLDERS }, { token });
    const data = bytes("the real content");
    const meta = { folderId: "legal", name: "Option agreement", ext: "pdf", kind: "pdf", mime: "application/pdf", size: data.byteLength, sha256: await sha256Bytes(data), pages: 3, level: 2, protection: "view" };
    expect((await w.call("PUT", "/api/admin/documents/f-1", meta, { token })).body).toMatchObject({ needsContent: true, document: { id: "f-1", level: 2, protection: "view" } });
    // Other bytes of the same length, then bytes of another length.
    expect((await w.call("PUT", "/api/admin/documents/f-1/content", undefined, { token, raw: bytes("another content!") })).body).toMatchObject({ error: "invalid", fields: { sha256: "mismatch" } });
    expect((await w.call("PUT", "/api/admin/documents/f-1/content", undefined, { token, raw: bytes("short") })).body).toMatchObject({ fields: { size: "mismatch" } });
    expect(w.blobs.keys()).toEqual([]);
    expect((await w.call("PUT", "/api/admin/documents/f-1/content", undefined, { token, raw: data })).body).toEqual({ stored: true });
    expect(w.blobs.keys()).toEqual(["doc/f-1"]);
    // Changing how it is filed does not ask for the bytes again; a new fingerprint does.
    expect((await w.call<{ needsContent: boolean }>("PUT", "/api/admin/documents/f-1", { ...meta, level: 3 }, { token })).body.needsContent).toBe(false);
    expect((await w.call<{ needsContent: boolean }>("PUT", "/api/admin/documents/f-1", { ...meta, sha256: "a".repeat(64) }, { token })).body.needsContent).toBe(true);
  });

  it("checks what it is told about a document", async () => {
    const w = await world();
    const token = await w.owner();
    await w.call("PUT", "/api/admin/folders", { folders: FOLDERS }, { token });
    const bad = await w.call("PUT", "/api/admin/documents/f-1", { folderId: "nowhere", name: "", ext: "pdf", kind: "exe", mime: "not a type", size: 0, sha256: "xyz", level: 5, protection: "none" }, { token });
    expect(bad.body).toMatchObject({ fields: { name: "required", kind: "choice", size: "range", sha256: "fingerprint", level: "choice", protection: "choice", mime: "type" } });
    expect((await w.call("PUT", "/api/admin/documents/bad id!", {}, { token })).status).toBe(400);
    expect((await w.call("PUT", "/api/admin/documents/f-9/content", undefined, { token, raw: bytes("x") })).status).toBe(404);
  });

  it("is not shown to guests until its bytes have arrived, and disappears when unpublished", async () => {
    const { w, token } = await setUp();
    const owner = await w.owner();
    const data = bytes("pending");
    await w.call("PUT", "/api/admin/documents/f-1", { folderId: "start", name: "Pending", ext: "txt", kind: "txt", mime: "text/plain", size: data.byteLength, sha256: await sha256Bytes(data), pages: 1, level: 1, protection: "standard" }, { token: owner });
    expect((await roomOf(w, token)).documents).toEqual([]);
    expect((await open(w, token, "f-1")).status).toBe(404);
    // The owner is told that it is announced and not yet there, rather than shown it as published.
    const listed = async () => (await w.call<{ documents: AdminDocument[] }>("GET", "/api/admin/documents", undefined, { token: owner })).body.documents.map((d) => [d.name, d.stored]);
    expect(await listed()).toEqual([["Pending", false]]);
    await w.call("PUT", "/api/admin/documents/f-1/content", undefined, { token: owner, raw: data });
    expect(await listed()).toEqual([["Pending", true]]);
    expect((await roomOf(w, token)).documents.map((d) => d.name)).toEqual(["Pending"]);
    expect((await w.call("DELETE", "/api/admin/documents/f-1", undefined, { token: owner })).status).toBe(200);
    expect((await roomOf(w, token)).documents).toEqual([]);
    expect(w.blobs.keys()).toEqual([]);
  });

  it("keeps the room's folders in line with the vault's, without dropping one that still holds a document", async () => {
    const w = await world();
    const token = await w.owner();
    await w.call("PUT", "/api/admin/folders", { folders: FOLDERS }, { token });
    await publish(w, "f-1", { folderId: "finance" });
    const next = FOLDERS.filter((f) => f.id !== "finance" && f.id !== "legal-deals").map((f) => (f.id === "legal" ? { ...f, name: "Legal and rights" } : f));
    const synced = (await w.call<{ folders: { id: string; name: string }[] }>("PUT", "/api/admin/folders", { folders: next }, { token: await w.owner() })).body.folders;
    expect(synced.map((f) => f.id)).toEqual(["root", "start", "legal", "finance"]);
    expect(synced.find((f) => f.id === "legal")?.name).toBe("Legal and rights");
    expect((await w.call("PUT", "/api/admin/folders", { folders: [{ id: "a", name: "A" }, { id: "a", name: "B" }] }, { token: await w.owner() })).status).toBe(400);
  });
});

describe("what a license opens", () => {
  it("shows a guest only the documents at or below their level", async () => {
    const { w, token } = await setUp("type_guest");
    await publish(w, "open", { level: 1 });
    await publish(w, "business", { level: 2 });
    await publish(w, "deal", { level: 3 });
    expect((await roomOf(w, token)).documents.map((d) => d.id)).toEqual(["open"]);
    expect((await open(w, token, "open")).status).toBe(200);
    // A document above the license's level is answered exactly like one that does not exist.
    const above = await open(w, token, "business");
    const missing = await open(w, token, "does-not-exist");
    expect([above.status, above.body]).toEqual([missing.status, missing.body]);
    expect(await w.db.count("events", { action: "document.refused" })).toBe(1);
  });

  it("shows only the folders the license names, their subfolders included, and nothing of the rest of the tree", async () => {
    const { w, token } = await setUp("type_guest", { folders: ["legal"], level: 3 });
    await publish(w, "in-legal", { folderId: "legal" });
    await publish(w, "in-deals", { folderId: "legal-deals" });
    await publish(w, "in-finance", { folderId: "finance" });
    await publish(w, "in-start", { folderId: "start" });
    const room = await roomOf(w, token);
    expect(room.documents.map((d) => d.id).sort()).toEqual(["in-deals", "in-legal"]);
    expect(room.folders.map((f) => f.id).sort()).toEqual(["legal", "legal-deals", "root"]);
    expect(JSON.stringify(room)).not.toMatch(/Finance|Start Here/);
    expect((await open(w, token, "in-finance")).status).toBe(404);
    expect((await open(w, token, "in-deals")).status).toBe(200);
  });

  it("follows a change to the license at once", async () => {
    const { w, token } = await setUp("type_guest");
    await publish(w, "business", { level: 2 });
    expect((await open(w, token, "business")).status).toBe(404);
    const [license] = await w.db.find("licenses");
    await w.call("PUT", `/api/admin/licenses/${license.id}`, { terms: { level: 2 } }, { token: await w.owner() });
    expect((await open(w, token, "business")).status).toBe(200);
    await w.call("PUT", `/api/admin/licenses/${license.id}`, { terms: { folders: ["finance"] } }, { token: await w.owner() });
    expect((await open(w, token, "business")).status).toBe(404);
  });

  it("applies the stricter of the document's protection and the license's", async () => {
    const strict = await setUp("type_guest");
    await publish(strict.w, "plain", { protection: "standard" });
    await publish(strict.w, "high", { protection: "high" });
    expect((await roomOf(strict.w, strict.token)).documents.map((d) => [d.id, d.protection])).toEqual([["high", "high"], ["plain", "view"]]);

    const free = await setUp("type_guest", { protection: "standard", allowDownload: true });
    await publish(free.w, "plain", { protection: "standard" });
    await publish(free.w, "view", { protection: "view" });
    expect((await roomOf(free.w, free.token)).documents.map((d) => [d.id, d.protection])).toEqual([["plain", "standard"], ["view", "view"]]);
  });

  it("lets a document be downloaded only when both the license and the document allow it", async () => {
    const { w, token } = await setUp("type_guest", { protection: "standard", allowDownload: true });
    await publish(w, "plain", { protection: "standard" });
    await publish(w, "view", { protection: "view" });
    const download = await open(w, token, "plain", "?download=1");
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''plain.txt");
    expect((await open(w, token, "view", "?download=1")).status).toBe(403);
    expect((await open(w, token, "view")).status).toBe(200);
    expect((await w.db.find("events", { action: { in: ["document.downloaded", "document.download_refused"] } })).map((e) => e.action).sort()).toEqual(["document.download_refused", "document.downloaded"]);
  });

  it("lets the owner keep a document's copies searchable, and lists every copy downloaded with its number", async () => {
    const { w, token } = await setUp("type_guest", { protection: "standard", allowDownload: true });
    const owner = await w.owner();
    await publish(w, "script", { name: "Script", ext: "pdf", kind: "pdf", mime: "application/pdf" }, "%PDF-1.7 script");
    // By default, copies are burned into the page: nothing tells the guest's page otherwise.
    const first = await open(w, token, "script", "?download=1");
    expect(first.headers.get("x-copy-searchable")).toBeNull();
    expect((await w.call("PUT", "/api/admin/documents/script/copies", { searchable: true }, { token })).status).toBe(403);
    expect((await w.call("PUT", "/api/admin/documents/script/copies", { searchable: "yes" }, { token: owner })).status).toBe(400);
    expect((await w.call("PUT", "/api/admin/documents/script/copies", { searchable: true }, { token: owner })).body).toEqual({ searchableCopies: true });
    const listed = async () => (await w.call<{ documents: AdminDocument[] }>("GET", "/api/admin/documents", undefined, { token: owner })).body.documents[0];
    expect((await listed()).searchableCopies).toBe(true);
    const second = await open(w, token, "script", "?download=1");
    expect(second.headers.get("x-copy-searchable")).toBe("1");
    // Reading on screen is not a copy: nothing to say there.
    expect((await open(w, token, "script")).headers.get("x-copy-searchable")).toBeNull();
    await w.call("PUT", "/api/admin/documents/script/copies", { searchable: false }, { token: owner });
    expect((await listed()).searchableCopies).toBe(false);
    expect((await w.db.find("events", { action: "document.copies_changed" })).map((e) => JSON.parse(e.detail).searchable)).toEqual([true, false]);
    // Every copy downloaded, newest first, with the number printed and hidden in it, and whose it is.
    const downloads = (await w.call<{ downloads: { code: string; document: string; name: string; email: string }[] }>("GET", "/api/admin/downloads", undefined, { token: owner })).body.downloads;
    expect(downloads.map((d) => d.code)).toEqual([second.headers.get("x-opening-code"), first.headers.get("x-opening-code")]);
    expect(downloads[0]).toMatchObject({ document: "Script.pdf", email: GUEST });
    expect((await w.call("GET", "/api/admin/downloads", undefined, { token })).status).toBe(403);
    // Gone with the document.
    await w.call("PUT", "/api/admin/documents/script/copies", { searchable: true }, { token: owner });
    await w.call("DELETE", "/api/admin/documents/script", undefined, { token: owner });
    expect(await w.db.get("settings", { key: "copies:script" })).toBeNull();
  });

  it("gives a Word document's PDF version to whoever downloads it, and forgets it when the Word file changes", async () => {
    const { w, token } = await setUp("type_guest", { protection: "standard", allowDownload: true });
    const owner = await w.owner();
    const word = { name: "Pitch", ext: "docx", kind: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
    await publish(w, "letter", word, "the word file");
    await publish(w, "notes", {}, "plain text");
    const pdf = bytes("%PDF-1.7 saved from Word");
    const attach = async (id: string, data: ArrayBuffer, sha256?: string) => w.call<{ pdfVersion: { size: number } }>("PUT", `/api/admin/documents/${id}/pdf?sha256=${sha256 ?? (await sha256Bytes(data))}`, undefined, { token: owner, raw: data });
    // Only for a Word document, only a PDF, only the bytes announced, only by the owner.
    expect((await attach("notes", pdf)).status).toBe(400);
    expect((await attach("letter", bytes("not a pdf at all"))).body).toMatchObject({ fields: { file: "type" } });
    expect((await attach("letter", pdf, "b".repeat(64))).body).toMatchObject({ fields: { sha256: "mismatch" } });
    expect((await w.call("PUT", `/api/admin/documents/letter/pdf?sha256=${await sha256Bytes(pdf)}`, undefined, { token, raw: pdf })).status).toBe(403);
    // Before it is given, the Word file is what goes out: the guest's page sets the PDF.
    expect(await (await open(w, token, "letter", "?download=1")).raw.text()).toBe("the word file");
    expect((await attach("letter", pdf)).body).toMatchObject({ pdfVersion: { size: pdf.byteLength } });
    const listed = async () => (await w.call<{ documents: AdminDocument[] }>("GET", "/api/admin/documents", undefined, { token: owner })).body.documents.find((d) => d.id === "letter")!;
    expect((await listed()).pdfVersion).toMatchObject({ size: pdf.byteLength, at: expect.any(String) });
    // Downloaded, it is the PDF; read in the room, still the Word file.
    const download = await open(w, token, "letter", "?download=1");
    expect(download.headers.get("content-type")).toBe("application/pdf");
    expect(download.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''Pitch.pdf");
    expect(await download.raw.text()).toBe("%PDF-1.7 saved from Word");
    expect(await (await open(w, token, "letter")).raw.text()).toBe("the word file");
    const downloads = (await w.db.find("events", { action: "document.downloaded" })).map((e) => JSON.parse(e.detail).as);
    expect(downloads).toEqual(["pdf", "owner_pdf"]);
    // New content for the Word document: the old PDF no longer matches it, and goes.
    await publish(w, "letter", word, "the new word file");
    expect((await listed()).pdfVersion).toBeNull();
    expect(w.blobs.keys()).not.toContain("pdf/letter");
    expect(await (await open(w, token, "letter", "?download=1")).raw.text()).toBe("the new word file");
    // Given again, then taken away, and gone with the document.
    await attach("letter", pdf);
    expect((await w.call("DELETE", "/api/admin/documents/letter/pdf", undefined, { token: owner })).status).toBe(200);
    expect((await listed()).pdfVersion).toBeNull();
    await attach("letter", pdf);
    await w.call("DELETE", "/api/admin/documents/letter", undefined, { token: owner });
    expect(w.blobs.keys()).toEqual(["doc/notes"]);
    expect(await w.db.get("settings", { key: "pdf:letter" })).toBeNull();
    const actions = (await w.db.find("events", { action: { in: ["document.pdf_attached", "document.pdf_removed"] } })).map((e) => e.action);
    expect(actions).toEqual(["document.pdf_attached", "document.pdf_attached", "document.pdf_removed", "document.pdf_attached"]);
  });
});

describe("opening a document", () => {
  it("hands over the bytes, never to be cached or run, and records the opening with its code", async () => {
    const { w, token } = await setUp();
    await publish(w, "open", { name: "Résumé du projet" }, "the content");
    const reply = await open(w, token, "open");
    expect(await reply.raw.text()).toBe("the content");
    expect(reply.headers.get("cache-control")).toBe("no-store, private");
    expect(reply.headers.get("x-content-type-options")).toBe("nosniff");
    expect(reply.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
    expect(reply.headers.get("content-disposition")).toBe("inline; filename*=UTF-8''R%C3%A9sum%C3%A9%20du%20projet.txt");
    const code = reply.headers.get("x-opening-code")!;
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    const [entry] = await w.db.find("events", { action: "document.opened" });
    expect(entry).toMatchObject({ actor_type: "guest", actor: "Guest 1 <guest@studio.test>", target: "Résumé du projet.txt" });
    expect(JSON.parse(entry.detail)).toEqual({ code, license: expect.stringMatching(/^NDF5-L-\d{8}-[0-9A-Z]{4}$/) });
    const [doc] = (await w.call<{ documents: AdminDocument[] }>("GET", "/api/admin/documents", undefined, { token: await w.owner() })).body.documents;
    expect(doc).toMatchObject({ opens: 1, readers: 1, lastOpenedAt: expect.any(String) });
  });

  it("is refused to an address opened directly, outside the room's own page", async () => {
    const { w, token } = await setUp();
    await publish(w, "open");
    // What a browser sends when the address is typed, followed from elsewhere, or put in an image or a frame: no header of ours.
    const direct = await w.app.handle(new Request("https://vault.test/api/portal/documents/open/content", { headers: { authorization: `Bearer ${token}`, "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0" } }));
    expect(direct.status).toBe(403);
    expect(await direct.text()).not.toContain("content of open");
    expect(await w.db.count("events", { action: "document.opened" })).toBe(0);
    expect((await open(w, token, "open")).status).toBe(200);
  });

  it("tells the owner when one license opens an unusual number of documents in an hour", async () => {
    const { w, token } = await setUp();
    const owner = await w.owner();
    const s = (await w.call<AccessSettings>("GET", "/api/admin/settings", undefined, { token: owner })).body;
    s.security.alertOpensPerHour = 5;
    await w.call("PUT", "/api/admin/settings", s, { token: owner });
    await publish(w, "open");
    for (let i = 0; i < 8; i++) await open(w, token, "open");
    expect(await w.db.count("events", { action: "alert.many_opens" })).toBe(1);
    expect((await w.lastMail(OWNER, "owner.alert"))?.subject).toContain("Unusual number of documents opened");
  });

  it("records what the reader's page reports, as reported by the page, and alerts on a capture key", async () => {
    const { w, token } = await setUp();
    await publish(w, "open");
    expect((await w.call("POST", "/api/portal/documents/open/signal", { kind: "capture", code: "ABCD-1234" }, { token })).status).toBe(200);
    expect((await w.call("POST", "/api/portal/documents/open/signal", { kind: "anything" }, { token })).status).toBe(400);
    const [entry] = await w.db.find("events", { action: "document.capture_key" });
    expect(JSON.parse(entry.detail)).toEqual({ code: "ABCD-1234", reportedBy: "page" });
    expect(await w.db.count("events", { action: "alert.capture_key" })).toBe(1);
  });

  it("keeps how long an opening was read, only for an opening it handed out, and never longer than the time since", async () => {
    const { w, token } = await setUp();
    await publish(w, "open");
    const code = (await open(w, token, "open")).headers.get("x-opening-code")!;
    const read = (seconds: number, c = code) => w.call("POST", "/api/portal/documents/open/time", { code: c, seconds }, { token });
    w.advance(3 * MINUTE);
    expect((await read(100)).status).toBe(200);
    // A code this person was never given is answered like a document that does not exist.
    expect((await read(10, "ZZZZ-ZZZZ")).status).toBe(404);
    expect((await read(0)).status).toBe(400);
    // 100 seconds are already counted out of about 180: a claim of an hour is cut to what is left.
    expect((await read(3600)).status).toBe(200);
    const entries = await w.db.find("events", { action: "document.read" }, { orderBy: [["seq", "asc"]] });
    expect(entries.map((e) => JSON.parse(e.detail).seconds)).toEqual([100, 85]);
    expect(JSON.parse(entries[0].detail)).toMatchObject({ code, reportedBy: "page" });
    // Nothing more is left to count for this opening.
    expect((await read(50)).status).toBe(200);
    expect(await w.db.count("events", { action: "document.read" })).toBe(2);
  });

  it("tells the owner each person's visits and their time with each document", async () => {
    const { w, token } = await setUp();
    await publish(w, "open");
    const code = (await open(w, token, "open")).headers.get("x-opening-code")!;
    w.advance(4 * MINUTE);
    await w.call("POST", "/api/portal/documents/open/time", { code, seconds: 200 }, { token });
    w.advance(MINUTE);
    await w.call("POST", "/api/auth/signout", {}, { token });
    const [person] = await w.db.find("people", { email: GUEST });
    const got = await w.call<import("@/access/contract").PersonActivity>("GET", `/api/admin/people/${person.id}/activity`, undefined, { token: await w.owner() });
    expect(got.status).toBe(200);
    expect(got.body.visits).toHaveLength(1);
    expect(got.body.visits[0]).toMatchObject({ ended: "signout", documents: 1 });
    expect(got.body.roomSeconds).toBeGreaterThanOrEqual(5 * 60);
    expect(got.body.readSeconds).toBe(200);
    expect(got.body.documents).toEqual([expect.objectContaining({ id: "open", name: "open.txt", opens: 1, downloads: 0, seconds: 200 })]);
    // Only the owner may ask: not even the guest it is about.
    const again = await w.signIn(GUEST);
    expect((await w.call("GET", `/api/admin/people/${person.id}/activity`, undefined, { token: again.token })).status).toBe(403);
  });

  it("stops the moment the license does", async () => {
    const { w, token } = await setUp();
    await publish(w, "open");
    expect((await open(w, token, "open")).status).toBe(200);
    const [license] = await w.db.find("licenses");
    await w.call("POST", `/api/admin/licenses/${license.id}/revoke`, {}, { token: await w.owner() });
    expect((await open(w, token, "open")).status).toBe(401);
  });

  it("points out what is new since the guest's last visit", async () => {
    const { w, token } = await setUp();
    w.advance(MINUTE);
    await publish(w, "old");
    // A first visit has no "last time" to compare with.
    expect((await roomOf(w, token)).fresh).toEqual([]);
    w.advance(DAY);
    const second = await w.signIn(GUEST);
    expect((await roomOf(w, second.token)).fresh).toEqual(["old"]);
    w.advance(DAY);
    await publish(w, "new");
    w.advance(MINUTE);
    const third = await w.signIn(GUEST);
    expect((await roomOf(w, third.token)).fresh).toEqual(["new"]);
  });
});

describe("questions", () => {
  it("reach the owner, who answers; the guest is told and sees the answer", async () => {
    const { w, token } = await setUp();
    await publish(w, "open", { name: "Budget summary" });
    const asked = await w.call<RoomQuestion[]>("POST", "/api/portal/questions", { subject: "About the budget", body: "Is the contingency included?", documentId: "open" }, { token });
    expect(asked.body[0]).toMatchObject({ subject: "About the budget", status: "open", documentName: "Budget summary.txt" });
    const mail = await w.lastMail(OWNER, "owner.question");
    expect(mail?.subject).toBe("Question from Guest 1: About the budget");
    expect(mail?.body).toContain("> Is the contingency included?");
    const owner = await w.owner();
    const list = (await w.call<RoomQuestion[]>("GET", "/api/admin/questions", undefined, { token: owner })).body;
    expect(list[0]).toMatchObject({ personEmail: GUEST, personName: "Guest 1" });
    await w.call("POST", `/api/admin/questions/${list[0].id}/answer`, { answer: "Yes, at ten percent." }, { token: owner });
    expect((await w.lastMail(GUEST, "question.answered"))?.body).toContain("> Yes, at ten percent.");
    expect((await roomOf(w, token)).questions[0]).toMatchObject({ status: "answered", answer: "Yes, at ten percent." });
  });

  it("can ask for more time, cannot be attached to a document the guest may not see, and are limited", async () => {
    const { w, token } = await setUp();
    await publish(w, "secret", { level: 3, name: "Secret deal" });
    const asked = await w.call<RoomQuestion[]>("POST", "/api/portal/questions", { kind: "extension", subject: "Two more weeks, please", body: "", documentId: "secret" }, { token });
    expect(asked.body[0]).toMatchObject({ kind: "extension", documentId: null, documentName: "" });
    expect((await w.call("POST", "/api/portal/questions", { subject: "", body: "x" }, { token })).status).toBe(400);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await w.call("POST", "/api/portal/questions", { subject: `Question ${i}`, body: "Some text." }, { token })).status);
    expect(statuses.filter((s) => s === 429)).toHaveLength(2);
  });

  it("a guest sees only their own", async () => {
    const { w, token } = await setUp();
    await w.call("POST", "/api/portal/questions", { subject: "Mine", body: "My question." }, { token });
    await w.approved("other@studio.test");
    const other = await w.signIn("other@studio.test");
    await w.call("POST", "/api/portal/agreements", { versions: { terms: "sample", nda: "sample" } }, { token: other.token });
    expect((await roomOf(w, other.token)).questions).toEqual([]);
    expect((await w.call<RoomQuestion[]>("GET", "/api/admin/questions", undefined, { token: await w.owner() })).body).toHaveLength(1);
  });
});
