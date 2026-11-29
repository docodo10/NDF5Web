"use client";

/**
 * One folder of the room: what leads back, the folders inside it, and its
 * documents. The search looks through the whole room, not only this folder.
 */
import { FolderSearch } from "lucide-react";
import { useState } from "react";
import { Button, Chip, EmptyState } from "@/components/ui";
import { count } from "@/lib/format";
import { t } from "@/lib/i18n";
import { folderRoute, HOME, usePortal } from "./context";
import { SearchResults } from "./HomeSection";
import { DocumentList, FolderList, PageTitle, SearchBox, Section, type Crumb } from "./parts";
import { folderName } from "./room";

export function FolderSection({ id }: { id: string }) {
  const { tree, go } = usePortal();
  const [query, setQuery] = useState("");
  const folder = tree.folder(id);
  const home: Crumb = { label: t("Accueil", "Home"), onClick: () => go(HOME) };

  // A folder the license does not open is answered like one that does not exist: nothing of it is shown, not even its name.
  if (!folder) {
    return (
      <div className="space-y-6">
        <PageTitle crumbs={[home]} title={t("Dossier introuvable", "Folder not found")} />
        <div data-folder-missing className="rounded-xl border border-line bg-white shadow-xs">
          <EmptyState icon={FolderSearch} title={t("Ce dossier ne fait pas partie de votre salle", "This folder is not part of your room")} hint={t("Il a peut-être été déplacé, ou votre licence ne l’ouvre pas.", "It may have been moved, or your license does not open it.")} />
          <div className="-mt-8 flex justify-center pb-12">
            <Button onClick={() => go(HOME)}>{t("Revenir à l’accueil", "Back to home")}</Button>
          </div>
        </div>
      </div>
    );
  }

  const path = tree.path(id);
  const subfolders = tree.children(id);
  const documents = tree.inFolder(id);
  const total = tree.count(id);
  const searching = query.trim() !== "";

  return (
    <div className="space-y-6">
      <PageTitle
        crumbs={[home, ...path.map((f, i) => ({ label: folderName(f), onClick: i < path.length - 1 ? () => go(folderRoute(f.id)) : undefined }))]}
        title={
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {folder.index && <span className="tabular-nums text-neutral-400">{folder.index}</span>}
            <span className="min-w-0 break-words">{folderName(folder)}</span>
            {folder.code && <Chip>{folder.code}</Chip>}
          </span>
        }
        lead={
          subfolders.length > 0
            ? `${count(total, "document")} · ${t(count(subfolders.length, "sous-dossier"), count(subfolders.length, "subfolder"))}`
            : count(total, "document")
        }
      />

      <SearchBox value={query} onChange={setQuery} />

      {searching ? (
        <SearchResults query={query} onClear={() => setQuery("")} />
      ) : (
        <>
          {subfolders.length > 0 && (
            <Section data-subfolders title={t("Sous-dossiers", "Subfolders")}>
              <FolderList folders={subfolders} label={t("Sous-dossiers", "Subfolders")} />
            </Section>
          )}
          {documents.length > 0 &&
            (subfolders.length > 0 ? (
              <Section data-folder-documents title={t("Documents", "Documents")} aside={count(documents.length, "document")}>
                <DocumentList documents={documents} label={t("Documents de ce dossier", "Documents in this folder")} />
              </Section>
            ) : (
              <div data-folder-documents>
                <DocumentList documents={documents} label={t("Documents de ce dossier", "Documents in this folder")} />
              </div>
            ))}
        </>
      )}
    </div>
  );
}
