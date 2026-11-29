/**
 * Comparing the room with the vault.
 *
 * The vault is where the owner works; the room is what guests read. A
 * document of the room keeps the id of the vault file it was published
 * from, and the fingerprint its content had that day: that is enough to say
 * whether the two still agree, without reading a single byte.
 */
import type { RoomDocument } from "@/access/contract";
import { builtinFolderName } from "@/lib/builtin";
import type { VaultFile } from "@/lib/types";

/**
 * Where a published document stands against the vault's own copy:
 * "current"  the vault holds the same content, under the same name, in the same folder;
 * "changed"  the vault's content is no longer what was published: a new version was uploaded there;
 * "moved"    the same content, renamed or filed elsewhere in the vault since;
 * "trashed"  the vault's copy sits in the trash, to be erased for good later;
 * "gone"     the vault no longer has it at all.
 */
export type VaultState = "current" | "changed" | "moved" | "trashed" | "gone";

export interface Compared {
  state: VaultState;
  /** The vault's file, when it still has one. */
  file: VaultFile | null;
}

export function compareWithVault(doc: Pick<RoomDocument, "id" | "sha256" | "name" | "ext" | "folderId">, files: VaultFile[]): Compared {
  // A sample entry has no document behind it: it cannot be what was published.
  const file = files.find((f) => f.id === doc.id && !f.sample) ?? null;
  if (!file) return { state: "gone", file: null };
  if (file.deleted) return { state: "trashed", file };
  if ((file.sha256 ?? "").toLowerCase() !== doc.sha256.toLowerCase()) return { state: "changed", file };
  if (file.name !== doc.name || file.ext !== doc.ext || file.folderId !== doc.folderId) return { state: "moved", file };
  return { state: "current", file };
}

/** The states that ask something of the owner, in the order they are told. */
export const ATTENTION: Exclude<VaultState, "current">[] = ["changed", "moved", "trashed", "gone"];

/** The uploaded files of the vault that are not in the room, most recently changed first. Samples have nothing to publish; what is in the trash is on its way out. */
export function notInRoom(files: VaultFile[], published: ReadonlySet<string>): VaultFile[] {
  return files.filter((f) => !f.sample && !f.deleted && Boolean(f.sha256) && !published.has(f.id)).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

/**
 * The folders that lead to one, outermost first, as a person reads them:
 * "04 Production › Production Blitz One". The single folder everything hangs
 * from is left out, unless the document sits directly in it. Works for the
 * vault's folders and for the room's, which keep built-in names as stored.
 */
export function folderTrail(folders: { id: string; parentId: string | null; name: string; index?: string }[], id: string): string {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const chain: { name: string; index?: string; parentId: string | null }[] = [];
  // A folder list that loops back on itself must not hang the page.
  for (let f = byId.get(id), guard = 0; f && guard < 24; f = f.parentId ? byId.get(f.parentId) : undefined, guard++) chain.unshift(f);
  const shown = chain.length > 1 && chain[0].parentId === null ? chain.slice(1) : chain;
  return shown.map((f) => (f.index ? `${f.index} ${builtinFolderName(f.name)}` : builtinFolderName(f.name))).join(" › ");
}
