/**
 * A license in plain words: who holds it, what it opens, when it ends, and
 * what a change to its time would do. The console says these things in
 * several places (the list, the opened license, the dialogs); they are
 * written once here so that it always says them the same way.
 *
 * Time is the subtle part. A license counts either from the day it was
 * issued or from its holder's first sign-in. One that waits for a first
 * sign-in has no end date yet, only a number of days and, often, a deadline
 * to start. The rules below follow the server's (`src/server/licenses.ts`,
 * `effectiveStatus` in `src/server/auth.ts`).
 */
import type { License, LicenseTerms, LicenseTiming, LogEntry } from "@/access/contract";
import { durationText, formatDay, formatInstant, fromNow, levelLabel, ROOM_PROTECTION } from "@/lib/access/texts";
import { t } from "@/lib/i18n";

const HOUR = 3_600_000;
const DAY = 86_400_000;
/** A license with this many days left or fewer is "ending soon", as in the owner's overview. */
const SOON_DAYS = 7;

/* ----------------------------------------------------------------- Holder */

/**
 * "key": handed out as a key that nobody has redeemed. "erased": the person
 * who held it was erased, which leaves the license without a name or an
 * address.
 */
export type HolderKind = "person" | "key" | "erased";

export function holderKind(l: Pick<License, "email" | "byKey" | "activatedAt">): HolderKind {
  if (l.email) return "person";
  return l.byKey && !l.activatedAt ? "key" : "erased";
}

/** The first line of a license in a list: a name, else an address, else what stands in for one. */
export function holderName(l: License): string {
  const kind = holderKind(l);
  if (kind === "person") return l.holderName || l.email || "";
  if (kind === "erased") return t("Titulaire effacé", "Holder erased");
  // "Not yet" would promise something for a key that can no longer be used.
  return l.status === "issued" || l.status === "suspended" ? t("Clé, pas encore utilisée", "Key, not yet used") : t("Clé, jamais utilisée", "Key, never used");
}

/** The second line: address and company, or how to tell one key from another. */
export function holderDetail(l: License): string {
  const kind = holderKind(l);
  if (kind === "key") return l.keyHint ? t(`Clé se terminant par ${l.keyHint}`, `Key ending in ${l.keyHint}`) : "";
  if (kind === "erased") return "";
  return [l.holderName ? l.email : "", l.holderCompany].filter(Boolean).join(" · ");
}

/** What the search box looks through. */
export function searchText(l: License): string {
  return [l.number, l.holderName, l.email ?? "", l.holderCompany, l.keyHint ?? "", l.typeName.en, l.typeName.fr].join(" ");
}

/** Lowercase, without accents: "Élise" is found by typing "elise". */
export const fold = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/* ------------------------------------------------------------------- Time */

/**
 * True while the count has not started: the license runs from a first
 * sign-in that has not happened, and nobody set an end date by hand. The
 * server uses the same test to decide what "more days" means.
 */
export const isWaiting = (l: Pick<License, "activatedAt" | "starts" | "expiresAt">) => !l.activatedAt && l.starts === "activation" && !l.expiresAt;

const past = (iso: string | null, now: number): iso is string => iso !== null && Date.parse(iso) <= now;
const ahead = (iso: string | null, now: number): iso is string => iso !== null && Date.parse(iso) > now;

/** "in 12 days". Within the hour, `fromNow` says "just now", which reads wrong for something still to come. */
export function fromNowAhead(iso: string, now = Date.now()): string {
  const ms = Date.parse(iso) - now;
  return ms > 0 && ms < HOUR ? t("dans moins d’une heure", "in less than an hour") : fromNow(iso, now);
}

/** Whether the time has run out for a license on hold: nothing marks it "ended" while it is suspended, yet it will be the moment it is resumed. */
export function ranOutOnHold(l: License, now = Date.now()): boolean {
  return l.status === "suspended" && (past(l.expiresAt, now) || (!l.activatedAt && past(l.activateBy, now)));
}

/** A deadline to start only matters while the license is unused, and only if it comes before the end. */
function deadlineAhead(l: License, now: number): string | null {
  if (l.activatedAt || !ahead(l.activateBy, now)) return null;
  if (l.expiresAt && Date.parse(l.expiresAt) <= Date.parse(l.activateBy)) return null;
  return l.activateBy;
}

export interface EndsCell {
  main: string;
  sub: string;
  /** "soon": a week or less left. "over": time has run out. "quiet": nothing is counting. */
  tone: "plain" | "soon" | "over" | "quiet";
  /** The exact moment behind `main`, for a tooltip. */
  exact: string;
}

/** The "Ends" column of the list: a few words, and one more line when something else matters. */
export function endsCell(l: License, now = Date.now()): EndsCell {
  if (l.status === "revoked") return { main: l.revokedAt ? t(`Retirée le ${formatDay(l.revokedAt)}`, `Withdrawn on ${formatDay(l.revokedAt)}`) : "—", sub: "", tone: "quiet", exact: formatInstant(l.revokedAt) };
  if (past(l.expiresAt, now)) {
    return { main: t(`Terminée ${fromNow(l.expiresAt, now)}`, `Ended ${fromNow(l.expiresAt, now)}`), sub: l.activatedAt ? formatDay(l.expiresAt) : t("Jamais utilisée", "Never used"), tone: "over", exact: formatInstant(l.expiresAt) };
  }
  if (!l.activatedAt && past(l.activateBy, now)) {
    return { main: t("Éteinte sans avoir servi", "Lapsed unused"), sub: t(`Date limite : ${formatDay(l.activateBy)}`, `Deadline: ${formatDay(l.activateBy)}`), tone: "over", exact: formatInstant(l.activateBy) };
  }
  const deadline = deadlineAhead(l, now);
  const start = deadline ? t(`À utiliser avant le ${formatDay(deadline)}`, `To be used by ${formatDay(deadline)}`) : "";
  if (l.expiresAt) {
    const soon = Date.parse(l.expiresAt) - now <= SOON_DAYS * DAY;
    return { main: fromNowAhead(l.expiresAt, now), sub: start || formatDay(l.expiresAt), tone: soon ? "soon" : "plain", exact: formatInstant(l.expiresAt) };
  }
  // Nothing is counting yet, or nothing ever will.
  return { main: durationText(isWaiting(l) ? l.durationDays : null, l.starts), sub: start, tone: "quiet", exact: "" };
}

export interface TimeStory {
  /** The one line that answers "until when?". */
  headline: string;
  /** "in 12 days", when there is a date ahead. */
  countdown: string;
  lines: string[];
  tone: "plain" | "soon" | "over";
}

/** When a license ends, told in full for the opened license. */
export function timeStory(l: License, now = Date.now()): TimeStory {
  const key = holderKind(l) === "key";
  const firstUse = key ? t("la première utilisation de la clé", "the first use of the key") : t("la première connexion de son titulaire", "its holder’s first sign-in");
  const revive = t("Lui redonner du temps la remet en service.", "Giving it more time puts it back in force.");

  if (l.status === "revoked") {
    return { headline: l.revokedAt ? t(`Retirée le ${formatInstant(l.revokedAt)}`, `Withdrawn on ${formatInstant(l.revokedAt)}`) : t("Retirée", "Withdrawn"), countdown: "", lines: [t("C’est définitif : elle ne peut être ni prolongée ni remise en service.", "This is final: it cannot be extended or resumed.")], tone: "over" };
  }

  const lines: string[] = [];
  // A hold does not stop the clock: the server leaves the dates of a suspended license where they are.
  if (l.status === "suspended" && (Boolean(l.expiresAt) || (!l.activatedAt && Boolean(l.activateBy)))) lines.push(t("Le temps continue de courir pendant la pause.", "Time keeps running while it is on hold."));

  // Time that has run out, whether or not anything has marked the license as ended.
  if (past(l.expiresAt, now)) {
    if (!l.activatedAt) lines.push(t("Elle n’a jamais été utilisée.", "It was never used."));
    lines.push(l.status === "suspended" ? t("À la reprise, elle apparaîtra comme terminée tant que vous ne lui redonnez pas de temps.", "Once resumed, it will show as ended until you give it more time.") : revive);
    return { headline: t(`Terminée le ${formatInstant(l.expiresAt)}`, `Ended on ${formatInstant(l.expiresAt)}`), countdown: fromNow(l.expiresAt, now), lines, tone: "over" };
  }
  if (!l.activatedAt && past(l.activateBy, now)) {
    lines.push(
      key
        ? t(`Personne n’a utilisé la clé avant la date limite, le ${formatInstant(l.activateBy)}.`, `Nobody used the key by the deadline, ${formatInstant(l.activateBy)}.`)
        : t(`Son titulaire ne s’est pas connecté avant la date limite, le ${formatInstant(l.activateBy)}.`, `Its holder did not sign in by the deadline, ${formatInstant(l.activateBy)}.`),
    );
    lines.push(l.status === "suspended" ? t("À la reprise, elle apparaîtra comme terminée tant que vous ne lui redonnez pas de temps.", "Once resumed, it will show as ended until you give it more time.") : revive);
    return { headline: t("Éteinte sans avoir servi", "Lapsed without being used"), countdown: "", lines, tone: "over" };
  }

  const deadline = deadlineAhead(l, now);
  const startBy = deadline
    ? key
      ? t(`La clé doit être utilisée avant le ${formatInstant(deadline)} (${fromNowAhead(deadline, now)}) ; passé ce délai, la licence s’éteint.`, `The key must be used by ${formatInstant(deadline)} (${fromNowAhead(deadline, now)}); after that the license lapses.`)
      : t(`Son titulaire doit se connecter une première fois avant le ${formatInstant(deadline)} (${fromNowAhead(deadline, now)}) ; passé ce délai, la licence s’éteint.`, `Its holder must sign in a first time by ${formatInstant(deadline)} (${fromNowAhead(deadline, now)}); after that the license lapses.`)
    : "";
  const noDeadline = l.activatedAt || l.activateBy ? "" : t("Aucun délai pour commencer à s’en servir.", "There is no deadline to start using it.");

  if (l.expiresAt) {
    const soon = Date.parse(l.expiresAt) - now <= SOON_DAYS * DAY;
    if (!l.activatedAt) lines.push(t("Pas encore utilisée. Cette date vaut qu’elle soit utilisée ou non d’ici là.", "Not used yet. This date holds whether or not it is used by then."));
    if (startBy) lines.push(startBy);
    return { headline: t(`Se termine le ${formatInstant(l.expiresAt)}`, `Ends on ${formatInstant(l.expiresAt)}`), countdown: fromNowAhead(l.expiresAt, now), lines, tone: soon ? "soon" : "plain" };
  }

  if (isWaiting(l) && l.durationDays) {
    lines.push(t(`Pas encore utilisée : le compte commence à ${firstUse}.`, `Not used yet: the count starts at ${firstUse}.`));
    lines.push(startBy || noDeadline);
    return { headline: durationText(l.durationDays, "activation"), countdown: "", lines: lines.filter(Boolean), tone: "plain" };
  }

  if (!l.activatedAt) lines.push(t("Pas encore utilisée.", "Not used yet."));
  lines.push(startBy || noDeadline);
  lines.push(t("Elle reste en service jusqu’à ce que vous la suspendiez ou la retiriez.", "It stays in force until you suspend or withdraw it."));
  return { headline: durationText(null, l.starts), countdown: "", lines: lines.filter(Boolean), tone: "plain" };
}

/* ------------------------------------------------------- Changing the time */

export type TimeChoice = { mode: "days"; days: number } | { mode: "until"; until: string } | { mode: "none" };

/** "More days" only means something for a license that has an end, or a number of days waiting to start. */
export const canAddDays = (l: License) => l.status !== "revoked" && (Boolean(l.expiresAt) || (isWaiting(l) && Boolean(l.durationDays)));
/** Removing the end: when there is one to remove, or a license to bring back without one. */
export const canRemoveEnd = (l: License) => l.status !== "revoked" && (l.status === "expired" || Boolean(l.expiresAt) || Boolean(l.durationDays));
/** The server writes to the holder about a change of time only once they have used the license. */
export const canTellAboutTime = (l: License) => Boolean(l.email && l.activatedAt);
/** A reminder is about an end date, and goes to someone who is in. */
export const canRemind = (l: License) => l.status === "active" && Boolean(l.email) && Boolean(l.expiresAt);

/** The last moment of a day picked in a date field, in this device's time: "until the 12th" includes the 12th. */
export function endOfDay(day: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const at = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59, 999);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** A moment as a date field wants it: "2026-12-12", in this device's time. */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export interface TimeOutcome {
  /** What the license will be once the change is made, in sentences. */
  lines: string[];
  /** The new end, when the change gives one. */
  until: string | null;
  /** True when the new end comes before the one in force: access gets shorter. */
  shorter: boolean;
}

/** What a change of time will do to a license, said before it is made. Follows `extendLicense` on the server. */
export function timeOutcome(l: License, choice: TimeChoice, now = Date.now()): TimeOutcome {
  const key = holderKind(l) === "key";
  const firstUse = key ? t("la première utilisation de la clé", "the first use of the key") : t("la première connexion de son titulaire", "its holder’s first sign-in");
  const lines: string[] = [];
  let until: string | null = null;
  let shorter = false;
  const current = ahead(l.expiresAt, now) ? l.expiresAt : null;

  if (choice.mode === "days") {
    if (isWaiting(l)) {
      const total = (l.durationDays ?? 0) + choice.days;
      lines.push(t(`Elle durera ${total} jours à compter de ${firstUse}, au lieu de ${l.durationDays ?? 0}.`, `It will last ${total} days from ${firstUse}, instead of ${l.durationDays ?? 0}.`));
    } else if (current) {
      until = new Date(Date.parse(current) + choice.days * DAY).toISOString();
      lines.push(t(`Elle se terminera le ${formatInstant(until)}, au lieu du ${formatInstant(current)}.`, `It will end on ${formatInstant(until)}, instead of ${formatInstant(current)}.`));
    } else {
      until = new Date(now + choice.days * DAY).toISOString();
      lines.push(t(`Son temps est écoulé : les jours comptent à partir de maintenant. Elle se terminera le ${formatInstant(until)}.`, `Its time has run out: the days count from now. It will end on ${formatInstant(until)}.`));
    }
  } else if (choice.mode === "until") {
    until = choice.until;
    shorter = current !== null && Date.parse(until) < Date.parse(current);
    lines.push(t(`Elle se terminera le ${formatInstant(until)}.`, `It will end on ${formatInstant(until)}.`));
    if (shorter) lines.push(t("C’est plus tôt que la fin actuelle : l’accès est raccourci.", "This is earlier than the current end: access gets shorter."));
    if (!l.activatedAt) lines.push(t("Cette date vaut quel que soit le moment de la première utilisation.", "This date holds whenever the license is first used."));
  } else {
    lines.push(t("Elle n’aura plus de date de fin : elle reste en service jusqu’à ce que vous la suspendiez ou la retiriez.", "It will have no end date: it stays in force until you suspend or withdraw it."));
  }

  // Every change of time also lifts the deadline to start: the server clears it.
  if (!l.activatedAt && l.activateBy) lines.push(t("Son délai pour commencer est levé : elle attendra aussi longtemps qu’il le faut.", "Its deadline to start is lifted: it will wait as long as it takes."));
  if (l.status === "expired") lines.push(l.activatedAt ? t("Elle revient en service : son titulaire peut de nouveau entrer.", "It comes back in force: its holder can come in again.") : t("Elle redevient utilisable.", "It can be used again."));
  if (l.status === "suspended") lines.push(t("Elle reste en pause tant que vous ne la remettez pas en service.", "It stays on hold until you resume it."));
  return { lines, until, shorter };
}

/* ------------------------------------------------------------------ Terms */

/** Minutes of idle time, as a person says them. */
export const idleText = (minutes: number) => (minutes % 60 === 0 ? t(`${minutes / 60} h`, `${minutes / 60} h`) : t(`${minutes} minutes`, `${minutes} minutes`));

/** What must be accepted before entering. */
export function agreementsText(terms: Pick<LicenseTerms, "requireTerms" | "requireNda">): string {
  if (terms.requireTerms && terms.requireNda) return t("Conditions d’accès et entente de confidentialité", "Terms of access and confidentiality agreement");
  if (terms.requireTerms) return t("Conditions d’accès", "Terms of access");
  if (terms.requireNda) return t("Entente de confidentialité", "Confidentiality agreement");
  return t("Rien", "Nothing");
}

/** The essentials of what a license opens, on one line. */
export const termsLine = (terms: Pick<LicenseTerms, "level" | "protection">) => `${levelLabel(terms.level)} · ${ROOM_PROTECTION[terms.protection]}`;

/** The deadline to start of a type, in words. */
export const startWithinText = (timing: Pick<LicenseTiming, "activateWithinDays">) =>
  timing.activateWithinDays ? t(`À utiliser dans les ${timing.activateWithinDays} jours suivant l’émission`, `To be first used within ${timing.activateWithinDays} days of being issued`) : t("Aucun délai pour commencer", "No deadline to start");

/* ---------------------------------------------------------------- History */

const CHANGED: Record<string, () => string> = {
  level: () => t("niveau", "level"),
  folders: () => t("dossiers", "folders"),
  protection: () => t("protection des documents", "document protection"),
  allowDownload: () => t("téléchargement", "downloads"),
  maxDevices: () => t("nombre d’appareils", "number of devices"),
  requireTerms: () => t("conditions d’accès", "terms of access"),
  requireNda: () => t("entente de confidentialité", "confidentiality agreement"),
  idleMinutes: () => t("délai d’inactivité", "idle time"),
};

/** What an entry of a license's history adds to its name: what changed, until when, how many devices. Empty when there is nothing worth adding. */
export function historyDetail(entry: LogEntry): string {
  const d = entry.detail;
  switch (entry.action) {
    case "license.changed":
      return typeof d.changed === "string" && d.changed ? t(`Modifié : ${d.changed.split(",").map((k) => CHANGED[k]?.() ?? k).join(", ")}`, `Changed: ${d.changed.split(",").map((k) => CHANGED[k]?.() ?? k).join(", ")}`) : "";
    case "license.extended":
      if (typeof d.until === "string" && d.until) return t(`Nouvelle fin : ${formatInstant(d.until)}`, `New end: ${formatInstant(d.until)}`);
      if (typeof d.days === "number") return t(`Durée : ${d.days} jours à compter de la première connexion`, `Length: ${d.days} days from the first sign-in`);
      return t("Sans date de fin", "No end date");
    case "license.activated":
      return typeof d.expiresAt === "string" && d.expiresAt ? t(`Fin fixée au ${formatInstant(d.expiresAt)}`, `End set to ${formatInstant(d.expiresAt)}`) : "";
    case "license.suspended":
    case "license.revoked":
      return typeof d.sessionsEnded === "number" && d.sessionsEnded > 0 ? devicesOut(d.sessionsEnded) : "";
    case "license.devices_ended":
      return typeof d.ended === "number" ? devicesOut(d.ended) : "";
    case "license.reminded":
      return typeof d.daysLeft === "number" ? t(`${d.daysLeft} jour${d.daysLeft > 1 ? "s" : ""} avant la fin`, `${d.daysLeft} day${d.daysLeft === 1 ? "" : "s"} before the end`) : "";
    case "license.expired":
      return d.used === false ? t("Jamais utilisée", "Never used") : "";
    default:
      return "";
  }
}

/** "2 devices signed out". */
export const devicesOut = (n: number) => t(`${n} appareil${n > 1 ? "s" : ""} déconnecté${n > 1 ? "s" : ""}`, `${n} device${n === 1 ? "" : "s"} signed out`);
