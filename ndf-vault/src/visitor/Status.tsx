"use client";

/**
 * Following a request. Whoever holds the request's token (in the link of an
 * email, or kept on the device that sent the request) sees where it stands,
 * reads what the owner asked, answers, or withdraws it. No account is needed.
 */
import clsx from "clsx";
import { Check, ClipboardList, RefreshCw, SearchX, Undo2, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { ApplicationStatus, ApplicationStatusView, ThreadMessage } from "@/access/contract";
import { LIMITS } from "@/access/contract";
import { applicationTone, Badge, Banner, Confirm, ErrorNote, Loading, When } from "@/components/access/kit";
import { useAct, useLoad, useVisitorApi } from "@/lib/access/provider";
import { APPLICATION_STATUS, errorText, formatDay } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { rememberEmail } from "./entrance/handoff";
import { mailChanged } from "./entrance/mail";
import { Address, AreaField, LinkRow, Retry, Submit, TextLink, useDemo } from "./entrance/parts";
import { statusToken, useToast, VisitorPage, type VisitorRoute } from "./frame";

const WAITING: ApplicationStatus[] = ["pending", "info_requested"];

/* -------------------------------------------------------------- Three steps */

type Mark = "done" | "current" | "todo";

/** Received, being reviewed, decided: where the request is on that line. */
function Line({ status }: { status: ApplicationStatus }) {
  const decided = !WAITING.includes(status);
  const steps: { id: string; label: string; mark: Mark }[] = [
    { id: "received", label: t("Reçue", "Received"), mark: "done" },
    { id: "review", label: t("À l’étude", "Being reviewed"), mark: decided ? "done" : "current" },
    { id: "decision", label: decided ? APPLICATION_STATUS[status] : t("Décision", "Decision"), mark: decided ? "done" : "todo" },
  ];
  // The last step says how it ended: granted in green, anything else without alarm.
  const Outcome = status === "approved" ? Check : status === "withdrawn" ? Undo2 : X;
  return (
    <ol data-status-line className="flex" aria-label={t("Étapes de la demande", "Steps of the request")}>
      {steps.map((step, i) => (
        <li key={step.id} data-step={step.id} data-state={step.mark} aria-current={step.mark === "current" ? "step" : undefined} className="relative flex min-w-0 flex-1 flex-col items-center text-center">
          {/* The rule that joins a step to the one before it. */}
          {i > 0 && <span aria-hidden className={clsx("absolute right-1/2 top-3 h-px w-full", step.mark === "todo" ? "bg-neutral-200" : "bg-ink")} />}
          <span
            className={clsx(
              // Above the rules: the rule towards the next step starts at this circle's center, and is drawn after it.
              "relative z-[1] flex size-6 items-center justify-center rounded-full border",
              step.mark === "todo" && "border-neutral-300 bg-white",
              step.mark === "current" && "border-ink bg-white",
              step.mark === "done" && (step.id === "decision" && status === "approved" ? "border-emerald-600 bg-emerald-600 text-white" : "border-ink bg-ink text-white"),
            )}
          >
            {step.mark === "done" && (step.id === "decision" ? <Outcome className="size-3.5" strokeWidth={2.5} /> : <Check className="size-3.5" strokeWidth={2.5} />)}
            {step.mark === "current" && <span className="size-2 rounded-full bg-ink" />}
          </span>
          <span className={clsx("mt-2 px-1 text-[12px] font-medium leading-4", step.mark === "todo" ? "text-neutral-400" : "text-ink")}>{step.label}</span>
        </li>
      ))}
    </ol>
  );
}

/* ----------------------------------------------------------------- Exchange */

function Thread({ messages }: { messages: ThreadMessage[] }) {
  if (!messages.length) return null;
  return (
    <section className="mt-6" aria-label={t("Échanges avec le propriétaire", "Exchange with the owner")}>
      <h2 className="text-[12.5px] font-semibold text-ink">{t("Échanges avec le propriétaire", "Exchange with the owner")}</h2>
      <ol data-thread className="mt-2.5 space-y-2.5">
        {messages.map((m, i) => (
          <li key={`${m.at}-${i}`} data-from={m.from} className={clsx("flex", m.from === "applicant" && "justify-end")}>
            <div className={clsx("max-w-[88%] rounded-xl border px-3 py-2.5", m.from === "owner" ? "border-line bg-white" : "border-transparent bg-fill")}>
              <p className="text-[11.5px] text-neutral-500">
                <span className="font-semibold text-neutral-700">{m.from === "owner" ? t("Le propriétaire", "The owner") : t("Vous", "You")}</span> · <When iso={m.at} />
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-ink">{m.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* --------------------------------------------------------------------- Page */

export function Status({ token, go }: { token: string; go: (route: VisitorRoute) => void }) {
  // The link carries the token; without one, the token kept when the request was sent from this device. Read once: the page does not change its mind about which request it shows.
  const [kept] = useState(statusToken.read);
  const held = token || kept;
  if (!held) return <Missing gone={false} go={go} />;
  // One request, one page: another link starts afresh, with nothing of the request shown before it.
  return <Request key={held} held={held} fromLink={token !== ""} go={go} />;
}

/** No token at all, or one that no longer leads to a request: a calm page with a way back, whatever the reason. */
function Missing({ gone, go }: { gone: boolean; go: (route: VisitorRoute) => void }) {
  return (
    <VisitorPage
      icon={SearchX}
      title={gone ? t("Cette demande est introuvable", "This request cannot be found") : t("Aucune demande à suivre ici", "No request to follow here")}
      lead={
        gone
          ? t("Ce lien ne mène plus à une demande. Il a peut-être été recopié en partie, ou la demande a été effacée.", "This link no longer leads to a request. It may have been copied in part, or the request may have been erased.")
          : t("Aucune demande n’a été envoyée depuis cet appareil. Pour suivre la vôtre, ouvrez le lien du courriel reçu quand elle a été confirmée.", "No request was sent from this device. To follow yours, open the link in the email you received when it was confirmed.")
      }
    >
      <div data-status-missing={gone ? "gone" : "none"}>
        <Submit id="status-missing-entrance" onClick={() => go({ view: "enter" })}>
          {t("Retour à l’entrée", "Back to the entrance")}
        </Submit>
      </div>
    </VisitorPage>
  );
}

function Request({ held, fromLink, go }: { held: string; fromLink: boolean; go: (route: VisitorRoute) => void }) {
  const api = useVisitorApi();
  const demo = useDemo();
  const notify = useToast();
  const state = useLoad<ApplicationStatusView>(() => api.pub.status(held), []);
  const view = state.data;

  const [reply, setReply] = useState("");
  const [asking, setAsking] = useState(false);
  /** Said once when the request changed under the person's hands: the owner decided while they were writing. */
  const [moved, setMoved] = useState(false);
  const answering = useAct();
  const withdrawing = useAct();

  // A link that works is worth keeping: "#status" then opens the same request on this device.
  useEffect(() => {
    if (view && fromLink) statusToken.write(held);
  }, [view, fromLink, held]);
  // A token that leads nowhere any more is not offered again at the entrance.
  const gone = state.error?.code === "not_found";
  useEffect(() => {
    if (gone && statusToken.read() === held) statusToken.write("");
  }, [gone, held]);

  // A request that is waiting may be decided at any moment: look again when the person comes back to the page.
  const waiting = view ? WAITING.includes(view.status) : false;
  const { reload } = state;
  useEffect(() => {
    if (!waiting) return;
    const look = () => document.visibilityState === "visible" && void reload();
    const timer = setInterval(look, 30_000);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [waiting, reload]);

  /** After a call that found the request no longer where the screen showed it: show where it is now, and say so. */
  const catchUp = async () => {
    setAsking(false);
    setMoved(true);
    await reload();
  };

  const answer = async (e: FormEvent) => {
    e.preventDefault();
    if (!reply.trim() || answering.busy) return;
    setMoved(false);
    const next = await answering.run(() => api.pub.reply(held, reply));
    mailChanged();
    if (!next) return;
    state.set(next);
    setReply("");
    notify(t("Votre réponse a été transmise au propriétaire.", "Your answer was passed on to the owner."));
  };
  const answerRefused = answering.error;
  useEffect(() => {
    if (answerRefused?.code === "conflict") void catchUp();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answerRefused]);

  const withdraw = async () => {
    setMoved(false);
    const next = await withdrawing.run(() => api.pub.withdraw(held));
    if (!next) return;
    state.set(next);
    setAsking(false);
    notify(t("Votre demande est retirée.", "Your request is withdrawn."));
  };
  const withdrawRefused = withdrawing.error;
  useEffect(() => {
    if (withdrawRefused?.code === "conflict") void catchUp();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withdrawRefused]);

  const entrance = (
    <TextLink id="status-to-entrance" onClick={() => go({ view: "enter" })}>
      {t("Retour à l’entrée", "Back to the entrance")}
    </TextLink>
  );

  if (gone) return <Missing gone go={go} />;

  if (!view) {
    return (
      <VisitorPage icon={ClipboardList} title={t("Votre demande", "Your request")} footer={entrance}>
        {state.error ? (
          <Banner tone={state.error.code === "rate_limited" ? "warn" : "error"} role="alert" action={<Retry onClick={() => void reload()} />}>
            {errorText(state.error)}
          </Banner>
        ) : (
          <Loading />
        )}
      </VisitorPage>
    );
  }

  const address = <Address>{view.email}</Address>;
  const headline: Record<ApplicationStatus, string> = {
    unverified: t("Votre adresse n’est pas encore confirmée.", "Your address is not confirmed yet."),
    pending: t("Votre demande attend une décision.", "Your request is waiting for a decision."),
    info_requested: t("Le propriétaire vous a posé une question.", "The owner asked you a question."),
    approved: t("Votre demande a été approuvée.", "Your request was approved."),
    declined: t("Cette demande n’a pas été accordée.", "This request was not granted."),
    withdrawn: t("Vous avez retiré cette demande.", "You withdrew this request."),
  };

  return (
    <VisitorPage
      wide
      icon={ClipboardList}
      title={t("Votre demande", "Your request")}
      lead={
        <>
          {t("Référence", "Reference")} <span data-reference className="font-medium tabular-nums text-ink">{view.reference}</span> · {t(`envoyée le ${formatDay(view.createdAt)}`, `sent on ${formatDay(view.createdAt)}`)}
        </>
      }
      footer={entrance}
    >
      <div data-request-status={view.status}>
        <Line status={view.status} />

        <div className="mt-6 rounded-xl border border-line bg-subtle px-4 py-3.5" aria-live="polite">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <Badge tone={applicationTone(view.status)}>{APPLICATION_STATUS[view.status]}</Badge>
            <p data-status-headline className="text-[14px] font-semibold text-ink">
              {headline[view.status]}
            </p>
          </div>
          <div className="mt-1.5 text-[13px] leading-5 text-neutral-600">
            {view.status === "pending" && (
              <>
                <p>{t("Rien d’autre à faire pour le moment : cette page indique toujours où en est votre demande, et un courriel vous préviendra si l’accès est accordé.", "Nothing more to do for now: this page always shows where your request stands, and an email will tell you if access is granted.")}</p>
                {view.position !== null && (
                  <p data-position className="mt-1.5 font-medium text-ink">
                    {t(`Votre place dans la file d’attente : ${view.position}`, `Your place in the queue: ${view.position}`)}
                  </p>
                )}
              </>
            )}
            {view.status === "info_requested" && <p>{t("Votre réponse va directement au propriétaire, et votre demande reprend sa place dans la file d’attente.", "Your answer goes straight to the owner, and your request takes its place in the queue again.")}</p>}
            {view.status === "approved" && <p>{t(<>Connectez-vous avec {address}. Aucun mot de passe : un code suffit.</>, <>Sign in with {address}. No password: a code is all it takes.</>)}</p>}
            {view.status === "declined" && view.decidedAt && <p>{t(`Décision du ${formatDay(view.decidedAt)}.`, `Decided on ${formatDay(view.decidedAt)}.`)}</p>}
            {view.status === "withdrawn" && <p>{t("Rien n’a été décidé. Vous pouvez envoyer une nouvelle demande depuis l’entrée.", "Nothing was decided. You can send a new request from the entrance.")}</p>}
            {demo && waiting && <p className="mt-1.5 text-neutral-500">{t("Dans cette démonstration, les courriels se lisent dans la boîte de courriels, dans la barre du haut.", "In this demonstration, emails are read in the mailbox, in the bar at the top.")}</p>}
          </div>
        </div>

        {moved && (
          <div className="mt-4" data-status-moved>
            <Banner tone="warn" role="status">
              {t("La demande a changé pendant que vous étiez sur cette page. Voici où elle en est maintenant.", "The request changed while you were on this page. This is where it stands now.")}
            </Banner>
          </div>
        )}

        <Thread messages={view.thread} />

        {view.status === "info_requested" && (
          <form onSubmit={answer} noValidate className="mt-5" data-status-reply>
            <AreaField id="status-reply" label={t("Votre réponse", "Your answer")} value={reply} onChange={setReply} rows={4} maxLength={LIMITS.message} problem={answerRefused?.code === "invalid" ? answerRefused.fields.text : undefined} />
            {answerRefused && answerRefused.code !== "invalid" && answerRefused.code !== "conflict" && (
              <div className="mb-4">
                <ErrorNote error={answerRefused} />
              </div>
            )}
            <Submit id="status-reply-send" busy={answering.busy} disabled={!reply.trim()}>
              {t("Envoyer ma réponse", "Send my answer")}
            </Submit>
          </form>
        )}

        {view.status === "approved" && (
          <div className="mt-5">
            <Submit
              id="status-signin"
              onClick={() => {
                // The address the license was issued to: the sign-in page starts with it.
                rememberEmail(view.email);
                go({ view: "signin" });
              }}
            >
              {t("Se connecter", "Sign in")}
            </Submit>
          </div>
        )}

        {/* What is shown is what was last heard: when looking again fails, that is said rather than hidden. */}
        {state.error && (
          <div className="mt-4" data-status-stale>
            <ErrorNote error={state.error} />
          </div>
        )}

        {waiting && (
          <LinkRow>
            <TextLink id="status-refresh" onClick={() => void reload()} disabled={state.loading}>
              <RefreshCw className={clsx("mr-1.5 size-3.5", state.loading && "animate-spin")} strokeWidth={1.75} />
              {t("Vérifier de nouveau", "Check again")}
            </TextLink>
            <TextLink id="status-withdraw" onClick={() => setAsking(true)}>
              {t("Retirer ma demande", "Withdraw my request")}
            </TextLink>
          </LinkRow>
        )}
      </div>

      {asking && (
        <Confirm
          title={t("Retirer cette demande ?", "Withdraw this request?")}
          confirmLabel={t("Retirer ma demande", "Withdraw my request")}
          danger
          busy={withdrawing.busy}
          error={withdrawRefused?.code === "conflict" ? null : withdrawRefused}
          onConfirm={() => void withdraw()}
          onClose={() => {
            setAsking(false);
            withdrawing.clear();
          }}
        >
          <p>{t(`La demande ${view.reference} sortira de la file d’attente, et le propriétaire n’aura plus à la décider.`, `Request ${view.reference} will leave the queue, and the owner will no longer have to decide on it.`)}</p>
          <p>{t("Cela ne peut pas être annulé. Vous pourrez envoyer une nouvelle demande plus tard.", "This cannot be undone. You can send a new request later.")}</p>
        </Confirm>
      )}
    </VisitorPage>
  );
}
