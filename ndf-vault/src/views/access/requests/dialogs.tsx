"use client";

/**
 * What the owner decides about a request, each in a dialog of its own:
 * approve, decline, ask a question first, set the importance by hand, erase.
 * A dialog only asks; the page that opened it says what happened afterwards.
 */
import { SlidersHorizontal, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AccessSettings, Application, Band, LicenseType } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { Banner, Confirm, ErrorNote, Fact, FieldError, Loading, SELECT, TEXTAREA } from "@/components/access/kit";
import { Field, INPUT, ModalShell, Note, Toggle } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import type { AccessError } from "@/lib/access/client";
import { useAct, useOwnerApi, type Loaded } from "@/lib/access/provider";
import { APPLICATION_STATUS, durationText, errorText, fieldProblem, levelLabel, ROOM_PROTECTION, say } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import type { TabProps } from "../AccessView";
import { TermsEditor, termsOf, type TermsValue } from "../parts/TermsEditor";
import { AdviceBadge, BandBadge, DemoMailNote, Spinner } from "./parts";

/** The request is no longer what the dialog was opened on: decided by someone else in the meantime, or gone. */
export type Gone = "conflict" | "not_found";

interface DialogProps {
  application: Application;
  onClose: () => void;
  /** The server answered that the request was already decided, or no longer exists. */
  onGone: (why: Gone) => void;
}

/** Hands a "too late" answer to the page, which reloads and says so; the dialog has nothing left to ask. */
function useGone(error: AccessError | null, onGone: (why: Gone) => void): boolean {
  const tell = useRef(onGone);
  tell.current = onGone;
  const gone = error?.code === "conflict" || error?.code === "not_found";
  useEffect(() => {
    if (error?.code === "conflict" || error?.code === "not_found") tell.current(error.code);
  }, [error]);
  return gone;
}

const fieldsOf = (error: AccessError | null): Record<string, string> => (error?.code === "invalid" ? error.fields : {});

/** Who the decision is about, at the top of each dialog: the address is the one a license goes to. */
function Applicant({ application }: { application: Application }) {
  return (
    <div data-dialog-applicant className="mb-4 rounded-[10px] border border-line bg-subtle px-3 py-2.5 text-[13px] leading-[19px]">
      <p className="font-medium text-ink">{application.name}</p>
      <p className="break-all text-neutral-600">{application.email}</p>
    </div>
  );
}

/* ----------------------------------------------------------------- Approve */

export function ApproveDialog({ application, settings, types, go, onClose, onDone, onGone }: DialogProps & { settings: AccessSettings; types: Loaded<LicenseType[]>; go: TabProps["go"]; onDone: (updated: Application) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const gone = useGone(act.error, onGone);
  const usable = (types.data ?? []).filter((type) => !type.archived);
  // The AI's suggestion comes first when there is one; otherwise the type the owner chose to propose first.
  const fromAi = usable.find((type) => type.id === application.assessment?.suggestedTypeId);
  const usual = usable.find((type) => type.id === settings.licenses.defaultTypeId);
  const proposed = fromAi ?? usual ?? usable[0];
  const [chosenId, setChosenId] = useState<string | null>(null);
  const type = usable.find((candidate) => candidate.id === chosenId) ?? proposed;
  // Null while the license is to be issued exactly as its type says.
  const [adjusted, setAdjusted] = useState<TermsValue | null>(null);
  const [message, setMessage] = useState("");
  const fields = fieldsOf(act.error);

  const approve = async () => {
    if (!type) return;
    const words = message.trim();
    const updated = await act.run(() => api.admin.applications.approve(application.id, { typeId: type.id, ...(adjusted && { terms: adjusted }), ...(words && { message: words }) }));
    if (updated) onDone(updated);
  };

  const choose = (id: string) => {
    setChosenId(id);
    const next = usable.find((candidate) => candidate.id === id);
    // Adjustments start from the type: another type, another starting point.
    if (adjusted && next) setAdjusted(termsOf(next));
  };

  return (
    <ModalShell
      title={t("Approuver la demande", "Approve the request")}
      description={t("Une licence est émise à cette adresse, et un courriel explique comment se connecter.", "A license is issued to this address, and an email explains how to sign in.")}
      onClose={onClose}
      onSubmit={() => void approve()}
      width={adjusted ? 600 : 480}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={act.busy || !type} icon={act.busy ? Spinner : undefined}>
            {t("Approuver", "Approve")}
          </Button>
        </>
      }
    >
      <Applicant application={application} />
      {types.data === undefined ? (
        types.error ? (
          <Banner tone="error" action={<Button size="sm" onClick={() => void types.reload()}>{t("Réessayer", "Try again")}</Button>}>
            {errorText(types.error)}
          </Banner>
        ) : (
          <Loading />
        )
      ) : !type ? (
        <Banner
          tone="warn"
          title={t("Aucun type de licence à émettre", "There is no license type to issue")}
          action={
            <Button
              size="sm"
              onClick={() => {
                onClose();
                go("licenses");
              }}
            >
              {t("Licences", "Licenses")}
            </Button>
          }
        >
          {t("Approuver, c’est émettre une licence d’un type que vous avez défini. Créez-en un sous « Licences », puis revenez.", "Approving issues a license of a type you have defined. Create one under “Licenses”, then come back.")}
        </Banner>
      ) : (
        <>
          <Field label={t("Type de licence", "License type")} hint={say(type.description)}>
            <select id="approve-type" data-autofocus value={type.id} onChange={(e) => choose(e.target.value)} className={SELECT}>
              {usable.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {say(candidate.name)}
                </option>
              ))}
            </select>
            <FieldError>{fieldProblem(fields.typeId)}</FieldError>
          </Field>

          {fromAi && type.id === fromAi.id && (
            <p data-approve-suggested className="-mt-1 mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] leading-[18px] text-neutral-600">
              <AdviceBadge />
              {usual && usual.id !== fromAi.id
                ? t(`Type suggéré par l’IA. Celui que vous proposez d’habitude : ${say(usual.name)}.`, `Type suggested by the AI. The one you usually propose: ${say(usual.name)}.`)
                : t("Type suggéré par l’IA, qui est aussi celui que vous proposez d’habitude.", "Type suggested by the AI, which is also the one you usually propose.")}
            </p>
          )}

          {adjusted ? (
            // The shared form lets its two day-count boxes take the whole line, which squeezes the list beside them to nothing: they are held to their width from here.
            <div data-approve-adjusting className="mb-4 rounded-[10px] border border-line p-3 [&_#approve-days]:!w-24 [&_#approve-within]:!w-24">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12.5px] font-medium text-neutral-700">{t("Ajusté pour cette personne", "Adjusted for this person")}</p>
                <Button size="sm" variant="ghost" icon={Undo2} onClick={() => setAdjusted(null)}>
                  {t("Revenir au type tel quel", "Back to the type as it is")}
                </Button>
              </div>
              <TermsEditor value={adjusted} onChange={setAdjusted} errors={fields} idPrefix="approve" />
              <p className="mt-3 text-[12px] leading-[17px] text-neutral-500">{t("Ces changements ne valent que pour cette licence : le type reste tel quel.", "These changes apply to this license only: the type itself stays as it is.")}</p>
            </div>
          ) : (
            <div className="mb-4">
              <dl data-approve-terms className="rounded-[10px] border border-line px-3 py-0.5">
                <Fact label={t("Niveau", "Level")}>{levelLabel(type.level)}</Fact>
                <Fact label={t("Durée", "Duration")}>{durationText(type.durationDays, type.starts)}</Fact>
                <Fact label={t("Protection des documents", "Document protection")}>{ROOM_PROTECTION[type.protection]}</Fact>
              </dl>
              <Button size="sm" icon={SlidersHorizontal} className="mt-2.5" onClick={() => setAdjusted(termsOf(type))} data-approve-adjust>
                {t("Ajuster pour cette personne", "Adjust for this person")}
              </Button>
            </div>
          )}

          <Field label={t("Quelques mots pour cette personne (facultatif)", "A few words to this person (optional)")} hint={t("Cités dans le courriel qui lui annonce son accès.", "Quoted in the email that tells them about their access.")}>
            <textarea id="approve-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={LIMITS.message} className={TEXTAREA} />
            <FieldError>{fieldProblem(fields.message)}</FieldError>
          </Field>

          <div className="space-y-2">
            <DemoMailNote />
            {!gone && <ErrorNote error={act.error} />}
          </div>
        </>
      )}
    </ModalShell>
  );
}

/* ----------------------------------------------------------------- Decline */

export function DeclineDialog({ application, onClose, onDone, onGone }: DialogProps & { onDone: (updated: Application, told: boolean) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const gone = useGone(act.error, onGone);
  const [tell, setTell] = useState(true);
  const [message, setMessage] = useState("");
  const fields = fieldsOf(act.error);

  const decline = async () => {
    const words = message.trim();
    // Words that would be quoted nowhere are not sent.
    const updated = await act.run(() => api.admin.applications.decline(application.id, { tell, ...(tell && words && { message: words }) }));
    if (updated) onDone(updated, tell);
  };

  return (
    <ModalShell
      title={t("Refuser la demande", "Decline the request")}
      description={t("Cette personne n’aura pas accès. La demande reste consultable sous « Décidées ».", "This person will not get access. The request stays readable under “Decided”.")}
      onClose={onClose}
      onSubmit={() => void decline()}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={act.busy} icon={act.busy ? Spinner : undefined} className="!bg-red-600 hover:!bg-red-700">
            {t("Refuser", "Decline")}
          </Button>
        </>
      }
    >
      <Applicant application={application} />
      <div className="mb-4 rounded-lg border border-line px-3 py-1">
        <Toggle
          on={tell}
          onChange={setTell}
          label={t("Prévenir par courriel", "Tell them by email")}
          hint={t("Dans les deux cas, la page où cette personne suit sa demande indique qu’elle est refusée.", "Either way, the page where they follow their request shows it as declined.")}
        />
      </div>
      {tell && (
        <Field
          label={t("Quelques mots (facultatif)", "A few words (optional)")}
          hint={t("Cités dans le courriel. Sans eux, il dit seulement qu’il n’est pas possible de donner suite pour le moment.", "Quoted in the email. Without them, it only says that the request cannot be granted at this time.")}
        >
          <textarea id="decline-message" data-autofocus value={message} onChange={(e) => setMessage(e.target.value)} rows={3} maxLength={LIMITS.message} className={TEXTAREA} />
          <FieldError>{fieldProblem(fields.message)}</FieldError>
        </Field>
      )}
      <div className="space-y-2">
        {tell ? <DemoMailNote /> : <Note>{t("Aucun courriel ne sera écrit.", "No email will be written.")}</Note>}
        {!gone && <ErrorNote error={act.error} />}
      </div>
    </ModalShell>
  );
}

/* --------------------------------------------------------------------- Ask */

export function AskDialog({ application, onClose, onDone, onGone }: DialogProps & { onDone: (updated: Application) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const gone = useGone(act.error, onGone);
  const [message, setMessage] = useState("");
  const fields = fieldsOf(act.error);

  const ask = async () => {
    if (!message.trim()) return;
    const updated = await act.run(() => api.admin.applications.ask(application.id, message.trim()));
    if (updated) onDone(updated);
  };

  return (
    <ModalShell
      title={t("Poser une question", "Ask a question")}
      description={t("Cette personne reçoit votre question par courriel, et y répond depuis la page où elle suit sa demande.", "This person gets your question by email, and answers from the page where they follow their request.")}
      onClose={onClose}
      onSubmit={() => void ask()}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={act.busy || !message.trim()} icon={act.busy ? Spinner : undefined}>
            {t("Poser la question", "Ask the question")}
          </Button>
        </>
      }
    >
      <Applicant application={application} />
      <Field label={t("Votre question", "Your question")}>
        <textarea id="ask-message" data-autofocus value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={LIMITS.message} className={TEXTAREA} />
        <FieldError>{fieldProblem(fields.message)}</FieldError>
      </Field>
      <div className="space-y-2">
        <Note>
          {application.lang === "fr" ? t("Cette personne a fait sa demande en français.", "This person applied in French.") : t("Cette personne a fait sa demande en anglais.", "This person applied in English.")}{" "}
          {t(
            `La demande reste dans la file, marquée « ${APPLICATION_STATUS.info_requested} », et vous pouvez toujours décider sans attendre la réponse.`,
            `The request stays in the queue, marked “${APPLICATION_STATUS.info_requested}”, and you can still decide without waiting for the answer.`,
          )}
        </Note>
        <DemoMailNote />
        {!gone && <ErrorNote error={act.error} />}
      </div>
    </ModalShell>
  );
}

/* --------------------------------------------------------------- Importance */

export function PriorityDialog({ application, settings, onClose, onDone, onGone }: DialogProps & { settings: AccessSettings; onDone: (updated: Application) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const gone = useGone(act.error, onGone);
  const [raw, setRaw] = useState(String(application.priority));
  const typed = raw.trim();
  const value = /^\d{1,3}$/.test(typed) && Number(typed) <= 100 ? Number(typed) : null;
  const { highFrom, lowBelow } = settings.priority;
  const band: Band | null = value === null ? null : value >= highFrom ? "high" : value < lowBelow ? "low" : "normal";
  const fields = fieldsOf(act.error);

  const set = async () => {
    if (value === null) return;
    const updated = await act.run(() => api.admin.applications.priority(application.id, value));
    if (updated) onDone(updated);
  };

  return (
    <ModalShell
      title={t("Régler l’importance à la main", "Set the importance by hand")}
      description={t("Votre chiffre remplace celui des règles, et tient jusqu’à ce que vous le leur rendiez.", "Your figure replaces the rules’, and holds until you give it back to them.")}
      onClose={onClose}
      onSubmit={() => void set()}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={act.busy || value === null} icon={act.busy ? Spinner : undefined}>
            {t("Régler l’importance", "Set the importance")}
          </Button>
        </>
      }
    >
      <Applicant application={application} />
      <Field label={t("Importance, de 0 à 100", "Importance, from 0 to 100")} hint={t(`Prioritaire à partir de ${highFrom}, basse en dessous de ${lowBelow}, selon vos réglages.`, `High from ${highFrom}, low under ${lowBelow}, as your settings have it.`)}>
        <span className="flex items-center gap-3">
          <input id="priority-value" data-autofocus type="number" inputMode="numeric" min={0} max={100} step={1} value={raw} onChange={(e) => setRaw(e.target.value)} className={`${INPUT} w-28 tabular-nums`} />
          <span data-priority-preview={band ?? ""} aria-live="polite">
            {band ? <BandBadge band={band} /> :<span className="text-[12.5px] font-medium text-red-600">{t("Un nombre entier de 0 à 100.", "A whole number from 0 to 100.")}</span>}
          </span>
        </span>
        <FieldError>{fieldProblem(fields.priority)}</FieldError>
      </Field>
      <div className="space-y-2">
        <Note>{t("Une demande réglée à la main ne monte plus d’elle-même pendant qu’elle attend, et la lecture de l’IA ne la déplace plus.", "A request set by hand no longer rises by itself while it waits, and the AI’s reading no longer moves it.")}</Note>
        {!gone && <ErrorNote error={act.error} />}
      </div>
    </ModalShell>
  );
}

/* ------------------------------------------------------------------- Erase */

export function EraseDialog({ application, onClose, onDone, onGone }: DialogProps & { onDone: () => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const gone = useGone(act.error, onGone);

  const erase = async () => {
    const done = await act.run(() => api.admin.applications.remove(application.id));
    if (done) onDone();
  };

  return (
    <Confirm title={t("Effacer cette demande ?", "Erase this request?")} confirmLabel={t("Effacer", "Erase")} danger busy={act.busy} error={gone ? null : act.error} onConfirm={() => void erase()} onClose={onClose}>
      <p>
        {t(
          `Ce que ${application.name} a écrit, vos échanges et votre note sont effacés pour de bon. Le journal garde la trace que la demande ${application.reference} a existé, pas ce qu’elle disait.`,
          `What ${application.name} wrote, your exchange and your note are erased for good. The log keeps that request ${application.reference} existed, not what it said.`,
        )}
      </p>
      <p>
        {application.licenseId
          ? t("La licence émise à la suite de cette demande n’est pas touchée, et la personne reste sous « Personnes ».", "The license issued from this request is not affected, and the person stays under “People”.")
          : t("La personne reste sous « Personnes ».", "The person stays under “People”.")}
      </p>
    </Confirm>
  );
}
