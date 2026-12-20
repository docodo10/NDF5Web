/**
 * Licenses: what lets someone into the room, for how long, and how far.
 *
 * A license type is a model the owner defines; a license is one person's
 * copy of it, which the owner can adjust without touching the model. A
 * license is issued to an address, or as a key to hand to someone, and it
 * can be extended, suspended, resumed or withdrawn at any time. Time is
 * checked on every request: a license that has run out opens nothing, even
 * before the next tidy-up marks it so.
 */
import type { Bi, Device, License, LicenseTerms, LicenseTiming, LicenseType, LogEntry } from "../access/contract";
import { LIMITS } from "../access/contract";
import { asLang, Check, isRecord, parse } from "./check";
import { addDays, iso, link, logEvent, readNote, refuse, sendMail, writeNote, type Ctx } from "./core";
import { hmac, normalizeLicenseKey, randomId, randomLicenseKey, randomSuffix } from "./crypto";
import type { ApplicationRow, LicenseRow, LicenseTypeRow } from "./db";
import { devices, effectiveStatus, endDevice, endSessions } from "./auth";
import type { Decision } from "./applications";
import { entryView } from "./log";
import { pick, roomDay } from "./lang";
import { defaultLicenseTypes } from "./settings";

/* ------------------------------------------------------------------ Terms */

export function readTerms(check: Check, source: unknown): LicenseTerms {
  const protection = check.oneOf(source, "protection", ["standard", "view", "high"] as const);
  let folders = check.list(source, "folders", 300, (item) => (typeof item === "string" ? item.trim().slice(0, 80) : "")).filter(Boolean);
  if (folders.includes("*")) folders = ["*"];
  if (!folders.length) check.fail("folders", "required");
  return {
    level: check.oneOf(source, "level", [1, 2, 3] as const),
    folders: [...new Set(folders)],
    protection,
    // A document that may only be read cannot also be downloadable.
    allowDownload: check.bool(source, "allowDownload", false) && protection === "standard",
    maxDevices: check.int(source, "maxDevices", { min: 1, max: 10 }),
    requireTerms: check.bool(source, "requireTerms", true),
    requireNda: check.bool(source, "requireNda", false),
    idleMinutes: check.int(source, "idleMinutes", { min: 5, max: 1440 }),
  };
}

export function readTiming(check: Check, source: unknown): LicenseTiming {
  return {
    durationDays: check.intOrNull(source, "durationDays", { min: 1, max: 3650 }),
    starts: check.oneOf(source, "starts", ["issue", "activation"] as const),
    activateWithinDays: check.intOrNull(source, "activateWithinDays", { min: 1, max: 365 }),
  };
}

const termsColumns = (t: LicenseTerms) => ({
  level: t.level, folders: JSON.stringify(t.folders), protection: t.protection, allow_download: t.allowDownload ? 1 : 0, max_devices: t.maxDevices, require_terms: t.requireTerms ? 1 : 0, require_nda: t.requireNda ? 1 : 0, idle_minutes: t.idleMinutes,
});

const termsOf = (row: LicenseRow | LicenseTypeRow): LicenseTerms => ({
  level: row.level as LicenseTerms["level"], folders: parse<string[]>(row.folders, ["*"]), protection: row.protection as LicenseTerms["protection"], allowDownload: row.allow_download === 1, maxDevices: row.max_devices,
  requireTerms: row.require_terms === 1, requireNda: row.require_nda === 1, idleMinutes: row.idle_minutes,
});

/* ------------------------------------------------------------------ Types */

const typeView = (row: LicenseTypeRow): LicenseType => ({
  id: row.id, name: parse<Bi>(row.name, { en: "", fr: "" }), description: parse<Bi>(row.description, { en: "", fr: "" }), ...termsOf(row), durationDays: row.duration_days, starts: row.starts as LicenseType["starts"],
  activateWithinDays: row.activate_within_days, archived: row.archived === 1, sort: row.sort,
});

const typeRow = (t: LicenseType, at: string, createdAt = at): LicenseTypeRow => ({
  id: t.id, name: JSON.stringify(t.name), description: JSON.stringify(t.description), ...termsColumns(t), duration_days: t.durationDays, starts: t.starts, activate_within_days: t.activateWithinDays, archived: t.archived ? 1 : 0, sort: t.sort,
  created_at: createdAt, updated_at: at,
});

/** A new room starts with three types. Once that is done it is never done again: an owner who deletes them all keeps an empty list. */
export async function ensureSeed(ctx: Pick<Ctx, "db" | "iso">): Promise<void> {
  if (await readNote(ctx.db, "seeded", false)) return;
  await writeNote(ctx.db, "seeded", true, ctx.iso);
  for (const type of defaultLicenseTypes()) await ctx.db.insert("license_types", typeRow(type, ctx.iso));
}

export async function listTypes(ctx: Ctx): Promise<LicenseType[]> {
  await ensureSeed(ctx);
  return (await ctx.db.find("license_types", {}, { orderBy: [["sort", "asc"], ["created_at", "asc"]] })).map(typeView);
}

export async function typeById(ctx: Ctx, id: string): Promise<LicenseType | null> {
  await ensureSeed(ctx);
  const row = await ctx.db.get("license_types", { id });
  return row ? typeView(row) : null;
}

/** Creates a type, or changes the one named in the address. Licenses already issued keep the terms they were issued with. */
export async function saveType(ctx: Ctx): Promise<LicenseType> {
  await ensureSeed(ctx);
  const existing = ctx.params.id ? await ctx.db.get("license_types", { id: ctx.params.id }) : null;
  if (ctx.params.id && !existing) throw refuse.notFound();
  const check = new Check();
  const type: LicenseType = {
    id: existing?.id ?? randomId("type"),
    name: check.bi(ctx.body, "name", { max: 80, required: true }),
    description: check.bi(ctx.body, "description", { max: 300, lines: true }),
    ...readTerms(check, ctx.body),
    ...readTiming(check, ctx.body),
    archived: check.bool(ctx.body, "archived", false),
    sort: check.int(ctx.body, "sort", { min: 0, max: 9999, fallback: existing?.sort ?? 100 }),
  };
  if (!check.ok) throw refuse.invalid(check.fields);
  if (existing) await ctx.db.update("license_types", { id: existing.id }, typeRow(type, ctx.iso, existing.created_at));
  else await ctx.db.insert("license_types", typeRow(type, ctx.iso));
  await logEvent(ctx, { action: existing ? "license_type.changed" : "license_type.created", target: { type: "license_type", id: type.id, label: type.name.en || type.name.fr } });
  return type;
}

/** Deletes a type nobody holds a license of; archives it otherwise, so that those licenses still say what they are. */
export async function removeType(ctx: Ctx): Promise<{ archived: boolean }> {
  const row = await ctx.db.get("license_types", { id: ctx.params.id });
  if (!row) throw refuse.notFound();
  const used = (await ctx.db.count("licenses", { type_id: row.id })) > 0;
  if (used) await ctx.db.update("license_types", { id: row.id }, { archived: 1, updated_at: ctx.iso });
  else await ctx.db.remove("license_types", { id: row.id });
  await logEvent(ctx, { action: used ? "license_type.archived" : "license_type.deleted", target: { type: "license_type", id: row.id, label: parse<Bi>(row.name, { en: "", fr: "" }).en } });
  return { archived: used };
}

/* --------------------------------------------------------------- Issuing */

/** How many keys one request issues. Each costs a few statements, and a request may only send so many: the page asks again for more. */
const MAX_KEYS = LIMITS.keysPerRequest;

interface NewLicense {
  id?: string;
  typeId: string | null;
  typeName: Bi;
  terms: LicenseTerms;
  timing: LicenseTiming;
  email: string | null;
  personId: string | null;
  name: string;
  company: string;
  applicationId: string | null;
  note: string;
  keyHash: string | null;
  keyHint: string | null;
}

async function writeLicense(ctx: Ctx, input: NewLicense): Promise<LicenseRow> {
  const settings = await ctx.settings();
  // A license's number says the day it was issued, then, after one hyphen, four letters and digits drawn at random: "NDF5-L-20261219-7K3M".
  // It is never a place in a series: holding one says nothing of how many there are.
  const number = () => `${settings.licenses.numberPrefix}-L-${roomDay(ctx.now)}-${randomSuffix()}`;
  const row: LicenseRow = {
    id: input.id ?? randomId("lic"),
    number: number(),
    type_id: input.typeId, type_name: JSON.stringify(input.typeName), person_id: input.personId, email: input.email, holder_name: input.name, holder_company: input.company, key_hash: input.keyHash, key_hint: input.keyHint,
    ...termsColumns(input.terms),
    status: "issued", starts: input.timing.starts, duration_days: input.timing.durationDays, issued_at: ctx.iso,
    activate_by: input.timing.activateWithinDays ? iso(addDays(ctx.now, input.timing.activateWithinDays)) : null,
    activated_at: null,
    // Counted from today, the end is known now; counted from the first sign-in, it is set then.
    expires_at: input.timing.starts === "issue" && input.timing.durationDays ? iso(addDays(ctx.now, input.timing.durationDays)) : null,
    suspended_at: null, revoked_at: null, reason: "", application_id: input.applicationId, note: input.note, reminded: "[]", last_seen_at: null,
  };
  // Two licenses cannot bear the same number. Should chance draw one already given that day (one in a million), another is drawn.
  for (let attempt = 0; attempt < 6; attempt++) {
    if (await ctx.db.insert("licenses", row)) return row;
    if (await ctx.db.get("licenses", { id: row.id })) break;
    row.number = number();
  }
  throw refuse.conflict("this license already exists");
}

/** What an email says about the access it announces. */
const accessData = (row: LicenseRow, lang: "en" | "fr") => ({
  licenseNumber: row.number, licenseType: pick(lang, parse<Bi>(row.type_name, { en: "", fr: "" })), until: row.expires_at ?? "", days: row.expires_at ? undefined : (row.duration_days ?? undefined), email: row.email ?? "",
});

/** Issues the license an approval decided on. Doing it twice issues it once. */
export async function issueFromDecision(ctx: Ctx, app: ApplicationRow): Promise<void> {
  const decision = parse<Decision | null>(app.decision, null);
  if (!decision?.licenseId || (await ctx.db.get("licenses", { id: decision.licenseId }))) return;
  const type = decision.typeId ? await ctx.db.get("license_types", { id: decision.typeId }) : null;
  const row = await writeLicense(ctx, {
    id: decision.licenseId, typeId: type?.id ?? null, typeName: type ? parse<Bi>(type.name, { en: "", fr: "" }) : { en: "", fr: "" }, terms: decision.terms, timing: decision.timing, email: app.email, personId: app.person_id, name: app.name,
    company: app.company, applicationId: app.id, note: "", keyHash: null, keyHint: null,
  });
  await logEvent(ctx, { action: "license.issued", target: { type: "license", id: row.id, label: row.number }, detail: { to: app.email, application: app.reference, level: row.level, days: row.duration_days } });
  const lang = asLang(app.lang);
  await sendMail(ctx, "apply.approved", app.email, lang, { name: app.name, reference: app.reference, message: decision.message, link: link(ctx.config, "signin"), ...accessData(row, lang) });
}

/** Issues licenses directly: one to an address, or several as keys to hand out. Keys are shown here and never again. */
export async function issueLicenses(ctx: Ctx): Promise<{ licenses: License[]; keys: string[] }> {
  const check = new Check();
  const mode = check.oneOf(ctx.body, "mode", ["email", "key"] as const);
  const typeId = check.text(ctx.body, "typeId", { max: 60, required: true });
  const type = typeId ? await typeById(ctx, typeId) : null;
  if (typeId && !type) check.fail("typeId", "choice");
  const note = check.text(ctx.body, "note", { max: LIMITS.note, lines: true });
  const message = check.text(ctx.body, "message", { max: LIMITS.message, lines: true });
  const name = check.text(ctx.body, "name", { max: LIMITS.name });
  const company = check.text(ctx.body, "company", { max: LIMITS.company });
  const email = mode === "email" ? check.email(ctx.body, "email") : "";
  const count = mode === "key" ? check.int(ctx.body, "count", { min: 1, max: MAX_KEYS, fallback: 1 }) : 1;
  const notify = check.bool(ctx.body, "notify", true);
  const lang = asLang(isRecord(ctx.body) ? ctx.body.lang : "");
  if (!check.ok || !type) throw refuse.invalid(check.fields);
  const overrides = isRecord(ctx.body) && isRecord(ctx.body.terms) ? ctx.body.terms : {};
  const terms = readTerms(check, { ...type, ...overrides });
  const timing = readTiming(check, { ...type, ...overrides });
  if (!check.ok) throw refuse.invalid(check.fields);

  const person = email ? await ctx.db.get("people", { email }) : null;
  if (person?.blocked) throw refuse.conflict("this person is blocked");
  const rows: LicenseRow[] = [];
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    const key = mode === "key" ? randomLicenseKey() : null;
    const row = await writeLicense(ctx, {
      typeId: type.id, typeName: type.name, terms, timing, email: email || null, personId: person?.id ?? null, name: name || person?.name || "", company: company || person?.company || "", applicationId: null, note,
      keyHash: key ? await hmac(ctx.config.secret, `key:${key}`) : null, keyHint: key ? key.slice(-5) : null,
    });
    rows.push(row);
    if (key) keys.push(key);
    await logEvent(ctx, { action: "license.issued", target: { type: "license", id: row.id, label: row.number }, detail: { to: email || "key", level: row.level, days: row.duration_days } });
    if (email && notify) await sendMail(ctx, "license.issued", email, person ? asLang(person.lang) : lang, { name: name || person?.name, message, link: link(ctx.config, "signin"), ...accessData(row, person ? asLang(person.lang) : lang) });
  }
  return { licenses: rows.map((r) => licenseOut(r, ctx.iso, 0)), keys };
}

/** The license a key belongs to, if the key is one that can still be used. */
export async function licenseForKey(ctx: Ctx, typed: string): Promise<LicenseRow | null> {
  const key = normalizeLicenseKey(typed);
  if (!key) return null;
  const row = await ctx.db.get("licenses", { key_hash: await hmac(ctx.config.secret, `key:${key}`) });
  return row && !row.email && effectiveStatus(row, ctx.iso) === "issued" ? row : null;
}

/* ------------------------------------------------------------------ Views */

export function licenseOut(row: LicenseRow, nowIso: string, deviceCount: number): License {
  return {
    id: row.id, number: row.number, typeId: row.type_id, typeName: parse<Bi>(row.type_name, { en: "", fr: "" }), personId: row.person_id, email: row.email, holderName: row.holder_name, holderCompany: row.holder_company,
    byKey: row.key_hash !== null && row.email === null, keyHint: row.key_hint, ...termsOf(row), status: effectiveStatus(row, nowIso), starts: row.starts as License["starts"], durationDays: row.duration_days, issuedAt: row.issued_at,
    activateBy: row.activate_by, activatedAt: row.activated_at, expiresAt: row.expires_at, suspendedAt: row.suspended_at, revokedAt: row.revoked_at, reason: row.reason, applicationId: row.application_id, note: row.note,
    lastSeenAt: row.last_seen_at, devices: deviceCount,
  };
}

export async function listLicenses(ctx: Ctx): Promise<License[]> {
  const rows = await ctx.db.find("licenses", {}, { orderBy: [["issued_at", "desc"]] });
  const open = new Map<string, number>();
  for (const s of await ctx.db.find("sessions", { revoked_at: null, role: "guest", expires_at: { gt: ctx.iso } })) {
    if (s.license_id && ctx.now - Date.parse(s.last_seen_at) <= s.idle_minutes * 60_000) open.set(s.license_id, (open.get(s.license_id) ?? 0) + 1);
  }
  return rows.map((r) => licenseOut(r, ctx.iso, open.get(r.id) ?? 0));
}

async function requireLicense(ctx: Ctx): Promise<LicenseRow> {
  const row = await ctx.db.get("licenses", { id: ctx.params.id });
  if (!row) throw refuse.notFound();
  return row;
}

export async function getLicense(ctx: Ctx, id = ctx.params.id): Promise<{ license: License; devices: Device[]; history: LogEntry[] }> {
  const row = await ctx.db.get("licenses", { id });
  if (!row) throw refuse.notFound();
  const list = await devices(ctx, { license_id: row.id });
  const history = await ctx.db.find("events", { target_id: row.id }, { orderBy: [["seq", "desc"]], limit: 50 });
  return { license: licenseOut(row, ctx.iso, list.length), devices: list, history: history.map(entryView) };
}

/* ---------------------------------------------------------------- Changes */

/** Changes what one license allows, without touching its type. */
export async function editLicense(ctx: Ctx): Promise<License> {
  const row = await requireLicense(ctx);
  const check = new Check();
  const terms = readTerms(check, { ...termsOf(row), ...(isRecord(ctx.body) && isRecord(ctx.body.terms) ? ctx.body.terms : {}) });
  const note = isRecord(ctx.body) && typeof ctx.body.note === "string" ? check.text(ctx.body, "note", { max: LIMITS.note, lines: true }) : row.note;
  const name = isRecord(ctx.body) && typeof ctx.body.holderName === "string" ? check.text(ctx.body, "holderName", { max: LIMITS.name }) : row.holder_name;
  const company = isRecord(ctx.body) && typeof ctx.body.holderCompany === "string" ? check.text(ctx.body, "holderCompany", { max: LIMITS.company }) : row.holder_company;
  if (!check.ok) throw refuse.invalid(check.fields);
  await ctx.db.update("licenses", { id: row.id }, { ...termsColumns(terms), note, holder_name: name, holder_company: company });
  const before = termsOf(row);
  const changed = (Object.keys(terms) as (keyof LicenseTerms)[]).filter((k) => JSON.stringify(terms[k]) !== JSON.stringify(before[k]));
  if (changed.length) await logEvent(ctx, { action: "license.changed", target: { type: "license", id: row.id, label: row.number }, detail: { changed: changed.join(",") } });
  return (await getLicense(ctx, row.id)).license;
}

/** Gives more time: a number of days added to the end, a new end date, or no end at all. A license that had run out comes back to life. */
export async function extendLicense(ctx: Ctx): Promise<License> {
  const row = await requireLicense(ctx);
  if (row.status === "revoked") throw refuse.conflict("a withdrawn license cannot be extended");
  const body = isRecord(ctx.body) ? ctx.body : {};
  const check = new Check();
  const notify = check.bool(body, "notify", true);
  let expires: string | null;
  if (body.until === null) expires = null;
  else if (typeof body.until === "string") {
    const at = Date.parse(body.until);
    if (Number.isNaN(at) || at <= ctx.now) check.fail("until", "range");
    expires = Number.isNaN(at) ? null : iso(at);
  } else {
    const days = check.int(body, "days", { min: 1, max: 3650 });
    // More time is added to what remains; for a license that has run out, it starts today.
    expires = iso(addDays(Math.max(ctx.now, row.expires_at ? Date.parse(row.expires_at) : ctx.now), days));
  }
  if (!check.ok) throw refuse.invalid(check.fields);
  const status = row.status === "suspended" ? "suspended" : row.activated_at ? "active" : "issued";
  // Counting has not started for a license that runs from its holder's first sign-in and has not been used yet.
  const waiting = !row.activated_at && row.starts === "activation" && !row.expires_at;
  let patch: Partial<LicenseRow>;
  if (body.until === null) patch = { expires_at: null, duration_days: null, activate_by: null, status, reminded: "[]" };
  // A set end date holds whenever the first sign-in comes.
  else if (typeof body.until === "string") patch = { expires_at: expires, starts: "issue", activate_by: null, status, reminded: "[]" };
  // More days for a license not yet used: it will simply last longer once it starts.
  else if (waiting) patch = { duration_days: (row.duration_days ?? 0) + Number(body.days), activate_by: null, status };
  else patch = { expires_at: expires, activate_by: null, status, reminded: "[]" };
  // Written only if the license is still as it was read: one withdrawn in the meantime stays withdrawn.
  if (!(await ctx.db.update("licenses", { id: row.id, status: row.status }, patch))) throw refuse.conflict("the license changed in the meantime");
  await logEvent(ctx, { action: "license.extended", target: { type: "license", id: row.id, label: row.number }, detail: { until: "expires_at" in patch ? (patch.expires_at ?? null) : null, days: patch.duration_days ?? null } });
  if (notify && row.email && row.activated_at) await sendMail(ctx, "license.extended", row.email, await langOf(ctx, row), { name: row.holder_name, until: patch.expires_at ?? "", link: link(ctx.config, "signin") });
  return (await getLicense(ctx, row.id)).license;
}

const langOf = async (ctx: Ctx, row: LicenseRow) => asLang((row.person_id ? await ctx.db.get("people", { id: row.person_id }) : row.email ? await ctx.db.get("people", { email: row.email }) : null)?.lang);

async function end(ctx: Ctx, to: "suspended" | "revoked"): Promise<License> {
  const row = await requireLicense(ctx);
  const check = new Check();
  const reason = check.text(ctx.body, "reason", { max: 500, lines: true });
  const notify = check.bool(ctx.body, "notify", false);
  const tellReason = check.bool(ctx.body, "tellReason", false);
  if (!check.ok) throw refuse.invalid(check.fields);
  const from = to === "suspended" ? ["issued", "active"] : ["issued", "active", "suspended", "expired"];
  if (!(await ctx.db.update("licenses", { id: row.id, status: { in: from } }, to === "suspended" ? { status: to, suspended_at: ctx.iso, reason } : { status: to, revoked_at: ctx.iso, reason }))) throw refuse.conflict(`cannot be ${to} from ${row.status}`);
  // Whoever is signed in under it is out at once, not at their next visit.
  const ended = await endSessions(ctx, { license_id: row.id });
  await logEvent(ctx, { action: `license.${to}`, severity: "notice", target: { type: "license", id: row.id, label: row.number }, detail: { sessionsEnded: ended } });
  if (notify && row.email) await sendMail(ctx, to === "suspended" ? "license.suspended" : "license.revoked", row.email, await langOf(ctx, row), { name: row.holder_name, message: tellReason ? reason : "" });
  return (await getLicense(ctx, row.id)).license;
}

export const suspendLicense = (ctx: Ctx) => end(ctx, "suspended");
export const revokeLicense = (ctx: Ctx) => end(ctx, "revoked");

export async function resumeLicense(ctx: Ctx): Promise<License> {
  const row = await requireLicense(ctx);
  if (!(await ctx.db.update("licenses", { id: row.id, status: "suspended" }, { status: row.activated_at ? "active" : "issued", suspended_at: null, reason: "" }))) throw refuse.conflict("not suspended");
  await logEvent(ctx, { action: "license.resumed", target: { type: "license", id: row.id, label: row.number } });
  return (await getLicense(ctx, row.id)).license;
}

/** Signs one device out of a license, or all of them. */
export async function endLicenseDevices(ctx: Ctx): Promise<{ ended: number }> {
  const row = await requireLicense(ctx);
  const deviceId = isRecord(ctx.body) && typeof ctx.body.deviceId === "string" ? ctx.body.deviceId : "";
  const ended = deviceId ? Number(await endDevice(ctx, { license_id: row.id }, deviceId)) : await endSessions(ctx, { license_id: row.id });
  await logEvent(ctx, { action: "license.devices_ended", target: { type: "license", id: row.id, label: row.number }, detail: { ended } });
  return { ended };
}

async function remind(ctx: Ctx, row: LicenseRow, days: number): Promise<void> {
  if (row.email && row.expires_at) await sendMail(ctx, "license.expiring", row.email, await langOf(ctx, row), { name: row.holder_name, days, until: row.expires_at, link: link(ctx.config, "signin") });
}

export async function remindLicense(ctx: Ctx): Promise<{ sent: boolean }> {
  const row = await requireLicense(ctx);
  if (!row.email || !row.expires_at || effectiveStatus(row, ctx.iso) !== "active") throw refuse.conflict("nothing to remind about");
  await remind(ctx, row, Math.max(1, Math.ceil((Date.parse(row.expires_at) - ctx.now) / 86_400_000)));
  await logEvent(ctx, { action: "license.reminded", target: { type: "license", id: row.id, label: row.number } });
  return { sent: true };
}

/* ------------------------------------------------------------------ Sweep */

/** Marks what time has ended, tells the people concerned, and sends the reminders that are due. */
/**
 * Ends the licenses whose time is up and sends the reminders that are due:
 * at most `most` of them, because one run of the schedule may only do so
 * much. Says how many it dealt with, and whether others are still waiting.
 *
 * Nothing depends on this for safety: a license past its end opens nothing,
 * whether or not this has come by (`effectiveStatus`). This is what writes
 * it down, tells the person, and signs their devices out.
 */
export async function sweepLicenses(ctx: Ctx, most = Infinity): Promise<{ handled: number; more: boolean }> {
  const settings = await ctx.settings();
  const system = { type: "system" as const, id: "", label: "" };
  let handled = 0;
  for (const row of await ctx.db.find("licenses", { status: { in: ["issued", "active"] } })) {
    if (effectiveStatus(row, ctx.iso) === "expired") {
      if (handled >= most) return { handled, more: true };
      if (!(await ctx.db.update("licenses", { id: row.id, status: row.status }, { status: "expired" }))) continue;
      handled++;
      await endSessions(ctx, { license_id: row.id });
      await logEvent(ctx, { action: "license.expired", actor: system, target: { type: "license", id: row.id, label: row.number }, detail: { used: Boolean(row.activated_at) } });
      // Only someone who had access is told that it has ended.
      if (row.activated_at && row.email) await sendMail(ctx, "license.expired", row.email, await langOf(ctx, row), { name: row.holder_name });
      continue;
    }
    if (row.status !== "active" || !row.expires_at) continue;
    const left = (Date.parse(row.expires_at) - ctx.now) / 86_400_000;
    const sent = parse<number[]>(row.reminded, []);
    // The closest reminder that is due and has not gone out; earlier ones it has overtaken are counted as sent.
    const due = settings.licenses.remindDays.filter((d) => left <= d && !sent.includes(d)).sort((a, b) => a - b)[0];
    if (due === undefined) continue;
    if (handled >= most) return { handled, more: true };
    const marks = [...new Set([...sent, ...settings.licenses.remindDays.filter((d) => d >= due)])];
    if (!(await ctx.db.update("licenses", { id: row.id, reminded: row.reminded }, { reminded: JSON.stringify(marks) }))) continue;
    handled++;
    await remind(ctx, row, Math.max(1, Math.ceil(left)));
    await logEvent(ctx, { action: "license.reminded", actor: system, target: { type: "license", id: row.id, label: row.number }, detail: { daysLeft: Math.ceil(left) } });
  }
  return { handled, more: false };
}

