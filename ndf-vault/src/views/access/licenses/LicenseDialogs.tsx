"use client";

/**
 * The changes an owner can make to one license, each behind a dialog that
 * says what it will do before it is done: what the license allows, how long
 * it lasts, putting it on hold, bringing it back, withdrawing it, reminding
 * its holder, signing devices out.
 */
import clsx from "clsx";
import { useEffect, useState } from "react";
import type { Device, License, LicenseTerms } from "@/access/contract";
import { Banner, Confirm, ErrorNote, FieldError, TEXTAREA } from "@/components/access/kit";
import { Field, INPUT, ModalShell } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import { AccessError } from "@/lib/access/client";
import { useAct, useOwnerApi, type Act } from "@/lib/access/provider";
import { daysUntil, fieldProblem, formatDay, formatInstant } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import type { TermsValue } from "../parts/TermsEditor";
import { ChoiceCard, MailNote, TermsForm, Tick, type MailDelivery } from "./parts";
import { canAddDays, canRemoveEnd, canTellAboutTime, dayOf, endOfDay, holderKind, holderName, ranOutOnHold, timeOutcome, timeStory, type TimeChoice } from "./words";

const DAY = 86_400_000;
const MAX_DAYS = 3650;

/**
 * Runs a change on a license. A refusal that means the license is no longer
 * what the dialog believes (someone changed it first, or it is gone) is
 * handed to the screen behind, which reloads and says so.
 */
function attempt<T>(act: Act, work: () => Promise<T>, onStale: () => void): Promise<T | undefined> {
  return act.run(async () => {
    try {
      return await work();
    } catch (e) {
      if (e instanceof AccessError && (e.code === "conflict" || e.code === "not_found")) onStale();
      throw e;
    }
  });
}

/** The holder as a sentence names them: a name, an address, or what stands in for one. */
const who = (l: License) => l.holderName || l.email || t("Son titulaire", "Its holder");

/** A clock for sentences that count from now, so that they stay true while the dialog is open. */
function useNow(everyMs = 20_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

interface DialogProps {
  license: License;
  onClose: () => void;
  /** The license changed under the dialog: close it, reload, and say so. */
  onStale: () => void;
}

/* ------------------------------------------------------------------ Terms */

const termsOnly = (v: LicenseTerms): LicenseTerms => ({ level: v.level, folders: v.folders, protection: v.protection, allowDownload: v.allowDownload, maxDevices: v.maxDevices, requireTerms: v.requireTerms, requireNda: v.requireNda, idleMinutes: v.idleMinutes });

/** Changes what one license allows, without touching its type. */
export function TermsDialog({ license, onClose, onStale, onSaved }: DialogProps & { onSaved: (license: License) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  // The form holds timing too; a license's time is changed elsewhere, so those fields ride along unused.
  const [value, setValue] = useState<TermsValue>(() => ({ ...termsOnly(license), durationDays: license.durationDays, starts: license.starts, activateWithinDays: null }));
  const changed = JSON.stringify(termsOnly(value)) !== JSON.stringify(termsOnly(license));
  const fields = act.error?.code === "invalid" ? act.error.fields : {};
  const key = holderKind(license) === "key";

  const save = async () => {
    if (!changed || act.busy) return;
    const updated = await attempt(act, () => api.admin.licenses.edit(license.id, { terms: termsOnly(value) }), onStale);
    if (updated) onSaved(updated);
  };

  return (
    <ModalShell
      title={t("Ce que cette licence permet", "What this license allows")}
      description={t(`Licence ${license.number} · ${holderName(license)}`, `License ${license.number} · ${holderName(license)}`)}
      width={560}
      onClose={onClose}
      onSubmit={() => void save()}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={!changed || act.busy} data-action="terms-save">
            {t("Enregistrer les changements", "Save changes")}
          </Button>
        </>
      }
    >
      <div data-terms-dialog>
        <TermsForm value={value} onChange={setValue} errors={fields} idPrefix="license" timing={false} />
        <div className="mt-4">
          <Banner tone="info">
            {key
              ? t("Ces changements valent pour cette licence seulement : son type ne change pas. Ils s’appliqueront à la personne qui utilisera la clé.", "These changes apply to this license only: its type does not change. They will apply to whoever uses the key.")
              : t(
                  "Ces changements valent pour cette licence seulement : son type ne change pas. Son titulaire n’est pas prévenu. Ce qu’il peut ouvrir change sur-le-champ ; le nombre d’appareils et le délai d’inactivité s’appliquent à sa prochaine connexion.",
                  "These changes apply to this license only: its type does not change. Its holder is not told. What they can open changes at once; the number of devices and the idle time apply from their next sign-in.",
                )}
          </Banner>
        </div>
        {act.error && (
          <div className="mt-3">
            <ErrorNote error={act.error} />
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/* ------------------------------------------------------------------- Time */

type TimeMode = TimeChoice["mode"];

/** More days, a new end date, or no end: each said with what it will do to this license as it stands. */
export function TimeDialog({ license, delivery, onClose, onStale, onDone }: DialogProps & { delivery: MailDelivery; onDone: (license: License, told: boolean) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const now = useNow();
  const addable = canAddDays(license);
  const removable = canRemoveEnd(license);
  const [mode, setMode] = useState<TimeMode>(addable ? "days" : "until");
  const [days, setDays] = useState(7);
  const [day, setDay] = useState(() => dayOf(license.expiresAt && Date.parse(license.expiresAt) > Date.now() ? Date.parse(license.expiresAt) : Date.now() + 30 * DAY));
  const [notify, setNotify] = useState(true);

  const until = endOfDay(day);
  const untilOk = until !== null && Date.parse(until) > now;
  const choice: TimeChoice | null = mode === "days" ? { mode, days } : mode === "until" ? (untilOk ? { mode, until } : null) : { mode };
  const outcome = choice ? timeOutcome(license, choice, now) : null;
  const tellable = canTellAboutTime(license);
  const fields = act.error?.code === "invalid" ? act.error.fields : {};
  const story = timeStory(license, now);

  const submit = async () => {
    if (!choice || act.busy) return;
    const told = tellable && notify;
    const input = choice.mode === "days" ? { days: choice.days, notify: told } : choice.mode === "until" ? { until: choice.until, notify: told } : { until: null, notify: told };
    const updated = await attempt(act, () => api.admin.licenses.extend(license.id, input), onStale);
    if (updated) onDone(updated, told);
  };

  const label =
    mode === "days"
      ? t(`Ajouter ${days} jour${days > 1 ? "s" : ""}`, `Add ${days} day${days === 1 ? "" : "s"}`)
      : mode === "until"
        ? t("Fixer cette date de fin", "Set this end date")
        : license.expiresAt || license.durationDays
          ? t("Retirer la date de fin", "Remove the end date")
          : t("Remettre en service sans date de fin", "Put back in force with no end date");

  return (
    <ModalShell
      title={license.status === "expired" ? t("Redonner du temps à cette licence", "Give this license more time") : t("Changer la durée de cette licence", "Change how long this license lasts")}
      description={t(`Aujourd’hui : ${story.headline}${story.countdown ? ` (${story.countdown})` : ""}`, `Today: ${story.headline}${story.countdown ? ` (${story.countdown})` : ""}`)}
      width={520}
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={!choice || act.busy} data-action="time-save">
            {label}
          </Button>
        </>
      }
    >
      <div data-time-dialog>
        <fieldset>
          <legend className="sr-only">{t("Ce que vous voulez faire", "What you want to do")}</legend>
          <div className="grid gap-2">
            {addable && (
              <ChoiceCard id="extend-mode-days" name="extend-mode" checked={mode === "days"} onChange={() => setMode("days")} title={t("Ajouter des jours", "Add days")}>
                {license.expiresAt ? t("Les jours s’ajoutent à ce qui reste.", "The days are added to what is left.") : t("Elle durera plus longtemps une fois commencée.", "It will last longer once it starts.")}
              </ChoiceCard>
            )}
            <ChoiceCard id="extend-mode-until" name="extend-mode" checked={mode === "until"} onChange={() => setMode("until")} title={t("Fixer une date de fin", "Set an end date")}>
              {t("Elle se termine ce jour-là, quoi qu’il arrive d’ici là.", "It ends on that day, whatever happens until then.")}
            </ChoiceCard>
            {removable && (
              <ChoiceCard id="extend-mode-none" name="extend-mode" checked={mode === "none"} onChange={() => setMode("none")} title={t("Sans date de fin", "No end date")}>
                {t("Elle reste en service jusqu’à ce que vous y mettiez fin vous-même.", "It stays in force until you end it yourself.")}
              </ChoiceCard>
            )}
          </div>
        </fieldset>

        {mode === "days" && (
          <div className="mt-4">
            <Field label={t("Nombre de jours à ajouter", "Number of days to add")}>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="extend-days"
                  data-autofocus
                  type="number"
                  min={1}
                  max={MAX_DAYS}
                  value={days}
                  onChange={(e) => {
                    const n = Math.round(Number(e.target.value));
                    setDays(Number.isFinite(n) && e.target.value.trim() !== "" ? Math.min(MAX_DAYS, Math.max(1, n)) : 1);
                  }}
                  className={clsx(INPUT, "!w-24")}
                />
                {[7, 14, 30].map((n) => (
                  <Button key={n} variant={days === n ? "outline" : "soft"} aria-pressed={days === n} onClick={() => setDays(n)} className={days === n ? "!border-ink" : undefined}>
                    {t(`${n} jours`, `${n} days`)}
                  </Button>
                ))}
              </div>
              <FieldError>{fieldProblem(fields.days)}</FieldError>
            </Field>
          </div>
        )}
        {mode === "until" && (
          <div className="mt-4">
            <Field label={t("Dernier jour d’accès", "Last day of access")} hint={t("Jusqu’à la fin de cette journée, à l’heure de cet appareil.", "Until the end of that day, in this device’s time.")}>
              <input id="extend-until" data-autofocus type="date" value={day} min={dayOf(now)} max="2100-12-31" onChange={(e) => setDay(e.target.value)} className={clsx(INPUT, "!w-48")} />
              <FieldError>{fieldProblem(fields.until) || (day && !untilOk ? t("Choisissez une date à venir.", "Choose a date still to come.") : "")}</FieldError>
            </Field>
          </div>
        )}

        {outcome && (
          <div className="mt-4 rounded-[10px] border border-line bg-subtle px-3 py-2.5" data-time-outcome>
            <p className="text-[12px] font-medium text-neutral-500">{t("Ce qui va se passer", "What will happen")}</p>
            <ul className="mt-1 space-y-1 text-[13px] leading-5 text-ink">
              {outcome.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-3">
          {tellable ? (
            <>
              <Tick id="extend-notify" checked={notify} onChange={setNotify}>
                <span className="font-medium">{t("Prévenir son titulaire par courriel", "Tell the holder by email")}</span>
                {notify && outcome?.shorter && (
                  <span className="block text-[12.5px] leading-[18px] text-amber-800">
                    {t("Le courriel dira que l’accès est « prolongé jusqu’à » cette date, alors qu’elle est plus proche que la fin actuelle.", "The email will say that access is “extended until” this date, although it is sooner than the current end.")}
                  </span>
                )}
              </Tick>
              {notify && <MailNote delivery={delivery} />}
            </>
          ) : (
            license.email && <p className="text-[12.5px] leading-[18px] text-neutral-500">{t("Son titulaire ne s’est pas encore connecté : aucun courriel ne part pour ce changement.", "Its holder has not signed in yet: no email goes out for this change.")}</p>
          )}
        </div>

        {act.error && (
          <div className="mt-3">
            <ErrorNote error={act.error} />
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/* ----------------------------------------------------- Suspend and withdraw */

/** Puts a license on hold, or withdraws it for good. Says what happens to its holder, and lets the owner choose what they are told. */
export function EndDialog({ kind, license, delivery, onClose, onStale, onDone }: DialogProps & { kind: "suspend" | "revoke"; delivery: MailDelivery; onDone: (license: License, told: boolean) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const [reason, setReason] = useState("");
  const [notify, setNotify] = useState(false);
  const [tellReason, setTellReason] = useState(false);
  const fields = act.error?.code === "invalid" ? act.error.fields : {};
  const holder = holderKind(license);
  const name = who(license);
  const inNow = Boolean(license.activatedAt) && license.status === "active";
  const counting = Boolean(license.expiresAt) || (!license.activatedAt && Boolean(license.activateBy));
  const hasReason = reason.trim() !== "";

  const confirm = async () => {
    if (act.busy) return;
    const told = Boolean(license.email) && notify;
    const input = { reason, notify: told, tellReason: told && tellReason && hasReason };
    const updated = await attempt(act, () => (kind === "suspend" ? api.admin.licenses.suspend(license.id, input) : api.admin.licenses.revoke(license.id, input)), onStale);
    if (updated) onDone(updated, told);
  };

  const effect =
    kind === "suspend"
      ? holder === "key"
        ? t("La clé ne pourra pas être utilisée tant que vous n’aurez pas remis la licence en service.", "The key cannot be used until you resume the license.")
        : inNow
          ? t(`${name} perd l’accès sur-le-champ, sur tous ses appareils, et ne peut plus entrer tant que vous n’avez pas remis la licence en service.`, `${name} is signed out at once, on every device, and cannot come back in until you resume the license.`)
          : t(`${name} ne pourra pas entrer tant que vous n’aurez pas remis la licence en service.`, `${name} will not be able to come in until you resume the license.`)
      : holder === "key"
        ? t("La clé cesse de fonctionner pour de bon.", "The key stops working for good.")
        : inNow
          ? t(`${name} perd l’accès sur-le-champ, sur tous ses appareils, et ne pourra plus entrer avec cette licence.`, `${name} is signed out at once, on every device, and will no longer be able to come in with this license.`)
          : t(`${name} ne pourra plus entrer avec cette licence.`, `${name} will no longer be able to come in with this license.`);

  return (
    <Confirm
      title={kind === "suspend" ? t(`Suspendre la licence ${license.number} ?`, `Suspend license ${license.number}?`) : t(`Retirer la licence ${license.number} ?`, `Withdraw license ${license.number}?`)}
      confirmLabel={kind === "suspend" ? t("Suspendre la licence", "Suspend the license") : t("Retirer pour de bon", "Withdraw for good")}
      danger={kind === "revoke"}
      busy={act.busy}
      error={act.error}
      onConfirm={() => void confirm()}
      onClose={onClose}
    >
      <div data-end-dialog={kind} className="space-y-3">
        <p className="text-ink">{effect}</p>
        {kind === "suspend" ? (
          <p>
            {counting
              ? t("La pause n’arrête pas le temps : les dates de cette licence ne bougent pas. Vous pouvez la remettre en service à tout moment.", "Putting it on hold does not stop the clock: the dates of this license do not move. You can resume it at any time.")
              : t("Vous pouvez la remettre en service à tout moment.", "You can resume it at any time.")}
          </p>
        ) : (
          <Banner tone="warn" title={t("C’est définitif", "This is final")}>
            {t("Une licence retirée ne peut être ni remise en service ni prolongée. Pour redonner un accès, il faudra en émettre une nouvelle.", "A withdrawn license cannot be resumed or extended. To give access again, you would have to issue a new one.")}
          </Banner>
        )}

        <Field label={t("Motif (facultatif)", "Reason (optional)")} hint={license.email ? t("Pour vos dossiers. Son titulaire ne le lit que si vous le décidez ci-dessous.", "For your records. The holder reads it only if you decide so below.") : t("Pour vos dossiers.", "For your records.")}>
          <textarea id="end-reason" data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className={TEXTAREA} />
          <FieldError>{fieldProblem(fields.reason)}</FieldError>
        </Field>

        {license.email && (
          <div className="rounded-[10px] border border-line px-3 py-1">
            <Tick id="end-notify" checked={notify} onChange={setNotify}>
              <span className="font-medium">{t("Prévenir son titulaire par courriel", "Tell the holder by email")}</span>
              <span className="block text-[12.5px] leading-[18px] text-neutral-500">
                {notify
                  ? kind === "suspend"
                    ? t("Le message dit que son accès est suspendu pour le moment.", "The message says that their access is suspended for the moment.")
                    : t("Le message dit que son accès a été retiré.", "The message says that their access has been withdrawn.")
                  : t("Rien ne lui est envoyé.", "Nothing is sent to them.")}
              </span>
            </Tick>
            {notify && (
              <>
                <div className="h-px bg-hair" />
                <Tick id="end-tell-reason" checked={tellReason && hasReason} onChange={setTellReason} disabled={!hasReason}>
                  <span className="font-medium">{t("Citer le motif dans ce courriel", "Quote the reason in that email")}</span>
                  {!hasReason && <span className="block text-[12.5px] leading-[18px] text-neutral-500">{t("Écrivez d’abord un motif ci-dessus.", "Write a reason above first.")}</span>}
                </Tick>
              </>
            )}
          </div>
        )}
        {license.email && notify && <MailNote delivery={delivery} />}
      </div>
    </Confirm>
  );
}

/* ----------------------------------------------------------------- Resume */

export function ResumeDialog({ license, onClose, onStale, onDone }: DialogProps & { onDone: (license: License) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const holder = holderKind(license);
  const confirm = async () => {
    if (act.busy) return;
    const updated = await attempt(act, () => api.admin.licenses.resume(license.id), onStale);
    if (updated) onDone(updated);
  };
  return (
    <Confirm title={t(`Remettre en service la licence ${license.number} ?`, `Resume license ${license.number}?`)} confirmLabel={t("Remettre en service", "Resume the license")} busy={act.busy} error={act.error} onConfirm={() => void confirm()} onClose={onClose}>
      <div data-resume-dialog className="space-y-3">
        <p className="text-ink">
          {holder === "key" ? t("La clé pourra de nouveau être utilisée.", "The key can be used again.") : t(`${who(license)} pourra de nouveau entrer.`, `${who(license)} will be able to come in again.`)}
        </p>
        {holder === "person" && <p>{t("Aucun courriel ne part : à vous de le lui dire.", "No email goes out: it is up to you to let them know.")}</p>}
        {ranOutOnHold(license) && (
          <Banner tone="warn">{t("Son temps s’est écoulé pendant la pause : une fois remise en service, elle apparaîtra comme terminée tant que vous ne lui redonnez pas de temps.", "Its time ran out while it was on hold: once resumed, it will show as ended until you give it more time.")}</Banner>
        )}
      </div>
    </Confirm>
  );
}

/* --------------------------------------------------------------- Reminder */

export function RemindDialog({ license, delivery, onClose, onStale, onDone }: DialogProps & { delivery: MailDelivery; onDone: () => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const confirm = async () => {
    if (act.busy) return;
    const result = await attempt(act, () => api.admin.licenses.remind(license.id), onStale);
    if (result) onDone();
  };
  const end = license.expiresAt ?? "";
  // The days the message itself will count: whole days still to come, rounded up, as the server writes them.
  const days = Math.max(1, daysUntil(end));
  return (
    <Confirm title={t("Envoyer un rappel ?", "Send a reminder?")} confirmLabel={t("Envoyer le rappel", "Send the reminder")} busy={act.busy} error={act.error} onConfirm={() => void confirm()} onClose={onClose}>
      <div data-remind-dialog className="space-y-3">
        <p className="text-ink">
          {t(
            `Un rappel pour ${who(license)} : son accès se termine dans ${days} jour${days > 1 ? "s" : ""}, le ${formatDay(end)}, et une prolongation peut être demandée depuis l’espace documentaire.`,
            `A reminder for ${who(license)}: their access ends in ${days} day${days === 1 ? "" : "s"}, on ${formatDay(end)}, and more time can be asked for from inside the document room.`,
          )}
        </p>
        {delivery === "sent" && <p>{t(`Il part à l’adresse ${license.email}.`, `It goes to ${license.email}.`)}</p>}
        <MailNote delivery={delivery} />
      </div>
    </Confirm>
  );
}

/* ---------------------------------------------------------------- Devices */

/** Signs one device out of a license, or all of them when none is named. */
export function DevicesDialog({ license, device, count, onClose, onStale, onDone }: DialogProps & { device: Device | null; count: number; onDone: (ended: number) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const confirm = async () => {
    if (act.busy) return;
    const result = await attempt(act, () => api.admin.licenses.endDevices(license.id, device?.id), onStale);
    if (result) onDone(result.ended);
  };
  return (
    <Confirm
      title={device ? t("Déconnecter cet appareil ?", "Sign this device out?") : t("Déconnecter tous les appareils ?", "Sign out every device?")}
      confirmLabel={device ? t("Déconnecter l’appareil", "Sign the device out") : t("Tout déconnecter", "Sign out everywhere")}
      busy={act.busy}
      error={act.error}
      onConfirm={() => void confirm()}
      onClose={onClose}
    >
      <div data-devices-dialog className="space-y-3">
        <p className="text-ink">
          {device
            ? t(`Cela met fin à la session de ${who(license)} sur « ${device.label} », commencée le ${formatInstant(device.createdAt)}.`, `This ends the session of ${who(license)} on “${device.label}”, which began on ${formatInstant(device.createdAt)}.`)
            : t(`Cela met fin à toutes les sessions en cours de ${who(license)} : ${count} appareil${count > 1 ? "s" : ""}.`, `This ends every session ${who(license)} has open: ${count} device${count === 1 ? "" : "s"}.`)}
        </p>
        <p>{t("La licence elle-même ne change pas : pour revenir, il suffit de se connecter de nouveau, avec un nouveau code reçu par courriel.", "The license itself does not change: to come back, they only have to sign in again, with a new code sent by email.")}</p>
      </div>
    </Confirm>
  );
}
