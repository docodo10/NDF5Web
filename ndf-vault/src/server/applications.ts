/**
 * Requests for access: the public form, the proof of address, the queue the
 * owner works through, and the decision.
 *
 * A request only enters the queue once its sender has typed the code sent to
 * the address they gave: nobody can fill the queue with other people's
 * addresses. Its place in the queue is a score the owner's rules work out,
 * with each point accounted for.
 */
import type { AccessSettings, Application, ApplicationStatusView, ApplyInput, Assessment, Challenge, LicenseTerms, LicenseTiming, ScorePart, ThreadMessage } from "../access/contract";
import { LIMITS } from "../access/contract";
import { asLang, Check, isRecord, parse, personName } from "./check";
import { byIds, fingerprint, HttpError, limit, link, logEvent, mailboxOf, personLabel, placeAllowed, refuse, sendMail, unprovenMail, type Ctx } from "./core";
import { hmac, randomId, randomSuffix, sameText } from "./crypto";
import type { ApplicationRow, ChallengeRow } from "./db";
import { pick, roomDay } from "./lang";
import { assessLater } from "./analysis";
import { startChallenge, upsertPerson } from "./auth";
import { isDisposable } from "./disposable";
import { aged, bandOf, blend, scoreApplication } from "./priority";
import { issueFromDecision, readTerms, readTiming, typeById } from "./licenses";

const WAITING = ["pending", "info_requested"];

/* ------------------------------------------------------------------ Views */

/** What a request scores today, and the parts that add up to it. */
function scored(row: ApplicationRow, settings: AccessSettings, now: number): { priority: number; parts: ScorePart[] } {
  const parts = parse<ScorePart[]>(row.score, []);
  if (row.priority_source === "owner") return { priority: row.priority, parts: [...parts, { rule: "owner", points: row.priority - row.rules_priority, note: "" }] };
  const out = [...parts];
  if (row.priority !== row.rules_priority) out.push({ rule: "ai", points: row.priority - row.rules_priority, note: "" });
  const priority = WAITING.includes(row.status) ? aged(row.priority, row.priority_source, row.verified_at, now, settings.priority) : row.priority;
  if (priority !== row.priority) out.push({ rule: "waiting", points: priority - row.priority, note: String(Math.floor((now - Date.parse(row.verified_at ?? row.created_at)) / 86_400_000)) });
  return { priority, parts: out };
}

export function applicationView(row: ApplicationRow, settings: AccessSettings, now: number, previous = 0): Application {
  const { priority, parts } = scored(row, settings, now);
  return {
    id: row.id, reference: row.reference, email: row.email, name: row.name, company: row.company, title: row.title, category: row.category, message: row.message, referral: row.referral, invitation: row.invitation,
    answers: parse<Record<string, string>>(row.answers, {}), lang: asLang(row.lang), status: row.status as Application["status"], priority, band: bandOf(priority, settings.priority), prioritySource: row.priority_source as Application["prioritySource"],
    score: parts, flags: parse<string[]>(row.flags, []), assessment: parse<Assessment | null>(row.assessment, null), thread: parse<ThreadMessage[]>(row.thread, []), createdAt: row.created_at, verifiedAt: row.verified_at, decidedAt: row.decided_at,
    note: row.note, licenseId: row.license_id, country: row.country, previous,
  };
}

/** Requests waiting for the owner, most important first; among equals, the one that has waited longest. */
async function queue(ctx: Ctx): Promise<{ row: ApplicationRow; priority: number }[]> {
  const settings = await ctx.settings();
  const rows = await ctx.db.find("applications", { status: { in: WAITING } });
  return rows.map((row) => ({ row, priority: scored(row, settings, ctx.now).priority })).sort((a, b) => b.priority - a.priority || (a.row.verified_at ?? "").localeCompare(b.row.verified_at ?? ""));
}

async function statusView(ctx: Ctx, row: ApplicationRow): Promise<ApplicationStatusView> {
  const settings = await ctx.settings();
  let position: number | null = null;
  if (settings.entrance.showPosition && WAITING.includes(row.status)) position = (await queue(ctx)).findIndex((q) => q.row.id === row.id) + 1 || null;
  return { reference: row.reference, status: row.status as ApplicationStatusView["status"], createdAt: row.created_at, decidedAt: row.decided_at, position, thread: parse<ThreadMessage[]>(row.thread, []), email: row.email };
}

/* ---------------------------------------------------------------- Tokens */

/** What lets an applicant follow their request without an account: the request's id and a seal only the server can make. */
export const statusToken = async (ctx: Pick<Ctx, "config">, id: string) => `${id}.${(await hmac(ctx.config.secret, `status:${id}`)).slice(0, 40)}`;

async function byToken(ctx: Ctx, token: unknown): Promise<ApplicationRow> {
  await limit(ctx, "status-ip", ctx.ipHash, 60, 900);
  const text = typeof token === "string" ? token : "";
  const id = text.slice(0, text.indexOf("."));
  if (!id || !sameText(await statusToken(ctx, id), text)) throw refuse.notFound();
  const row = await ctx.db.get("applications", { id });
  if (!row || row.status === "unverified") throw refuse.notFound();
  return row;
}

/* ------------------------------------------------------------------ Apply */

function readApply(input: unknown, settings: AccessSettings): { value: ApplyInput; check: Check } {
  const check = new Check();
  const { fields, categories, questions } = settings.form;
  const rule = (name: keyof typeof fields) => fields[name];
  const value: ApplyInput = {
    email: check.email(input, "email"),
    name: personName(check.text(input, "name", { max: LIMITS.name, min: 2, required: true })),
    company: rule("company") === "hidden" ? "" : check.text(input, "company", { max: LIMITS.company, required: rule("company") === "required" }),
    title: rule("title") === "hidden" ? "" : check.text(input, "title", { max: LIMITS.title, required: rule("title") === "required" }),
    category: "",
    message: rule("message") === "hidden" ? "" : check.text(input, "message", { max: LIMITS.message, min: rule("message") === "required" ? 20 : 0, required: rule("message") === "required", lines: true }),
    referral: rule("referral") === "hidden" ? "" : check.text(input, "referral", { max: LIMITS.referral, required: rule("referral") === "required" }),
    invitationCode: check.text(input, "invitationCode", { max: 60 }),
    answers: {},
    lang: asLang(isRecord(input) ? input.lang : ""),
    website: isRecord(input) && typeof input.website === "string" ? input.website : "",
    elapsedMs: isRecord(input) && typeof input.elapsedMs === "number" ? input.elapsedMs : 0,
  };
  if (rule("category") !== "hidden") {
    const typed = isRecord(input) && typeof input.category === "string" ? input.category : "";
    if (categories.some((c) => c.id === typed)) value.category = typed;
    else if (typed || rule("category") === "required") check.fail("category", typed ? "choice" : "required");
  }
  const answers = isRecord(input) && isRecord(input.answers) ? input.answers : {};
  for (const q of questions) {
    const inner = new Check();
    const answer = inner.text(answers, q.id, { max: LIMITS.answer, required: q.required, lines: q.kind === "long" });
    if (answer && q.kind === "choice" && !q.options.some((o) => o.en === answer || o.fr === answer)) inner.fail(q.id, "choice");
    if (inner.fields[q.id]) check.fail(`answers.${q.id}`, inner.fields[q.id]);
    if (answer) value.answers[q.id] = answer;
  }
  // Said openly: someone sincere only has to give another address.
  if (value.email && isDisposable(value.email)) check.fail("email", "disposable");
  return { value, check };
}

/** A request that looks real and leads nowhere: what a robot, or a blocked sender, is answered with. */
const decoy = (ctx: Ctx, email: string, lang: ApplyInput["lang"]): Promise<Challenge> => startChallenge(ctx, "apply", email, lang, { decoy: true }, null);

export async function submitApplication(ctx: Ctx): Promise<Challenge> {
  const settings = await ctx.settings();
  if (!settings.entrance.applyOpen || settings.security.lockdown || !placeAllowed(ctx, settings.security)) throw new HttpError(403, "closed");
  await limit(ctx, "apply-ip", ctx.ipHash, 6, 3600);
  const { value, check } = readApply(ctx.body, settings);
  if (!check.ok) throw refuse.invalid(check.fields);
  await limit(ctx, "apply-email", await fingerprint(ctx.config, "email", mailboxOf(value.email)), 4, 86_400);

  // A field no person sees was filled in, or the form came back faster than anyone types: a robot.
  if (value.website || value.elapsedMs < 1500) return decoy(ctx, value.email, value.lang);
  const person = await ctx.db.get("people", { email: value.email });
  if (person?.blocked) return decoy(ctx, value.email, value.lang);
  // Mail to addresses nobody has proven is kept to a daily budget, so that strangers cannot spend what everyone's sign-in depends on.
  if (!person && !(await unprovenMail(ctx))) throw new HttpError(429, "rate_limited", "too many requests today", { retryAfter: 3600 });

  // An earlier attempt that was never confirmed is replaced by this one.
  await ctx.db.remove("applications", { email: value.email, status: "unverified" });
  const id = randomId("app");
  const score = scoreApplication({ ...value, previous: 0, declinedBefore: 0 }, settings);
  await ctx.db.insert("applications", {
    id, reference: "", email: value.email, person_id: person?.id ?? null, name: value.name, company: value.company, title: value.title, category: value.category, message: value.message, referral: value.referral,
    invitation: score.invitation ? score.invitation.label || `${score.invitation.code.slice(0, 1)}•••` : "", answers: JSON.stringify(value.answers), lang: value.lang, status: "unverified", priority: score.priority, rules_priority: score.priority, priority_source: "rules",
    score: JSON.stringify(score.parts), flags: JSON.stringify(score.flags), assessment: null, thread: "[]", created_at: ctx.iso, verified_at: null, decided_at: null, decision: null, note: "", license_id: null,
    country: ctx.country, ip_hash: ctx.ipHash, device: ctx.device,
  });
  // What is kept of the code typed is which invitation it was, never the code: that is as good as a key.
  return startChallenge(ctx, "apply", value.email, value.lang, { applicationId: id, invitationId: score.invitation?.id ?? "", invitationTyped: Boolean(value.invitationCode.trim()) }, { kind: "code.apply" });
}

/** The address is proven: the request enters the queue, and the owner is told. */
export async function confirmApplication(ctx: Ctx, challenge: ChallengeRow): Promise<{ token: string; status: ApplicationStatusView }> {
  const payload = parse<{ applicationId?: string; invitationId?: string; invitationTyped?: boolean }>(challenge.payload, {});
  let row = payload.applicationId ? await ctx.db.get("applications", { id: payload.applicationId }) : null;
  if (!row || row.status !== "unverified" || row.email !== challenge.email) throw new HttpError(400, "code_expired");
  const settings = await ctx.settings();
  const person = await upsertPerson(ctx, row.email, { name: row.name, company: row.company, title: row.title, lang: asLang(row.lang) });
  const applicant = { type: "applicant" as const, id: person.id, label: personLabel(person) };

  const earlier = (await ctx.db.find("applications", { email: row.email })).filter((a) => a.id !== row!.id && a.status !== "unverified");
  // The invitation is found again by what it is, as the settings stand now; a code typed that matched none still counts as a wrong one.
  const invited = settings.priority.invitations.find((i) => i.active && i.id === payload.invitationId);
  const score = scoreApplication(
    { email: row.email, category: row.category, company: row.company, title: row.title, message: row.message, referral: row.referral, invitationCode: invited?.code ?? (payload.invitationTyped ? "?" : ""), previous: earlier.length, declinedBefore: earlier.filter((a) => a.status === "declined").length },
    settings,
  );
  const fresh = { priority: score.priority, rules_priority: score.priority, priority_source: "rules", score: JSON.stringify(score.parts), flags: JSON.stringify(score.flags), person_id: person.id };

  // Someone whose request is still waiting and who applies again is updating that request, not jumping the queue with a second one.
  const waiting = earlier.find((a) => WAITING.includes(a.status));
  if (waiting) {
    await ctx.db.update("applications", { id: waiting.id }, { name: row.name, company: row.company, title: row.title, category: row.category, message: row.message, referral: row.referral, invitation: row.invitation, answers: row.answers, lang: row.lang, ...fresh, ...(waiting.priority_source === "owner" && { priority: waiting.priority, priority_source: "owner" }) });
    await ctx.db.remove("applications", { id: row.id });
    await logEvent(ctx, { action: "application.updated", actor: applicant, target: { type: "application", id: waiting.id, label: waiting.reference } });
    const merged = (await ctx.db.get("applications", { id: waiting.id }))!;
    return { token: await statusToken(ctx, merged.id), status: await statusView(ctx, merged) };
  }

  // Like a license's number: the day it was received, then four characters drawn at random, "R-20261219-7K3M".
  // Never a place in a series: an applicant who reads "request 5" would know there were four before.
  let reference = `R-${roomDay(ctx.now)}-${randomSuffix()}`;
  for (let attempt = 0; attempt < 5 && (await ctx.db.count("applications", { reference })) > 0; attempt++) reference = `R-${roomDay(ctx.now)}-${randomSuffix()}`;
  await ctx.db.update("applications", { id: row.id, status: "unverified" }, { status: "pending", reference, verified_at: ctx.iso, ...fresh });
  row = (await ctx.db.get("applications", { id: row.id }))!;
  await logEvent(ctx, { action: "application.submitted", actor: applicant, target: { type: "application", id: row.id, label: reference }, detail: { priority: score.priority, category: row.category, flags: score.flags.join(",") } });
  const token = await statusToken(ctx, row.id);

  // A code the owner handed out can open the door at once.
  const auto = score.invitation?.autoApproveTypeId ? await typeById(ctx, score.invitation.autoApproveTypeId) : null;
  // A code never undoes a decision: someone the owner refused, or whose license the owner withdrew or suspended, waits for the owner like anyone else.
  const turnedAway = earlier.some((a) => a.status === "declined") || (await ctx.db.count("licenses", { email: row.email, status: { in: ["revoked", "suspended"] } })) > 0;
  if (auto && !auto.archived && !score.flags.includes("blocked_domain") && !turnedAway) {
    await decide(ctx, row, { typeId: auto.id, terms: auto, timing: auto, message: "" }, { type: "system", id: "", label: score.invitation!.label || "invitation" });
    row = (await ctx.db.get("applications", { id: row.id }))!;
  } else {
    await sendMail(ctx, "apply.received", row.email, asLang(row.lang), { name: row.name, reference, link: link(ctx.config, `status-${token}`) });
  }

  const band = bandOf(score.priority, settings.priority);
  if (settings.mail.notifyApplications === "all" || (settings.mail.notifyApplications === "high" && band === "high")) {
    const lang = settings.mail.ownerLang;
    await sendMail(ctx, "owner.application", ctx.config.ownerEmail, lang, {
      name: row.name, company: row.company, email: row.email, reference, band, priority: score.priority, message: row.message.slice(0, 600), link: link(ctx.config, "access-requests"),
      category: pick(lang, settings.form.categories.find((c) => c.id === row!.category)?.label),
    });
  }
  // An AI that can work unattended reads the request now; one that needs a person at the screen waits to be asked.
  if (row.status === "pending") assessLater(ctx, row.id);
  return { token, status: await statusView(ctx, row) };
}

export async function applicationStatus(ctx: Ctx): Promise<ApplicationStatusView> {
  return statusView(ctx, await byToken(ctx, isRecord(ctx.body) ? ctx.body.token : ""));
}

/** The applicant answers a question the owner asked. The request goes back to waiting. */
export async function replyToOwner(ctx: Ctx): Promise<ApplicationStatusView> {
  const row = await byToken(ctx, isRecord(ctx.body) ? ctx.body.token : "");
  const check = new Check();
  const text = check.text(ctx.body, "text", { max: LIMITS.message, min: 2, required: true, lines: true });
  if (!check.ok) throw refuse.invalid(check.fields);
  if (row.status !== "info_requested") throw refuse.conflict("no question is waiting for an answer");
  const thread = [...parse<ThreadMessage[]>(row.thread, []), { at: ctx.iso, from: "applicant" as const, text }];
  if (!(await ctx.db.update("applications", { id: row.id, status: "info_requested" }, { status: "pending", thread: JSON.stringify(thread) }))) throw refuse.conflict();
  await logEvent(ctx, { action: "application.replied", actor: { type: "applicant", id: row.person_id ?? "", label: personLabel(row) }, target: { type: "application", id: row.id, label: row.reference } });
  const settings = await ctx.settings();
  if (settings.mail.notifyApplications !== "none") await sendMail(ctx, "owner.reply", ctx.config.ownerEmail, settings.mail.ownerLang, { name: row.name, reference: row.reference, message: text.slice(0, 600), link: link(ctx.config, "access-requests") });
  return statusView(ctx, { ...row, status: "pending", thread: JSON.stringify(thread) });
}

export async function withdrawApplication(ctx: Ctx): Promise<ApplicationStatusView> {
  const row = await byToken(ctx, isRecord(ctx.body) ? ctx.body.token : "");
  if (!(await ctx.db.update("applications", { id: row.id, status: { in: WAITING } }, { status: "withdrawn", decided_at: ctx.iso }))) throw refuse.conflict("already decided");
  await logEvent(ctx, { action: "application.withdrawn", actor: { type: "applicant", id: row.person_id ?? "", label: personLabel(row) }, target: { type: "application", id: row.id, label: row.reference } });
  return statusView(ctx, { ...row, status: "withdrawn", decided_at: ctx.iso });
}

/* ------------------------------------------------------------------ Owner */

export async function listApplications(ctx: Ctx): Promise<{ queue: Application[]; decided: Application[]; unverified: number }> {
  const settings = await ctx.settings();
  const all = await ctx.db.find("applications", { status: { ne: "unverified" } });
  const count = new Map<string, number>();
  for (const a of all) count.set(a.email, (count.get(a.email) ?? 0) + 1);
  const view = (row: ApplicationRow) => applicationView(row, settings, ctx.now, (count.get(row.email) ?? 1) - 1);
  return {
    queue: (await queue(ctx)).map((q) => view(q.row)),
    decided: all.filter((a) => !WAITING.includes(a.status)).sort((a, b) => (b.decided_at ?? "").localeCompare(a.decided_at ?? "")).slice(0, 300).map(view),
    unverified: await ctx.db.count("applications", { status: "unverified" }),
  };
}

export async function requireApplication(ctx: Ctx): Promise<ApplicationRow> {
  const row = await ctx.db.get("applications", { id: ctx.params.id });
  if (!row || row.status === "unverified") throw refuse.notFound();
  return row;
}

export async function getApplication(ctx: Ctx, id = ctx.params.id): Promise<Application> {
  const row = await ctx.db.get("applications", { id });
  if (!row) throw refuse.notFound();
  const previous = (await ctx.db.count("applications", { email: row.email, status: { ne: "unverified" } })) - 1;
  return applicationView(row, await ctx.settings(), ctx.now, Math.max(0, previous));
}

export interface Decision {
  typeId: string;
  terms: LicenseTerms;
  timing: LicenseTiming;
  message: string;
  licenseId?: string;
}

/**
 * Approves a request. The decision is written on the request first, in one
 * step that only succeeds while the request is still waiting: two approvals
 * cannot both go through. The license is issued from what was written, so an
 * interruption between the two can be finished later instead of being lost.
 */
async function decide(ctx: Ctx, row: ApplicationRow, decision: Decision, actor?: { type: "system"; id: string; label: string }): Promise<void> {
  const licenseId = randomId("lic");
  const stored: Decision = { ...decision, licenseId };
  if (!(await ctx.db.update("applications", { id: row.id, status: { in: WAITING } }, { status: "approved", decided_at: ctx.iso, decision: JSON.stringify(stored), license_id: licenseId }))) throw refuse.conflict("already decided");
  await logEvent(ctx, { action: "application.approved", actor, target: { type: "application", id: row.id, label: row.reference }, detail: { typeId: decision.typeId, automatic: Boolean(actor) } });
  await issueFromDecision(ctx, { ...row, status: "approved", decision: JSON.stringify(stored), license_id: licenseId });
}

export async function approveApplication(ctx: Ctx): Promise<Application> {
  const row = await requireApplication(ctx);
  const check = new Check();
  const typeId = check.text(ctx.body, "typeId", { max: 60, required: true });
  const message = check.text(ctx.body, "message", { max: LIMITS.message, lines: true });
  const type = typeId ? await typeById(ctx, typeId) : null;
  if (typeId && !type) check.fail("typeId", "choice");
  if (!check.ok || !type) throw refuse.invalid(check.fields);
  // The owner may adjust the type's terms for this one person.
  const overrides = isRecord(ctx.body) && isRecord(ctx.body.terms) ? ctx.body.terms : {};
  const terms = readTerms(check, { ...type, ...overrides });
  const timing = readTiming(check, { ...type, ...overrides });
  if (!check.ok) throw refuse.invalid(check.fields);
  await decide(ctx, row, { typeId: type.id, terms, timing, message });
  return getApplication(ctx, row.id);
}

export async function declineApplication(ctx: Ctx): Promise<Application> {
  const row = await requireApplication(ctx);
  const check = new Check();
  const message = check.text(ctx.body, "message", { max: LIMITS.message, lines: true });
  const tell = check.bool(ctx.body, "tell", true);
  if (!check.ok) throw refuse.invalid(check.fields);
  if (!(await ctx.db.update("applications", { id: row.id, status: { in: WAITING } }, { status: "declined", decided_at: ctx.iso }))) throw refuse.conflict("already decided");
  await logEvent(ctx, { action: "application.declined", target: { type: "application", id: row.id, label: row.reference }, detail: { told: tell } });
  if (tell) await sendMail(ctx, "apply.declined", row.email, asLang(row.lang), { name: row.name, reference: row.reference, message });
  return getApplication(ctx, row.id);
}

/** Asks the applicant for more before deciding. They answer from the page where they follow their request. */
export async function askApplicant(ctx: Ctx): Promise<Application> {
  const row = await requireApplication(ctx);
  const check = new Check();
  const message = check.text(ctx.body, "message", { max: LIMITS.message, min: 2, required: true, lines: true });
  if (!check.ok) throw refuse.invalid(check.fields);
  const thread = [...parse<ThreadMessage[]>(row.thread, []), { at: ctx.iso, from: "owner" as const, text: message }];
  if (!(await ctx.db.update("applications", { id: row.id, status: { in: WAITING } }, { status: "info_requested", thread: JSON.stringify(thread) }))) throw refuse.conflict("already decided");
  await logEvent(ctx, { action: "application.info_requested", target: { type: "application", id: row.id, label: row.reference } });
  await sendMail(ctx, "apply.info", row.email, asLang(row.lang), { name: row.name, reference: row.reference, message, link: link(ctx.config, `status-${await statusToken(ctx, row.id)}`) });
  return getApplication(ctx, row.id);
}

/** The owner's own figure for a request, or null to go back to what the rules and the AI give. */
export async function setPriority(ctx: Ctx): Promise<Application> {
  const row = await requireApplication(ctx);
  const raw = isRecord(ctx.body) ? ctx.body.priority : undefined;
  if (raw === null) {
    const settings = await ctx.settings();
    const ai = parse<Assessment | null>(row.assessment, null);
    const priority = blend(row.rules_priority, ai?.priority ?? null, settings.ai.weight, parse<string[]>(row.flags, []));
    await ctx.db.update("applications", { id: row.id }, { priority, priority_source: priority !== row.rules_priority ? "ai" : "rules" });
  } else {
    const check = new Check();
    const priority = check.int(ctx.body, "priority", { min: 0, max: 100 });
    if (!check.ok) throw refuse.invalid(check.fields);
    await ctx.db.update("applications", { id: row.id }, { priority, priority_source: "owner" });
  }
  await logEvent(ctx, { action: "application.priority_set", target: { type: "application", id: row.id, label: row.reference }, detail: { priority: typeof raw === "number" ? raw : null } });
  return getApplication(ctx, row.id);
}

export async function noteApplication(ctx: Ctx): Promise<Application> {
  const row = await requireApplication(ctx);
  const check = new Check();
  const note = check.text(ctx.body, "note", { max: LIMITS.note, lines: true });
  if (!check.ok) throw refuse.invalid(check.fields);
  await ctx.db.update("applications", { id: row.id }, { note });
  return getApplication(ctx, row.id);
}

/** Erases a decided request and what its sender wrote in it. The log keeps that it existed, not what it said. */
export async function removeApplication(ctx: Ctx): Promise<void> {
  const row = await requireApplication(ctx);
  if (WAITING.includes(row.status)) throw refuse.conflict("decide it first");
  await ctx.db.remove("applications", { id: row.id });
  await logEvent(ctx, { action: "application.erased", target: { type: "application", id: row.id, label: row.reference } });
}

/** Finishes what an interruption left half done: an approved request whose license was never written. */
export async function repairDecisions(ctx: Ctx): Promise<void> {
  const recent = await ctx.db.find("applications", { status: "approved", decided_at: { gt: new Date(ctx.now - 2 * 86_400_000).toISOString() } });
  const issued = new Set((await byIds(ctx.db, "licenses", recent.map((row) => row.license_id))).map((license) => license.id));
  for (const row of recent) if (row.license_id && !issued.has(row.license_id)) await issueFromDecision(ctx, row);
}

/** Unconfirmed requests are forgotten after a day. */
export async function forgetUnverified(ctx: Ctx): Promise<void> {
  await ctx.db.remove("applications", { status: "unverified", created_at: { lt: new Date(ctx.now - 86_400_000).toISOString() } });
}
