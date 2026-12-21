"use client";

/**
 * One license, opened: who holds it, when it ends and what it allows in
 * plain words, then everything that can be done to it. What is offered
 * follows its status: nothing the server would refuse is on the screen.
 */
import clsx from "clsx";
import { ArrowLeft, BellRing, CalendarClock, KeyRound, LogOut, MonitorSmartphone, Pencil, UserRound, UserRoundX } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import type { AccessTab, Device, License, LogEntry } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { Badge, Banner, Card, ErrorNote, FieldError, licenseTone, LoadState, TEXTAREA, When } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { useAct, useLoad, useOwnerApi } from "@/lib/access/provider";
import { fieldProblem, formatInstant, fromNow, LICENSE_STATUS, LICENSE_STATUS_HINT, logAction, say } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import { TimeSpent } from "../records/PersonDialog";
import { DevicesDialog, EndDialog, RemindDialog, ResumeDialog, TermsDialog, TimeDialog } from "./LicenseDialogs";
import { TermsFacts, toldSuffix, type MailDelivery } from "./parts";
import { canRemind, devicesOut, historyDetail, holderDetail, holderKind, holderName, timeStory, type HolderKind } from "./words";

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;
type Open = null | { kind: "terms" | "time" | "suspend" | "revoke" | "resume" | "remind" } | { kind: "devices"; device: Device | null };

const HOLDER_ICON: Record<HolderKind, IconType> = { person: UserRound, key: KeyRound, erased: UserRoundX };
const SEVERITY_DOT: Record<LogEntry["severity"], string> = { info: "bg-neutral-300", notice: "bg-neutral-500", warning: "bg-amber-500", alert: "bg-red-500" };
const STORY_TONE = { plain: "text-neutral-600", soon: "font-medium text-amber-700", over: "text-neutral-500" } as const;

/** One fact of the header: a small name above its value. */
function HeadFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-neutral-500">{label}</dt>
      <dd className="mt-0.5 break-words text-[13px] font-medium text-ink">{children}</dd>
    </div>
  );
}

/** A thing that can be done to the license, with the sentence that says what it does. */
function ActionLine({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hair py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-[200px]">
        <p className="text-[13px] font-medium text-ink">{label}</p>
        <p className="text-[12.5px] leading-[18px] text-neutral-500">{hint}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** The owner's private note on a license. */
function NoteCard({ license, className, onSaved }: { license: License; className?: string; onSaved: (license: License) => void }) {
  const api = useOwnerApi();
  const act = useAct();
  const [draft, setDraft] = useState(license.note);
  const changed = draft.trim() !== license.note.trim();
  const save = async () => {
    if (!changed || act.busy) return;
    const updated = await act.run(() => api.admin.licenses.edit(license.id, { note: draft }));
    if (!updated) return;
    setDraft(updated.note);
    onSaved(updated);
  };
  return (
    <Card title={t("Votre note", "Your note")} className={className}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label htmlFor="license-note" className="sr-only">
          {t("Votre note sur cette licence", "Your note on this license")}
        </label>
        <textarea id="license-note" value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} maxLength={LIMITS.note} placeholder={t("Pourquoi cette licence, ce qui a été convenu…", "Why this license, what was agreed…")} className={TEXTAREA} />
        <FieldError>{act.error?.code === "invalid" ? fieldProblem(act.error.fields.note) : ""}</FieldError>
        {act.error && act.error.code !== "invalid" && (
          <div className="mt-2">
            <ErrorNote error={act.error} />
          </div>
        )}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-neutral-500">{t("Vous seul la voyez.", "Only you see it.")}</p>
          <Button type="submit" size="sm" disabled={!changed || act.busy} data-action="note-save">
            {t("Enregistrer la note", "Save the note")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function reminderToast(delivery: MailDelivery, email: string): string {
  switch (delivery) {
    case "demo":
      return t("Rappel écrit sous « Courriels ». Démonstration : rien n’est envoyé.", "Reminder written under “Mail”. Demonstration: nothing is sent.");
    case "recorded":
      return t("Rappel consigné sous « Courriels », mais pas envoyé : aucun service de courriel n’est connecté.", "Reminder recorded under “Mail”, but not sent: no mail service is connected.");
    case "sent":
      return t(`Rappel envoyé à ${email}.`, `Reminder sent to ${email}.`);
    default:
      return t("Rappel consigné sous « Courriels ».", "Reminder recorded under “Mail”.");
  }
}

export function LicenseDetail({ id, delivery, go, onBack, onChanged }: {
  id: string;
  delivery: MailDelivery;
  go: (tab: AccessTab, focusId?: string) => void;
  onBack: () => void;
  /** Something about this license changed: lists that show it are out of date. */
  onChanged: () => void;
}) {
  const api = useOwnerApi();
  const { notify } = useVault();
  const detail = useLoad(() => api.admin.licenses.get(id), [id]);
  const [open, setOpen] = useState<Open>(null);
  // Set when a change was refused because the license had already changed: what is on screen was reloaded.
  const [stale, setStale] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  // The list may have been scrolled a long way down: the opened license starts at its top.
  useEffect(() => {
    // In braces: some browsers hand back a promise from a scroll, and an effect must not return one.
    top.current?.scrollIntoView({ block: "nearest" });
  }, []);

  const done = (message: string) => {
    setOpen(null);
    setStale(false);
    notify(message);
    void detail.reload();
    onChanged();
  };
  const onStale = () => {
    setOpen(null);
    setStale(true);
    void detail.reload();
    onChanged();
  };

  return (
    <div ref={top} className="@container scroll-mt-4" data-license-detail={id} data-status={detail.data?.license.status}>
      <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack} className="-ml-2" data-action="back">
        {t("Toutes les licences", "All licenses")}
      </Button>

      <div className="mt-3">
        <LoadState state={detail}>
          {({ license, devices, history }) => {
            const kind = holderKind(license);
            const Icon = HOLDER_ICON[kind];
            const story = timeStory(license);
            const live = license.status === "issued" || license.status === "active";
            const dialog = { license, onClose: () => setOpen(null), onStale };
            return (
              <>
                {stale && (
                  <div className="mb-4" data-license-stale>
                    <Banner tone="warn" role="status" title={t("Cette licence avait changé entre-temps", "This license had changed in the meantime")}>
                      {t("Rien n’a été modifié. Voici où elle en est maintenant.", "Nothing was changed. Here is where it stands now.")}
                    </Banner>
                  </div>
                )}

                <section className="rounded-xl border border-line bg-white shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 p-4">
                    <div className="flex min-w-0 items-start gap-3">
                      <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-fill text-neutral-600">
                        <Icon className="size-5" strokeWidth={1.75} />
                      </span>
                      <div className="min-w-0">
                        <h2 className="break-words text-[20px] font-semibold leading-7 tracking-[-0.01em] text-ink" data-license-holder>
                          {holderName(license)}
                        </h2>
                        <p className="break-words text-[13px] text-neutral-500">{holderDetail(license) || (kind === "erased" ? t("La personne qui détenait cette licence a été effacée.", "The person who held this license was erased.") : "")}</p>
                      </div>
                    </div>
                    <span data-license-status>
                      <Badge tone={licenseTone(license.status)} title={LICENSE_STATUS_HINT[license.status]}>
                        {LICENSE_STATUS[license.status]}
                      </Badge>
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-hair p-4 @min-[760px]:grid-cols-5">
                    <HeadFact label={t("Licence", "License")}>
                      <span className="tabular-nums" data-license-number>
                        {license.number}
                      </span>
                    </HeadFact>
                    <HeadFact label={t("Type", "Type")}>{say(license.typeName) || "—"}</HeadFact>
                    <HeadFact label={t("Émise le", "Issued")}>{formatInstant(license.issuedAt)}</HeadFact>
                    <HeadFact label={t("Première utilisation", "First used")}>{license.activatedAt ? formatInstant(license.activatedAt) : t("Pas encore", "Not yet")}</HeadFact>
                    <HeadFact label={t("Dernière visite", "Last seen")}>
                      <When iso={license.lastSeenAt} />
                    </HeadFact>
                  </dl>
                  {(license.applicationId || license.personId) && (
                    <div className="flex flex-wrap gap-2 border-t border-hair px-4 py-2.5">
                      {license.applicationId && (
                        <Button size="sm" variant="ghost" onClick={() => go("requests", license.applicationId ?? "")} className="-ml-2">
                          {t("Voir la demande d’origine", "See the request it came from")}
                        </Button>
                      )}
                      {license.personId && (
                        <Button size="sm" variant="ghost" onClick={() => go("people", license.personId ?? "")} className={license.applicationId ? undefined : "-ml-2"}>
                          {t("Voir cette personne", "See this person")}
                        </Button>
                      )}
                    </div>
                  )}
                </section>

                {license.status === "suspended" && (
                  <div className="mt-4" data-license-banner="suspended">
                    <Banner
                      tone="warn"
                      title={license.suspendedAt ? t(`En pause depuis le ${formatInstant(license.suspendedAt)}`, `On hold since ${formatInstant(license.suspendedAt)}`) : LICENSE_STATUS.suspended}
                      action={
                        <Button size="sm" onClick={() => setOpen({ kind: "resume" })}>
                          {t("Remettre en service", "Resume")}
                        </Button>
                      }
                    >
                      {LICENSE_STATUS_HINT.suspended}
                      {license.reason && <span className="mt-1 block">{t(`Motif noté : « ${license.reason} »`, `Reason noted: “${license.reason}”`)}</span>}
                    </Banner>
                  </div>
                )}
                {license.status === "revoked" && (
                  <div className="mt-4" data-license-banner="revoked">
                    <Banner tone="info" title={story.headline}>
                      {LICENSE_STATUS_HINT.revoked}
                      {license.reason && (
                        <span className="mt-1 block">
                          {/* The server's own note when a license loses its holder; anything else is the owner's words. */}
                          {license.reason === "holder erased" ? t("Elle a été retirée quand son titulaire a été effacé.", "It was withdrawn when its holder was erased.") : t(`Motif noté : « ${license.reason} »`, `Reason noted: “${license.reason}”`)}
                        </span>
                      )}
                    </Banner>
                  </div>
                )}
                {license.status === "expired" && (
                  <div className="mt-4" data-license-banner="expired">
                    <Banner
                      tone="info"
                      title={t("Cette licence est terminée", "This license has ended")}
                      action={
                        <Button size="sm" onClick={() => setOpen({ kind: "time" })}>
                          {t("Redonner du temps", "Give it more time")}
                        </Button>
                      }
                    >
                      {LICENSE_STATUS_HINT.expired}
                    </Banner>
                  </div>
                )}

                <div className="mt-6 flex flex-col gap-6 @min-[900px]:grid @min-[900px]:grid-cols-2 @min-[900px]:items-start">
                  <div className="contents @min-[900px]:flex @min-[900px]:flex-col @min-[900px]:gap-6">
                    <Card title={t("Durée", "How long it lasts")} className="order-1">
                      <div data-license-time data-tone={story.tone}>
                        <p className="text-[17px] font-semibold leading-6 tracking-[-0.01em] text-ink">{story.headline}</p>
                        {story.countdown && <p className={clsx("mt-0.5 text-[13px]", STORY_TONE[story.tone])}>{story.countdown}</p>}
                        <ul className="mt-2 space-y-1 text-[13px] leading-5 text-neutral-600">
                          {story.lines.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      </div>
                      {license.status !== "revoked" && (
                        <div className="mt-3.5 flex flex-wrap gap-2">
                          <Button icon={CalendarClock} onClick={() => setOpen({ kind: "time" })} data-action="time">
                            {license.status === "expired" ? t("Redonner du temps", "Give it more time") : t("Modifier la durée", "Change the duration")}
                          </Button>
                          {canRemind(license) && (
                            <Button icon={BellRing} onClick={() => setOpen({ kind: "remind" })} data-action="remind">
                              {t("Envoyer un rappel", "Send a reminder")}
                            </Button>
                          )}
                        </div>
                      )}
                    </Card>

                    <Card
                      title={t(`Appareils connectés : ${devices.length} sur ${license.maxDevices}`, `Devices signed in: ${devices.length} of ${license.maxDevices}`)}
                      className="order-4"
                      flush
                    >
                      <div data-license-devices>
                        {devices.length === 0 ? (
                          <p className="p-4 text-[13px] text-neutral-500">{t("Aucun appareil n’est connecté en ce moment.", "No device is signed in right now.")}</p>
                        ) : (
                          <ul className="divide-y divide-hair">
                            {devices.map((device) => (
                              <li key={device.id} data-device={device.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
                                <div className="flex min-w-0 items-center gap-3">
                                  <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-fill text-neutral-600">
                                    <MonitorSmartphone className="size-4" strokeWidth={1.75} />
                                  </span>
                                  <div className="min-w-0">
                                    <p className="break-words text-[13px] font-medium text-ink">
                                      {device.label}
                                      {device.country && <span className="font-normal text-neutral-500"> · {device.country}</span>}
                                    </p>
                                    <p className="text-[12.5px] text-neutral-500">{t(`Connecté le ${formatInstant(device.createdAt)} · vu ${fromNow(device.lastSeenAt)}`, `Signed in ${formatInstant(device.createdAt)} · last active ${fromNow(device.lastSeenAt)}`)}</p>
                                  </div>
                                </div>
                                <Button size="sm" icon={LogOut} onClick={() => setOpen({ kind: "devices", device })} data-action="end-device">
                                  {t("Déconnecter", "Sign out")}
                                </Button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {devices.length > 1 && (
                          <div className="border-t border-hair px-4 py-3">
                            <Button size="sm" onClick={() => setOpen({ kind: "devices", device: null })} data-action="end-devices">
                              {t("Tout déconnecter", "Sign out everywhere")}
                            </Button>
                          </div>
                        )}
                      </div>
                    </Card>

                    <Card title={t("Historique", "History")} className="order-7" flush>
                      {history.length === 0 ? (
                        <p className="p-4 text-[13px] text-neutral-500">{t("Rien n’a encore été consigné pour cette licence.", "Nothing has been recorded for this license yet.")}</p>
                      ) : (
                        <ol className="divide-y divide-hair" data-license-history>
                          {history.map((entry) => {
                            // Entries written by the server itself are whole sentences; the others start with who did it.
                            const actor = entry.actorType === "system" ? "" : entry.actor || t("Quelqu’un de non connecté", "Someone not signed in");
                            const more = historyDetail(entry);
                            return (
                              <li key={entry.seq} data-history={entry.action} className="flex items-start gap-3 px-4 py-2.5">
                                <span aria-hidden className={clsx("mt-[7px] size-1.5 shrink-0 rounded-full", SEVERITY_DOT[entry.severity])} />
                                <div className="min-w-0 flex-1">
                                  <p className="break-words text-[13px] leading-5 text-ink">
                                    {actor && <span className="font-medium">{actor} </span>}
                                    {logAction(entry.action)}
                                    {entry.target && <span className="text-neutral-500"> {entry.target}</span>}
                                  </p>
                                  {more && <p className="text-[12.5px] leading-[18px] text-neutral-500">{more}</p>}
                                </div>
                                <span className="shrink-0 pt-px text-[12.5px] text-neutral-500">
                                  <When iso={entry.at} />
                                </span>
                              </li>
                            );
                          })}
                        </ol>
                      )}
                    </Card>
                  </div>

                  <div className="contents @min-[900px]:flex @min-[900px]:flex-col @min-[900px]:gap-6">
                    <Card
                      title={t("Ce qu’elle permet", "What it allows")}
                      className="order-2"
                      aside={
                        license.status !== "revoked" ? (
                          <Button size="sm" icon={Pencil} onClick={() => setOpen({ kind: "terms" })} data-action="terms">
                            {t("Modifier", "Edit")}
                          </Button>
                        ) : undefined
                      }
                    >
                      <TermsFacts terms={license} />
                    </Card>

                    <Card title={t("Accès", "Access")} className="order-3">
                      <div data-license-actions>
                        {live && (
                          <ActionLine label={t("Suspendre", "Suspend")} hint={t("Met l’accès en pause. Vous pourrez le rétablir ensuite.", "Puts access on hold. You can bring it back afterwards.")}>
                            <Button onClick={() => setOpen({ kind: "suspend" })} data-action="suspend">
                              {t("Suspendre…", "Suspend…")}
                            </Button>
                          </ActionLine>
                        )}
                        {license.status === "suspended" && (
                          <ActionLine label={t("Remettre en service", "Resume")} hint={t("Met fin à la pause : son titulaire peut de nouveau entrer.", "Ends the hold: its holder can come in again.")}>
                            <Button onClick={() => setOpen({ kind: "resume" })} data-action="resume">
                              {t("Remettre en service…", "Resume…")}
                            </Button>
                          </ActionLine>
                        )}
                        {license.status !== "revoked" ? (
                          <ActionLine label={t("Retirer", "Withdraw")} hint={t("Met fin à cette licence pour de bon. Rien ne permet de revenir en arrière.", "Ends this license for good. There is no way back.")}>
                            <Button onClick={() => setOpen({ kind: "revoke" })} className="!text-red-600" data-action="revoke">
                              {t("Retirer…", "Withdraw…")}
                            </Button>
                          </ActionLine>
                        ) : (
                          <p className="text-[13px] leading-5 text-neutral-600">{t("Cette licence a été retirée : plus rien ne peut y être changé. Pour redonner un accès, émettez une nouvelle licence.", "This license was withdrawn: nothing about it can be changed any more. To give access again, issue a new license.")}</p>
                        )}
                      </div>
                    </Card>

                    <NoteCard license={license} className="order-5" onSaved={() => done(t("Note enregistrée.", "Note saved."))} />

                    {license.personId && (
                      <Card title={t("Temps passé", "Time spent")} className="order-6">
                        <div data-license-time-spent>
                          <TimeSpent personId={license.personId} bare />
                        </div>
                      </Card>
                    )}
                  </div>
                </div>

                {open?.kind === "terms" && <TermsDialog {...dialog} onSaved={() => done(t("Licence modifiée : ce qu’elle permet a changé.", "License changed: what it allows is updated."))} />}
                {open?.kind === "time" && (
                  <TimeDialog
                    {...dialog}
                    delivery={delivery}
                    onDone={(updated, told) => {
                      const now = timeStory(updated);
                      done(t(`Durée modifiée : ${now.headline}.`, `Duration changed: ${now.headline}.`) + (told ? toldSuffix(delivery) : ""));
                    }}
                  />
                )}
                {(open?.kind === "suspend" || open?.kind === "revoke") && (
                  <EndDialog
                    {...dialog}
                    kind={open.kind}
                    delivery={delivery}
                    onDone={(updated, told) => done((updated.status === "revoked" ? t("Licence retirée.", "License withdrawn.") : t("Licence suspendue.", "License suspended.")) + (told ? toldSuffix(delivery) : ""))}
                  />
                )}
                {open?.kind === "resume" && (
                  <ResumeDialog
                    {...dialog}
                    onDone={(updated) =>
                      done(updated.status === "expired" ? t("Licence remise en service, mais son temps est écoulé : elle est terminée.", "License resumed, but its time has run out: it has ended.") : t("Licence remise en service.", "License resumed."))
                    }
                  />
                )}
                {open?.kind === "remind" && <RemindDialog {...dialog} delivery={delivery} onDone={() => done(reminderToast(delivery, license.email ?? ""))} />}
                {open?.kind === "devices" && (
                  <DevicesDialog {...dialog} device={open.device} count={devices.length} onDone={(ended) => done(ended > 0 ? `${devicesOut(ended)}.` : t("Aucun appareil n’était encore connecté.", "No device was signed in any more."))} />
                )}
              </>
            );
          }}
        </LoadState>
      </div>
    </div>
  );
}
