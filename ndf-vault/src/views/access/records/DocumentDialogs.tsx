"use client";

/**
 * The dialogs of the documents tab: who can open a published document and
 * how it is protected in the room, and the list of what the vault holds
 * that is not in the room yet.
 */
import { FileUp } from "lucide-react";
import { useMemo, useState } from "react";
import type { AdminDocument, Level, Protection } from "@/access/contract";
import { Banner, ErrorNote, SELECT } from "@/components/access/kit";
import { Field, ModalShell, Note } from "@/components/dialog-kit";
import { SearchField } from "@/components/files/Explorer";
import { FileIcon } from "@/components/files/FileTable";
import { Button } from "@/components/ui";
import { useAct, useOwnerApi } from "@/lib/access/provider";
import { levelHint, levelLabel, ROOM_PROTECTION } from "@/lib/access/texts";
import { count, formatSize, fullName } from "@/lib/format";
import { localized, t } from "@/lib/i18n";
import { fold } from "@/lib/search";
import { useVault } from "@/lib/store";
import type { VaultFile } from "@/lib/types";
import { folderTrail } from "./vault-compare";

/** What each protection means for a guest, in one sentence. Nothing here says a document cannot be copied: a screen can always be photographed. */
export const PROTECTION_SAYS: Record<Protection, string> = localized({
  standard: ["Les invités le lisent à l’écran, et peuvent le télécharger quand leur licence permet les téléchargements.", "Guests read it on screen, and can download it when their license allows downloads."],
  view: ["Les invités le lisent à l’écran seulement : le téléchargement ne leur est pas offert.", "Guests read it on screen only: downloading is not offered to them."],
  high: ["Consultation seule, dans la lecture protégée, où une seule bande de la page est nette à la fois.", "View only, in the protected reading view, where only one band of the page is sharp at a time."],
});

/**
 * Changes who can open a published document and how it is protected, and
 * nothing else: the room keeps the content it has, whatever became of the
 * vault's copy since.
 */
export function LevelDialog({ doc, vaultFile, onClose, reload }: { doc: AdminDocument; vaultFile: VaultFile | null; onClose: () => void; reload: () => void }) {
  const api = useOwnerApi();
  const { readOriginal, notify } = useVault();
  const [level, setLevel] = useState<Level>(doc.level);
  const [protection, setProtection] = useState<Protection>(doc.protection);
  const act = useAct();
  const [waiting, setWaiting] = useState(false);
  const name = fullName(doc);
  const changed = level !== doc.level || protection !== doc.protection;

  const save = async () => {
    setWaiting(false);
    const outcome = await act.run(async () => {
      const result = await api.admin.documents.publish(doc.id, { folderId: doc.folderId, name: doc.name, ext: doc.ext, kind: doc.kind, mime: doc.mime, size: doc.size, sha256: doc.sha256, pages: doc.pages, level, protection });
      if (!result.needsContent) return "saved" as const;
      // The room turned out not to hold this content (an earlier publication was cut short). The vault can send it again only if it still has the very same bytes.
      if (!vaultFile || vaultFile.deleted || vaultFile.sha256 !== doc.sha256) return "waiting" as const;
      const original = await readOriginal(vaultFile);
      if (original.status !== "ok") return "waiting" as const;
      await api.admin.documents.store(doc.id, original.blob);
      return "saved" as const;
    });
    if (!outcome) return;
    reload();
    if (outcome === "waiting") return setWaiting(true);
    notify(t(`${name} : ${levelLabel(level)}, ${ROOM_PROTECTION[protection]}`, `${name}: ${levelLabel(level)}, ${ROOM_PROTECTION[protection]}`));
    onClose();
  };

  return (
    <ModalShell
      title={t("Niveau et protection", "Level and protection")}
      description={name}
      width={480}
      onClose={onClose}
      onSubmit={() => {
        if (changed && !act.busy) void save();
      }}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={!changed || act.busy}>
            {t("Enregistrer", "Save")}
          </Button>
        </>
      }
    >
      <div data-level-dialog={doc.id}>
        <Field label={t("Qui peut l’ouvrir", "Who can open it")} hint={levelHint(level)}>
          <select id="document-level" value={level} onChange={(e) => setLevel(Number(e.target.value) as Level)} className={SELECT}>
            {([1, 2, 3] as const).map((l) => (
              <option key={l} value={l}>
                {t(`${levelLabel(l)} et au-dessus`, `${levelLabel(l)} and above`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Protection dans la salle", "Protection in the room")} hint={`${PROTECTION_SAYS[protection]} ${t("La licence de chaque invité peut l’alourdir, jamais l’alléger.", "Each guest’s license can make it stricter, never lighter.")}`}>
          <select id="document-protection" value={protection} onChange={(e) => setProtection(e.target.value as Protection)} className={SELECT}>
            {(["standard", "view", "high"] as const).map((p) => (
              <option key={p} value={p}>
                {ROOM_PROTECTION[p]}
              </option>
            ))}
          </select>
        </Field>
        <Note>{t("Le changement vaut dès l’enregistrement, pour tous les invités. Le contenu du document dans la salle ne change pas.", "The change applies as soon as it is saved, for every guest. The document’s content in the room does not change.")}</Note>
        {waiting && (
          <div className="mt-3">
            <Banner tone="warn">
              {t(
                "C’est enregistré, mais la salle n’a pas le contenu de ce document : les invités ne le voient pas. Publiez-le de nouveau à partir du Coffre.",
                "This is saved, but the room does not hold this document’s content: guests do not see it. Publish it again from the Vault.",
              )}
            </Banner>
          </div>
        )}
        {act.error && (
          <div className="mt-3">
            <ErrorNote error={act.error} />
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/**
 * What the vault holds that is not in the room. The owner ticks some, and
 * the vault's own publish dialog takes over: it is the one that asks who
 * can open them and how they are protected.
 */
export function PublishPicker({ files, hasUploads, onClose, onContinue }: { files: VaultFile[]; hasUploads: boolean; onClose: () => void; onContinue: (fileIds: string[]) => void }) {
  const { folders, openDialog } = useVault();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const needle = fold(query.trim());
    return needle ? files.filter((f) => fold(fullName(f)).includes(needle)) : files;
  }, [files, query]);
  // Only what is still on the list counts: a file may have left the vault while the dialog was open.
  const chosen = files.filter((f) => ticked.has(f.id)).map((f) => f.id);
  const allShown = shown.length > 0 && shown.every((f) => ticked.has(f.id));

  const toggle = (id: string) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleShown = () =>
    setTicked((prev) => {
      const next = new Set(prev);
      for (const f of shown) {
        if (allShown) next.delete(f.id);
        else next.add(f.id);
      }
      return next;
    });

  return (
    <ModalShell
      title={t("Publier des documents", "Publish documents")}
      description={t("Cochez ce qui doit aller dans la salle. L’étape suivante demande qui peut l’ouvrir et comment c’est protégé.", "Tick what should go to the room. The next step asks who can open it and how it is protected.")}
      width={520}
      onClose={onClose}
      onSubmit={() => {
        if (chosen.length) onContinue(chosen);
      }}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={chosen.length === 0}>
            {chosen.length ? t(`Continuer avec ${count(chosen.length, "document")}`, `Continue with ${count(chosen.length, "document")}`) : t("Continuer", "Continue")}
          </Button>
        </>
      }
    >
      <div data-publish-picker>
        {files.length === 0 ? (
          <div data-picker-empty className="flex flex-col items-center rounded-[10px] border border-line px-6 py-8 text-center">
            <p className="text-[13.5px] font-medium text-ink">
              {hasUploads ? t("Tout ce que vous avez téléversé est déjà dans la salle", "Everything you uploaded is already in the room") : t("Votre Coffre n’a encore aucun document à vous", "Your Vault has no document of your own yet")}
            </p>
            <p className="mt-1 max-w-sm text-[13px] text-neutral-500">
              {hasUploads
                ? t("Téléversez un nouveau document dans le Coffre pour pouvoir le publier.", "Upload a new document to the Vault to be able to publish it.")
                : t("Les fichiers d’exemple n’ont pas de document derrière eux : il n’y a rien à publier. Téléversez d’abord un document dans le Coffre.", "The sample files have no document behind them: there is nothing to publish. Upload a document to the Vault first.")}
            </p>
            <Button
              icon={FileUp}
              data-picker-upload
              className="mt-4"
              onClick={() => {
                onClose();
                openDialog({ type: "upload", folderId: null });
              }}
            >
              {t("Téléverser dans le Coffre", "Upload to the Vault")}
            </Button>
          </div>
        ) : (
          <>
            {files.length > 8 && (
              <div className="mb-3 flex">
                <SearchField value={query} onChange={setQuery} placeholder={t("Rechercher un document", "Search for a document")} />
              </div>
            )}
            {shown.length > 1 && (
              <label className="mb-2 flex w-fit items-center gap-2 text-[12.5px] font-medium text-neutral-700">
                <input type="checkbox" id="pick-all" checked={allShown} onChange={toggleShown} className="size-4 accent-ink" />
                {t(`Tout cocher (${shown.length})`, `Tick all (${shown.length})`)}
              </label>
            )}
            {shown.length === 0 ? (
              <p className="rounded-[10px] border border-line px-3 py-6 text-center text-[13px] text-neutral-500">{t("Aucun document ne correspond.", "No document matches.")}</p>
            ) : (
              <ul className="scroll-quiet max-h-[min(46vh,360px)] overflow-y-auto rounded-[10px] border border-line">
                {shown.map((f) => (
                  <li key={f.id} className="border-t border-hair first:border-t-0">
                    <label data-pick={f.id} className="flex min-h-[52px] cursor-pointer items-center gap-3 px-3 py-2 hover:bg-subtle">
                      <input type="checkbox" id={`pick-${f.id}`} checked={ticked.has(f.id)} onChange={() => toggle(f.id)} className="size-4 shrink-0 accent-ink" />
                      <FileIcon kind={f.kind} size={32} />
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="block truncate text-[13px] font-medium text-ink">{fullName(f)}</span>
                        <span className="block truncate text-[12px] text-neutral-500">{[folderTrail(folders, f.folderId), formatSize(f.size)].filter(Boolean).join(" · ")}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </ModalShell>
  );
}
