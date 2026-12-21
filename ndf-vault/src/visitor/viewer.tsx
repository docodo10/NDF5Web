"use client";

/**
 * The document viewer, for a guest. It is the same viewer the owner uses in
 * the vault: what changes is where the document comes from. Here it comes
 * from the server, which decides at each opening whether this license may
 * have it, and answers with the code of that opening, printed in the
 * watermark over every page.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Me, PortalRoom, RoomDocument } from "@/access/contract";
import { PreviewModal } from "@/components/viewer/PreviewModal";
import { AccessError } from "@/lib/access/client";
import { useVisitorApi } from "@/lib/access/provider";
import { builtinFolderName } from "@/lib/builtin";
import { sha256Hex } from "@/lib/crypto";
import { fullName } from "@/lib/format";
import { ViewerProvider, type OriginalResult, type ViewerVault } from "@/lib/store";
import { copyMark, stampImage, stampPdf } from "@/lib/stamp";
import { burnPdf } from "@/lib/burn";
import { docxToPdf } from "@/lib/docx-pdf";
import { t } from "@/lib/i18n";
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
  /** Saves a guest's marked copy. `onPage` follows a PDF being burned, page by page. */
  download: (documentId: string, onPage?: (done: number, total: number) => void) => Promise<void>;
}

const Ctx = createContext<RoomViewer | null>(null);

/** A PDF opens with its own mark. */
const isPdf = async (blob: Blob) => new TextDecoder().decode(await blob.slice(0, 5).arrayBuffer()) === "%PDF-";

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

  useReadingClock(preview?.fileId ?? null, preview?.code ?? null, api.portal.readTime);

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
    async (documentId: string, onPage?: (done: number, total: number) => void) => {
      const doc = files.find((f) => f.id === documentId);
      if (!doc) return;
      setError(null);
      const got = await fetchDocument(documentId, true);
      if (!got) return;
      let blob = got.blob;
      let ext = doc.ext;
      // Every copy a guest takes carries, as studios mark their scripts, the name of whom it was made for across its pages, with the code of the download that the log keeps.
      // Where the owner asked for it, a PDF copy is then burned into pictures, page by page, with nothing left to select and delete, and each page carries the copy's hidden mark.
      // A copy that cannot be marked is not saved: it would leave the room without a name on it.
      const mark = copyMark(profile, got.code);
      try {
        if (doc.kind === "pdf" || doc.kind === "docx") {
          // A Word document leaves as a PDF, where the name cannot be deleted: the owner's own PDF when they gave one, otherwise one set here from the Word file.
          const pdf = doc.kind === "pdf" || (await isPdf(blob)) ? blob : await docxToPdf(blob, t("… La suite du document se lit dans la salle.", "… The rest of the document can be read in the room."));
          blob = await stampPdf(pdf, mark.detail, mark);
          if (got.burned) blob = await burnPdf(blob, got.code, onPage);
          ext = "pdf";
        } else if (doc.kind === "image") ({ blob, ext } = await stampImage(blob, mark.detail, doc.ext, mark, got.code));
      } catch {
        setError(new AccessError(0, "unmarked"));
        return;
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
      // And every copy they take carries it too.
      marksCopies: true,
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
      downloadFile: (id) => download(id),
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

  const value = useMemo<RoomViewer>(() => ({ open: (id, listIds) => open(id, listIds), opening, error, clearError: () => setError(null), download: (id, onPage) => download(id, onPage) }), [open, opening, error, download]);

  return (
    <Ctx.Provider value={value}>
      <ViewerProvider value={viewer}>
        {children}
        <PreviewModal />
      </ViewerProvider>
    </Ctx.Provider>
  );
}

/** Past this long without a touch, a scroll or a key, the reader is taken to have stepped away, and the clock stops. */
const AWAY_MS = 5 * 60_000;

/**
 * Counts how long the open document is actually in front of the reader: the
 * page visible, and someone there (they touched, scrolled or typed in the last
 * five minutes). The seconds are reported when the document closes or another
 * opens, and whenever the page is put aside (another tab, another app, the
 * phone locked), since a page put aside may never come back.
 */
function useReadingClock(documentId: string | null, code: string | null, report: (documentId: string, code: string, seconds: number) => Promise<void>) {
  const reportRef = useRef(report);
  reportRef.current = report;
  useEffect(() => {
    if (!documentId || !code) return;
    let shown = 0;
    let lastTick = Date.now();
    let lastInput = Date.now();
    const tick = () => {
      const now = Date.now();
      // A tick that came late (a sleeping tab, a locked phone) adds at most two seconds.
      if (document.visibilityState === "visible" && now - lastInput < AWAY_MS) shown += Math.min(now - lastTick, 2000);
      lastTick = now;
    };
    const flush = () => {
      tick();
      const seconds = Math.floor(shown / 1000);
      if (seconds < 1) return;
      shown -= seconds * 1000;
      void reportRef.current(documentId, code, seconds);
    };
    const touched = () => {
      tick();
      lastInput = Date.now();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
      else {
        lastTick = Date.now();
        lastInput = Date.now();
      }
    };
    const timer = window.setInterval(tick, 1000);
    const inputs = ["pointerdown", "pointermove", "wheel", "keydown", "touchstart"] as const;
    for (const name of inputs) window.addEventListener(name, touched, { passive: true, capture: true });
    window.addEventListener("scroll", touched, { passive: true, capture: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      flush();
      window.clearInterval(timer);
      for (const name of inputs) window.removeEventListener(name, touched, { capture: true });
      window.removeEventListener("scroll", touched, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [documentId, code]);
}
