/**
 * The working copy of the access settings: what the screen edits until the
 * owner saves. The rules about what is sent, what counts as a change, and
 * which of the server's remarks still apply are kept here, apart from the
 * screens, so that every section follows the same ones.
 */
import type { AccessSettings } from "@/access/contract";
import type { AccessApi } from "@/lib/access/client";
import { CUSTOM_MAIL } from "@/server/settings";

/** The sections of the settings screen, in the order they are shown. */
export const SECTIONS = ["entrance", "form", "importance", "licenses", "agreements", "mail", "security", "ai", "signin"] as const;
export type SectionId = (typeof SECTIONS)[number];

/**
 * The longest each text may be and the most a list may hold, as the server
 * checks them. Only used to stop typing or adding at the limit: the server
 * remains the one that decides.
 */
export const MAX = {
  title: 80, intro: 600, closedNote: 300,
  categories: 30, categoryLabel: 80, questions: 12, questionLabel: 200, options: 20, optionLabel: 80,
  domains: 200, invitations: 50, invitationCode: 40, invitationLabel: 80,
  prefix: 12, remindDays: 5,
  version: 40, agreementTitle: 120, agreementText: 20_000,
  fromName: 60, signature: 300, mailSubject: 160, mailIntro: 1500,
} as const;

export const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Whether two values hold the same data, whatever the order their keys were written in. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => same(item, b[i]));
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left).filter((k) => left[k] !== undefined);
  return keys.length === Object.keys(right).filter((k) => right[k] !== undefined).length && keys.every((k) => same(left[k], right[k]));
}

/**
 * What is sent when saving. The working copy keeps a little more than the
 * server does, so that a change of mind loses nothing: the choices of a
 * question switched to free text, a message whose wording was emptied.
 * Nothing here changes the order or the length of a list: the server names
 * what is wrong by position, and the screen finds it by the same position.
 */
export function toPayload(draft: AccessSettings): AccessSettings {
  const custom: AccessSettings["mail"]["custom"] = {};
  for (const kind of CUSTOM_MAIL) {
    const entry = draft.mail.custom[kind];
    if (entry && [entry.subject.en, entry.subject.fr, entry.intro.en, entry.intro.fr].some((text) => text.trim())) custom[kind] = entry;
  }
  return {
    ...draft,
    form: { ...draft.form, questions: draft.form.questions.map((q) => (q.kind === "choice" ? q : { ...q, options: [] })) },
    mail: { ...draft.mail, custom },
  };
}

/** An identifier for something the owner just added. The server accepts letters, digits, "_" and "-". */
export function newId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => (b % 36).toString(36)).join("")}`;
}

/* ----------------------------------------------------- The server's remarks */

/** A save the server refused: what it said about each field, and what it had been sent. */
export interface Refusal {
  fields: Record<string, string>;
  sent: AccessSettings;
}

/**
 * A dotted path, cut into its steps. The kinds of messages have a dot in
 * their own name ("apply.received"), so under "mail.custom" two steps are
 * read as one.
 */
function steps(path: string): string[] {
  const parts = path.split(".");
  return parts[0] === "mail" && parts[1] === "custom" && parts.length >= 4 ? ["mail", "custom", `${parts[2]}.${parts[3]}`, ...parts.slice(4)] : parts;
}

export const valueAt = (root: unknown, path: string): unknown => steps(path).reduce<unknown>((at, key) => (at !== null && typeof at === "object" ? (at as Record<string, unknown>)[key] : undefined), root);

/**
 * What a remark depends on. Usually the field itself; a few rules weigh one
 * field against another, and correcting either one answers the remark.
 */
function dependsOn(path: string, problem: string): string[] {
  if (path === "priority.lowBelow") return [path, "priority.highFrom"];
  if (path === "form.categories") return [path, "form.fields.category"];
  if (/^form\.questions\.\d+\.options$/.test(path)) return [path, path.replace(/options$/, "kind")];
  // A value "already used" stops being so when the other one changes.
  if (problem === "duplicate") return [path.replace(/\.\d+\.[^.]+$/, "")];
  return [path];
}

/**
 * The server's remark on a field, for as long as it still applies: once the
 * owner has changed what the remark was about, it no longer says anything
 * true, and the next save will tell.
 */
export function standingProblem(refusal: Refusal | null, current: AccessSettings, path: string): string {
  const problem = refusal?.fields[path];
  if (!refusal || !problem) return "";
  return dependsOn(path, problem).every((p) => same(valueAt(current, p), valueAt(refusal.sent, p))) ? problem : "";
}

/** The section a remark belongs to; null for one about nothing this screen shows. The rules of importance are stored under "priority". */
export function sectionOf(path: string): SectionId | null {
  const head = path.split(".")[0];
  if (head === "priority") return "importance";
  return (SECTIONS as readonly string[]).includes(head) ? (head as SectionId) : null;
}

/* ------------------------------------------------- Changes not yet saved */

/**
 * Changes left unsaved when the owner goes to look at something else. They
 * are kept for as long as this connection to the server lasts, so that
 * leaving the tab loses nothing; a locked vault or a reloaded page starts
 * from what the server holds.
 */
export interface Kept {
  draft: AccessSettings;
  /** The settings the changes were made from, to notice that they changed elsewhere meanwhile. */
  base: AccessSettings;
}

const kept = new WeakMap<AccessApi, Kept>();

export const keptDraft = {
  read: (api: AccessApi): Kept | null => kept.get(api) ?? null,
  write: (api: AccessApi, value: Kept): void => void kept.set(api, value),
  clear: (api: AccessApi): void => void kept.delete(api),
};
