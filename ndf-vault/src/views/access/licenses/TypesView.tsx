"use client";

/**
 * License types: the models licenses are issued from. A type says what a
 * license opens and how long it lasts; a license keeps its own copy of
 * that, so changing a type never reaches the licenses already issued.
 */
import clsx from "clsx";
import { ArchiveRestore, Pencil, Shapes, Trash2 } from "lucide-react";
import { useState } from "react";
import type { AccessSettings, License, LicenseType } from "@/access/contract";
import { Badge, Banner, BiField, Card, Confirm, ErrorNote, FieldError } from "@/components/access/kit";
import { Field, INPUT, ModalShell } from "@/components/dialog-kit";
import { Button, EmptyState } from "@/components/ui";
import type { TypeInput } from "@/lib/access/client";
import { useAct, useOwnerApi } from "@/lib/access/provider";
import { durationText, fieldProblem, levelLabel, ROOM_PROTECTION, say } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import { DEFAULT_TERMS, termsOf, type TermsValue } from "../parts/TermsEditor";
import { SELECT_ARROWS, TermsForm } from "./parts";
import { agreementsText, startWithinText } from "./words";

/** What the form shows an error for by itself; anything else the server remarks on is listed under the form. */
const SHOWN_FIELDS = new Set(["name", "description", "sort", "level", "folders", "durationDays", "maxDevices"]);
const FIELD_NAME: Record<string, () => string> = {
  protection: () => t("Protection des documents", "Document protection"),
  idleMinutes: () => t("Déconnexion après inactivité", "Sign out when idle for"),
  starts: () => t("Point de départ des jours", "Where the days count from"),
  activateWithinDays: () => t("Délai pour s’en servir", "Deadline to start using it"),
  allowDownload: () => t("Téléchargement", "Downloads"),
  requireTerms: () => t("Conditions d’accès", "Terms of access"),
  requireNda: () => t("Entente de confidentialité", "Confidentiality agreement"),
  archived: () => t("Archivage", "Archiving"),
};

/* ----------------------------------------------------------------- Dialog */

/** Creates a type, or changes one. */
function TypeDialog({ type, nextSort, onClose, onSaved }: { type: LicenseType | null; nextSort: number; onClose: () => void; onSaved: (type: LicenseType, created: boolean) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const [name, setName] = useState(type?.name ?? { en: "", fr: "" });
  const [description, setDescription] = useState(type?.description ?? { en: "", fr: "" });
  const [terms, setTerms] = useState<TermsValue>(() => (type ? termsOf(type) : DEFAULT_TERMS));
  const [sort, setSort] = useState(type?.sort ?? nextSort);
  const fields = act.error?.code === "invalid" ? act.error.fields : {};
  const others = Object.entries(fields).filter(([field]) => !SHOWN_FIELDS.has(field));

  const save = async () => {
    if (act.busy) return;
    const input: TypeInput = { ...terms, name, description, sort, archived: type?.archived ?? false };
    const saved = await act.run(() => (type ? api.admin.types.update(type.id, input) : api.admin.types.create(input)));
    if (saved) onSaved(saved, !type);
  };

  return (
    <ModalShell
      title={type ? t("Modifier le type de licence", "Edit the license type") : t("Nouveau type de licence", "New license type")}
      description={type ? t("Les licences déjà émises gardent ce qu’elles avaient : seules les prochaines suivront ces réglages.", "Licenses already issued keep what they had: only the next ones will follow these settings.") : t("Un modèle pour les licences que vous émettrez ensuite.", "A model for the licenses you will issue from now on.")}
      width={600}
      onClose={onClose}
      onSubmit={() => void save()}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={act.busy} data-action="type-save">
            {type ? t("Enregistrer le type", "Save the type") : t("Créer le type", "Create the type")}
          </Button>
        </>
      }
    >
      <div data-type-dialog className={SELECT_ARROWS}>
        <BiField id="type-name" label={t("Nom", "Name")} hint={t("Ce que la personne lit sur sa licence. Sans nom en français, l’anglais est affiché.", "What the person reads on their license. Without a French name, the English one is shown.")} value={name} onChange={setName} maxLength={80} />
        {fields.name && (
          <div className="-mt-2.5 mb-4">
            <FieldError>{fieldProblem(fields.name)}</FieldError>
          </div>
        )}
        <BiField id="type-description" label={t("Description (facultatif)", "Description (optional)")} hint={t("Pour vous, dans cette liste.", "For you, in this list.")} value={description} onChange={setDescription} rows={2} maxLength={300} />
        {fields.description && (
          <div className="-mt-2.5 mb-4">
            <FieldError>{fieldProblem(fields.description)}</FieldError>
          </div>
        )}

        <TermsForm value={terms} onChange={setTerms} errors={fields} idPrefix="type" />

        <div className="mt-4">
          <Field label={t("Rang dans les listes", "Position in lists")} hint={t("Les types sont proposés du plus petit au plus grand rang.", "Types are offered from the lowest position to the highest.")}>
            <input
              id="type-sort"
              type="number"
              min={0}
              max={9999}
              value={sort}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                setSort(Number.isFinite(n) && e.target.value.trim() !== "" ? Math.min(9999, Math.max(0, n)) : 0);
              }}
              className={clsx(INPUT, "!w-28")}
            />
            <FieldError>{fieldProblem(fields.sort)}</FieldError>
          </Field>
        </div>

        {others.length > 0 && (
          <div className="mt-4" data-type-other-errors>
            <Banner tone="error">
              <ul className="space-y-0.5">
                {others.map(([field, problem]) => (
                  <li key={field}>
                    <span className="font-medium">{FIELD_NAME[field]?.() ?? field}</span>
                    {t(" : ", ": ")}
                    {fieldProblem(problem)}
                  </li>
                ))}
              </ul>
            </Banner>
          </div>
        )}
        {act.error && (
          <div className="mt-4">
            <ErrorNote error={act.error} />
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/* ------------------------------------------------------------------- List */

function TypeFact({ label, children }: { label: string; children: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-neutral-500">{label}</dt>
      <dd className="mt-0.5 break-words text-[13px] font-medium text-ink">{children}</dd>
    </div>
  );
}

type Open = null | { kind: "new" } | { kind: "edit" | "delete" | "restore"; type: LicenseType };

export function TypesView({ types, licenses, settings, creating, onCreatingDone, onChanged }: {
  types: LicenseType[];
  /** To say how many licenses were issued from each type. Undefined while they load. */
  licenses: License[] | undefined;
  settings: AccessSettings | undefined;
  /** True when "New type" was pressed in the bar above. */
  creating: boolean;
  onCreatingDone: () => void;
  onChanged: () => void;
}) {
  const api = useOwnerApi();
  const { notify } = useVault();
  const act = useAct();
  const [picked, setPicked] = useState<Open>(null);
  const open: Open = creating ? { kind: "new" } : picked;
  const close = () => {
    setPicked(null);
    onCreatingDone();
    act.clear();
  };
  const issued = (type: LicenseType) => licenses?.filter((l) => l.typeId === type.id).length;
  const nextSort = types.reduce((max, type) => Math.max(max, type.sort), 0) + 1;

  const remove = async (type: LicenseType) => {
    const result = await act.run(() => api.admin.types.remove(type.id));
    if (!result) return;
    close();
    // The server decides: a type that licenses were issued from is kept, out of use, so that they still say what they are.
    notify(
      result.archived
        ? t(`« ${say(type.name)} » est archivé, pas supprimé : des licences en sont issues. Il n’est plus proposé.`, `“${say(type.name)}” is archived, not deleted: licenses were issued from it. It is no longer offered.`)
        : t(`Type « ${say(type.name)} » supprimé.`, `Type “${say(type.name)}” deleted.`),
    );
    onChanged();
  };
  const restore = async (type: LicenseType) => {
    const { id, ...input } = type;
    const result = await act.run(() => api.admin.types.update(id, { ...input, archived: false }));
    if (!result) return;
    close();
    notify(t(`« ${say(type.name)} » est de nouveau proposé.`, `“${say(type.name)}” is offered again.`));
    onChanged();
  };

  const deleting = open?.kind === "delete" ? open.type : null;
  const deletingCount = deleting ? issued(deleting) : undefined;
  const isDefault = (type: LicenseType) => settings?.licenses.defaultTypeId === type.id;
  const autoApproves = (type: LicenseType) => settings?.priority.invitations.some((i) => i.active && i.autoApproveTypeId === type.id) ?? false;

  return (
    <div data-license-types>
      {types.length === 0 ? (
        <div className="rounded-xl border border-line bg-white">
          <EmptyState
            icon={Shapes}
            title={t("Aucun type de licence", "No license type")}
            hint={t("Sans type, aucune demande ne peut être approuvée et aucune licence émise. Créez-en un avec « Nouveau type ».", "Without a type, no request can be approved and no license issued. Create one with “New type”.")}
          />
        </div>
      ) : (
        <Card flush>
          <ul className="divide-y divide-hair">
            {types.map((type) => {
              const count = issued(type);
              return (
                <li key={type.id} data-type={type.id} data-archived={type.archived} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                    <div className="min-w-0 flex-1 basis-[260px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="break-words text-[14px] font-semibold text-ink">{say(type.name)}</h2>
                        {type.archived && <Badge title={t("Plus proposé pour de nouvelles licences. Les licences qui en sont issues continuent de fonctionner.", "No longer offered for new licenses. The licenses issued from it keep working.")}>{t("Archivé", "Archived")}</Badge>}
                        {isDefault(type) && !type.archived && <Badge tone="blue" title={t("Le type proposé en premier quand vous approuvez une demande. Se change dans les réglages.", "The type offered first when you approve a request. Changed in the settings.")}>{t("Proposé en premier", "Offered first")}</Badge>}
                      </div>
                      {say(type.description) && <p className="mt-0.5 break-words text-[13px] leading-[19px] text-neutral-500">{say(type.description)}</p>}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {type.archived && (
                        <Button size="sm" icon={ArchiveRestore} onClick={() => setPicked({ kind: "restore", type })} data-action="type-restore">
                          {t("Proposer de nouveau", "Offer again")}
                        </Button>
                      )}
                      <Button size="sm" icon={Pencil} onClick={() => setPicked({ kind: "edit", type })} data-action="type-edit" aria-label={t(`Modifier le type ${say(type.name)}`, `Edit the type ${say(type.name)}`)}>
                        {t("Modifier", "Edit")}
                      </Button>
                      {/* An archived type is one that licenses were issued from: deleting it again would change nothing. */}
                      {!type.archived && (
                        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setPicked({ kind: "delete", type })} data-action="type-delete" aria-label={t(`Supprimer le type ${say(type.name)}`, `Delete the type ${say(type.name)}`)}>
                          {t("Supprimer", "Delete")}
                        </Button>
                      )}
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-3">
                    <TypeFact label={t("Niveau", "Level")}>{levelLabel(type.level)}</TypeFact>
                    <TypeFact label={t("Durée", "Duration")}>{durationText(type.durationDays, type.starts)}</TypeFact>
                    <TypeFact label={t("Protection des documents", "Document protection")}>{type.allowDownload ? t(`${ROOM_PROTECTION[type.protection]}, téléchargement permis`, `${ROOM_PROTECTION[type.protection]}, downloads allowed`) : ROOM_PROTECTION[type.protection]}</TypeFact>
                  </dl>
                  <p className="mt-2.5 text-[12.5px] leading-[18px] text-neutral-500">
                    {[
                      type.folders.includes("*") ? t("Tous les dossiers", "All folders") : t(`${type.folders.length} dossier${type.folders.length > 1 ? "s" : ""} seulement`, `${type.folders.length} folder${type.folders.length === 1 ? "" : "s"} only`),
                      t(`${type.maxDevices} appareil${type.maxDevices > 1 ? "s" : ""} à la fois`, `${type.maxDevices} device${type.maxDevices === 1 ? "" : "s"} at once`),
                      t(`À accepter : ${agreementsText(type).toLowerCase()}`, `To accept: ${agreementsText(type).toLowerCase()}`),
                      startWithinText(type),
                      ...(count === undefined ? [] : [count === 0 ? t("Aucune licence émise", "No license issued") : t(`${count} licence${count > 1 ? "s" : ""} émise${count > 1 ? "s" : ""}`, `${count} license${count === 1 ? "" : "s"} issued`)]),
                    ].join(" · ")}
                  </p>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {(open?.kind === "new" || open?.kind === "edit") && (
        <TypeDialog
          type={open.kind === "edit" ? open.type : null}
          nextSort={nextSort}
          onClose={close}
          onSaved={(saved, created) => {
            close();
            notify(created ? t(`Type « ${say(saved.name)} » créé.`, `Type “${say(saved.name)}” created.`) : t(`Type « ${say(saved.name)} » enregistré. Les licences déjà émises ne changent pas.`, `Type “${say(saved.name)}” saved. Licenses already issued do not change.`));
            onChanged();
          }}
        />
      )}

      {deleting && (
        <Confirm
          title={t(`Supprimer le type « ${say(deleting.name)} » ?`, `Delete the type “${say(deleting.name)}”?`)}
          confirmLabel={deletingCount ? t("Archiver le type", "Archive the type") : t("Supprimer le type", "Delete the type")}
          danger={!deletingCount}
          busy={act.busy}
          error={act.error}
          onConfirm={() => void remove(deleting)}
          onClose={close}
        >
          <div data-type-delete className="space-y-3">
            {deletingCount === undefined ? (
              <p className="text-ink">{t("S’il n’a servi à émettre aucune licence, il est supprimé pour de bon. Sinon il est archivé : ses licences continuent de fonctionner, et il n’est plus proposé.", "If no license was ever issued from it, it is deleted for good. Otherwise it is archived: its licenses keep working, and it is no longer offered.")}</p>
            ) : deletingCount > 0 ? (
              <p className="text-ink">
                {t(
                  `${deletingCount} licence${deletingCount > 1 ? "s ont été émises" : " a été émise"} à partir de ce type : il sera archivé, pas supprimé. Ces licences continuent de fonctionner comme avant ; le type n’est simplement plus proposé pour les suivantes.`,
                  `${deletingCount} license${deletingCount === 1 ? " was" : "s were"} issued from this type: it will be archived, not deleted. Those licenses keep working as before; the type is simply no longer offered for the next ones.`,
                )}
              </p>
            ) : (
              <p className="text-ink">{t("Aucune licence n’a été émise à partir de ce type : il sera supprimé pour de bon.", "No license was issued from this type: it will be deleted for good.")}</p>
            )}
            {isDefault(deleting) && <Banner tone="warn">{t("C’est le type proposé en premier quand vous approuvez une demande. Pensez à en choisir un autre dans les réglages des licences.", "This is the type offered first when you approve a request. Remember to choose another one in the license settings.")}</Banner>}
            {autoApproves(deleting) && <Banner tone="warn">{t("Un code d’invitation approuve d’office avec ce type. Revoyez ce code dans les réglages : il ne pourra plus s’y fier.", "An invitation code approves at once with this type. Review that code in the settings: it will no longer be able to rely on it.")}</Banner>}
          </div>
        </Confirm>
      )}

      {open?.kind === "restore" && (
        <Confirm title={t(`Proposer de nouveau « ${say(open.type.name)} » ?`, `Offer “${say(open.type.name)}” again?`)} confirmLabel={t("Proposer de nouveau", "Offer again")} busy={act.busy} error={act.error} onConfirm={() => void restore(open.type)} onClose={close}>
          <p className="text-ink">{t("Ce type redevient disponible pour approuver une demande ou émettre une licence. Rien ne change pour les licences existantes.", "This type becomes available again for approving a request or issuing a license. Nothing changes for existing licenses.")}</p>
        </Confirm>
      )}
    </div>
  );
}
