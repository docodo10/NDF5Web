/**
 * Reading the room a guest was handed: which folder sits under which, how
 * many documents each one leads to, what a search finds, how much time a
 * license has left. Nothing here draws anything.
 *
 * The room holds only what the license opens, and the folders that lead to
 * it. Nothing is assumed beyond that: a document whose folder did not come
 * with it is shown at the top rather than lost.
 */
import type { PortalRoom, Protection, RoomDocument, RoomFolder } from "@/access/contract";
import { builtinFolderName } from "@/lib/builtin";
import { fold, queryTerms } from "@/lib/search";

export interface RoomTree {
  folder: (id: string) => RoomFolder | undefined;
  /** The folder that stands for the room itself, when everything hangs from one. Its subfolders are the index; it is never listed. */
  root: RoomFolder | null;
  /** The folders the home page lists: the numbered index. */
  top: RoomFolder[];
  /** Documents that sit at the top of the room, in no folder of the index. */
  loose: RoomDocument[];
  children: (id: string) => RoomFolder[];
  /** The documents directly in a folder, by name. */
  inFolder: (id: string) => RoomDocument[];
  /** How many documents a folder leads to, its subfolders included. */
  count: (id: string) => number;
  /** How many of those are new since the guest's last visit. */
  freshCount: (id: string) => number;
  /** The folders from the top of the room down to this one. The room's own root is left out. */
  path: (id: string) => RoomFolder[];
}

const byName = (a: RoomDocument, b: RoomDocument) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.ext.localeCompare(b.ext);

export function buildTree(room: PortalRoom): RoomTree {
  const byId = new Map(room.folders.map((f) => [f.id, f]));
  const kids = new Map<string, RoomFolder[]>();
  for (const f of room.folders) {
    if (f.parentId && byId.has(f.parentId) && f.parentId !== f.id) kids.set(f.parentId, [...(kids.get(f.parentId) ?? []), f]);
  }
  const parentless = room.folders.filter((f) => !f.parentId || !byId.has(f.parentId) || f.parentId === f.id);
  // One unnumbered folder above everything is the room itself, not a folder to list.
  const root = parentless.length === 1 && !parentless[0].index ? parentless[0] : null;
  const top = root ? (kids.get(root.id) ?? []) : parentless;

  /** The folder and those above it, nearest first. A loop in the data ends the walk instead of hanging the page. */
  const lineage = (id: string): RoomFolder[] => {
    const out: RoomFolder[] = [];
    const seen = new Set<string>();
    for (let f = byId.get(id); f && !seen.has(f.id); f = f.parentId ? byId.get(f.parentId) : undefined) {
      seen.add(f.id);
      out.push(f);
    }
    return out;
  };

  const fresh = new Set(room.fresh);
  const counts = new Map<string, number>();
  const freshCounts = new Map<string, number>();
  const direct = new Map<string, RoomDocument[]>();
  for (const d of room.documents) {
    direct.set(d.folderId, [...(direct.get(d.folderId) ?? []), d]);
    for (const f of lineage(d.folderId)) {
      counts.set(f.id, (counts.get(f.id) ?? 0) + 1);
      if (fresh.has(d.id)) freshCounts.set(f.id, (freshCounts.get(f.id) ?? 0) + 1);
    }
  }
  for (const list of direct.values()) list.sort(byName);

  return {
    folder: (id) => byId.get(id),
    root,
    top,
    loose: room.documents.filter((d) => !byId.has(d.folderId) || d.folderId === root?.id).sort(byName),
    children: (id) => kids.get(id) ?? [],
    inFolder: (id) => direct.get(id) ?? [],
    count: (id) => counts.get(id) ?? 0,
    freshCount: (id) => freshCounts.get(id) ?? 0,
    path: (id) => lineage(id).reverse().filter((f) => f.id !== root?.id),
  };
}

/** A folder's name as a guest reads it: the built-in ones are stored in French and shown in the language of the page. */
export const folderName = (folder: RoomFolder): string => builtinFolderName(folder.name);

export const documentName = (doc: Pick<RoomDocument, "name" | "ext">): string => `${doc.name}.${doc.ext}`;

/** The documents whose name holds every word of the search, whatever the case or the accents. */
export function searchDocuments(documents: RoomDocument[], query: string): RoomDocument[] {
  const words = queryTerms(query);
  if (!words.length) return [];
  return documents.filter((d) => {
    const name = fold(documentName(d).normalize("NFC"));
    return words.every((w) => name.includes(w));
  }).sort(byName);
}

/* ------------------------------------------------------------------- Time */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** How long a license still runs: no end at all, whole days (rounded up, as the reminders count them), hours on the last day, or nothing. */
export type TimeLeft = { kind: "open-ended" } | { kind: "days"; days: number } | { kind: "hours"; hours: number } | { kind: "over" };

export function timeLeft(expiresAt: string | null, now = Date.now()): TimeLeft {
  if (!expiresAt) return { kind: "open-ended" };
  const ms = Date.parse(expiresAt) - now;
  if (!(ms > 0)) return { kind: "over" };
  if (ms < DAY) return { kind: "hours", hours: Math.floor(ms / HOUR) };
  return { kind: "days", days: Math.ceil(ms / DAY) };
}

/** The share of a license's time that has gone by, 0 to 1; null when it has no end, or no known start. */
export function shareUsed(activatedAt: string | null, expiresAt: string | null, now = Date.now()): number | null {
  if (!activatedAt || !expiresAt) return null;
  const start = Date.parse(activatedAt);
  const end = Date.parse(expiresAt);
  if (!(end > start)) return null;
  return Math.min(1, Math.max(0, (now - start) / (end - start)));
}

/** A license that ends within this many days is said to be ending soon. */
export const ENDING_SOON_DAYS = 3;

export const endingSoon = (left: TimeLeft): boolean => left.kind === "hours" || left.kind === "over" || (left.kind === "days" && left.days <= ENDING_SOON_DAYS);

/* ------------------------------------------------------------- Protection */

const STRENGTH: Record<Protection, number> = { standard: 0, view: 1, high: 2 };

/** The protections a document can carry under a license: never less than what the license itself asks. */
export function possibleProtections(license: { protection: Protection; allowDownload: boolean }): Protection[] {
  const least = license.allowDownload ? STRENGTH[license.protection] : Math.max(STRENGTH[license.protection], STRENGTH.view);
  return (["standard", "view", "high"] as Protection[]).filter((p) => STRENGTH[p] >= least);
}
