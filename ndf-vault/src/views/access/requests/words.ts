/**
 * Small readings the request screens share: a category's name, a part of a
 * score said in a few words, what the parts add up to.
 */
import type { AccessSettings, Application, ScorePart } from "@/access/contract";
import { say, SCORE_RULE } from "@/lib/access/texts";
import { count } from "@/lib/format";
import { getLang, t } from "@/lib/i18n";

/** Still in the queue: no decision yet. */
export const isWaiting = (a: Pick<Application, "status">): boolean => a.status === "pending" || a.status === "info_requested";

/** The applicant has answered the owner's last question, and the request is waiting on the owner again. */
export const hasAnswered = (a: Pick<Application, "status" | "thread">): boolean => a.status === "pending" && a.thread.length > 0 && a.thread[a.thread.length - 1].from === "applicant";

/** A category as the owner named it; its stored id when it has since been taken off the form. */
export function categoryLabel(settings: AccessSettings | undefined, id: string): string {
  if (!id) return "";
  const category = settings?.form.categories.find((c) => c.id === id);
  return (category && say(category.label)) || id;
}

/** "+10", "−5": with a true minus sign, as wide as the plus, so that a column of them lines up. */
export const signed = (points: number): string => (points > 0 ? `+${points}` : points < 0 ? `−${-points}` : "0");

/** What a part of the score is called. A rule this screen does not know yet is shown under its own name rather than hidden. */
export const ruleLabel = (part: ScorePart): string => SCORE_RULE[part.rule] ?? part.rule;

/** What the rule saw, in words: the category's name, the domain, the days waited. */
export function ruleNote(part: ScorePart, settings: AccessSettings | undefined): string {
  if (!part.note) return "";
  if (part.rule === "category") return categoryLabel(settings, part.note);
  const n = Number(part.note);
  if (part.rule === "waiting" && Number.isFinite(n)) return t(count(n, "jour"), count(n, "day"));
  if (part.rule === "declinedBefore" && Number.isFinite(n)) return t(`${n} fois`, count(n, "time"));
  return part.note;
}

/**
 * What the parts add up to, and what was cut off to keep the score between
 * 0 and 100: the rules' total is capped before it is stored, so the parts of
 * a very strong or very weak request can add up to more, or less, than its
 * score. Shown as a line of its own, the sum is exact again.
 */
export function scoreSum(application: Pick<Application, "score" | "priority">): { sum: number; kept: number } {
  const sum = application.score.reduce((total, part) => total + part.points, 0);
  return { sum, kept: application.priority - sum };
}

/** The parts that set this request apart from another: everything but the starting point, which is the same for all. */
export const tellingParts = (application: Pick<Application, "score">): ScorePart[] => application.score.filter((part) => part.rule !== "base" && part.points !== 0);

/** A country's name from its two letters, in the language of the interface; the letters themselves when the browser has no name for them. */
export function countryName(code: string): string {
  if (!/^[A-Za-z]{2}$/.test(code)) return code;
  try {
    return new Intl.DisplayNames([getLang() === "fr" ? "fr-CA" : "en"], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/** "Title, Company", with whichever of the two the applicant gave. */
export const roleLine = (a: Pick<Application, "title" | "company">): string => [a.title, a.company].filter(Boolean).join(", ");
