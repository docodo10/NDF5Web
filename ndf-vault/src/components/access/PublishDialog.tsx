"use client";

/**
 * Publishing documents of the vault to the room guests read from.
 *
 * The vault is the owner's own working space. Nothing in it is visible to a
 * guest until it is published here, at a level and with a protection the
 * owner chooses. Publishing again changes how a document is filed in the
 * room, or sends its new content when the vault's copy has changed.
 */
import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import type { Level, Protection } from "@/access/contract";
import { useAccess, useAct, useLoad, useOwnerApi } from "@/lib/access/provider";
import { publishFile, roomFolders } from "@/lib/access/publish";
import { levelHint, levelLabel, ROOM_PROTECTION } from "@/lib/access/texts";
import { count, fullName } from "@/lib/format";
import { t } from "@/lib/i18n";
import { protectionOf } from "@/lib/protection";
import { useVault } from "@/lib/store";
import type { VaultFile } from "@/lib/types";
import { Field, Modal, Note } from "../dialog-kit";
import { Button } from "../ui";
import { Badge, Banner, ErrorNote, SELECT } from "./kit";

const STRENGTH: Record<Protection, number> = { standard: 0, view: 1, high: 2 };

export function PublishDialog({ fileIds }: { fileIds: string[] }) {
  const v = useVault();
  const api = useOwnerApi();
  const { mode, republished } = useAccess();
  const chosen = fileIds.map((id) => v.files.find((f) => f.id === id)).filter((f): f is VaultFile => Boolean(f) && !f!.deleted);
  // A sample entry has no document behind it: there is nothing to publish.
  const files = chosen.filter((f) => !f.sample && f.sha256);
  const samples = chosen.length - files.length;
  const room = useLoad(() => api.admin.documents.list(), []);
  const published = new Map((room.data?.documents ?? []).map((d) => [d.id, d]));
  const already = files.filter((f) => published.has(f.id));

  // What is proposed: for one document already in the room, what it has there; otherwise the first level, and at least "view only".
  const current = files.length === 1 ? published.get(files[0].id) : undefined;
  const strongest = files.reduce<Protection>((p, f) => (STRENGTH[protectionOf(f)] > STRENGTH[p] ? protectionOf(f) : p), "view");
  const [level, setLevel] = useState<Level | null>(null);
  const [protection, setProtection] = useState<Protection | null>(null);
  const chosenLevel = level ?? current?.level ?? 1;
  const chosenProtection = protection ?? current?.protection ?? strongest;

  const act = useAct();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);

  const publish = async () => {
    setProblems([]);
    const failed: string[] = [];
    const done = await act.run(async () => {
      // The room's folders follow the vault's, so that each document is filed where it sits in the vault.
      await api.admin.documents.syncFolders(roomFolders(v.folders));
      let sent = 0;
      for (const [i, file] of files.entries()) {
        setProgress({ done: i, total: files.length });
        const outcome = await publishFile(api, file, async (f) => {
          const original = await v.readOriginal(f);
          return original.status === "ok" ? original.blob : null;
        }, { level: chosenLevel, protection: chosenProtection });
        if (outcome === "published") sent++;
        else failed.push(fullName(file));
      }
      return sent;
    });
    setProgress(null);
    republished();
    if (done === undefined) return;
    if (failed.length) {
      setProblems(failed);
      await room.reload();
      return;
    }
    v.notify(t(`${count(done, "document publié", "documents publiés")} dans la salle`, `${count(done, "document")} published to the room`));
    v.openDialog(null);
  };

  const unpublish = async () => {
    const done = await act.run(async () => {
      for (const file of already) await api.admin.documents.unpublish(file.id);
      return already.length;
    });
    republished();
    if (done === undefined) return;
    v.notify(t(`${count(done, "document retiré", "documents retirés")} de la salle`, `${count(done, "document")} taken out of the room`));
    v.openDialog(null);
  };

  return (
    <Modal
      title={t("Publier dans la salle", "Publish to the room")}
      description={files.length === 1 ? fullName(files[0]) : t(count(files.length, "document"), count(files.length, "document"))}
      onSubmit={() => void publish()}
      width={480}
      footer={
        <>
          {already.length > 0 && (
            <Button variant="ghost" disabled={act.busy} onClick={() => void unpublish()} className="mr-auto">
              {t("Retirer de la salle", "Take out of the room")}
            </Button>
          )}
          <Button onClick={() => v.openDialog(null)}>{t("Annuler", "Cancel")}</Button>
          <Button variant="primary" type="submit" disabled={act.busy || files.length === 0}>
            {act.busy && <LoaderCircle className="size-4 animate-spin" strokeWidth={2} />}
            {progress ? t(`Envoi ${progress.done + 1} sur ${progress.total}…`, `Sending ${progress.done + 1} of ${progress.total}…`) : already.length === files.length && files.length > 0 ? t("Mettre à jour", "Update") : t("Publier", "Publish")}
          </Button>
        </>
      }
    >
      <p className="text-[13px] leading-5 text-neutral-600">
        {t(
          "Le Coffre est votre espace de travail : personne d’autre n’y entre. La salle est ce que voient vos invités. Un document n’y apparaît que lorsque vous le publiez.",
          "The Vault is your own working space: nobody else comes in. The room is what your guests see. A document only appears there once you publish it.",
        )}
      </p>

      {files.length > 1 && (
        <ul data-publish-list className="scroll-quiet mt-3 max-h-32 overflow-y-auto rounded-lg border border-line px-3 py-2 text-[13px] text-ink">
          {files.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 py-0.5">
              <span className="truncate">{fullName(f)}</span>
              {published.has(f.id) && <Badge tone="green">{t("Dans la salle", "In the room")}</Badge>}
            </li>
          ))}
        </ul>
      )}
      {current && (
        <div className="mt-3">
          {current.stored ? (
            <Banner tone="ok">{t(`Déjà dans la salle : ${levelLabel(current.level)}, ${ROOM_PROTECTION[current.protection]}.`, `Already in the room: ${levelLabel(current.level)}, ${ROOM_PROTECTION[current.protection]}.`)}</Banner>
          ) : (
            <Banner tone="warn">{t("L’envoi de ce document a été interrompu : la salle le connaît, mais aucun invité ne le voit. Publiez-le de nouveau pour terminer.", "Sending this document was interrupted: the room knows of it, but no guest sees it. Publish it again to finish.")}</Banner>
          )}
        </div>
      )}

      <div className="mt-4 grid gap-x-4 sm:grid-cols-2">
        <Field label={t("Qui peut l’ouvrir", "Who can open it")} hint={levelHint(chosenLevel)}>
          <select id="publish-level" value={chosenLevel} onChange={(e) => setLevel(Number(e.target.value) as Level)} className={SELECT}>
            {[1, 2, 3].map((l) => (
              <option key={l} value={l}>
                {t(`${levelLabel(l)} et au-dessus`, `${levelLabel(l)} and above`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Protection dans la salle", "Protection in the room")} hint={t("La licence de chaque invité peut l’alourdir, jamais l’alléger.", "Each guest’s license can make it stricter, never lighter.")}>
          <select id="publish-protection" value={chosenProtection} onChange={(e) => setProtection(e.target.value as Protection)} className={SELECT}>
            {(["standard", "view", "high"] as const).map((p) => (
              <option key={p} value={p}>
                {ROOM_PROTECTION[p]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="space-y-2">
        {samples > 0 && <Note>{t(`${count(samples, "fichier d’exemple laissé", "fichiers d’exemple laissés")} de côté : il n’y a pas de document derrière.`, `${count(samples, "sample file")} left out: there is no document behind ${samples === 1 ? "it" : "them"}.`)}</Note>}
        {files.length === 0 && samples === 0 && <Note>{t("Aucun document à publier.", "There is no document to publish.")}</Note>}
        {mode === "demo" && <Note>{t("Démonstration : rien ne quitte ce navigateur. La salle lit le document dans votre Coffre.", "Demonstration: nothing leaves this browser. The room reads the document from your Vault.")}</Note>}
        {mode === "remote" && <Note>{t("Le document est envoyé au serveur, qui en garde une copie pour vos invités. Chaque ouverture est consignée.", "The document is sent to the server, which keeps a copy for your guests. Every opening is logged.")}</Note>}
        {problems.length > 0 && (
          <Banner tone="error" title={t("Non publié : l’original est introuvable ou illisible", "Not published: the original is missing or cannot be read")}>
            {problems.join(", ")}
          </Banner>
        )}
        <ErrorNote error={act.error ?? room.error} />
      </div>
    </Modal>
  );
}
