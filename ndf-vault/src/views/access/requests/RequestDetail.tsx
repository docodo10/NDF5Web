"use client";

/**
 * One request, in full: what the applicant wrote, why it scored what it
 * did, what the AI made of it, the exchange with the applicant, the owner's
 * own note, and the decision. What the applicant wrote sits on one side;
 * what was worked out or advised about it sits on the other, under its own
 * names.
 */
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, MessageCircleQuestion, PenLine, Trash2, Undo2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AccessSettings, Application, LicenseType } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { applicationTone, Badge, Banner, ErrorNote, Fact, TEXTAREA, When } from "@/components/access/kit";
import { Button, Chip, IconButton } from "@/components/ui";
import { useAccess, useAct, useOwnerApi } from "@/lib/access/provider";
import { APPLICATION_STATUS, formatInstant, say } from "@/lib/access/texts";
import { count } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import type { TabProps } from "../AccessView";
import { AiReading } from "./AiReading";
import { BandBadge, Flags, Section, Spinner } from "./parts";
import { ScoreBreakdown } from "./ScoreBreakdown";
import { categoryLabel, countryName, hasAnswered, isWaiting, roleLine } from "./words";

export type RequestAction = "approve" | "decline" | "ask" | "priority" | "erase";

/** What the owner just decided on the request on screen, said once above it. */
export interface Outcome {
  id: string;
  kind: "approved" | "declined";
  told: boolean;
}

const DAY = 86_400_000;

/** A longer text of the applicant's, under its label. */
function Written({ label, children }: { label: string; children: string }) {
  return (
    <div className="border-t border-hair py-2.5 first:border-t-0">
      <dt className="text-[12px] font-medium text-neutral-500">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-[19px] text-ink">{children}</dd>
    </div>
  );
}

/** The owner's private note, saved on its own. */
function NoteEditor({ application, onChanged }: { application: Application; onChanged: () => Promise<void> }) {
  const api = useOwnerApi();
  const { notify } = useVault();
  const act = useAct();
  const [text, setText] = useState(application.note);
  const changed = text.trim() !== application.note;

  const save = async () => {
    const updated = await act.run(() => api.admin.applications.note(application.id, text));
    if (!updated) return;
    setText(updated.note);
    await onChanged();
    notify(t("Note enregistrée", "Note saved"));
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor="request-note" className="sr-only">
        {t("Votre note sur cette demande", "Your note on this request")}
      </label>
      <textarea id="request-note" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={LIMITS.note} className={TEXTAREA} placeholder={t("Ce dont vous voulez vous souvenir : où vous vous êtes rencontrés, ce qui a été convenu…", "What you want to remember: where you met, what was agreed…")} />
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-[12px] leading-[17px] text-neutral-500">{t("Vous seul voyez cette note. Elle n’est jamais montrée au demandeur.", "Only you see this note. It is never shown to the applicant.")}</p>
        <Button type="submit" size="sm" disabled={!changed || act.busy} icon={act.busy ? Spinner : undefined} data-note-save>
          {t("Enregistrer la note", "Save the note")}
        </Button>
      </div>
      {act.error && (
        <div className="mt-2.5">
          <ErrorNote error={act.error} />
        </div>
      )}
    </form>
  );
}

export function RequestDetail({
  application,
  settings,
  types,
  queue,
  outcome,
  onBack,
  onOpen,
  onAction,
  onChanged,
  onDismissOutcome,
  go,
}: {
  application: Application;
  settings: AccessSettings | undefined;
  types: LicenseType[] | undefined;
  /** The requests still waiting, in order: where this one stands, and which comes next. */
  queue: Application[];
  outcome: Outcome | null;
  onBack: () => void;
  onOpen: (id: string) => void;
  onAction: (action: RequestAction) => void;
  /** Reads everything again from the server, after a change made here. */
  onChanged: () => Promise<void>;
  onDismissOutcome: () => void;
  go: TabProps["go"];
}) {
  const api = useOwnerApi();
  const { mode } = useAccess();
  const { notify } = useVault();
  const giveBack = useAct();
  const a = application;
  const waiting = isWaiting(a);
  const category = categoryLabel(settings, a.category);
  const role = roleLine(a);
  const place = queue.findIndex((q) => q.id === a.id);
  const previous = place > 0 ? queue[place - 1] : undefined;
  const next = place >= 0 ? queue[place + 1] : undefined;

  // Arriving on a request, a keyboard or a screen reader starts at its name, not at whatever was focused in the list.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [a.id]);

  const toRules = async () => {
    const updated = await giveBack.run(() => api.admin.applications.priority(a.id, null));
    if (!updated) return;
    await onChanged();
    notify(t(`Importance rendue aux règles : ${updated.priority}`, `Importance given back to the rules: ${updated.priority}`));
  };

  const questions = settings?.form.questions ?? [];
  const asked = questions.filter((q) => a.answers[q.id]);
  const orphans = Object.keys(a.answers).filter((id) => a.answers[id] && !questions.some((q) => q.id === id));
  // Points gained by waiting are only counted while a request waits: a decided one shows its score without them.
  const waitedDays = !waiting && a.verifiedAt && a.decidedAt ? Math.floor((Date.parse(a.decidedAt) - Date.parse(a.verifiedAt)) / DAY) : 0;
  const lostWaitingPoints = waitedDays > 0 && a.prioritySource !== "owner" && a.priority > 0 && Boolean(settings && settings.priority.agingPerDay > 0 && settings.priority.agingMax > 0);
  const source =
    a.prioritySource === "owner"
      ? t("Réglée à la main, par vous.", "Set by hand, by you.")
      : a.prioritySource === "ai"
        ? t("D’après vos règles, ajustées par la lecture de l’IA.", "From your rules, adjusted by the AI’s reading.")
        : t("D’après vos règles.", "From your rules.");
  const demo = mode === "demo";

  return (
    <article data-request-detail={a.id} data-status={a.status} data-priority={a.priority} data-source={a.prioritySource} aria-labelledby="request-detail-name" className="@container scroll-mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" icon={ArrowLeft} className="-ml-2" onClick={onBack} data-back>
          {t("Toutes les demandes", "All requests")}
        </Button>
        {place >= 0 && (
          <div className="flex items-center gap-1.5">
            <span data-position className="mr-1.5 text-[12.5px] tabular-nums text-neutral-500">
              {t(`${place + 1} sur ${queue.length} en attente`, `${place + 1} of ${queue.length} waiting`)}
            </span>
            <IconButton icon={ArrowUp} label={t("Demande précédente dans la file", "Previous request in the queue")} disabled={!previous} onClick={() => previous && onOpen(previous.id)} />
            <IconButton icon={ArrowDown} label={t("Demande suivante dans la file", "Next request in the queue")} disabled={!next} onClick={() => next && onOpen(next.id)} />
          </div>
        )}
      </div>

      <header className="mt-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h2 id="request-detail-name" ref={heading} tabIndex={-1} className="break-words text-[22px] font-semibold leading-7 tracking-[-0.02em] text-ink outline-none">
            {a.name}
          </h2>
          {(category || role) && (
            <p className="mt-1 text-[13.5px] leading-5 text-neutral-600">
              {category && <span className="font-medium text-neutral-800">{category}</span>}
              {category && role && " · "}
              {role}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={applicationTone(a.status)}>{APPLICATION_STATUS[a.status]}</Badge>
            {hasAnswered(a) && <Badge>{t("A répondu à votre question", "Answered your question")}</Badge>}
            <Flags flags={a.flags} />
            <Chip className="font-mono !text-[11px] tracking-tight">{a.reference}</Chip>
            <span className="ml-1 text-[12.5px] text-neutral-500">
              {a.decidedAt ? t("Décidée ", "Decided ") : t("Reçue ", "Received ")}
              <When iso={a.decidedAt ?? a.verifiedAt ?? a.createdAt} />
            </span>
          </div>
        </div>

        <div data-request-actions className="flex w-full flex-wrap gap-2 @min-[640px]:w-auto">
          {waiting ? (
            <>
              <Button icon={MessageCircleQuestion} className="@max-[639px]:flex-1" onClick={() => onAction("ask")} data-action="ask">
                {t("Poser une question", "Ask a question")}
              </Button>
              <Button icon={X} className="@max-[639px]:flex-1" onClick={() => onAction("decline")} data-action="decline">
                {t("Refuser", "Decline")}
              </Button>
              <Button variant="primary" icon={Check} className="@max-[639px]:order-first @max-[639px]:w-full" onClick={() => onAction("approve")} data-action="approve">
                {t("Approuver", "Approve")}
              </Button>
            </>
          ) : (
            <>
              {a.status === "approved" && a.licenseId && (
                <Button icon={ArrowRight} className="@max-[639px]:flex-1" onClick={() => go("licenses", a.licenseId ?? undefined)} data-action="license">
                  {t("Ouvrir la licence", "Open the license")}
                </Button>
              )}
              <Button variant="ghost" icon={Trash2} className="@max-[639px]:flex-1 @max-[639px]:border @max-[639px]:border-line" onClick={() => onAction("erase")} data-action="erase">
                {t("Effacer la demande", "Erase the request")}
              </Button>
            </>
          )}
        </div>
      </header>

      {outcome && outcome.id === a.id && (
        <div data-outcome={outcome.kind} className="mt-4">
          {outcome.kind === "approved" ? (
            <Banner
              tone="ok"
              role="status"
              title={t("Demande approuvée : une licence est émise", "Request approved: a license is issued")}
              action={
                queue[0] ? (
                  <Button size="sm" icon={ArrowRight} onClick={() => onOpen(queue[0].id)} data-next>
                    {t("Demande suivante", "Next request")}
                  </Button>
                ) : (
                  <IconButton icon={X} size="sm" variant="ghost" label={t("Fermer ce message", "Dismiss this message")} onClick={onDismissOutcome} />
                )
              }
            >
              {demo
                ? t(
                    `Dans cette démonstration, le courriel qui expliquerait à ${a.name} comment se connecter s’affiche sous « Courriels » : rien n’est envoyé.`,
                    `In this demonstration, the email that would tell ${a.name} how to sign in is shown under “Mail”: nothing is sent.`,
                  )
                : t(`Un courriel explique à ${a.name} comment se connecter.`, `An email tells ${a.name} how to sign in.`)}
            </Banner>
          ) : (
            <Banner
              tone="info"
              role="status"
              title={t("Demande refusée", "Request declined")}
              action={
                queue[0] ? (
                  <Button size="sm" icon={ArrowRight} onClick={() => onOpen(queue[0].id)} data-next>
                    {t("Demande suivante", "Next request")}
                  </Button>
                ) : (
                  <IconButton icon={X} size="sm" variant="ghost" label={t("Fermer ce message", "Dismiss this message")} onClick={onDismissOutcome} />
                )
              }
            >
              {!outcome.told
                ? t(`Aucun courriel n’a été écrit à ${a.name}.`, `No email was written to ${a.name}.`)
                : demo
                  ? t(
                      `Dans cette démonstration, le courriel qui préviendrait ${a.name} s’affiche sous « Courriels » : rien n’est envoyé.`,
                      `In this demonstration, the email that would tell ${a.name} is shown under “Mail”: nothing is sent.`,
                    )
                  : t(`Un courriel prévient ${a.name}.`, `An email tells ${a.name}.`)}
            </Banner>
          )}
        </div>
      )}

      <div className="mt-5 flex flex-col gap-4 @min-[920px]:grid @min-[920px]:grid-cols-[minmax(0,1fr)_minmax(340px,400px)] @min-[920px]:grid-rows-[auto_auto_auto_1fr] @min-[920px]:items-start">
        <Section name="request" title={t("La demande", "The request")} className="@min-[920px]:col-[1]">
          {a.message ? (
            <p data-request-message className="whitespace-pre-wrap break-words text-[13.5px] leading-[21px] text-ink">
              {a.message}
            </p>
          ) : (
            <p className="text-[13px] text-neutral-500">{t("Aucun message.", "No message.")}</p>
          )}

          {(asked.length > 0 || orphans.length > 0) && (
            <dl data-request-answers className="mt-4 border-t border-hair">
              {asked.map((q) => (
                <Written key={q.id} label={say(q.label)}>
                  {a.answers[q.id]}
                </Written>
              ))}
              {orphans.map((id) => (
                <Written key={id} label={t("Question retirée du formulaire depuis", "Question since taken off the form")}>
                  {a.answers[id]}
                </Written>
              ))}
            </dl>
          )}

          <dl data-request-facts className="mt-4 border-t border-hair pt-1">
            <Fact label={t("Courriel", "Email")}>
              <span className="break-all">{a.email}</span>
            </Fact>
            {a.company && <Fact label={t("Entreprise", "Company")}>{a.company}</Fact>}
            {a.title && <Fact label={t("Fonction", "Title")}>{a.title}</Fact>}
            {category && <Fact label={t("Catégorie", "Category")}>{category}</Fact>}
            {a.referral && <Fact label={t("Recommandation indiquée", "Referral given")}>{a.referral}</Fact>}
            {a.invitation && <Fact label={t("Code d’invitation", "Invitation code")}>{a.invitation}</Fact>}
            {a.country && <Fact label={t("Pays d’où la demande est venue", "Country the request came from")}>{countryName(a.country)}</Fact>}
            <Fact label={t("Langue de la demande", "Language of the request")}>{a.lang === "fr" ? t("Français", "French") : t("Anglais", "English")}</Fact>
            <Fact label={t("Demandes antérieures de cette adresse", "Earlier requests from this address")}>
              <span data-previous={a.previous}>{a.previous === 0 ? t("Aucune", "None") : t(count(a.previous, "demande"), count(a.previous, "request"))}</span>
            </Fact>
            <Fact label={t("Reçue le", "Received on")}>{formatInstant(a.verifiedAt ?? a.createdAt)}</Fact>
            {a.decidedAt && <Fact label={t("Décidée le", "Decided on")}>{formatInstant(a.decidedAt)}</Fact>}
          </dl>
        </Section>

        <div className="flex flex-col gap-4 @min-[920px]:col-[2] @min-[920px]:row-[1/-1]">
          <Section name="score" title={t("Importance", "Importance")} aside={<BandBadge band={a.band} />}>
            <p className="flex items-baseline gap-2">
              <span data-score-value className="text-[34px] font-semibold leading-9 tracking-[-0.03em] text-ink">
                {a.priority}
              </span>
              <span className="text-[13px] text-neutral-500">{t("sur 100", "out of 100")}</span>
            </p>
            <p data-score-source className="mt-1 text-[12.5px] leading-[18px] text-neutral-600">
              {source}
            </p>

            <div className="mt-3 border-t border-hair pt-1">
              <ScoreBreakdown application={a} settings={settings} />
            </div>

            {settings && (
              <p className="mt-3 text-[12px] leading-[17px] text-neutral-500">
                {t(`Prioritaire à partir de ${settings.priority.highFrom}, basse en dessous de ${settings.priority.lowBelow}.`, `High from ${settings.priority.highFrom}, low under ${settings.priority.lowBelow}.`)}{" "}
                {lostWaitingPoints && t("Les points gagnés à attendre ne comptent plus une fois la demande décidée. ", "Points gained by waiting no longer count once a request is decided. ")}
                <button type="button" onClick={() => go("settings")} className="font-medium text-neutral-700 underline underline-offset-2 hover:text-ink">
                  {t("Changer les règles", "Change the rules")}
                </button>
              </p>
            )}

            {waiting && (
              <div className="mt-3 flex flex-wrap gap-2">
                {a.prioritySource === "owner" && (
                  <Button size="sm" icon={giveBack.busy ? Spinner : Undo2} disabled={giveBack.busy} onClick={() => void toRules()} data-action="priority-rules">
                    {t("Rendre aux règles", "Give back to the rules")}
                  </Button>
                )}
                <Button size="sm" icon={PenLine} onClick={() => onAction("priority")} data-action="priority">
                  {a.prioritySource === "owner" ? t("Changer le chiffre", "Change the figure") : t("Régler à la main", "Set by hand")}
                </Button>
              </div>
            )}
            {giveBack.error && (
              <div className="mt-3">
                <ErrorNote error={giveBack.error} />
              </div>
            )}
          </Section>

          <AiReading application={a} settings={settings} types={types} onChanged={onChanged} />
        </div>

        <Section name="thread" title={t("Échanges avec le demandeur", "Exchange with the applicant")} className="@min-[920px]:col-[1]">
          {a.thread.length === 0 ? (
            <p className="text-[13px] leading-[19px] text-neutral-500">
              {waiting
                ? t("Aucun échange pour l’instant. S’il vous manque quelque chose pour décider, posez une question : la réponse arrivera ici.", "No exchange so far. If something is missing to decide, ask a question: the answer will arrive here.")
                : t("Aucun échange n’a eu lieu sur cette demande.", "There was no exchange on this request.")}
            </p>
          ) : (
            <>
              <ol data-thread className="space-y-3.5">
                {a.thread.map((m, i) => (
                  <li key={`${m.at}-${i}`} data-from={m.from}>
                    <p className="text-[12px] leading-[17px] text-neutral-500">
                      <span className="font-medium text-neutral-700">{m.from === "owner" ? t("Vous", "You") : a.name}</span> · <When iso={m.at} />
                    </p>
                    <p className={`mt-1 whitespace-pre-wrap break-words rounded-[10px] border px-3 py-2 text-[13px] leading-[19px] text-ink ${m.from === "owner" ? "border-transparent bg-fill" : "border-line bg-white"}`}>{m.text}</p>
                  </li>
                ))}
              </ol>
              {a.status === "info_requested" && <p className="mt-3 text-[12.5px] leading-[18px] text-neutral-500">{t(`En attente de la réponse de ${a.name}. Vous pouvez décider sans l’attendre.`, `Waiting for ${a.name}’s answer. You can decide without waiting for it.`)}</p>}
            </>
          )}
        </Section>

        <Section name="note" title={t("Votre note", "Your note")} className="@min-[920px]:col-[1]">
          <NoteEditor key={a.id} application={a} onChanged={onChanged} />
        </Section>
      </div>
    </article>
  );
}
