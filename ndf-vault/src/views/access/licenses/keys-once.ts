/**
 * License keys that were just created and that the owner has not yet said
 * they kept.
 *
 * The server shows a key once, when it is created, and keeps only its hash.
 * From then on this page is the only place the keys exist, until the owner
 * copies or saves them. Kept in the component alone, they would be lost the
 * moment the console moves to another tab, which a swipe back on a phone is
 * enough to do. So they are held here, in memory only and never in storage,
 * until the owner confirms they have them; coming back to the licenses shows
 * them again.
 *
 * They do not stay forever: a few minutes after the licenses screen has
 * gone, they are forgotten, so that a vault left locked does not keep keys
 * in memory.
 */
import type { Bi } from "@/access/contract";

export interface IssuedKeys {
  /** One entry per key, in the order the server made them. */
  items: { number: string; key: string }[];
  typeName: Bi;
  at: string;
}

const FORGET_AFTER_MS = 5 * 60_000;

let held: { owner: object; keys: IssuedKeys } | null = null;
let forget: ReturnType<typeof setTimeout> | null = null;

/** Keeps the keys for the console of `owner` (the API it talks through: another server, or the same one after a lock, is another console). */
export function holdKeys(owner: object, keys: IssuedKeys): void {
  held = { owner, keys };
}

/** The keys still waiting to be kept, if they belong to this console. */
export function heldKeys(owner: object): IssuedKeys | null {
  if (held && held.owner !== owner) held = null;
  return held?.keys ?? null;
}

/** The owner has them: nothing is kept any longer. */
export function releaseKeys(): void {
  held = null;
  if (forget) clearTimeout(forget);
  forget = null;
}

/** The licenses screen is on show: the keys stay for as long as it is. */
export function keepWhileShown(): void {
  if (forget) clearTimeout(forget);
  forget = null;
}

/** The licenses screen has gone: the keys are forgotten unless it comes back soon. */
export function forgetSoon(): void {
  if (!held) return;
  if (forget) clearTimeout(forget);
  forget = setTimeout(releaseKeys, FORGET_AFTER_MS);
}
