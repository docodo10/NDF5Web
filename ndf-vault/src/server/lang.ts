import type { Bi, Lang } from "../access/contract";

/** One text in the reader's language. French first, as everywhere in this project; English second. */
export const tr = (lang: Lang, fr: string, en: string): string => (lang === "fr" ? fr : en);

/** A text kept in both languages. */
export const bi = (fr: string, en: string): Bi => ({ fr, en });

/** The owner's text in the reader's language; the other language when that one was left empty. */
export const pick = (lang: Lang, text: Bi | null | undefined): string => (!text ? "" : lang === "fr" ? text.fr || text.en : text.en || text.fr);

const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]; // i18n-ok: paired with MONTHS_EN
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "November 28, 2026" or "28 novembre 2026", from an instant, in UTC. */
export function formatDay(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = d.getUTCDate();
  return lang === "fr" ? `${day === 1 ? "1er" : day} ${MONTHS_FR[d.getUTCMonth()]} ${d.getUTCFullYear()}` : `${MONTHS_EN[d.getUTCMonth()]} ${day}, ${d.getUTCFullYear()}`;
}
