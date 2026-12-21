"use client";

/**
 * Documents: what is published to the room, set against the vault it was
 * published from. The vault is the owner's own working space; the room is
 * what guests see. This is where the owner notices that the two no longer
 * agree, changes who can open a document, or takes one out.
 */
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { Ellipsis, FileText, FileUp, Fingerprint, FolderOpen, RefreshCw, SlidersHorizontal, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AdminDocument, RoomFolder } from "@/access/contract";
import { Badge, Banner, Confirm, type Tone, When } from "@/components/access/kit";
import { SearchField } from "@/components/files/Explorer";
import { FileIcon } from "@/components/files/FileTable";
import { MENU_CONTENT, MENU_ITEM, MENU_SEPARATOR } from "@/components/files/menu-styles";
import { Button, EmptyState, IconButton } from "@/components/ui";
import { useAccess, useAct, useLoad, useOwnerApi } from "@/lib/access/provider";
import { publishFile, roomFolders } from "@/lib/access/publish";
import { formatDay, formatInstant, levelHint, levelLabel, ROOM_PROTECTION } from "@/lib/access/texts";
import { count, formatSize, fullName } from "@/lib/format";
import { localized, t } from "@/lib/i18n";
import { fold } from "@/lib/search";
import { useVault } from "@/lib/store";
import type { TabProps } from "./AccessView";
import { CopiesDialog, LevelDialog, PROTECTION_SAYS, PublishPicker, TraceDialog } from "./records/DocumentDialogs";
import { FOCUS_RING, LoadBlock, Panel, showRow, TabIntro, TableFrame, TD, TH, TR, useFocusOnce } from "./records/parts";
import { ATTENTION, compareWithVault, folderTrail, notInRoom, type Compared, type VaultState } from "./records/vault-compare";

const STATE_LABEL: Record<VaultState, string> = localized({
  current: ["À jour", "Up to date"],
  changed: ["Modifié dans le Coffre depuis", "Changed in the Vault since"],
  moved: ["Renommé ou déplacé dans le Coffre", "Renamed or moved in the Vault"],
  trashed: ["Dans la corbeille du Coffre", "In the Vault’s trash"],
  gone: ["Plus dans le Coffre", "No longer in the Vault"],
});
const STATE_TONE: Record<VaultState, Tone> = { current: "green", changed: "amber", moved: "amber", trashed: "amber", gone: "red" };

type Open = { kind: "level" | "remove" | "update" | "copies"; doc: AdminDocument } | null;

export function DocumentsTab({ focusId }: TabProps) {
  const api = useOwnerApi();
  const v = useVault();
  const room = useLoad(() => api.admin.documents.list(), []);
  const [query, setQuery] = useState("");
  const [picking, setPicking] = useState(false);
  const [tracing, setTracing] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const { republished } = useAccess();
  // Whatever changes the room here is also what the vault's own screens say about each file.
  const reload = useCallback(async () => {
    republished();
    await room.reload();
  }, [room.reload, republished]);

  // The vault's own publish dialog does the publishing. When it closes, the room may hold something new.
  const handedOver = v.dialog?.type === "publish" ? v.dialog.fileIds.join(",") : undefined;
  const wasPublishing = useRef(false);
  useEffect(() => {
    if (handedOver !== undefined) wasPublishing.current = true;
    else if (wasPublishing.current) {
      wasPublishing.current = false;
      void reload();
    }
  }, [handedOver, reload]);

  // Another tab sent the owner here for one document: it is brought into view.
  useFocusOnce(focusId, room.data, (data, id) => data.documents.some((d) => d.id === id) && showRow(id));

  const published = useMemo(() => new Set((room.data?.documents ?? []).map((d) => d.id)), [room.data]);
  const waiting = useMemo(() => notInRoom(v.files, published), [v.files, published]);
  const hasUploads = v.files.some((f) => !f.sample && !f.deleted && Boolean(f.sha256));

  return (
    <div data-documents data-publish-handoff={handedOver}>
      <TabIntro
        title={t("Documents", "Documents")}
        actions={
          <>
            <SearchField value={query} onChange={setQuery} placeholder={t("Nom ou dossier", "Name or folder")} />
            <Button icon={Fingerprint} data-trace-copy onClick={() => setTracing(true)}>
              {t("Retrouver une copie", "Trace a copy")}
            </Button>
            <Button variant="primary" icon={FileUp} data-publish-documents disabled={room.data === undefined} onClick={() => setPicking(true)}>
              {t("Publier des documents", "Publish documents")}
            </Button>
          </>
        }
      >
        {t(
          "Ce qui est publié dans la salle. Le Coffre est votre espace de travail, où personne d’autre n’entre ; la salle est ce que voient vos invités. Un document n’y apparaît que lorsque vous le publiez.",
          "What is published to the room. The Vault is your own working space, where nobody else comes in; the room is what your guests see. A document only appears there once you publish it.",
        )}
      </TabIntro>

      <LoadBlock state={room}>{(data) => <Published documents={data.documents} folders={data.folders} query={query} onOpen={setOpen} />}</LoadBlock>

      {picking && (
        <PublishPicker
          files={waiting}
          hasUploads={hasUploads}
          onClose={() => setPicking(false)}
          onContinue={(fileIds) => {
            setPicking(false);
            v.openDialog({ type: "publish", fileIds });
          }}
        />
      )}
      {tracing && <TraceDialog onClose={() => setTracing(false)} />}
      {open?.kind === "level" && <LevelDialog doc={open.doc} vaultFile={compareWithVault(open.doc, v.files).file} onClose={() => setOpen(null)} reload={() => void reload()} />}
      {open?.kind === "copies" && <CopiesDialog doc={open.doc} onClose={() => setOpen(null)} reload={() => void reload()} />}
      {open?.kind === "remove" && <RemoveConfirm doc={open.doc} state={compareWithVault(open.doc, v.files).state} onClose={() => setOpen(null)} reload={() => void reload()} />}
      {open?.kind === "update" && <UpdateConfirm doc={open.doc} compared={compareWithVault(open.doc, v.files)} onClose={() => setOpen(null)} reload={() => void reload()} />}
    </div>
  );
}

/* -------------------------------------------------------------------- List */

/** What a guest who downloads it receives, in a few words. */
function copiesLine(doc: AdminDocument): string {
  const how = doc.searchableCopies ? t("texte cherchable", "searchable text") : t("gravées dans la page", "burned into the page");
  if (doc.kind !== "docx") return t(`Copies des invités : ${how}`, `Guests’ copies: ${how}`);
  const from = doc.pdfVersion ? t("votre version PDF", "your PDF version") : t("PDF préparé par le Coffre", "PDF prepared by the Vault");
  return t(`Copies des invités : ${how} · ${from}`, `Guests’ copies: ${how} · ${from}`);
}

function Published({ documents, folders, query, onOpen }: { documents: AdminDocument[]; folders: RoomFolder[]; query: string; onOpen: (open: Open) => void }) {
  const v = useVault();
  const rows = useMemo(() => documents.map((doc) => ({ doc, compared: compareWithVault(doc, v.files), trail: folderTrail(folders, doc.folderId) })), [documents, folders, v.files]);
  const shown = useMemo(() => {
    const needle = fold(query.trim());
    return needle ? rows.filter((r) => fold(`${fullName(r.doc)} ${r.trail}`).includes(needle)) : rows;
  }, [rows, query]);

  if (documents.length === 0) {
    return (
      <Panel>
        <EmptyState
          icon={FileUp}
          title={t("Rien n’est publié pour l’instant", "Nothing is published yet")}
          hint={t("Vos invités ne voient que ce que vous publiez ici. Choisissez « Publier des documents » pour envoyer dans la salle des documents de votre Coffre.", "Your guests only see what you publish here. Choose “Publish documents” to send documents from your Vault to the room.")}
        />
      </Panel>
    );
  }

  const tally = (state: VaultState) => rows.filter((r) => r.compared.state === state).length;
  return (
    <>
      <Mismatch rows={rows} />
      {shown.length === 0 ? (
        <Panel>
          <EmptyState icon={FileUp} title={t("Aucun document ne correspond", "No document matches")} hint={t("Essayez un autre nom ou un autre dossier.", "Try another name or folder.")} />
        </Panel>
      ) : (
        <TableFrame label={t("Documents publiés dans la salle", "Documents published to the room")}>
          <thead>
            <tr className="bg-subtle">
              <th scope="col" className={`${TH} pl-4`}>
                {t("Document", "Document")}
              </th>
              <th scope="col" title={t("Le niveau de licence le plus bas qui l’ouvre, et sa protection dans la salle", "The lowest license level that opens it, and how it is protected in the room")} className={`${TH} hidden w-[156px] @min-[760px]:table-cell`}>
                {t("Niveau et protection", "Level and protection")}
              </th>
              <th scope="col" className={`${TH} hidden w-[72px] text-right @min-[1040px]:table-cell`}>
                {t("Taille", "Size")}
              </th>
              <th scope="col" title={t("Nombre d’ouvertures", "Number of openings")} className={`${TH} hidden w-[88px] text-right @min-[900px]:table-cell`}>
                {t("Ouvertures", "Opens")}
              </th>
              <th scope="col" title={t("Personnes différentes qui l’ont ouvert", "Different people who opened it")} className={`${TH} hidden w-[76px] text-right @min-[1040px]:table-cell`}>
                {t("Lecteurs", "Readers")}
              </th>
              <th scope="col" className={`${TH} hidden w-[144px] pl-5 @min-[900px]:table-cell`}>
                {t("Dernière ouverture", "Last opened")}
              </th>
              <th scope="col" className={`${TH} hidden w-[236px] @min-[560px]:table-cell`}>
                {t("Par rapport au Coffre", "Against the Vault")}
              </th>
              <th scope="col" className="w-[52px]">
                <span className="sr-only">{t("Actions", "Actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ doc, compared, trail }) => {
              const { state, file } = compared;
              const name = fullName(doc);
              const stale = state === "changed" || state === "moved";
              return (
                <tr key={doc.id} data-document={doc.id} data-name={name} data-vault={state} data-level={doc.level} data-protection={doc.protection} data-focus-id={doc.id} className={`${TR} ${FOCUS_RING}`}>
                  <td className={`${TD} pl-4`}>
                    <div className="flex items-center gap-3">
                      <FileIcon kind={doc.kind} />
                      <div className="min-w-0 flex-1">
                        <p title={name} className="truncate text-[13.5px] font-medium text-ink">
                          {name}
                        </p>
                        {!doc.stored && (
                          <p data-not-stored className="mt-1">
                            <Badge tone="red" title={t("La salle connaît ce document, mais son contenu n’est jamais arrivé : aucun invité ne le voit. Publiez-le de nouveau depuis le Coffre.", "The room knows of this document, but its content never arrived: no guest sees it. Publish it again from the Vault.")}>
                              {t("Envoi interrompu : à publier de nouveau", "Sending interrupted: publish again")}
                            </Badge>
                          </p>
                        )}
                        <p title={trail} className="truncate text-[12.5px] text-neutral-500">
                          {trail || "—"}
                        </p>
                        {(doc.kind === "docx" || doc.kind === "pdf") && (
                          <button type="button" data-copies-line data-searchable={doc.searchableCopies ? "yes" : "no"} data-pdf-version={doc.kind === "docx" ? (doc.pdfVersion ? "attached" : "none") : undefined} onClick={() => onOpen({ kind: "copies", doc })} className="mt-0.5 block max-w-full truncate text-left text-[12px] text-neutral-500 underline decoration-neutral-300 underline-offset-2 hover:text-ink hover:decoration-ink">
                            {copiesLine(doc)}
                          </button>
                        )}
                        {/* On a narrow screen the columns are gone: what they said is said here. */}
                        <p className="mt-1 text-[12px] text-neutral-500 @min-[760px]:hidden">
                          {levelLabel(doc.level)} · {ROOM_PROTECTION[doc.protection]}
                        </p>
                        <p className="mt-1.5 @min-[560px]:hidden">
                          <Badge tone={STATE_TONE[state]}>{STATE_LABEL[state]}</Badge>
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className={`${TD} hidden @min-[760px]:table-cell`}>
                    <p title={levelHint(doc.level)} className="text-ink">
                      {levelLabel(doc.level)}
                    </p>
                    <p title={PROTECTION_SAYS[doc.protection]} className="truncate text-[12.5px] text-neutral-500">
                      {ROOM_PROTECTION[doc.protection]}
                    </p>
                  </td>
                  <td className={`${TD} hidden whitespace-nowrap text-right tabular-nums @min-[1040px]:table-cell`}>{formatSize(doc.size)}</td>
                  <td className={`${TD} hidden text-right tabular-nums @min-[900px]:table-cell`}>{doc.opens}</td>
                  <td className={`${TD} hidden text-right tabular-nums @min-[1040px]:table-cell`}>{doc.readers}</td>
                  <td className={`${TD} hidden pl-5 @min-[900px]:table-cell`}>{doc.lastOpenedAt ? <When iso={doc.lastOpenedAt} /> : <span className="text-neutral-400">{t("Jamais", "Never")}</span>}</td>
                  <td className={`${TD} hidden pr-1 @min-[560px]:table-cell`}>
                    <Badge tone={STATE_TONE[state]} title={file && state === "changed" ? t(`Version du Coffre : ${formatInstant(file.versionAt ?? file.modifiedAt)}`, `The Vault’s version: ${formatInstant(file.versionAt ?? file.modifiedAt)}`) : undefined}>
                      {STATE_LABEL[state]}
                    </Badge>
                    {stale && (
                      <button type="button" data-document-update onClick={() => onOpen({ kind: "update", doc })} className="mt-1.5 flex items-center gap-1.5 py-0.5 text-left text-[12.5px] font-medium text-ink underline decoration-neutral-300 underline-offset-2 hover:decoration-ink">
                        <RefreshCw aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
                        {state === "changed" ? t("Publier le nouveau contenu", "Publish the new content") : t("Mettre la salle à jour", "Update the room")}
                      </button>
                    )}
                  </td>
                  <td className="w-[52px] pr-3 text-right align-middle">
                    <Dropdown.Root>
                      <Dropdown.Trigger asChild>
                        <IconButton icon={Ellipsis} label={t(`Actions pour ${name}`, `Actions for ${name}`)} round className="data-[state=open]:bg-fill" />
                      </Dropdown.Trigger>
                      <Dropdown.Portal>
                        <Dropdown.Content align="end" sideOffset={6} collisionPadding={12} className={MENU_CONTENT}>
                          <Dropdown.Item className={MENU_ITEM} onSelect={() => onOpen({ kind: "level", doc })}>
                            <SlidersHorizontal className="size-4 text-neutral-500" strokeWidth={1.75} /> {t("Niveau et protection…", "Level and protection…")}
                          </Dropdown.Item>
                          {(doc.kind === "docx" || doc.kind === "pdf") && (
                            <Dropdown.Item className={MENU_ITEM} data-copies-menu onSelect={() => onOpen({ kind: "copies", doc })}>
                              <FileText className="size-4 text-neutral-500" strokeWidth={1.75} /> {t("Copies des invités…", "Guests’ copies…")}
                            </Dropdown.Item>
                          )}
                          {stale && (
                            <Dropdown.Item className={MENU_ITEM} onSelect={() => onOpen({ kind: "update", doc })}>
                              <RefreshCw className="size-4 text-neutral-500" strokeWidth={1.75} /> {state === "changed" ? t("Publier le nouveau contenu…", "Publish the new content…") : t("Mettre la salle à jour…", "Update the room…")}
                            </Dropdown.Item>
                          )}
                          {file && !file.deleted && (
                            <Dropdown.Item className={MENU_ITEM} onSelect={() => v.navigate({ view: "folder", id: file.folderId })}>
                              <FolderOpen className="size-4 text-neutral-500" strokeWidth={1.75} /> {t("Voir dans le Coffre", "Show in the Vault")}
                            </Dropdown.Item>
                          )}
                          <Dropdown.Separator className={MENU_SEPARATOR} />
                          <Dropdown.Item className={`${MENU_ITEM} !text-red-600 data-[highlighted]:!bg-red-50`} onSelect={() => onOpen({ kind: "remove", doc })}>
                            <Trash2 className="size-4 text-red-500" strokeWidth={1.75} /> {t("Retirer de la salle…", "Take out of the room…")}
                          </Dropdown.Item>
                        </Dropdown.Content>
                      </Dropdown.Portal>
                    </Dropdown.Root>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableFrame>
      )}
      <p className="mt-3 text-[12.5px] text-neutral-500" data-documents-count>
        {shown.length === rows.length ? t(`${count(rows.length, "document")} dans la salle`, `${count(rows.length, "document")} in the room`) : t(`${shown.length} sur ${count(rows.length, "document")} dans la salle`, `${shown.length} of ${count(rows.length, "document")} in the room`)}
        {tally("current") > 0 && tally("current") < rows.length && <> · {t(`${tally("current")} à jour avec le Coffre`, `${tally("current")} up to date with the Vault`)}</>}
        {tally("current") === rows.length && <> · {t(rows.length > 1 ? "tous à jour avec le Vault" : "à jour avec le Vault", rows.length === 1 ? "up to date with the Vault" : "all up to date with the Vault")}</>}
      </p>
    </>
  );
}

/**
 * Says where the room and the vault no longer agree, document by document,
 * and what that means for guests meanwhile. That last part is not the same
 * in the demonstration, where the room keeps no copy of its own and reads
 * from the vault, as on a real server, which does keep one.
 */
function Mismatch({ rows }: { rows: { doc: AdminDocument; compared: Compared }[] }) {
  const { mode } = useAccess();
  const lines = ATTENTION.map((state) => ({ state, names: rows.filter((r) => r.compared.state === state).map((r) => fullName(r.doc)) })).filter((line) => line.names.length > 0);
  if (!lines.length) return null;
  // One document is named; several are counted.
  const says = (state: Exclude<VaultState, "current">, names: string[]): ReactNode => {
    const n = names.length;
    const name = <span className="font-semibold">{names[0]}</span>;
    switch (state) {
      case "changed":
        return n === 1
          ? t(
              <>{name} a changé dans le Vault depuis sa publication. Publiez le nouveau contenu pour mettre la salle à jour.</>,
              <>{name} changed in the Vault since it was published. Publish the new content to bring the room up to date.</>,
            )
          : t(`${n} documents ont changé dans le Coffre depuis leur publication. Publiez leur nouveau contenu pour mettre la salle à jour.`, `${n} documents changed in the Vault since they were published. Publish their new content to bring the room up to date.`);
      case "moved":
        return n === 1
          ? t(
              <>{name} a été renommé ou déplacé dans le Vault. La salle garde l’ancien nom et l’ancien dossier tant que vous ne la mettez pas à jour.</>,
              <>{name} was renamed or moved in the Vault. The room keeps the earlier name and folder until you update it.</>,
            )
          : t(`${n} documents ont été renommés ou déplacés dans le Coffre. La salle garde les anciens noms et dossiers tant que vous ne la mettez pas à jour.`, `${n} documents were renamed or moved in the Vault. The room keeps the earlier names and folders until you update it.`);
      case "trashed":
        return n === 1
          ? t(<>{name} est dans la corbeille du Vault. Restaurez-le dans le Vault, ou retirez-le de la salle.</>, <>{name} is in the Vault’s trash. Restore it in the Vault, or take it out of the room.</>)
          : t(`${n} documents sont dans la corbeille du Coffre. Restaurez-les dans le Coffre, ou retirez-les de la salle.`, `${n} documents are in the Vault’s trash. Restore them in the Vault, or take them out of the room.`);
      case "gone":
        return n === 1
          ? t(<>{name} n’est plus dans le Vault. Retirez-le de la salle s’il ne doit plus être partagé.</>, <>{name} is no longer in the Vault. Take it out of the room if it should no longer be shared.</>)
          : t(`${n} documents ne sont plus dans le Coffre. Retirez-les de la salle s’ils ne doivent plus être partagés.`, `${n} documents are no longer in the Vault. Take them out of the room if they should no longer be shared.`);
    }
  };
  // A document that was only renamed or moved still reads the same: guests are not affected by it.
  const affectsGuests = lines.some((line) => line.state !== "moved");
  return (
    <div className="mb-4" data-vault-mismatch>
      <Banner tone="warn" title={t("La salle et votre Coffre ne disent plus la même chose", "The room and your Vault no longer match")}>
        <ul className={lines.length > 1 ? "list-disc space-y-1 pl-4" : undefined}>
          {lines.map(({ state, names }) => (
            <li key={state} data-mismatch={state}>
              {says(state, names)}
            </li>
          ))}
        </ul>
        {affectsGuests && (
          <p className="mt-2" data-mismatch-guests={mode}>
            {mode === "demo"
              ? t(
                  "Dans cette démonstration, la salle ne garde pas de copie : elle lit directement dans votre Coffre. Les invités ne peuvent donc pas ouvrir un document qui y a changé ou qui en est sorti. Sur un vrai serveur, ils continueraient de lire ce qui a été publié.",
                  "In this demonstration the room keeps no copy of its own: it reads straight from your Vault. So guests cannot open a document that has changed there or has left it. On a real server they would keep reading what was published.",
                )
              : t("En attendant, les invités continuent de lire ce qui a été publié : la salle en garde sa propre copie.", "Meanwhile, guests keep reading what was published: the room keeps its own copy.")}
          </p>
        )}
      </Banner>
    </div>
  );
}

/* ----------------------------------------------------------------- Actions */

function RemoveConfirm({ doc, state, onClose, reload }: { doc: AdminDocument; state: VaultState; onClose: () => void; reload: () => void }) {
  const api = useOwnerApi();
  const { mode } = useAccess();
  const { notify } = useVault();
  const act = useAct();
  const name = fullName(doc);
  const remove = async () => {
    const done = await act.run(() => api.admin.documents.unpublish(doc.id));
    // Refused or not, the list behind is brought up to date: a refusal here usually means it was already taken out.
    reload();
    if (!done) return;
    notify(t(`${name} retiré de la salle`, `${name} taken out of the room`));
    onClose();
  };
  return (
    <Confirm title={t(`Retirer ${name} de la salle ?`, `Take ${name} out of the room?`)} confirmLabel={t("Retirer de la salle", "Take out of the room")} danger busy={act.busy} error={act.error} onConfirm={() => void remove()} onClose={onClose}>
      <p>{t("Dès maintenant, plus aucun invité ne le verra ni ne pourra l’ouvrir.", "From now on, no guest will see it or be able to open it.")}</p>
      <p data-consequences>
        {state === "gone"
          ? mode === "demo"
            ? t("Il n’est plus dans votre Coffre : il ne pourra pas être publié de nouveau.", "It is no longer in your Vault: it cannot be published again.")
            : t(
                "Il n’est plus dans votre Coffre : la salle en garde la dernière copie, et la retirer supprime cette copie. Il ne pourra pas être publié de nouveau.",
                "It is no longer in your Vault: the room holds the last copy of it, and taking it out deletes that copy. It cannot be published again.",
              )
          : t("Il reste dans votre Coffre, et vous pourrez le publier de nouveau.", "It stays in your Vault, and you can publish it again.")}
      </p>
      <p>{t("Le journal garde la trace de qui l’a ouvert.", "The log keeps the record of who opened it.")}</p>
    </Confirm>
  );
}

function UpdateConfirm({ doc, compared, onClose, reload }: { doc: AdminDocument; compared: Compared; onClose: () => void; reload: () => void }) {
  const api = useOwnerApi();
  const v = useVault();
  const act = useAct();
  const [unreadable, setUnreadable] = useState(false);
  const { file, state } = compared;
  const name = fullName(doc);
  // The vault changed again while this was open, and there is nothing left to send.
  if (!file || (state !== "changed" && state !== "moved")) return null;
  const content = state === "changed";
  const renamed = fullName(file) !== name;
  const refiled = file.folderId !== doc.folderId;

  const send = async () => {
    setUnreadable(false);
    const outcome = await act.run(async () => {
      // Read before anything is announced: if the vault cannot give the bytes, the room must stay as it is.
      const original = content ? await v.readOriginal(file) : null;
      if (original && original.status !== "ok") return "missing" as const;
      // The room's folders follow the vault's, so that a folder made since exists there too.
      await api.admin.documents.syncFolders(roomFolders(v.folders));
      return publishFile(
        api,
        file,
        async (f) => {
          const bytes = original ?? (await v.readOriginal(f));
          return bytes.status === "ok" ? bytes.blob : null;
        },
        { level: doc.level, protection: doc.protection },
      );
    });
    if (!outcome) return reload();
    if (outcome !== "published") return setUnreadable(true);
    reload();
    v.notify(content ? t(`La salle a maintenant le nouveau contenu de ${fullName(file)}`, `The room now has the new content of ${fullName(file)}`) : t(`${fullName(file)} est à jour dans la salle`, `${fullName(file)} is up to date in the room`));
    onClose();
  };

  return (
    <Confirm
      title={content ? t(`Publier le nouveau contenu de ${name} ?`, `Publish the new content of ${name}?`) : t(`Mettre ${name} à jour dans la salle ?`, `Update ${name} in the room?`)}
      confirmLabel={content ? t("Publier le nouveau contenu", "Publish the new content") : t("Mettre à jour", "Update")}
      busy={act.busy}
      error={act.error}
      onConfirm={() => void send()}
      onClose={onClose}
    >
      <div data-consequences className="space-y-3">
        {content && (
          <p>
            {t(
              `Les invités liront la version qui est dans votre Coffre (${formatSize(file.size)}, du ${formatInstant(file.versionAt ?? file.modifiedAt)}), à la place de celle publiée le ${formatDay(doc.updatedAt)}.`,
              `Guests will read the version that is in your Vault (${formatSize(file.size)}, from ${formatInstant(file.versionAt ?? file.modifiedAt)}), in place of the one published ${formatDay(doc.updatedAt)}.`,
            )}
          </p>
        )}
        {renamed && <p>{t(`Dans la salle, il s’appellera ${fullName(file)}.`, `In the room it will be called ${fullName(file)}.`)}</p>}
        {refiled && <p>{t(`Dans la salle, il sera classé sous ${folderTrail(v.folders, file.folderId)}.`, `In the room it will be filed under ${folderTrail(v.folders, file.folderId)}.`)}</p>}
        <p>
          {content
            ? t("Son niveau et sa protection ne changent pas. Il sera signalé comme nouveau aux invités qui peuvent l’ouvrir.", "Its level and protection do not change. It will be marked as new for the guests who can open it.")
            : t("Son contenu, son niveau et sa protection ne changent pas.", "Its content, level and protection do not change.")}
        </p>
      </div>
      {unreadable && (
        <Banner tone="error">
          {t(
            "Le Coffre n’a pas pu lire ce fichier : il est introuvable, ou son contenu ne correspond plus à son empreinte. Le contenu de la salle n’a pas été remplacé.",
            "The Vault could not read this file: it is missing, or its content no longer matches its fingerprint. The room’s content was not replaced.",
          )}
        </Banner>
      )}
    </Confirm>
  );
}
