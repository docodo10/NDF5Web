"use client";

/**
 * The document viewer, for a guest. It is the same viewer the owner uses in
 * the vault: what changes is where the document comes from. Here it comes
 * from the server, which decides at each opening whether this license may
 * have it, and answers with the code of that opening, printed in the
 * watermark over every page.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { Me, PortalRoom, RoomDocument } from "@/access/contract";
import { PreviewModal } from "@/components/viewer/PreviewModal";
import { AccessError } from "@/lib/access/client";
import { useVisitorApi } from "@/lib/access/provider";
import { builtinFolderName } from "@/lib/builtin";
import { sha256Hex } from "@/lib/crypto";
import { fullName } from "@/lib/format";
import { ViewerProvider, type OriginalResult, type ViewerVault } from "@/lib/store";
import { stampImage, stampPdf, watermarkText } from "@/lib/stamp";
import type { Folder, VaultFile } from "@/lib/types";
import { saveToDisk } from "@/lib/uploads";

/** A published document, in the shape the viewer and the vault's lists understand. */
export function toVaultFile(doc: RoomDocument): VaultFile {
  return {
    id: doc.id, name: doc.name, ext: doc.ext, kind: doc.kind, size: doc.size, folderId: doc.folderId, projectId: null, ownerId: "", createdAt: doc.publishedAt, modifiedAt: doc.updatedAt, status: "Final", tags: [], notes: "", favorite: false,
    pinned: false, visibility: "team", sharedWithMe: true, archived: false, deleted: false, pages: doc.pages, sample: false, mime: doc.mime, sha256: doc.sha256, ...(doc.protection !== "standard" && { protection: doc.protection }),
  };
}

interface RoomViewer {
  /** Opens a document in the viewer. `listIds` are the documents the viewer's previous and next arrows walk through. */
  open: (documentId: string, listIds?: string[]) => Promise<void>;
  /** The document being fetched, while the viewer has not opened yet. */
  opening: string | null;
  /** What the server said when it refused the last opening or download. */
  error: AccessError | null;
  clearError: () => void;
  /** Saves a document, when its protection and the license allow it. */
  download: (documentId: string) => Promise<void>;
}

const Ctx = createContext<RoomViewer | null>(null);

export function useRoomViewer(): RoomViewer {
  const value = useContext(Ctx);
  if (!value) throw new Error("useRoomViewer must be used inside <RoomViewerProvider>");
  return value;
}

/**
 * Wrap the guest's room in this. Anything inside can call
 * `useRoomViewer().open(id)`; the viewer itself is rendered here.
 * `onFolder` is called when the reader clicks the folder's name in the viewer.
 */
export function RoomViewerProvider({ room, me, onFolder, children }: { room: PortalRoom; me: Me; onFolder: (folderId: string) => void; children: ReactNode }) {
  const api = useVisitorApi();
  const [preview, setPreview] = useState<ViewerVault["preview"]>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<AccessError | null>(null);
  // The bytes of the documents open in this viewing. Dropped when the viewer closes: nothing lingers in memory.
  const held = useRef(new Map<string, { blob: Blob; code: string }>());

  const files = useMemo(() => room.documents.map(toVaultFile), [room.documents]);
  const folders = useMemo<Folder[]>(() => room.folders.map((f) => ({ id: f.id, name: builtinFolderName(f.name), parentId: f.parentId, ...(f.code && { code: f.code }), ...(f.index && { index: f.index }) })), [room.folders]);
  const profile = useMemo(() => ({ name: me.person.name || me.person.email, company: me.person.company, email: me.person.email }), [me.person]);

  const fetchDocument = useCallback(
    async (documentId: string, download = false) => {
      try {
        return await api.portal.content(documentId, download);
      } catch (e) {
        setError(e instanceof AccessError ? e : new AccessError(0, "network"));
        return null;
      }
    },
    [api],
  );

  const open = useCallback(
    async (documentId: string, listIds?: string[], fullscreen?: boolean) => {
      setError(null);
      setOpening(documentId);
      // Each opening is asked of the server, and gets its own code: that is what makes it an entry in the log.
      const got = await fetchDocument(documentId);
      setOpening(null);
      if (!got) return;
      held.current.set(documentId, got);
      setPreview({ fileId: documentId, listIds: listIds ?? [documentId], fullscreen, code: got.code });
    },
    [fetchDocument],
  );

  const download = useCallback(
    async (documentId: string, stamped = false) => {
      const doc = files.find((f) => f.id === documentId);
      if (!doc) return;
      setError(null);
      const got = await fetchDocument(documentId, true);
      if (!got) return;
      let blob = got.blob;
      let ext = doc.ext;
      if (stamped) {
        // The copy that leaves carries who took it, when, and the code of the download.
        const text = [watermarkText(profile), got.code].filter(Boolean).join(" · ");
        if (doc.kind === "pdf") blob = await stampPdf(blob, text);
        else if (doc.kind === "image") ({ blob, ext } = await stampImage(blob, text, doc.ext));
      }
      await saveToDisk(fullName({ name: doc.name, ext }), blob);
    },
    [fetchDocument, files, profile],
  );

  const viewer = useMemo<ViewerVault>(
    () => ({
      preview,
      files,
      folders,
      watermark: true,
      // A guest's name is always on what they read.
      personalMark: true,
      profile,
      openPreview: (fileId, listIds, fullscreen) => void open(fileId, listIds, fullscreen),
      closePreview: () => {
        held.current.clear();
        setPreview(null);
      },
      navigate: (route) => {
        held.current.clear();
        setPreview(null);
        if (route.view === "folder") onFolder(route.id);
      },
      downloadFile: (id, options) => download(id, options?.stamped === true),
      reportCapture: () => {
        const current = preview ? held.current.get(preview.fileId) : undefined;
        if (preview) void api.portal.signal(preview.fileId, "capture", current?.code ?? "").catch(() => undefined);
      },
      readOriginal: async (file): Promise<OriginalResult> => {
        const got = held.current.get(file.id) ?? (await fetchDocument(file.id));
        if (!got) return { status: "missing" };
        held.current.set(file.id, got);
        // What arrived is checked against the fingerprint taken when the owner published it.
        if (file.sha256 && (await sha256Hex(got.blob)) !== file.sha256) return { status: "altered" };
        return { status: "ok", blob: got.blob };
      },
    }),
    [preview, files, folders, profile, open, download, onFolder, api, fetchDocument],
  );

  const value = useMemo<RoomViewer>(() => ({ open: (id, listIds) => open(id, listIds), opening, error, clearError: () => setError(null), download: (id) => download(id) }), [open, opening, error, download]);

  return (
    <Ctx.Provider value={value}>
      <ViewerProvider value={viewer}>
        {children}
        <PreviewModal />
      </ViewerProvider>
    </Ctx.Provider>
  );
}
