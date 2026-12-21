/**
 * What the owner sees when they look at the whole room: the figures, what
 * needs attention, who is engaged, the people, the mail that went out, and
 * the settings.
 */
import type { AccessSettings, Digest, Insight, MailItem, Overview, Person, PersonActivity } from "../access/contract";
import { LIMITS } from "../access/contract";
import { asLang, Check, isRecord, parse } from "./check";
import { link, loadSettings, logEvent, readNote, refuse, saveSettings, sendMail, writeNote, type Ctx } from "./core";
import type { ApplicationRow, DocumentRow, EventRow, LicenseRow, MessageRow, PersonRow } from "./db";
import { effectiveStatus, endSessions } from "./auth";
import { lastDigest, writeDigest } from "./analysis";
import { ensureSeed } from "./licenses";
import { bi, pick } from "./lang";
import { aged, bandOf } from "./priority";
import { OPENINGS } from "./room";
import { readSettings, SAMPLE_VERSION } from "./settings";

const DAY = 86_400_000;
const days = (from: string | null, now: number) => (from ? Math.floor((now - Date.parse(from)) / DAY) : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pluriel = (n: number, un: string, plusieurs = `${un}s`) => `${n} ${n > 1 ? plusieurs : un}`; // i18n-ok: French plural, used in the French half below

/** The room as it stands, each table read once: everything the overview says is worked out from this. */
interface Picture {
  settings: AccessSettings;
  waiting: ApplicationRow[];
  licenses: LicenseRow[];
  people: PersonRow[];
  documents: DocumentRow[];
  /** Guests' questions without an answer, oldest first. */
  open: MessageRow[];
  /** This week's alerts, newest first. */
  alerts: EventRow[];
}

/** Everything that deserves the owner's attention, found by looking at the whole room. Most pressing first. */
async function findInsights(ctx: Ctx, p: Picture): Promise<Insight[]> {
  const out: Insight[] = [];
  const add = (i: Omit<Insight, "id" | "refId"> & { refId?: string }) => out.push({ id: `${i.kind}:${i.refId ?? ""}`, refId: "", ...i });
  const { settings, waiting, licenses, open, alerts } = p;
  const now = ctx.now;

  const scoredQueue = waiting.filter((a) => a.status === "pending").map((a) => ({ a, priority: aged(a.priority, a.priority_source, a.verified_at, now, settings.priority) }));
  const high = scoredQueue.filter((q) => bandOf(q.priority, settings.priority) === "high");
  const highLate = high.filter((q) => now - Date.parse(q.a.verified_at ?? q.a.created_at) > DAY);
  if (highLate.length) {
    const first = highLate.sort((x, y) => (x.a.verified_at ?? "").localeCompare(y.a.verified_at ?? ""))[0].a;
    add({
      kind: "queue.high_waiting", severity: "urgent", count: highLate.length, tab: "requests", refId: first.id,
      title: bi(`${pluriel(highLate.length, "demande prioritaire attend", "demandes prioritaires attendent")} depuis plus d’un jour`, `${plural(highLate.length, "high-priority request has", "high-priority requests have")} waited more than a day`),
      detail: bi(`La plus ancienne : ${first.name}${first.company ? `, ${first.company}` : ""}, depuis ${pluriel(days(first.verified_at, now), "jour")}.`, `The oldest: ${first.name}${first.company ? `, ${first.company}` : ""}, for ${plural(days(first.verified_at, now), "day")}.`),
    });
  }
  const pending = scoredQueue.length;
  if (pending && !highLate.length) {
    const oldest = Math.max(...scoredQueue.map((q) => days(q.a.verified_at, now)));
    add({
      kind: "queue.waiting", severity: oldest >= 3 ? "attention" : "info", count: pending, tab: "requests",
      title: bi(`${pluriel(pending, "demande")} en attente de décision`, `${plural(pending, "request")} waiting for a decision`),
      detail: oldest > 0 ? bi(`La plus ancienne attend depuis ${pluriel(oldest, "jour")}.`, `The oldest has waited ${plural(oldest, "day")}.`) : bi("Toutes sont arrivées aujourd’hui.", "All of them arrived today."),
    });
  }
  const silent = waiting.filter((a) => a.status === "info_requested" && days(parse<{ at: string }[]>(a.thread, []).at(-1)?.at ?? a.created_at, now) >= 7);
  if (silent.length) {
    add({
      kind: "queue.no_answer", severity: "info", count: silent.length, tab: "requests", refId: silent[0].id,
      title: bi(`${pluriel(silent.length, "demande")} sans réponse à votre question depuis une semaine`, `${plural(silent.length, "request")} with no answer to your question for a week`),
      detail: bi("Vous pouvez relancer, décider sans attendre, ou refuser.", "You can ask again, decide without waiting, or decline."),
    });
  }

  const live = licenses.map((l) => ({ l, status: effectiveStatus(l, ctx.iso) }));
  const ending = live.filter((x) => x.status === "active" && x.l.expires_at && Date.parse(x.l.expires_at) - now <= 7 * DAY).sort((x, y) => x.l.expires_at!.localeCompare(y.l.expires_at!));
  if (ending.length) {
    const first = ending[0].l;
    const left = Math.max(0, Math.ceil((Date.parse(first.expires_at!) - now) / DAY));
    add({
      kind: "license.ending", severity: left <= 1 ? "attention" : "info", count: ending.length, tab: "licenses", refId: first.id,
      title: bi(`${pluriel(ending.length, "licence se termine", "licences se terminent")} dans les 7 jours`, `${plural(ending.length, "license ends", "licenses end")} within 7 days`),
      detail: bi(`La prochaine : ${first.holder_name || first.email || first.number}, dans ${pluriel(left, "jour")}.`, `The next: ${first.holder_name || first.email || first.number}, in ${plural(left, "day")}.`),
    });
  }
  const unused = live.filter((x) => x.status === "issued" && x.l.email && days(x.l.issued_at, now) >= 7);
  if (unused.length) {
    add({
      kind: "license.unused", severity: "info", count: unused.length, tab: "licenses", refId: unused[0].l.id,
      title: bi(`${pluriel(unused.length, "licence émise", "licences émises")} depuis une semaine et jamais utilisée${unused.length > 1 ? "s" : ""}`, `${plural(unused.length, "license")} issued a week ago and never used`),
      detail: bi("La personne n’a peut-être pas vu le courriel. Un rappel peut aider.", "The person may not have seen the email. A reminder may help."),
    });
  }
  const keys = live.filter((x) => x.status === "issued" && !x.l.email && x.l.key_hash);
  if (keys.length) {
    add({
      kind: "license.keys", severity: "info", count: keys.length, tab: "licenses",
      title: bi(`${pluriel(keys.length, "clé de licence")} en circulation, pas encore utilisée${keys.length > 1 ? "s" : ""}`, `${plural(keys.length, "license key")} handed out and not yet used`),
      detail: bi("Une clé non utilisée reste valable jusqu’à sa date limite. Retirez celles qui ne servent plus.", "An unused key stays good until its deadline. Withdraw the ones no longer needed."),
    });
  }
  const quiet = live.filter((x) => x.status === "active" && x.l.activated_at && days(x.l.last_seen_at ?? x.l.activated_at, now) >= 21);
  if (quiet.length) {
    add({
      kind: "license.quiet", severity: "info", count: quiet.length, tab: "licenses", refId: quiet[0].l.id,
      title: bi(`${pluriel(quiet.length, "licence active", "licences actives")} sans visite depuis trois semaines`, `${plural(quiet.length, "active license")} with no visit for three weeks`),
      detail: bi("Un accès qui ne sert plus peut être retiré.", "Access that is no longer used can be withdrawn."),
    });
  }

  if (open.length) {
    const waited = days(open[0].created_at, now);
    add({
      kind: "questions.open", severity: waited >= 2 ? "attention" : "info", count: open.length, tab: "questions", refId: open[0].id,
      title: bi(`${pluriel(open.length, "question")} d’invités sans réponse`, `${plural(open.length, "question")} from guests without an answer`),
      detail: bi(`La plus ancienne attend depuis ${pluriel(waited, "jour")}.`, `The oldest has waited ${plural(waited, "day")}.`),
    });
  }

  const weekAgo = new Date(now - 7 * DAY).toISOString();
  if (alerts.length) {
    add({
      kind: "security.alerts", severity: "urgent", count: alerts.length, tab: "log",
      title: bi(`${pluriel(alerts.length, "alerte")} de sécurité cette semaine`, `${plural(alerts.length, "security alert")} this week`),
      detail: bi(`La plus récente concerne ${alerts[0].target || alerts[0].actor || "le Coffre"}.`, `The most recent is about ${alerts[0].target || alerts[0].actor || "the Vault"}.`),
    });
  }
  const dayAgo = new Date(now - DAY).toISOString();
  const wrong = await ctx.db.count("events", { action: "auth.code_wrong", at: { gt: dayAgo } });
  if (wrong >= 5) {
    add({
      kind: "security.wrong_codes", severity: "attention", count: wrong, tab: "log",
      title: bi(`${wrong} codes erronés depuis hier`, `${wrong} wrong codes since yesterday`),
      detail: bi("Quelques erreurs sont normales. Un grand nombre pour une même adresse mérite un coup d’œil.", "A few mistakes are normal. Many for one address deserve a look."),
    });
  }

  const unread = p.documents.filter((d) => d.stored === 1 && d.opens === 0 && days(d.published_at, now) >= 14);
  if (unread.length) {
    add({
      kind: "documents.unread", severity: "info", count: unread.length, tab: "documents", refId: unread[0].id,
      title: bi(`${pluriel(unread.length, "document publié", "documents publiés")} depuis deux semaines et jamais ouvert${unread.length > 1 ? "s" : ""}`, `${plural(unread.length, "document")} published two weeks ago and never opened`),
      detail: bi("Vérifiez qu’une licence au moins y donne accès.", "Check that at least one license opens it."),
    });
  }
  const failed = await ctx.db.count("mail", { status: "failed", at: { gt: weekAgo } });
  if (failed) {
    add({
      kind: "mail.failed", severity: "attention", count: failed, tab: "mail",
      title: bi(`${pluriel(failed, "courriel n’est pas parti", "courriels ne sont pas partis")} cette semaine`, `${plural(failed, "email")} could not be sent this week`),
      detail: bi("Les personnes concernées n’ont pas reçu leur code ou leur réponse.", "The people concerned did not receive their code or their answer."),
    });
  }
  const rank = { urgent: 0, attention: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

async function picture(ctx: Ctx): Promise<Picture> {
  return {
    settings: await ctx.settings(),
    waiting: await ctx.db.find("applications", { status: { in: ["pending", "info_requested"] } }),
    licenses: await ctx.db.find("licenses"),
    people: await ctx.db.find("people"),
    documents: await ctx.db.find("documents"),
    open: await ctx.db.find("messages", { status: "open" }, { orderBy: [["created_at", "asc"]] }),
    alerts: await ctx.db.find("events", { severity: "alert", at: { gt: new Date(ctx.now - 7 * DAY).toISOString() } }, { orderBy: [["seq", "desc"]], limit: 50 }),
  };
}

export async function overview(ctx: Ctx): Promise<Overview & { digest: Digest | null }> {
  const p = await picture(ctx);
  const now = ctx.now;
  const live = p.licenses.map((l) => effectiveStatus(l, ctx.iso));
  const since = (days: number) => new Date(now - days * DAY).toISOString();
  // The database does the counting, from the log: what comes back is a few lines, however long the log has grown.
  // Opens and sign-ins, day by day, for the last two weeks.
  const perDay = new Map<string, { opens: number; signins: number }>();
  for (let i = 13; i >= 0; i--) perDay.set(since(i).slice(0, 10), { opens: 0, signins: 0 });
  const firstDay = `${[...perDay.keys()][0]}T00:00:00.000Z`;
  for (const g of await ctx.db.group("events", "at:day", { action: { in: OPENINGS }, at: { gte: firstDay } })) if (perDay.has(g.key)) perDay.get(g.key)!.opens = g.count;
  for (const g of await ctx.db.group("events", "at:day", { action: "auth.signin", actor_type: "guest", at: { gte: firstDay } })) if (perDay.has(g.key)) perDay.get(g.key)!.signins = g.count;
  const opens7d = await ctx.db.count("events", { action: { in: OPENINGS }, at: { gt: since(7) } });
  // Who read the most this month: by how many different documents, then by how often.
  const byId = new Map(p.people.map((x) => [x.id, x]));
  const engagement = (await ctx.db.group("events", "actor_id", { action: { in: OPENINGS }, at: { gt: since(30) } }, { distinct: "target_id" }))
    .filter((g) => byId.has(g.key))
    .sort((a, b) => b.distinct - a.distinct || b.count - a.count)
    .slice(0, 8)
    .map((g) => ({ personId: g.key, name: byId.get(g.key)!.name || byId.get(g.key)!.email, company: byId.get(g.key)!.company, opens: g.count, documents: g.distinct, lastSeenAt: byId.get(g.key)!.last_seen_at }));

  const owner = p.people.find((x) => x.email === ctx.config.ownerEmail);
  const ownerAuth = owner ? await ctx.db.get("owner_auth", { person_id: owner.id }) : null;
  const pending = p.waiting.filter((a) => a.status === "pending");
  const stored = p.documents.filter((d) => d.stored === 1).length;
  return {
    counts: {
      pending: pending.length,
      highPending: pending.filter((a) => bandOf(aged(a.priority, a.priority_source, a.verified_at, now, p.settings.priority), p.settings.priority) === "high").length,
      infoRequested: p.waiting.length - pending.length,
      activeLicenses: live.filter((s) => s === "active").length,
      issuedLicenses: live.filter((s) => s === "issued").length,
      expiringSoon: p.licenses.filter((l, i) => live[i] === "active" && l.expires_at && Date.parse(l.expires_at) - now <= 7 * DAY).length,
      openQuestions: p.open.length,
      people: p.people.filter((x) => x.role !== "owner").length,
      documents: stored,
      opens7d,
      alerts7d: p.alerts.length,
    },
    insights: await findInsights(ctx, p),
    readiness: {
      server: !ctx.config.demo,
      mail: Boolean(ctx.deps.mailer),
      ownerTwoFactor: Boolean(ownerAuth?.enabled_at),
      termsWritten: p.settings.agreements.terms.version !== SAMPLE_VERSION,
      ndaWritten: p.settings.agreements.nda.version !== SAMPLE_VERSION,
      licenseTypes: await ctx.db.count("license_types", { archived: 0 }),
      documents: stored,
      ai: ctx.deps.llm?.name ?? "",
      // Two missed runs in a row are a delay; an hour without any is a schedule that is not set up.
      schedule: ctx.config.demo || ctx.now - Date.parse(await readNote(ctx.db, "swept_at", "1970-01-01T00:00:00.000Z")) < 3_600_000,
    },
    activity: [...perDay.entries()].map(([day, v]) => ({ day, ...v })),
    engagement,
    digest: await lastDigest(ctx),
  };
}

/** Asks the AI to read the situation and say what to deal with first. */
export async function digest(ctx: Ctx): Promise<Digest> {
  const p = await picture(ctx);
  const now = ctx.now;
  const facts = {
    today: ctx.iso.slice(0, 10),
    queue: p.waiting
      .map((a) => ({ reference: a.reference, name: a.name, company: a.company, category: a.category, priority: aged(a.priority, a.priority_source, a.verified_at, now, p.settings.priority), waitingDays: days(a.verified_at, now), status: a.status }))
      .sort((a, b) => b.priority - a.priority)
      .slice(0, 15),
    licensesEnding: p.licenses
      .filter((l) => effectiveStatus(l, ctx.iso) === "active" && l.expires_at && Date.parse(l.expires_at) - now <= 14 * DAY)
      .map((l) => ({ number: l.number, holder: l.holder_name || l.email, daysLeft: Math.ceil((Date.parse(l.expires_at!) - now) / DAY), lastVisitDaysAgo: days(l.last_seen_at, now) }))
      .slice(0, 15),
    alerts: (await ctx.db.find("events", { severity: { in: ["alert", "warning"] }, at: { gt: new Date(now - 7 * DAY).toISOString() } }, { orderBy: [["seq", "desc"]], limit: 15 })).map((e) => ({ what: e.action, about: e.target || e.actor, day: e.at.slice(0, 10) })),
  };
  return writeDigest(ctx, await findInsights(ctx, p), facts);
}

/** The owner's regular summary by email: what the list of things needing attention says, when there is anything on it. */
export async function mailDigestIfDue(ctx: Ctx): Promise<void> {
  const settings = await ctx.settings();
  if (settings.mail.digest === "off") return;
  const every = settings.mail.digest === "daily" ? DAY : 7 * DAY;
  const last = await readNote<string | null>(ctx.db, "digest_mailed_at", null);
  if (last && ctx.now - Date.parse(last) < every - 3_600_000) return;
  await writeNote(ctx.db, "digest_mailed_at", ctx.iso, ctx.iso);
  const insights = (await findInsights(ctx, await picture(ctx))).filter((i) => i.severity !== "info" || i.kind.startsWith("queue."));
  if (!insights.length) return;
  const lang = settings.mail.ownerLang;
  await sendMail(ctx, "owner.digest", ctx.config.ownerEmail, lang, { lines: insights.map((i) => `• ${pick(lang, i.title)}. ${pick(lang, i.detail)}`), link: link(ctx.config, "access") });
}

/* ----------------------------------------------------------------- People */

export async function listPeople(ctx: Ctx): Promise<Person[]> {
  const people = await ctx.db.find("people", {}, { orderBy: [["created_at", "desc"]] });
  const licenses = await ctx.db.find("licenses");
  const applications = await ctx.db.find("applications", { status: { ne: "unverified" } });
  const opens = new Map((await ctx.db.group("events", "actor_id", { action: { in: OPENINGS } })).map((g) => [g.key, g.count]));
  const rank = { active: 0, issued: 1, suspended: 2, expired: 3, revoked: 4 };
  return people.map((p) => {
    const own = licenses
      .filter((l) => l.person_id === p.id || l.email === p.email)
      .map((l) => ({ l, status: effectiveStatus(l, ctx.iso) }))
      .sort((a, b) => rank[a.status] - rank[b.status] || b.l.issued_at.localeCompare(a.l.issued_at))[0];
    return {
      id: p.id, email: p.email, name: p.name, company: p.company, title: p.title, lang: asLang(p.lang), role: p.email === ctx.config.ownerEmail ? "owner" : "guest", createdAt: p.created_at, lastSeenAt: p.last_seen_at, blocked: p.blocked === 1, note: p.note,
      termsAcceptedAt: p.terms_at, ndaAcceptedAt: p.nda_at,
      license: own ? { id: own.l.id, number: own.l.number, status: own.status, level: own.l.level as 1 | 2 | 3, expiresAt: own.l.expires_at } : null,
      opens: opens.get(p.id) ?? 0, applications: applications.filter((a) => a.email === p.email).length,
    };
  });
}

/** How long a visit may go without a sign of life before it counts as over: the idle time a license gives by default. */
const VISIT_IDLE_MS = 60 * 60_000;

/**
 * One person's time in the room, from the log alone. A visit starts at a
 * sign-in and ends at the sign-out; when they left without signing out, it
 * ends at the last thing they did (the time a reading was reported counts).
 * Time spent with a document is what the reader's page reported.
 */
export async function personActivity(ctx: Ctx): Promise<PersonActivity> {
  const person = await ctx.db.get("people", { id: ctx.params.id });
  if (!person) throw refuse.notFound();
  const events = await ctx.db.find("events", { actor_id: person.id }, { orderBy: [["seq", "asc"]] });
  type Visit = PersonActivity["visits"][number] & { opened: Set<string> };
  const visits: Visit[] = [];
  let open: Visit | null = null;
  const close = (end: string, ended: Visit["ended"]) => {
    if (!open) return;
    open.end = end;
    open.ended = ended;
    open.seconds = Math.max(0, Math.round((Date.parse(end) - Date.parse(open.start)) / 1000));
    visits.push(open);
    open = null;
  };
  const docs = new Map<string, PersonActivity["documents"][number]>();
  for (const e of events) {
    if (e.action === "auth.signin") {
      if (open) close((open as Visit).end, "idle");
      open = { start: e.at, end: e.at, seconds: 0, ended: "ongoing", documents: 0, opened: new Set() };
      continue;
    }
    if (open) {
      const current: Visit = open;
      // A visit long gone quiet is over, even if no sign-in followed it.
      if (Date.parse(e.at) - Date.parse(current.end) > VISIT_IDLE_MS) close(current.end, "idle");
      else current.end = e.at;
    }
    if (e.action === "auth.signout") {
      close(e.at, "signout");
      continue;
    }
    if (e.target_type !== "document" || !["document.opened", "document.downloaded", "document.read"].includes(e.action)) continue;
    const doc = docs.get(e.target_id) ?? { id: e.target_id, name: e.target, opens: 0, downloads: 0, seconds: 0, lastAt: e.at };
    if (e.action === "document.opened") doc.opens++;
    if (e.action === "document.downloaded") doc.downloads++;
    if (e.action === "document.read") {
      const seconds = parse<{ seconds?: unknown }>(e.detail, {}).seconds;
      if (typeof seconds === "number" && Number.isFinite(seconds)) doc.seconds += Math.max(0, seconds);
    }
    doc.lastAt = e.at;
    docs.set(doc.id, doc);
    if (open) (open as Visit).opened.add(doc.id);
  }
  if (open) close((open as Visit).end, ctx.now - Date.parse((open as Visit).end) > VISIT_IDLE_MS ? "idle" : "ongoing");
  const all = visits.map(({ opened, ...v }) => ({ ...v, documents: opened.size }));
  const documents = [...docs.values()].sort((a, b) => b.seconds - a.seconds || b.opens - a.opens || b.lastAt.localeCompare(a.lastAt));
  return {
    visits: all.reverse().slice(0, 20),
    roomSeconds: all.reduce((sum, v) => sum + v.seconds, 0),
    readSeconds: documents.reduce((sum, d) => sum + d.seconds, 0),
    documents,
  };
}

/** Changes the owner's note on a person, or blocks them: a blocked person is signed out everywhere and can neither sign in nor apply. */
export async function patchPerson(ctx: Ctx): Promise<Person> {
  const person = await ctx.db.get("people", { id: ctx.params.id });
  if (!person) throw refuse.notFound();
  const check = new Check();
  const body = isRecord(ctx.body) ? ctx.body : {};
  const patch: Partial<PersonRow> = {};
  if (typeof body.note === "string") patch.note = check.text(body, "note", { max: LIMITS.note, lines: true });
  if (typeof body.blocked === "boolean") {
    if (person.email === ctx.config.ownerEmail) throw refuse.conflict("the owner cannot be blocked");
    patch.blocked = body.blocked ? 1 : 0;
  }
  if (!check.ok) throw refuse.invalid(check.fields);
  if (Object.keys(patch).length) await ctx.db.update("people", { id: person.id }, patch);
  if (patch.blocked !== undefined && patch.blocked !== person.blocked) {
    if (patch.blocked) await endSessions(ctx, { person_id: person.id });
    await logEvent(ctx, { action: patch.blocked ? "person.blocked" : "person.unblocked", severity: "notice", target: { type: "person", id: person.id, label: person.email } });
  }
  return (await listPeople(ctx)).find((p) => p.id === person.id)!;
}

/**
 * Erases a person: their sessions, their requests, their questions, their
 * details. Their licenses are withdrawn and no longer name them. The log
 * keeps its entries, which is what makes it a log; they age out with the
 * retention the owner set.
 */
export async function erasePerson(ctx: Ctx): Promise<{ ok: true }> {
  const person = await ctx.db.get("people", { id: ctx.params.id });
  if (!person) throw refuse.notFound();
  if (person.email === ctx.config.ownerEmail) throw refuse.conflict("the owner cannot be erased");
  await ctx.db.remove("sessions", { person_id: person.id });
  await ctx.db.remove("applications", { email: person.email });
  await ctx.db.remove("messages", { person_id: person.id });
  const anonymous = { email: null, person_id: null, holder_name: "", holder_company: "", note: "" };
  for (const l of [...(await ctx.db.find("licenses", { person_id: person.id })), ...(await ctx.db.find("licenses", { email: person.email }))]) {
    await ctx.db.update("licenses", { id: l.id }, { ...anonymous, ...(["issued", "active", "suspended"].includes(l.status) && { status: "revoked", revoked_at: ctx.iso, reason: "holder erased" }) });
  }
  await ctx.db.remove("people", { id: person.id });
  await logEvent(ctx, { action: "person.erased", severity: "notice", target: { type: "person", id: person.id, label: "" } });
  return { ok: true };
}

/* ------------------------------------------------------------------- Mail */

export async function listMail(ctx: Ctx): Promise<MailItem[]> {
  const rows = await ctx.db.find("mail", {}, { orderBy: [["at", "desc"], ["id", "desc"]], limit: 200 });
  return rows.map((m) => ({ id: m.id, at: m.at, to: m.to_email, kind: m.kind as MailItem["kind"], lang: asLang(m.lang), subject: m.subject, text: m.body, status: m.status as MailItem["status"], error: m.error }));
}

/* --------------------------------------------------------------- Settings */

export const getSettings = (ctx: Ctx) => ctx.settings();

export async function putSettings(ctx: Ctx): Promise<AccessSettings> {
  await ensureSeed(ctx);
  const { settings, check } = readSettings(ctx.body);
  // What a setting points at has to exist.
  if (settings.licenses.defaultTypeId && !(await ctx.db.get("license_types", { id: settings.licenses.defaultTypeId }))) check.fail("licenses.defaultTypeId", "choice");
  for (const [i, invitation] of settings.priority.invitations.entries()) {
    if (invitation.autoApproveTypeId && !(await ctx.db.get("license_types", { id: invitation.autoApproveTypeId, archived: 0 }))) check.fail(`priority.invitations.${i}.autoApproveTypeId`, "choice");
  }
  if (!check.ok) throw refuse.invalid(check.fields);
  const before = await loadSettings(ctx.db, ctx.config.secret);
  await saveSettings(ctx, settings);
  const changed = (Object.keys(settings) as (keyof AccessSettings)[]).filter((k) => JSON.stringify(settings[k]) !== JSON.stringify(before[k]));
  if (changed.length) await logEvent(ctx, { action: "settings.changed", target: { type: "settings", id: "access", label: changed.join(", ") }, detail: { sections: changed.join(",") } });
  return settings;
}
