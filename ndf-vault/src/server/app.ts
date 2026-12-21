/**
 * The access server: one function that takes a request and gives an answer.
 * It needs nothing from the place it runs in beyond the standard web
 * platform, which is what lets the same code serve on Cloudflare, in the
 * tests, and inside the page as a demonstration.
 *
 * Every request goes through the same gates, in this order: is the address
 * one the server knows; does a request that changes something carry the
 * header a page on another site cannot set; is the body JSON of a sane size;
 * is the caller who the route requires. Only then does the route's own code
 * run.
 */
import type { Challenge, ErrorBody, Lang, Me, PublicInfo, VerifyResult } from "../access/contract";
import type { PersonRow } from "./db";
import { CSRF_HEADER, LIMITS } from "../access/contract";
import { asLang, Check, isRecord, normalizeEmail, parse, personName } from "./check";
import { deviceLabel, fingerprint, HttpError, iso, limit, loadSettings, logEvent, mailboxOf, originOf, personLabel, placeAllowed, readNote, refuse, sealHead, sendMail, tally, unprovenMail, writeNote, link, type Ctx, type Deps } from "./core";
import * as admin from "./admin";
import { assessNow } from "./analysis";
import * as applications from "./applications";
import * as auth from "./auth";
import { isDisposable } from "./disposable";
import * as licenses from "./licenses";
import { listLog, trimLog, verifyLog } from "./log";
import * as room from "./room";

type Guard =
  /** Anyone. */
  | "public"
  /** Anyone signed in, whatever step they are at. */
  | "session"
  /** A guest, even one who has agreements left to accept. */
  | "guest-entering"
  /** A guest who has accepted everything their license requires. */
  | "guest"
  /** The owner, having passed the authenticator step. */
  | "owner"
  /** The owner, at the authenticator step. */
  | "owner-second-step"
  /** The owner, setting up an authenticator app: before being let in for the first time, or from inside. */
  | "owner-setup";

interface Route {
  method: string;
  pattern: string[];
  guard: Guard;
  /** The body is not JSON: a document's bytes. */
  raw?: boolean;
  run: (ctx: Ctx) => Promise<unknown>;
}

const routes: Route[] = [];
const route = (method: string, path: string, guard: Guard, run: Route["run"], raw = false) => routes.push({ method, pattern: path.split("/").filter(Boolean), guard, run, raw });

const body = (ctx: Ctx) => (isRecord(ctx.body) ? ctx.body : {});
const text = (ctx: Ctx, field: string) => (typeof body(ctx)[field] === "string" ? (body(ctx)[field] as string) : "");

/* ----------------------------------------------------------------- Public */

route("GET", "/api/public", "public", async (ctx): Promise<PublicInfo> => {
  const s = await ctx.settings();
  return {
    service: "ndf-vault", demo: ctx.config.demo, title: s.entrance.title, intro: s.entrance.intro, applyOpen: s.entrance.applyOpen, closedNote: s.entrance.closedNote, keysEnabled: s.entrance.keysEnabled, locked: s.security.lockdown,
    form: { fields: s.form.fields, categories: s.form.categories.map((c) => ({ ...c, points: 0 })), questions: s.form.questions, invitation: s.priority.invitations.some((i) => i.active) },
  };
});

route("GET", "/api/me", "public", async (ctx): Promise<{ me: Me | null }> => {
  await auth.authenticate(ctx);
  return { me: ctx.session ? await auth.me(ctx) : null };
});

route("POST", "/api/apply", "public", applications.submitApplication);
route("POST", "/api/apply/status", "public", applications.applicationStatus);
route("POST", "/api/apply/reply", "public", applications.replyToOwner);
route("POST", "/api/apply/withdraw", "public", applications.withdrawApplication);

/* ---------------------------------------------------------------- Sign-in */

/** Asks for a sign-in code. The answer is the same whether or not the address opens anything. */
route("POST", "/api/auth/start", "public", async (ctx): Promise<Challenge> => {
  await limit(ctx, "signin-ip", ctx.ipHash, 12, 900);
  const check = new Check();
  const email = check.email(ctx.body, "email");
  if (!check.ok) throw refuse.invalid(check.fields);
  const lang = asLang(body(ctx).lang);
  const address = await fingerprint(ctx.config, "email", mailboxOf(email));
  // An address can only be sent so many codes: someone asking for them in order to guess is slowed to a crawl, by the hour and by the day.
  // A browser that has signed in with the address before has a count of its own: strangers asking in someone's name cannot use up that person's.
  const returning = (await auth.knownBrowser(ctx, email)) ? "known" : "email";
  await limit(ctx, `signin-${returning}`, address, 6, 3600);
  await limit(ctx, `signin-${returning}-day`, address, 20, 86_400);

  if (email === ctx.config.ownerEmail) return auth.startChallenge(ctx, "signin", email, lang, { role: "owner" }, { kind: "code.signin" });
  const settings = await ctx.settings();
  // The room is closed, or guests are not taken from where this request comes from: the form answers as it always does, and no code goes out.
  if (settings.security.lockdown || !placeAllowed(ctx, settings.security)) return auth.startChallenge(ctx, "signin", email, lang, { decoy: true }, null);
  const person = await auth.findPerson(ctx, email);
  const license = person?.blocked ? null : await auth.bestLicense(ctx, email, person?.id ?? null);
  if (license) return auth.startChallenge(ctx, "signin", email, person ? asLang(person.lang) : lang, { role: "guest" }, { kind: "code.signin", data: { name: person?.name || license.holder_name } });

  // Nothing opens for this address. The form answers as it always does; the address itself is told, once a day at most.
  if (settings.security.tellUnknown && !person?.blocked && (await tally(ctx, `none:${address}`, 86_400)) === 1 && (await unprovenMail(ctx))) {
    await sendMail(ctx, "signin.none", email, lang, { link: link(ctx.config, "apply") });
  }
  return auth.startChallenge(ctx, "signin", email, lang, { decoy: true }, null);
});

/** Starts using a license key: the key is checked, then the address is proven with a code, as for any sign-in. */
route("POST", "/api/auth/redeem", "public", async (ctx): Promise<Challenge> => {
  const settings = await ctx.settings();
  if (!settings.entrance.keysEnabled || settings.security.lockdown || !placeAllowed(ctx, settings.security)) throw new HttpError(403, "closed");
  await limit(ctx, "redeem-ip", ctx.ipHash, 10, 3600);
  const check = new Check();
  const email = check.email(ctx.body, "email");
  const name = personName(check.text(ctx.body, "name", { max: LIMITS.name, min: 2, required: true }));
  const company = check.text(ctx.body, "company", { max: LIMITS.company });
  const key = check.text(ctx.body, "key", { max: 60, required: true });
  if (email && isDisposable(email)) check.fail("email", "disposable");
  if (!check.ok) throw refuse.invalid(check.fields);
  const license = await licenses.licenseForKey(ctx, key);
  const person = await auth.findPerson(ctx, email);
  if (!license || person?.blocked || email === ctx.config.ownerEmail) throw new HttpError(400, "key_invalid");
  // A key is not used up by asking: without this, one key would let its holder write to any address, as often as they liked.
  await limit(ctx, "redeem-email", await fingerprint(ctx.config, "email", mailboxOf(email)), 4, 86_400);
  if (!person && !(await unprovenMail(ctx))) throw new HttpError(429, "rate_limited", "too many requests today", { retryAfter: 3600 });
  // The address is not proven yet: the message carries nothing its sender typed.
  return auth.startChallenge(ctx, "redeem", email, asLang(body(ctx).lang), { licenseId: license.id, name, company }, { kind: "code.redeem" });
});

/**
 * Tells a person that their access was just used from a browser that had not
 * signed in with it before. Someone who reads another's mail can get a code:
 * this is how the person finds out. Not for a first sign-in, which is new by
 * definition, nor where there are no cookies to know a browser by.
 */
async function newBrowserNotice(ctx: Ctx, person: PersonRow, lang: Lang): Promise<void> {
  if (ctx.config.allowBearer || !person.last_seen_at) return;
  if (!(await ctx.settings()).security.notifyNewDevice || (await auth.knownBrowser(ctx, person.email))) return;
  const where = [ctx.device, ctx.country].filter(Boolean).join(" · ");
  await sendMail(ctx, "signin.new_device", person.email, lang, { name: person.name, lines: where ? [where] : [] });
  await logEvent(ctx, { action: "auth.new_browser", severity: "notice", actor: { type: person.email === ctx.config.ownerEmail ? "owner" : "guest", id: person.id, label: personLabel(person) }, detail: { device: ctx.device, country: ctx.country } });
}

/** Gives the code. What happens next depends on what the code was for. */
route("POST", "/api/auth/verify", "public", async (ctx): Promise<VerifyResult> => {
  const challenge = await auth.redeemChallenge(ctx, text(ctx, "challengeId"), text(ctx, "code"));
  const payload = parse<{ role?: string; licenseId?: string; name?: string; company?: string; decoy?: boolean }>(challenge.payload, {});
  const lang = asLang(challenge.lang);
  if (challenge.purpose === "apply") return { kind: "application", ...(await applications.confirmApplication(ctx, challenge)) };

  if (challenge.purpose === "signin" && payload.role === "owner" && challenge.email === ctx.config.ownerEmail) {
    const person = await auth.upsertPerson(ctx, challenge.email, { lang }, "owner");
    const stage = await auth.ownerStage(ctx, person.id);
    await newBrowserNotice(ctx, person, lang);
    await auth.createSession(ctx, person, "owner", null, stage);
    ctx.person = person;
    ctx.session = await sessionJustCreated(ctx, person.id);
    // Being let in is only recorded once the owner is fully in; a second step still to pass is not a sign-in yet.
    if (stage === "ready") await logEvent(ctx, { action: "auth.signin", detail: { role: "owner", second: "none" } });
    await ctx.db.update("people", { id: person.id }, { last_seen_at: ctx.iso });
    return { kind: "session", me: await auth.me(ctx) };
  }

  let person = await auth.findPerson(ctx, challenge.email);
  let license = null;
  if (challenge.purpose === "redeem" && payload.licenseId) {
    person = await auth.upsertPerson(ctx, challenge.email, { name: payload.name, company: payload.company, lang });
    // The key is bound to this address in one step that only succeeds while nobody else holds it.
    const bound = await ctx.db.update("licenses", { id: payload.licenseId, status: "issued", email: null }, { email: person.email, person_id: person.id, holder_name: person.name, holder_company: person.company });
    license = bound ? await ctx.db.get("licenses", { id: payload.licenseId }) : null;
    if (!license) throw new HttpError(400, "key_invalid");
    await logEvent(ctx, { action: "license.redeemed", actor: { type: "guest", id: person.id, label: personLabel(person) }, target: { type: "license", id: license.id, label: license.number } });
  } else if (challenge.purpose === "signin" && payload.role === "guest") {
    person = person ?? (await auth.upsertPerson(ctx, challenge.email, { lang }));
    license = await auth.bestLicense(ctx, person.email, person.id);
  }
  if (!person || person.blocked || !license) throw new HttpError(403, "license_invalid");
  license = await auth.activateLicense(ctx, license, person);
  if (auth.effectiveStatus(license, ctx.iso) !== "active") throw new HttpError(403, "license_invalid");
  await newBrowserNotice(ctx, person, asLang(person.lang));
  await auth.createSession(ctx, person, "guest", license, "ready");
  // What "new since your last visit" is measured from moves forward at each sign-in.
  await ctx.db.update("people", { id: person.id }, { seen_before_at: person.last_seen_at, last_seen_at: ctx.iso });
  await ctx.db.update("licenses", { id: license.id }, { last_seen_at: ctx.iso });
  ctx.person = { ...person, seen_before_at: person.last_seen_at, last_seen_at: ctx.iso };
  ctx.license = license;
  ctx.session = await sessionJustCreated(ctx, person.id);
  await logEvent(ctx, { action: "auth.signin", detail: { role: "guest", license: license.number } });
  // A country never seen for this person, when they have been seen before, is worth telling the owner about.
  if (ctx.country && person.last_seen_at) {
    const before = await ctx.db.find("sessions", { person_id: person.id }, { orderBy: [["created_at", "desc"]], limit: 30 });
    if (before.length > 1 && before.every((s) => s.id === ctx.session!.id || (s.country && s.country !== ctx.country))) await auth.raiseAlert(ctx, "new_country", personLabel(person), { country: ctx.country });
  }
  return { kind: "session", me: await auth.me(ctx) };
});

async function sessionJustCreated(ctx: Ctx, personId: string) {
  const session = await ctx.db.get("sessions", { person_id: personId, created_at: ctx.iso, revoked_at: null }, { orderBy: [["created_at", "desc"]] });
  if (!session) throw new HttpError(503, "unavailable");
  return session;
}

route("POST", "/api/auth/signout", "session", async (ctx) => {
  await auth.endSession(ctx);
  return { ok: true };
});

route("POST", "/api/auth/totp", "owner-second-step", async (ctx): Promise<{ me: Me }> => {
  await auth.totpCheck(ctx, text(ctx, "code"));
  return { me: await auth.me(ctx) };
});
route("POST", "/api/auth/totp/setup", "owner-setup", auth.totpSetup);
route("POST", "/api/auth/totp/enable", "owner-setup", async (ctx): Promise<{ recoveryCodes: string[]; me: Me }> => {
  const recoveryCodes = await auth.totpEnable(ctx, text(ctx, "code"));
  return { recoveryCodes, me: await auth.me(ctx) };
});

/* ------------------------------------------------------------------ Guest */

route("POST", "/api/portal/agreements", "guest-entering", async (ctx): Promise<{ me: Me }> => {
  const versions = isRecord(body(ctx).versions) ? (body(ctx).versions as Record<string, unknown>) : {};
  await auth.acceptAgreements(ctx, { terms: typeof versions.terms === "string" ? versions.terms : undefined, nda: typeof versions.nda === "string" ? versions.nda : undefined });
  ctx.person = (await ctx.db.get("people", { id: ctx.person!.id }))!;
  return { me: await auth.me(ctx) };
});
route("GET", "/api/portal/room", "guest", room.room);
route("GET", "/api/portal/documents/:id/content", "guest", room.openDocument);
route("POST", "/api/portal/documents/:id/signal", "guest", room.reportSignal);
route("POST", "/api/portal/documents/:id/time", "guest", room.reportReading);
route("POST", "/api/portal/questions", "guest", room.askQuestion);
route("GET", "/api/portal/devices", "guest", (ctx) => auth.devices(ctx, { license_id: ctx.license!.id }));
route("POST", "/api/portal/devices/end", "guest", async (ctx) => ({ ended: await auth.endDevice(ctx, { license_id: ctx.license!.id }, text(ctx, "deviceId")) }));
route("POST", "/api/portal/profile", "guest-entering", async (ctx): Promise<{ me: Me }> => {
  const check = new Check();
  const patch = { name: personName(check.text(ctx.body, "name", { max: LIMITS.name, min: 2, required: true })), company: check.text(ctx.body, "company", { max: LIMITS.company }), lang: asLang(body(ctx).lang) };
  if (!check.ok || patch.name.length < 2) throw refuse.invalid({ ...check.fields, ...(patch.name.length < 2 && { name: "required" }) });
  const before = ctx.person!;
  await ctx.db.update("people", { id: before.id }, patch);
  // Who someone says they are is on record when it changes, under the name they had.
  if (before.name !== patch.name || before.company !== patch.company) await logEvent(ctx, { action: "person.renamed", target: { type: "person", id: before.id, label: before.email }, detail: { from: before.name, to: patch.name, company: patch.company } });
  ctx.person = { ...ctx.person!, ...patch };
  return { me: await auth.me(ctx) };
});

/* ------------------------------------------------------------------ Owner */

route("GET", "/api/admin/overview", "owner", async (ctx) => {
  // A demonstration has no schedule: the owner looking at the room is when the room tidies itself.
  if (ctx.config.demo && ctx.now - Date.parse(await readNote(ctx.db, "swept_at", "1970-01-01T00:00:00.000Z")) > 3_600_000) await sweep(ctx);
  return admin.overview(ctx);
});
route("POST", "/api/admin/digest", "owner", admin.digest);

route("GET", "/api/admin/applications", "owner", applications.listApplications);
route("GET", "/api/admin/applications/:id", "owner", (ctx) => applications.getApplication(ctx));
route("POST", "/api/admin/applications/:id/approve", "owner", applications.approveApplication);
route("POST", "/api/admin/applications/:id/decline", "owner", applications.declineApplication);
route("POST", "/api/admin/applications/:id/ask", "owner", applications.askApplicant);
route("POST", "/api/admin/applications/:id/priority", "owner", applications.setPriority);
route("POST", "/api/admin/applications/:id/note", "owner", applications.noteApplication);
route("POST", "/api/admin/applications/:id/assess", "owner", async (ctx) => {
  await assessNow(ctx);
  return applications.getApplication(ctx);
});
route("DELETE", "/api/admin/applications/:id", "owner", async (ctx) => {
  await applications.removeApplication(ctx);
  return { ok: true };
});

route("GET", "/api/admin/license-types", "owner", licenses.listTypes);
route("POST", "/api/admin/license-types", "owner", licenses.saveType);
route("PUT", "/api/admin/license-types/:id", "owner", licenses.saveType);
route("DELETE", "/api/admin/license-types/:id", "owner", licenses.removeType);

route("GET", "/api/admin/licenses", "owner", licenses.listLicenses);
route("POST", "/api/admin/licenses", "owner", licenses.issueLicenses);
route("GET", "/api/admin/licenses/:id", "owner", (ctx) => licenses.getLicense(ctx));
route("PUT", "/api/admin/licenses/:id", "owner", licenses.editLicense);
route("POST", "/api/admin/licenses/:id/extend", "owner", licenses.extendLicense);
route("POST", "/api/admin/licenses/:id/suspend", "owner", licenses.suspendLicense);
route("POST", "/api/admin/licenses/:id/resume", "owner", licenses.resumeLicense);
route("POST", "/api/admin/licenses/:id/revoke", "owner", licenses.revokeLicense);
route("POST", "/api/admin/licenses/:id/remind", "owner", licenses.remindLicense);
route("POST", "/api/admin/licenses/:id/devices/end", "owner", licenses.endLicenseDevices);

route("GET", "/api/admin/people", "owner", admin.listPeople);
route("GET", "/api/admin/people/:id/activity", "owner", admin.personActivity);
route("PUT", "/api/admin/people/:id", "owner", admin.patchPerson);
route("DELETE", "/api/admin/people/:id", "owner", admin.erasePerson);

route("GET", "/api/admin/documents", "owner", room.listDocuments);
route("GET", "/api/admin/downloads", "owner", room.listDownloads);
route("PUT", "/api/admin/folders", "owner", room.syncFolders);
route("PUT", "/api/admin/documents/:id", "owner", room.publishDocument);
route("PUT", "/api/admin/documents/:id/content", "owner", room.storeDocument, true);
route("DELETE", "/api/admin/documents/:id", "owner", room.unpublishDocument);
route("PUT", "/api/admin/documents/:id/pdf", "owner", room.storePdfVersion, true);
route("DELETE", "/api/admin/documents/:id/pdf", "owner", room.removePdfVersion);
route("PUT", "/api/admin/documents/:id/copies", "owner", room.setCopies);

route("GET", "/api/admin/questions", "owner", room.listQuestions);
route("POST", "/api/admin/questions/:id/answer", "owner", room.answerQuestion);
route("POST", "/api/admin/questions/:id/close", "owner", room.closeQuestion);

route("GET", "/api/admin/log", "owner", listLog);
route("POST", "/api/admin/log/verify", "owner", verifyLog);
route("GET", "/api/admin/mail", "owner", admin.listMail);
route("GET", "/api/admin/settings", "owner", admin.getSettings);
route("PUT", "/api/admin/settings", "owner", admin.putSettings);

route("GET", "/api/admin/security", "owner", auth.ownerSecurity);
route("POST", "/api/admin/security/totp/disable", "owner", async (ctx) => {
  await auth.totpDisable(ctx, text(ctx, "code"));
  return auth.ownerSecurity(ctx);
});
route("POST", "/api/admin/security/devices/end", "owner", async (ctx) => {
  const deviceId = text(ctx, "deviceId");
  if (deviceId) await auth.endDevice(ctx, { person_id: ctx.person!.id }, deviceId);
  else await auth.endSessions(ctx, { person_id: ctx.person!.id }, ctx.session!.id);
  return auth.ownerSecurity(ctx);
});

/* ------------------------------------------------------------------ Sweep */

/** The room tidying itself: what has run out is marked, reminders go out, what is too old to matter is forgotten. */
/** How many licenses one run of the schedule ends or reminds. Each costs up to nine calls to the database and the mail service. */
const LICENSES_PER_RUN = 3;

/**
 * One run of the schedule: one bounded piece of work, and whether more is
 * waiting. Where each call to the database counts against an allowance, a
 * run cannot do everything at once: it deals with a few licenses, or, when
 * none is due, with the day's housekeeping, or, when that is done, with the
 * owner's summary. The runs that follow do the rest.
 */
async function tick(ctx: Ctx): Promise<{ more: boolean }> {
  await writeNote(ctx.db, "swept_at", ctx.iso, ctx.iso);
  const { handled } = await licenses.sweepLicenses(ctx, LICENSES_PER_RUN);
  if (handled) return { more: true };

  // Once a day: finish what an interruption left half done, and forget what is too old to matter.
  if (ctx.now - Date.parse(await readNote(ctx.db, "cleaned_at", "1970-01-01T00:00:00.000Z")) >= 20 * 3_600_000) {
    await writeNote(ctx.db, "cleaned_at", ctx.iso, ctx.iso);
    await licenses.ensureSeed(ctx);
    await applications.repairDecisions(ctx);
    await applications.forgetUnverified(ctx);
    const ago = (days: number) => iso(ctx.now - days * 86_400_000);
    await ctx.db.remove("challenges", { expires_at: { lt: ago(1) } });
    await ctx.db.remove("sessions", { expires_at: { lt: ago(7) } });
    await ctx.db.remove("sessions", { revoked_at: { lt: ago(7) } });
    await ctx.db.remove("counters", { until: { lt: Math.floor(ctx.now / 1000) } });
    await ctx.db.remove("mail", { at: { lt: ago(90) } });
    await trimLog(ctx, (await ctx.settings()).security.keepLogDays);
    return { more: true };
  }

  await admin.mailDigestIfDue(ctx);
  return { more: false };
}

/** Everything that is due, however many runs it takes. For where nothing counts the calls: the demonstration, and the tests. */
async function sweep(ctx: Ctx): Promise<void> {
  for (let run = 0; run < 2000 && (await tick(ctx)).more; run++);
}

/* ---------------------------------------------------------------- Handling */

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };

/** The header that carries the session token where a cookie cannot: the demonstration inside the page, and the tests. */
export const SESSION_HEADER = "x-ndf-session";

function answer(status: number, value: unknown, set: { cookie: string | null; token: string | null; known?: string | null } | null): Response {
  const headers = new Headers(JSON_HEADERS);
  if (set?.cookie) headers.append("set-cookie", set.cookie);
  if (set?.known) headers.append("set-cookie", set.known);
  if (set?.token !== null && set?.token !== undefined) headers.set(SESSION_HEADER, set.token);
  return new Response(JSON.stringify(value), { status, headers });
}

function match(pattern: string[], parts: string[]): Record<string, string> | null {
  if (pattern.length !== parts.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i].startsWith(":")) params[pattern[i].slice(1)] = parts[i];
    else if (pattern[i] !== parts[i]) return null;
  }
  return params;
}

async function context(deps: Deps, req: Request, url: URL, params: Record<string, string>): Promise<Ctx> {
  const now = deps.now();
  let settings: ReturnType<Ctx["settings"]> | null = null;
  return {
    deps, db: deps.db, config: deps.config, now, iso: iso(now), req, url, params, body: null,
    // The address the request came from is only ever kept as a stand-in.
    ipHash: await fingerprint(deps.config, "ip", originOf(req.headers.get("cf-connecting-ip") ?? "local")),
    country: (req.headers.get("cf-ipcountry") ?? "").slice(0, 2).toUpperCase().replace(/[^A-Z]/g, ""),
    // The network in front of the server names the Tor network as a country of its own.
    tor: (req.headers.get("cf-ipcountry") ?? "").toUpperCase() === "T1",
    device: deviceLabel(req.headers.get("user-agent")),
    settings: () => (settings ??= loadSettings(deps.db, deps.config.secret)),
    session: null, person: null, license: null, cookie: null, token: null,
  };
}

async function readJson(req: Request): Promise<unknown> {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) throw new HttpError(415, "invalid", "send JSON");
  if (Number(req.headers.get("content-length") ?? 0) > LIMITS.json) throw new HttpError(413, "too_large");
  const raw = await req.text();
  if (raw.length > LIMITS.json) throw new HttpError(413, "too_large");
  try {
    const value: unknown = raw ? JSON.parse(raw) : {};
    if (!isRecord(value)) throw new Error("not an object");
    return value;
  } catch {
    throw new HttpError(400, "invalid", "the body is not a JSON object");
  }
}

function guard(ctx: Ctx, kind: Guard): void {
  if (kind === "public") return;
  const { session } = ctx;
  if (!session) throw refuse.unauthorized();
  if (kind === "session") return;
  if (kind.startsWith("guest")) {
    if (session.role !== "guest" || !ctx.license) throw refuse.forbidden();
    return;
  }
  if (session.role !== "owner") throw refuse.forbidden();
  if (kind === "owner" && session.stage !== "ready") throw refuse.forbidden("the second step is not done");
  if (kind === "owner-second-step" && session.stage !== "totp") throw refuse.forbidden();
  if (kind === "owner-setup" && session.stage !== "totp-enroll" && session.stage !== "ready") throw refuse.forbidden();
}

export interface App {
  /** Answers one request to an address under /api/. */
  handle(req: Request): Promise<Response>;
  /**
   * One run of the schedule: ends a few licenses whose time is up, or sends a
   * few reminders, or does the day's housekeeping. Bounded, so that it fits
   * in what one run is allowed; `more` says that the next run has work left.
   */
  tick(): Promise<{ more: boolean }>;
  /** Everything that is due, at once. For the demonstration and the tests, where nothing counts the calls. */
  sweep(): Promise<void>;
  /** For the demonstration only: a session for the person at the screen, who is the owner there by definition. */
  demoOwnerToken(): Promise<string>;
}

export function createApp(deps: Deps): App {
  if (deps.config.secret.length < 32) throw new Error("the secret must be at least 32 characters long");
  const ownerEmail = normalizeEmail(deps.config.ownerEmail);
  if (!ownerEmail) throw new Error("the owner's address is missing or is not an address");
  // The same object is kept, not a copy: whoever built it may connect an AI or a mail service to it later.
  deps.config = { ...deps.config, ownerEmail, origin: deps.config.origin.replace(/\/+$/, "") };
  const system = (path = "/api/system") => context(deps, new Request(`http://internal${path}`), new URL(`http://internal${path}`), {});

  return {
    async handle(req) {
      const url = new URL(req.url);
      const parts = url.pathname.split("/").filter(Boolean);
      let found: { route: Route; params: Record<string, string> } | null = null;
      let pathKnown = false;
      for (const r of routes) {
        const params = match(r.pattern, parts);
        if (!params) continue;
        pathKnown = true;
        if (r.method === req.method) {
          found = { route: r, params };
          break;
        }
      }
      let set: { cookie: string | null; token: string | null; known?: string | null } | null = null;
      let ctx: Ctx | null = null;
      try {
        if (!found) throw pathKnown ? new HttpError(405, "invalid", "method not allowed") : refuse.notFound();
        const changes = req.method !== "GET" && req.method !== "HEAD";
        if (changes) {
          // A form or a script on another site cannot add this header without the browser asking this server first, and it is never told yes.
          if (req.headers.get(CSRF_HEADER) !== "1") throw refuse.forbidden("missing request header");
          const origin = req.headers.get("origin");
          if (origin && deps.config.origin && origin !== deps.config.origin) throw refuse.forbidden("wrong origin");
        }
        ctx = await context(deps, req, url, found.params);
        if (changes && !found.route.raw) ctx.body = await readJson(req);
        if (found.route.guard !== "public") await auth.authenticate(ctx);
        guard(ctx, found.route.guard);
        // A guest with agreements left to accept sees nothing until they have.
        if (found.route.guard === "guest" && (await auth.pendingAgreements(ctx, ctx.person!, ctx.license!)).length) throw refuse.forbidden("agreements pending");
        const result = await found.route.run(ctx);
        // The token only travels in a header where the server was set up to accept it that way.
        set = { cookie: ctx.cookie, token: deps.config.allowBearer ? ctx.token : null, known: ctx.known };
        if (result instanceof Response) return result;
        return answer(200, result ?? { ok: true }, set);
      } catch (e) {
        if (e instanceof HttpError) {
          const out: ErrorBody = { error: e.code, message: e.message, ...e.extra };
          const response = answer(e.status, out, set);
          if (e.extra.retryAfter) response.headers.set("retry-after", String(e.extra.retryAfter));
          return response;
        }
        // What went wrong inside stays inside: the caller learns only that something did.
        console.error("access server:", e);
        return answer(500, { error: "server", message: "something went wrong" } satisfies ErrorBody, null);
      } finally {
        // Whatever the request wrote to the log, refused or not, the mark of how far the log has got follows.
        if (ctx?.logTail) await sealHead(ctx).catch(() => undefined);
      }
    },

    async tick() {
      const ctx = await system();
      try {
        return await tick(ctx);
      } finally {
        await sealHead(ctx).catch(() => undefined);
      }
    },

    async sweep() {
      const ctx = await system();
      try {
        await sweep(ctx);
      } finally {
        await sealHead(ctx).catch(() => undefined);
      }
    },

    async demoOwnerToken() {
      if (!deps.config.demo) throw new Error("only in a demonstration");
      const ctx = await system();
      const person = await auth.upsertPerson(ctx, deps.config.ownerEmail, {}, "owner");
      return auth.createSession(ctx, person, "owner", null, "ready");
    },
  };
}
