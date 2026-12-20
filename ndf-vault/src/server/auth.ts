/**
 * Signing in. Nobody has a password here: a person proves they hold an
 * address by typing a code sent to it, and the owner adds the code of an
 * authenticator app on top.
 *
 * What makes it hold:
 * - a code is only good with the number of the request that asked for it,
 *   which stays in the browser that asked: a code read in someone's mailbox
 *   opens nothing elsewhere;
 * - a code allows a few tries, counted in one step in the database, then is
 *   dead;
 * - the answer to "send me a code" is the same whether or not the address
 *   has access, so the form cannot be used to find out who does;
 * - a session is a random token kept in a cookie scripts cannot read, stored
 *   on the server only as a hash, checked against the license on every
 *   request, and ended the moment the license is.
 */
import type { Agreement, Challenge, Device, Lang, LicenseStatus, LicenseView, Me, MailKind, OwnerSecurity } from "../access/contract";
import { isRecord, parse } from "./check";
import { addDays, fingerprint, HttpError, iso, limit, logEvent, personLabel, placeAllowed, refuse, sendMail, tally, type Ctx } from "./core";
import { hmac, normalizeRecoveryCode, otpauthUri, randomDigits, randomId, randomRecoveryCode, randomToken, sameText, seal, totpSecret, totpVerify, unseal } from "./crypto";
import type { ChallengeRow, LicenseRow, OwnerAuthRow, PersonRow, SessionRow } from "./db";
import type { MailData } from "./mail";
import { SAMPLE_VERSION } from "./settings";

export const cookieName = (ctx: Pick<Ctx, "config">) => (ctx.config.cookieSecure ? "__Host-ndfv" : "ndfv");

/* --------------------------------------------------------------- Licenses */

/** What a license is worth right now, whatever its row still says: time passes between two sweeps. */
export function effectiveStatus(l: LicenseRow, nowIso: string): LicenseStatus {
  if (l.status === "issued" && l.activate_by && l.activate_by <= nowIso) return "expired";
  if ((l.status === "issued" || l.status === "active") && l.expires_at && l.expires_at <= nowIso) return "expired";
  return l.status as LicenseStatus;
}

/** The license a person signs in under: one in use before one never used, then the highest level, then the one that lasts longest. */
export async function bestLicense(ctx: Ctx, email: string, personId: string | null): Promise<LicenseRow | null> {
  const found = await ctx.db.find("licenses", { email });
  if (personId) for (const l of await ctx.db.find("licenses", { person_id: personId })) if (!found.some((f) => f.id === l.id)) found.push(l);
  const usable = found.filter((l) => ["issued", "active"].includes(effectiveStatus(l, ctx.iso)));
  usable.sort((a, b) => Number(b.status === "active") - Number(a.status === "active") || b.level - a.level || (b.expires_at ?? "9999").localeCompare(a.expires_at ?? "9999"));
  return usable[0] ?? null;
}

export function licenseView(l: LicenseRow, nowIso: string): LicenseView {
  return {
    number: l.number,
    typeName: parse(l.type_name, { en: "", fr: "" }),
    level: l.level as LicenseView["level"],
    protection: l.protection as LicenseView["protection"],
    allowDownload: l.allow_download === 1,
    status: effectiveStatus(l, nowIso),
    activatedAt: l.activated_at,
    expiresAt: l.expires_at,
    maxDevices: l.max_devices,
  };
}

/** A license starts counting at the holder's first sign-in when its type says so. */
export async function activateLicense(ctx: Ctx, license: LicenseRow, person: PersonRow): Promise<LicenseRow> {
  if (license.status !== "issued") return license;
  const expires = license.starts === "activation" && license.duration_days ? iso(addDays(ctx.now, license.duration_days)) : license.expires_at;
  const patch = { status: "active", activated_at: ctx.iso, person_id: person.id, expires_at: expires, holder_name: license.holder_name || person.name, holder_company: license.holder_company || person.company };
  if (await ctx.db.update("licenses", { id: license.id, status: "issued" }, patch)) {
    await logEvent(ctx, { action: "license.activated", actor: { type: "guest", id: person.id, label: personLabel(person) }, target: { type: "license", id: license.id, label: license.number }, detail: { expiresAt: expires } });
  }
  return { ...license, ...patch };
}

/* ----------------------------------------------------------------- People */

export async function findPerson(ctx: Ctx, email: string): Promise<PersonRow | null> {
  return ctx.db.get("people", { email });
}

/** The person behind an address, created if this is the first time it is seen. What they wrote about themselves fills in what was empty. */
export async function upsertPerson(ctx: Ctx, email: string, fields: { name?: string; company?: string; title?: string; lang?: Lang }, role: "owner" | "guest" = "guest"): Promise<PersonRow> {
  let person = await findPerson(ctx, email);
  if (!person) {
    const row: PersonRow = {
      id: randomId("p"), email, name: fields.name ?? "", company: fields.company ?? "", title: fields.title ?? "", role, lang: fields.lang ?? "en", created_at: ctx.iso, last_seen_at: null, seen_before_at: null, blocked: 0, note: "",
      terms_version: "", terms_at: null, nda_version: "", nda_at: null,
    };
    if (await ctx.db.insert("people", row)) return row;
    // Someone with the same address was created at the same moment.
    person = await findPerson(ctx, email);
    if (!person) throw new HttpError(503, "unavailable");
  }
  const patch: Partial<PersonRow> = {};
  if (fields.name && fields.name !== person.name) patch.name = fields.name;
  if (fields.company && fields.company !== person.company) patch.company = fields.company;
  if (fields.title && fields.title !== person.title) patch.title = fields.title;
  if (fields.lang && fields.lang !== person.lang) patch.lang = fields.lang;
  if (role === "owner" && person.role !== "owner") patch.role = "owner";
  if (Object.keys(patch).length) await ctx.db.update("people", { id: person.id }, patch);
  return { ...person, ...patch } as PersonRow;
}

/* ------------------------------------------------------------- Challenges */

/** Creates a code, and sends it unless this is a decoy for an address that has nothing. */
export async function startChallenge(ctx: Ctx, purpose: "signin" | "apply" | "redeem", email: string, lang: Lang, payload: Record<string, unknown>, mail: { kind: MailKind; data?: MailData } | null): Promise<Challenge> {
  const settings = await ctx.settings();
  const id = randomId("ch");
  const code = randomDigits(settings.security.codeDigits);
  const expiresAt = iso(ctx.now + settings.security.codeMinutes * 60_000);
  await ctx.db.insert("challenges", {
    id, purpose, email, code_hash: await hmac(ctx.config.secret, `code:${id}:${code}`), attempts: 0, created_at: ctx.iso, expires_at: expiresAt, used_at: null, payload: JSON.stringify(payload), ip_hash: ctx.ipHash, lang,
  });
  if (mail) await sendMail(ctx, mail.kind, email, lang, { ...mail.data, code, minutes: settings.security.codeMinutes });
  return { challengeId: id, expiresAt, digits: settings.security.codeDigits };
}

/** Checks a code. Resolves the request it answers, or refuses. A request can be answered once. */
export async function redeemChallenge(ctx: Ctx, challengeId: string, code: string): Promise<ChallengeRow> {
  await limit(ctx, "verify-ip", ctx.ipHash, 30, 900);
  const settings = await ctx.settings();
  const max = settings.security.codeAttempts;
  const row = challengeId ? await ctx.db.get("challenges", { id: challengeId }) : null;
  if (!row) throw new HttpError(400, "code_wrong");
  if (row.used_at || row.expires_at <= ctx.iso) throw new HttpError(400, "code_expired");
  // The try is counted before the code is looked at, and only if tries remain: two guesses sent together cannot both get in under the limit.
  if (!(await ctx.db.update("challenges", { id: row.id, used_at: null, attempts: { lt: max } }, { attempts: { add: 1 } }))) throw new HttpError(400, "code_expired");
  const typed = code.replace(/\D/g, "");
  if (!sameText(await hmac(ctx.config.secret, `code:${row.id}:${typed}`), row.code_hash)) {
    const left = Math.max(0, max - (row.attempts + 1));
    const decoy = parse<{ decoy?: boolean }>(row.payload, {}).decoy === true;
    if (!decoy) {
      await logEvent(ctx, { action: "auth.code_wrong", severity: "notice", actor: { type: "anonymous", id: "", label: row.email }, detail: { purpose: row.purpose, attemptsLeft: left } });
      const wrong = await tally(ctx, `wrong:${await fingerprint(ctx.config, "email", row.email)}`, 3600);
      if (wrong === settings.security.alertWrongCodes) await raiseAlert(ctx, "wrong_codes", row.email, { count: wrong });
    }
    throw new HttpError(400, "code_wrong", "wrong code", { attemptsLeft: left });
  }
  if (!(await ctx.db.update("challenges", { id: row.id, used_at: null }, { used_at: ctx.iso }))) throw new HttpError(400, "code_expired");
  return row;
}

/** Something the owner should know now: written to the log as an alert, and mailed when the owner asked for that. */
export async function raiseAlert(ctx: Ctx, kind: string, subject: string, detail: Record<string, string | number | boolean | null>, target?: { type: string; id: string; label: string }): Promise<void> {
  await logEvent(ctx, { action: `alert.${kind}`, severity: "alert", actor: { type: "system", id: "", label: "" }, target: target ?? { type: "address", id: "", label: subject }, detail });
  const settings = await ctx.settings();
  if (!settings.mail.notifyAlerts) return;
  // One message per kind and subject every six hours, however often it happens.
  const seen = await tally(ctx, `alert:${kind}:${await fingerprint(ctx.config, "alert", subject)}`, 21_600);
  if (seen > 1) return;
  const lang = settings.mail.ownerLang;
  const label = ALERTS[kind]?.[lang] ?? kind;
  await sendMail(ctx, "owner.alert", ctx.config.ownerEmail, lang, { subject: label, lines: [`${label} — ${subject}`, ...Object.entries(detail).map(([k, v]) => `${k}: ${v}`)], link: `${ctx.config.origin}/#access-log` });
}

const ALERTS: Record<string, { fr: string; en: string }> = {
  wrong_codes: { fr: "Codes erronés à répétition", en: "Repeated wrong codes" },
  many_opens: { fr: "Nombre inhabituel de documents ouverts", en: "Unusual number of documents opened" },
  new_country: { fr: "Connexion depuis un nouveau pays", en: "Sign-in from a new country" },
  capture_key: { fr: "Touche de capture d’écran pendant une consultation", en: "Screen-capture key during a consultation" },
  totp_wrong: { fr: "Codes d’authentification erronés pour le propriétaire", en: "Wrong authenticator codes for the owner" },
  ended_license: { fr: "Tentative d’accès avec une licence terminée", en: "Access attempted with an ended license" },
  session_moved: { fr: "Session utilisée depuis un autre navigateur que celui qui l’a ouverte", en: "Session used from a browser other than the one that opened it" },
  open_cap: { fr: "Limite quotidienne de documents atteinte", en: "Daily limit of documents reached" },
};

/** Wrong second-step codes the owner's account takes in a day before it stops listening until the next. */
const TOTP_WRONG_PER_DAY = 10;

/* --------------------------------------------------------------- Sessions */

function readCookie(ctx: Pick<Ctx, "req">, name: string): string | null {
  for (const part of (ctx.req.headers.get("cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

const knownName = (ctx: Pick<Ctx, "config">) => `${cookieName(ctx)}-known`;

/**
 * Whether this browser has signed in with this address before. It opens
 * nothing: it only decides which count a request for a code falls under, so
 * that strangers asking for codes in someone's name cannot use up that
 * person's own.
 */
export async function knownBrowser(ctx: Ctx, email: string): Promise<boolean> {
  const mark = readCookie(ctx, knownName(ctx));
  if (mark && sameText(mark, await fingerprint(ctx.config, "known", email))) return true;
  const token = readCookie(ctx, cookieName(ctx));
  if (!token) return false;
  const session = await ctx.db.get("sessions", { id: await sessionId(ctx, token) });
  const person = session ? await ctx.db.get("people", { id: session.person_id }) : null;
  return person?.email === email;
}

function readToken(ctx: Ctx): string | null {
  const fromCookie = readCookie(ctx, cookieName(ctx));
  if (fromCookie) return fromCookie;
  if (ctx.config.allowBearer) {
    const header = ctx.req.headers.get("authorization") ?? "";
    if (header.startsWith("Bearer ")) return header.slice(7).trim();
  }
  return null;
}

const sessionId = (ctx: Pick<Ctx, "config">, token: string) => hmac(ctx.config.secret, `session:${token}`);

/** True while a session can still be used. */
const alive = (s: SessionRow, ctx: Pick<Ctx, "iso" | "now">) => !s.revoked_at && s.expires_at > ctx.iso && ctx.now - Date.parse(s.last_seen_at) <= s.idle_minutes * 60_000;

function cookie(ctx: Ctx, token: string, maxAgeSeconds: number): string {
  return `${cookieName(ctx)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}${ctx.config.cookieSecure ? "; Secure" : ""}`;
}

/** Opens a session and resolves its token. The token goes to the browser and is never stored. */
export async function createSession(ctx: Ctx, person: PersonRow, role: "owner" | "guest", license: LicenseRow | null, stage: string): Promise<string> {
  const settings = await ctx.settings();
  if (license) {
    const open = (await ctx.db.find("sessions", { license_id: license.id, revoked_at: null }, { orderBy: [["created_at", "asc"]] })).filter((s) => alive(s, ctx));
    const over = open.length - license.max_devices + 1;
    if (over > 0) {
      if (settings.licenses.onDeviceLimit === "refuse") throw new HttpError(403, "device_limit");
      for (const old of open.slice(0, over)) await ctx.db.update("sessions", { id: old.id }, { revoked_at: ctx.iso });
    }
  }
  const token = randomToken();
  let expires = role === "owner" ? ctx.now + settings.security.ownerSessionHours * 3_600_000 : addDays(ctx.now, settings.security.guestSessionDays);
  if (license?.expires_at) expires = Math.min(expires, Date.parse(license.expires_at));
  await ctx.db.insert("sessions", {
    id: await sessionId(ctx, token), person_id: person.id, role, license_id: license?.id ?? null, stage, created_at: ctx.iso, last_seen_at: ctx.iso, expires_at: iso(expires),
    idle_minutes: role === "owner" ? settings.security.ownerIdleMinutes : (license?.idle_minutes ?? 60), revoked_at: null, ip_hash: ctx.ipHash, country: ctx.country, device: ctx.device,
  });
  if (license) {
    // Sign-ins confirmed at the same moment each saw room for one more. Counted again now that this one is written, the same ones lose whoever does the counting.
    const id = await sessionId(ctx, token);
    const open = (await ctx.db.find("sessions", { license_id: license.id, revoked_at: null }, { orderBy: [["created_at", "asc"], ["id", "asc"]] })).filter((s) => alive(s, ctx));
    const newestLose = settings.licenses.onDeviceLimit === "refuse";
    const losers = newestLose ? open.slice(license.max_devices) : open.slice(0, Math.max(0, open.length - license.max_devices));
    for (const s of losers) await ctx.db.update("sessions", { id: s.id }, { revoked_at: ctx.iso });
    if (losers.some((s) => s.id === id)) throw new HttpError(403, "device_limit");
  }
  ctx.cookie = cookie(ctx, token, (expires - ctx.now) / 1000);
  ctx.known = `${knownName(ctx)}=${await fingerprint(ctx.config, "known", person.email)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${400 * 86_400}${ctx.config.cookieSecure ? "; Secure" : ""}`;
  ctx.token = token;
  return token;
}

/** Finds out who is asking. Leaves the context empty when nobody is signed in, or when what they were signed in with no longer holds. */
export async function authenticate(ctx: Ctx): Promise<void> {
  const token = readToken(ctx);
  if (!token || token.length > 200) return;
  const session = await ctx.db.get("sessions", { id: await sessionId(ctx, token) });
  if (!session || !alive(session, ctx)) return;
  const person = await ctx.db.get("people", { id: session.person_id });
  if (!person || person.blocked) return;
  const { security } = await ctx.settings();
  // A session is used from the kind of browser it was opened in. From another, it has most likely been copied: it ends there, and the owner is told.
  if (security.bindSession && session.device && ctx.device && session.device !== ctx.device) {
    await ctx.db.update("sessions", { id: session.id, revoked_at: null }, { revoked_at: ctx.iso });
    await raiseAlert(ctx, "session_moved", personLabel(person), { opened: session.device, used: ctx.device, country: ctx.country }, { type: "person", id: person.id, label: personLabel(person) });
    return;
  }
  let license: LicenseRow | null = null;
  if (session.role === "owner") {
    // Whoever owns the room is whoever the configuration names. A change there ends the old owner's sessions.
    if (person.email !== ctx.config.ownerEmail) return;
  } else {
    // While the room is closed, or from a place guests are not taken from, a guest's session opens nothing. It is not ended: it works again when the room does.
    if (security.lockdown || !placeAllowed(ctx, security)) return;
    license = session.license_id ? await ctx.db.get("licenses", { id: session.license_id }) : null;
    if (!license || effectiveStatus(license, ctx.iso) !== "active") {
      if (license) await noteEndedLicense(ctx, person, license);
      return;
    }
  }
  ctx.session = session;
  ctx.person = person;
  ctx.license = license;
  // Remembering "last seen" on every request would write for nothing: once a minute is enough.
  if (ctx.now - Date.parse(session.last_seen_at) > 60_000) {
    await ctx.db.update("sessions", { id: session.id }, { last_seen_at: ctx.iso });
    await ctx.db.update("people", { id: person.id }, { last_seen_at: ctx.iso });
    if (license) await ctx.db.update("licenses", { id: license.id }, { last_seen_at: ctx.iso });
  }
}

async function noteEndedLicense(ctx: Ctx, person: PersonRow, license: LicenseRow): Promise<void> {
  // Once per license per day: a browser left open would otherwise fill the log.
  if ((await tally(ctx, `ended:${license.id}`, 86_400)) !== 1) return;
  await logEvent(ctx, { action: "auth.license_ended", severity: "notice", actor: { type: "guest", id: person.id, label: personLabel(person) }, target: { type: "license", id: license.id, label: license.number }, detail: { status: effectiveStatus(license, ctx.iso) } });
}

export async function endSession(ctx: Ctx): Promise<void> {
  if (ctx.session) {
    await ctx.db.update("sessions", { id: ctx.session.id }, { revoked_at: ctx.iso });
    await logEvent(ctx, { action: "auth.signout" });
  }
  ctx.cookie = cookie(ctx, "", 0);
  ctx.token = "";
}

/** Ends every session of a license, or of a person: used when access is suspended, withdrawn or blocked. */
export async function endSessions(ctx: Ctx, where: { license_id: string } | { person_id: string }, except?: string): Promise<number> {
  const open = await ctx.db.find("sessions", { ...where, revoked_at: null });
  let ended = 0;
  for (const s of open) if (s.id !== except) ended += await ctx.db.update("sessions", { id: s.id }, { revoked_at: ctx.iso });
  return ended;
}

export async function devices(ctx: Ctx, where: { license_id: string } | { person_id: string }): Promise<Device[]> {
  const open = (await ctx.db.find("sessions", { ...where, revoked_at: null }, { orderBy: [["last_seen_at", "desc"]] })).filter((s) => alive(s, ctx));
  // A session is named to its owner by a short stand-in, never by the hash that would identify it to the server.
  return Promise.all(open.map(async (s) => ({ id: (await hmac(ctx.config.secret, `device:${s.id}`)).slice(0, 16), current: s.id === ctx.session?.id, createdAt: s.created_at, lastSeenAt: s.last_seen_at, country: s.country, label: s.device })));
}

export async function endDevice(ctx: Ctx, where: { license_id: string } | { person_id: string }, deviceId: string): Promise<boolean> {
  for (const s of await ctx.db.find("sessions", { ...where, revoked_at: null })) {
    if ((await hmac(ctx.config.secret, `device:${s.id}`)).slice(0, 16) === deviceId) return (await ctx.db.update("sessions", { id: s.id }, { revoked_at: ctx.iso })) > 0;
  }
  return false;
}

/* --------------------------------------------------------------------- Me */

/** What a guest still has to accept before seeing anything. */
export async function pendingAgreements(ctx: Ctx, person: PersonRow, license: LicenseRow): Promise<Agreement[]> {
  const { agreements } = await ctx.settings();
  const out: Agreement[] = [];
  if (license.require_terms && person.terms_version !== agreements.terms.version) out.push({ kind: "terms", ...agreements.terms });
  if (license.require_nda && person.nda_version !== agreements.nda.version) out.push({ kind: "nda", ...agreements.nda });
  return out;
}

export async function me(ctx: Ctx): Promise<Me> {
  const { session, person, license } = ctx;
  if (!session || !person) throw refuse.unauthorized();
  const agreements = license ? await pendingAgreements(ctx, person, license) : [];
  return {
    role: session.role as Me["role"],
    stage: session.role === "owner" ? (session.stage as Me["stage"]) : agreements.length ? "agreements" : "ready",
    person: { id: person.id, email: person.email, name: person.name, company: person.company, lang: person.lang === "fr" ? "fr" : "en" },
    license: license ? licenseView(license, ctx.iso) : null,
    agreements,
    sessionExpiresAt: session.expires_at,
  };
}

/** Records that a guest accepted the agreements shown to them, in the versions they were shown. */
export async function acceptAgreements(ctx: Ctx, versions: { terms?: string; nda?: string }): Promise<void> {
  const { person, license } = ctx;
  if (!person || !license) throw refuse.unauthorized();
  const { agreements } = await ctx.settings();
  for (const pending of await pendingAgreements(ctx, person, license)) {
    // Accepting a text other than the one in force accepts nothing.
    if (versions[pending.kind] !== agreements[pending.kind].version) throw refuse.conflict("the agreement changed");
    await ctx.db.update("people", { id: person.id }, pending.kind === "terms" ? { terms_version: pending.version, terms_at: ctx.iso } : { nda_version: pending.version, nda_at: ctx.iso });
    await logEvent(ctx, { action: "agreement.accepted", target: { type: "agreement", id: pending.kind, label: pending.kind }, detail: { version: pending.version, sample: pending.version === SAMPLE_VERSION } });
  }
}

/* ------------------------------------------------------------------ Owner */

/** Where the owner stands after the emailed code: straight in, or one more step. */
export async function ownerStage(ctx: Ctx, personId: string): Promise<"ready" | "totp" | "totp-enroll"> {
  const auth = await ctx.db.get("owner_auth", { person_id: personId });
  if (auth?.enabled_at) return "totp";
  return ctx.config.requireOwnerTotp ? "totp-enroll" : "ready";
}

/** Starts adding an authenticator app: a new secret, not in force until a code from the app proves it was read correctly. */
/**
 * Proves the second step with a code from the app in force, or with a
 * recovery code, which is used up. For what changes the second step itself:
 * an open session is not enough for that.
 */
async function proveSecondStep(ctx: Ctx, row: OwnerAuthRow, code: string): Promise<void> {
  const secret = await unseal(ctx.config.secret, "totp", row.secret);
  const counter = secret && code ? await totpVerify(secret, code, ctx.now, row.last_counter) : null;
  if (counter !== null) {
    if (!(await ctx.db.update("owner_auth", { person_id: row.person_id, last_counter: { lt: counter } }, { last_counter: counter }))) throw new HttpError(400, "code_wrong");
    return;
  }
  const stored = parse<{ codes: string[]; next?: string }>(row.recovery, { codes: [] });
  const hash = await hmac(ctx.config.secret, `recovery:${normalizeRecoveryCode(code)}`);
  const at = code ? stored.codes.findIndex((c) => sameText(c, hash)) : -1;
  if (at < 0) throw new HttpError(400, "code_wrong");
  stored.codes.splice(at, 1);
  if (!(await ctx.db.update("owner_auth", { person_id: row.person_id, recovery: row.recovery }, { recovery: JSON.stringify(stored) }))) throw new HttpError(400, "code_wrong");
  await logEvent(ctx, { action: "auth.recovery_code_used", severity: "warning", detail: { left: stored.codes.length } });
}

export async function totpSetup(ctx: Ctx): Promise<{ secret: string; uri: string }> {
  const person = ctx.person!;
  const current = await ctx.db.get("owner_auth", { person_id: person.id });
  if (current?.enabled_at && ctx.session?.stage !== "ready") throw refuse.forbidden();
  if (current?.enabled_at) {
    // Replacing an app in force takes a code from that app: an open session alone must not be able to take the second step over.
    await limit(ctx, "totp", person.id, 8, 900);
    await proveSecondStep(ctx, current, isRecord(ctx.body) && typeof ctx.body.current === "string" ? ctx.body.current : "");
  }
  const secret = totpSecret();
  const sealed = await seal(ctx.config.secret, "totp", secret);
  // An app already in force keeps working until the new one is confirmed: the new secret waits beside it.
  if (current) await ctx.db.update("owner_auth", { person_id: person.id }, current.enabled_at ? { recovery: JSON.stringify({ codes: parse<{ codes: string[] }>(current.recovery, { codes: [] }).codes, next: sealed }) } : { secret: sealed });
  else await ctx.db.insert("owner_auth", { person_id: person.id, secret: sealed, enabled_at: null, last_counter: 0, recovery: JSON.stringify({ codes: [] }) });
  return { secret, uri: otpauthUri(secret, person.email, "NDF Vault") };
}

/** Confirms the authenticator app with a first code, and hands out the recovery codes, shown once. */
export async function totpEnable(ctx: Ctx, code: string): Promise<string[]> {
  const person = ctx.person!;
  await limit(ctx, "totp", person.id, 8, 900);
  const row = await ctx.db.get("owner_auth", { person_id: person.id });
  if (!row) throw refuse.conflict("no setup in progress");
  // Replacing an app already in force is for someone who has passed it, not for someone who only holds the mailbox.
  if (row.enabled_at && ctx.session?.stage !== "ready") throw refuse.forbidden();
  const stored = parse<{ codes: string[]; next?: string }>(row.recovery, { codes: [] });
  const sealed = row.enabled_at ? stored.next : row.secret;
  const secret = sealed ? await unseal(ctx.config.secret, "totp", sealed) : null;
  if (!secret) throw refuse.conflict("no setup in progress");
  const counter = await totpVerify(secret, code, ctx.now, 0);
  if (counter === null) throw new HttpError(400, "code_wrong");
  const codes = Array.from({ length: 8 }, randomRecoveryCode);
  const hashes = await Promise.all(codes.map((c) => hmac(ctx.config.secret, `recovery:${normalizeRecoveryCode(c)}`)));
  await ctx.db.update("owner_auth", { person_id: person.id }, { secret: sealed!, enabled_at: ctx.iso, last_counter: counter, recovery: JSON.stringify({ codes: hashes }) });
  await ctx.db.update("sessions", { id: ctx.session!.id }, { stage: "ready" });
  ctx.session = { ...ctx.session!, stage: "ready" };
  // A new app means every other device signs in again, with it.
  if (row.enabled_at) await endSessions(ctx, { person_id: person.id }, ctx.session.id);
  await logEvent(ctx, { action: "auth.totp_enabled", severity: "notice", detail: { replaced: Boolean(row.enabled_at) } });
  return codes;
}

/** The owner's second step: a code from the app, or one of the recovery codes, each good once. */
export async function totpCheck(ctx: Ctx, code: string): Promise<void> {
  const person = ctx.person!;
  const row = await ctx.db.get("owner_auth", { person_id: person.id });
  if (!row?.enabled_at) throw refuse.conflict("not set up");
  // Wrong codes are counted for the owner by the day, whatever session they come from: someone who reads the owner's mail cannot buy five more guesses with each new emailed code.
  const day = Math.floor(ctx.now / 86_400_000);
  const wrongKey = `totp-wrong:${person.id}`;
  if (((await ctx.db.get("counters", { key: wrongKey, window: day }))?.count ?? 0) >= TOTP_WRONG_PER_DAY) {
    await ctx.db.update("sessions", { id: ctx.session!.id }, { revoked_at: ctx.iso });
    throw new HttpError(429, "rate_limited", "too many wrong codes today", { retryAfter: (day + 1) * 86_400 - Math.floor(ctx.now / 1000) });
  }
  const wrong = async () => {
    // The owner is told at the third wrong code of a day, once: a person mistypes once or twice, not more.
    if ((await ctx.db.bump(wrongKey, day, (day + 2) * 86_400)) === 3) await raiseAlert(ctx, "totp_wrong", person.email, { tries: 3 });
  };
  // A few tries, then the half-open session is closed: the emailed code has to be earned again.
  const tries = await ctx.db.bump(`totp:${ctx.session!.id}`, 0, Math.floor(ctx.now / 1000) + 7 * 86_400);
  if (tries > 5) {
    // (The owner was already told, at the third wrong code of the day.)
    await ctx.db.update("sessions", { id: ctx.session!.id }, { revoked_at: ctx.iso });
    throw refuse.unauthorized();
  }
  const secret = await unseal(ctx.config.secret, "totp", row.secret);
  if (!secret) throw new HttpError(500, "server", "the authenticator secret cannot be read");
  const counter = await totpVerify(secret, code, ctx.now, row.last_counter);
  if (counter !== null) {
    // The step is recorded only if it is still newer than the last one used: the same code cannot pass twice.
    if (!(await ctx.db.update("owner_auth", { person_id: person.id, last_counter: { lt: counter } }, { last_counter: counter }))) throw new HttpError(400, "code_wrong");
  } else {
    const stored = parse<{ codes: string[]; next?: string }>(row.recovery, { codes: [] });
    const hash = await hmac(ctx.config.secret, `recovery:${normalizeRecoveryCode(code)}`);
    const at = stored.codes.findIndex((c) => sameText(c, hash));
    if (at < 0) {
      await wrong();
      await logEvent(ctx, { action: "auth.totp_wrong", severity: "warning" });
      throw new HttpError(400, "code_wrong", "wrong code", { attemptsLeft: Math.max(0, 5 - tries) });
    }
    stored.codes.splice(at, 1);
    // Written back only if nobody used a recovery code in between.
    if (!(await ctx.db.update("owner_auth", { person_id: person.id, recovery: row.recovery }, { recovery: JSON.stringify(stored) }))) throw new HttpError(400, "code_wrong");
    await logEvent(ctx, { action: "auth.recovery_code_used", severity: "warning", detail: { left: stored.codes.length } });
  }
  await ctx.db.update("sessions", { id: ctx.session!.id }, { stage: "ready" });
  ctx.session = { ...ctx.session!, stage: "ready" };
  await logEvent(ctx, { action: "auth.signin", detail: { role: "owner", second: counter !== null ? "app" : "recovery" } });
}

/** Removes the authenticator app. Takes a current code: a stolen session alone cannot take the second step away. */
export async function totpDisable(ctx: Ctx, code: string): Promise<void> {
  const person = ctx.person!;
  await limit(ctx, "totp", person.id, 8, 900);
  const row = await ctx.db.get("owner_auth", { person_id: person.id });
  if (!row?.enabled_at) throw refuse.conflict("not set up");
  // A recovery code works here too: it is what is left to an owner whose phone is gone.
  await proveSecondStep(ctx, row, code);
  await ctx.db.remove("owner_auth", { person_id: person.id });
  await endSessions(ctx, { person_id: person.id }, ctx.session!.id);
  await logEvent(ctx, { action: "auth.totp_disabled", severity: "warning" });
}

export async function ownerSecurity(ctx: Ctx): Promise<OwnerSecurity> {
  const row = await ctx.db.get("owner_auth", { person_id: ctx.person!.id });
  return { twoFactor: Boolean(row?.enabled_at), enabledAt: row?.enabled_at ?? null, recoveryCodesLeft: row?.enabled_at ? parse<{ codes: string[] }>(row.recovery, { codes: [] }).codes.length : 0, devices: await devices(ctx, { person_id: ctx.person!.id }) };
}
