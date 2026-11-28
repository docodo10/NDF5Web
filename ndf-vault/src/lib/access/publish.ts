/**
 * Publishing a document of the vault to the room.
 *
 * The vault is the owner's own working space; the room is what guests see.
 * Publishing sends a document's details, then its bytes, to the server, with
 * the least level that opens it and how it is protected there. The server
 * checks the bytes against the fingerprint the vault took when the file was
 * uploaded.
 */
import type { Level, Protection, RoomFolder } from "@/access/contract";
import { storedName } from "@/lib/builtin";
import type { Folder, VaultFile } from "@/lib/types";
import type { AccessApi } from "./client";

/**
 * The vault's folders as the room keeps them. Built-in names are sent under
 * the name they are stored with, so that each guest reads them in their own
 * language, whatever language the owner published in.
 */
export function roomFolders(folders: Folder[]): RoomFolder[] {
  return folders.map((f, i) => ({ id: f.id, parentId: f.parentId, name: storedName(f.name), code: f.code ?? "", index: f.index ?? "", sort: i }));
}

export type PublishOutcome = "published" | "sample" | "missing" | "refused";

/** Publishes one file, or changes how an already published one is filed and protected. `read` gives the file's bytes. */
export async function publishFile(api: AccessApi, file: VaultFile, read: (file: VaultFile) => Promise<Blob | null>, options: { level: Level; protection: Protection }): Promise<PublishOutcome> {
  // A sample entry has no document behind it: there is nothing to send.
  if (file.sample || !file.sha256) return "sample";
  const result = await api.admin.documents.publish(file.id, {
    folderId: file.folderId, name: file.name, ext: file.ext, kind: file.kind, mime: file.mime ?? "", size: file.size, sha256: file.sha256, pages: file.pages, level: options.level, protection: options.protection,
  });
  if (!result.needsContent) return "published";
  const blob = await read(file);
  if (!blob) return "missing";
  await api.admin.documents.store(file.id, blob);
  return "published";
}
