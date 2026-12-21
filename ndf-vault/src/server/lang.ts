import type { Bi, Lang } from "../access/contract";

/** One text in the reader's language. French first, as everywhere in this project; English second. */
export const tr = (lang: Lang, fr: string, en: string): string => (lang === "fr" ? fr : en);

/** A text kept in both languages. */
export const bi = (fr: string, en: string): Bi => ({ fr, en });

/** The owner's text in the reader's language; the other language when that one was left empty. */
export const pick = (lang: Lang, text: Bi | null | undefined): string => (!text ? "" : lang === "fr" ? text.fr || text.en : text.en || text.fr);

const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]; // i18n-ok: paired with MONTHS_EN
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The room keeps New York time, as the owner asked: the day a license is issued is the day it is there, not the day it is in Greenwich. */
export const ROOM_TIME_ZONE = "America/New_York";

/** The calendar day of an instant where the owner is, as the numbers of licenses and requests carry it: "20261219", year, month, day, with nothing between. */
export function roomDay(now: number): string {
  try {
    // The Canadian form of a date is year, month, day.
    return new Intl.DateTimeFormat("en-CA", { timeZone: ROOM_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now)).replace(/\D/g, "");
  } catch {
    return new Date(now).toISOString().slice(0, 10).replace(/\D/g, "");
  }
}

/** "November 28, 2026" or "28 novembre 2026", from an instant: the day it is in New York. */
export function formatDay(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const numbers = roomDay(d.getTime());
  const [year, month, day] = [Number(numbers.slice(0, 4)), Number(numbers.slice(4, 6)), Number(numbers.slice(6, 8))];
  return lang === "fr" ? `${day === 1 ? "1er" : day} ${MONTHS_FR[month - 1]} ${year}` : `${MONTHS_EN[month - 1]} ${day}, ${year}`;
}
