"use client";

/**
 * Requests for access: the queue the owner works through, most important
 * first, and the requests already decided. A request can be decided from its
 * row, or opened in full first; every decision is asked for in a dialog, and
 * the page says afterwards what was done.
 */
import { DoorOpen, Inbox, ScrollText, SearchX, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Application } from "@/access/contract";
import { Banner, Loading } from "@/components/access/kit";
import { Button, EmptyState, IconButton, TextTabs } from "@/components/ui";
import { useAccess, useLoad, useOwnerApi } from "@/lib/access/provider";
import { errorText } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import type { TabProps } from "./AccessView";
import { ApproveDialog, AskDialog, DeclineDialog, EraseDialog, PriorityDialog, type Gone } from "./requests/dialogs";
import { QueueList } from "./requests/QueueList";
import { RequestDetail, type Outcome, type RequestAction } from "./requests/RequestDetail";

type View = "waiting" | "decided";

/** The part of the page that scrolls. The list's place in it is kept while one request is open. */
const scroller = () => document.getElementById("vault-main");

export function RequestsTab({ go, focusId }: TabProps) {
  const api = useOwnerApi();
  const { mode, waiting, recount } = useAccess();
  const { notify } = useVault();
  const list = useLoad(() => api.admin.applications.list(), []);
  const settings = useLoad(() => api.admin.settings.get(), []);
  const types = useLoad(() => api.admin.types.list(), []);

  const [view, setView] = useState<View>("waiting");
  // The request shown in full; empty while the list is on screen. Another tab can ask for one on arrival.
  const [openId, setOpenId] = useState(focusId);
  const [dialog, setDialog] = useState<{ action: RequestAction; application: Application } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [notice, setNotice] = useState("");
  const frame = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);

  const queue = list.data?.queue ?? [];
  const decided = list.data?.decided ?? [];
  const listed = openId ? (queue.find((a) => a.id === openId) ?? decided.find((a) => a.id === openId)) : undefined;
  // "Decided" keeps the most recent only: a request that is in neither list is asked for by itself.
  const missing = Boolean(openId && list.data && !listed);
  const lone = useLoad(() => (missing ? api.admin.applications.get(openId) : Promise.resolve(null)), [openId, missing]);
  const opened = listed ?? (missing && lone.data?.id === openId ? lone.data : undefined);

  const reload = list.reload;
  const settle = useCallback(async () => {
    await reload();
    recount();
  }, [reload, recount]);

  // The menu's count of waiting requests is refreshed now and then: when it moves, the queue on screen is no longer the queue.
  const counted = useRef(waiting);
  useEffect(() => {
    if (counted.current === waiting) return;
    counted.current = waiting;
    void reload();
  }, [waiting, reload]);

  const show = useCallback(
    (id: string) => {
      setOpenId((current) => {
        if (!current) listScroll.current = scroller()?.scrollTop ?? 0;
        return id;
      });
      setOutcome(null);
      setNotice("");
    },
    [],
  );

  // Sent here for one request while this tab was already on screen.
  const lastFocus = useRef(focusId);
  useEffect(() => {
    if (focusId === lastFocus.current) return;
    lastFocus.current = focusId;
    if (focusId) show(focusId);
  }, [focusId, show]);

  // The request takes the list's place: when its top is above what is visible, it is brought back into view.
  useEffect(() => {
    const top = frame.current;
    const main = scroller();
    if (openId && top && main && top.getBoundingClientRect().top < main.getBoundingClientRect().top) top.scrollIntoView({ block: "start" });
  }, [openId]);

  const back = () => {
    const from = openId;
    setOpenId("");
    setOutcome(null);
    // Back where the list was, with the keyboard on the row that was opened when it is still there.
    requestAnimationFrame(() => {
      scroller()?.scrollTo({ top: listScroll.current });
      const row = frame.current?.querySelector<HTMLElement>(`[data-request="${CSS.escape(from)}"] [data-open]`);
      (row ?? frame.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))?.focus({ preventScroll: true });
    });
  };

  const ask = (action: RequestAction, application: Application) => {
    setNotice("");
    setDialog({ action, application });
  };

  /* What each dialog leads to once the server has answered. */

  const approved = async (updated: Application) => {
    setDialog(null);
    await settle();
    if (openId === updated.id) setOutcome({ id: updated.id, kind: "approved", told: true });
    else notify(t(`Demande de ${updated.name} approuvée : une licence est émise.`, `${updated.name}’s request is approved: a license is issued.`));
  };

  const declined = async (updated: Application, told: boolean) => {
    setDialog(null);
    await settle();
    if (openId === updated.id) setOutcome({ id: updated.id, kind: "declined", told });
    else notify(t(`Demande de ${updated.name} refusée.`, `${updated.name}’s request is declined.`));
  };

  const asked = async () => {
    setDialog(null);
    await settle();
    notify(t("Question posée", "Question asked"));
  };

  const prioritized = async (updated: Application) => {
    setDialog(null);
    await settle();
    notify(t(`Importance réglée à ${updated.priority}`, `Importance set to ${updated.priority}`));
  };

  const erased = async (application: Application) => {
    setDialog(null);
    if (openId === application.id) {
      setOpenId("");
      setOutcome(null);
    }
    await settle();
    notify(t("Demande effacée", "Request erased"));
  };

  /** Someone decided first, or the request is gone: nothing was changed. The page reads everything again and says so. */
  const gone = async (why: Gone) => {
    const name = dialog?.application.name ?? "";
    setDialog(null);
    await settle();
    setNotice(
      why === "conflict"
        ? t(
            `La demande de ${name} a été décidée ou retirée avant que votre décision n’arrive. Rien n’a été changé ; ce qui est affiché est à jour.`,
            `${name}’s request was decided or withdrawn before your decision arrived. Nothing was changed; what is shown is up to date.`,
          )
        : t(`La demande de ${name} n’existe plus. Ce qui est affiché est à jour.`, `${name}’s request no longer exists. What is shown is up to date.`),
    );
  };

  const close = () => setDialog(null);

  if (!list.data || !settings.data) {
    const error = list.error ?? settings.error;
    if (!error) return <Loading />;
    return (
      <Banner
        tone="error"
        action={
          <Button
            size="sm"
            onClick={() => {
              void list.reload();
              void settings.reload();
            }}
          >
            {t("Réessayer", "Try again")}
          </Button>
        }
      >
        {errorText(error)}
      </Banner>
    );
  }

  const base = settings.data.priority.base;
  const unverified = list.data.unverified;
  const onSender = queue.filter((a) => a.status === "info_requested").length;
  const shown = view === "waiting" ? queue : decided;

  return (
    <div ref={frame} data-requests={openId ? "detail" : "list"} className="scroll-mt-4">
      {notice && (
        <div data-requests-notice className="mb-4">
          <Banner tone="warn" role="status" action={<IconButton icon={X} size="sm" variant="ghost" label={t("Fermer ce message", "Dismiss this message")} onClick={() => setNotice("")} />}>
            {notice}
          </Banner>
        </div>
      )}
      {list.error && (
        <div className="mb-4">
          <Banner tone="error" action={<Button size="sm" onClick={() => void list.reload()}>{t("Réessayer", "Try again")}</Button>}>
            {t("La liste n’a pas pu être relue : ce qui est affiché date peut-être. ", "The list could not be read again: what is shown may be out of date. ")}
            {errorText(list.error)}
          </Banner>
        </div>
      )}

      {openId ? (
        opened ? (
          <RequestDetail
            key={opened.id}
            application={opened}
            settings={settings.data}
            types={types.data}
            queue={queue}
            outcome={outcome}
            onBack={back}
            onOpen={show}
            onAction={(action) => ask(action, opened)}
            onChanged={settle}
            onDismissOutcome={() => setOutcome(null)}
            go={go}
          />
        ) : lone.error && lone.error.code !== "not_found" ? (
          <Banner tone="error" action={<Button size="sm" onClick={() => void lone.reload()}>{t("Réessayer", "Try again")}</Button>}>
            {errorText(lone.error)}
          </Banner>
        ) : lone.error ? (
          <div data-request-missing className="rounded-xl border border-line bg-white pb-8 shadow-xs">
            <EmptyState icon={SearchX} title={t("Cette demande n’existe plus", "This request no longer exists")} hint={t("Elle a peut-être été effacée depuis.", "It may have been erased since.")} />
            <div className="-mt-8 flex justify-center">
              <Button onClick={back}>{t("Toutes les demandes", "All requests")}</Button>
            </div>
          </div>
        ) : (
          <Loading />
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <TextTabs<View>
              label={t("Demandes en attente ou décidées", "Requests waiting or decided")}
              items={[
                { id: "waiting", label: t("En attente", "Waiting"), count: queue.length },
                { id: "decided", label: t("Décidées", "Decided"), count: decided.length },
              ]}
              value={view}
              onChange={setView}
            />
            {/* The menu counts the requests waiting on the owner; the queue also holds those waiting on their sender. Said here, the two figures agree. */}
            {view === "waiting" && onSender > 0 && (
              <p data-queue-summary className="text-[12.5px] leading-[18px] text-neutral-500">
                {t(`${queue.length - onSender} à décider · ${onSender} en attente d’une réponse à votre question`, `${queue.length - onSender} to decide · ${onSender} waiting for an answer to your question`)}
              </p>
            )}
          </div>

          <p data-requests-intro className="mt-3 max-w-[900px] text-[13px] leading-[19px] text-neutral-600">
            {view === "waiting" ? (
              <>
                {t(
                  `La plus importante d’abord. Chaque demande part de ${base} points ; ce que vos règles ajoutent ou retirent est indiqué sous chaque nom.`,
                  `Most important first. Every request starts at ${base} points; what your rules add or take away is listed under each name.`,
                )}{" "}
                <button type="button" onClick={() => go("settings")} className="font-medium text-neutral-800 underline underline-offset-2 hover:text-ink">
                  {t("Changer les règles", "Change the rules")}
                </button>
              </>
            ) : (
              t(
                "Les demandes approuvées, refusées, ou retirées par leur auteur, la plus récente d’abord. Une demande décidée peut être effacée une fois ouverte.",
                "Requests approved, declined, or withdrawn by their sender, most recent first. A decided request can be erased once opened.",
              )
            )}
          </p>

          <div className="mt-4">
            {shown.length > 0 ? (
              <QueueList applications={shown} settings={settings.data} view={view} onOpen={show} onApprove={(id) => ask("approve", shown.find((a) => a.id === id)!)} onDecline={(id) => ask("decline", shown.find((a) => a.id === id)!)} go={go} />
            ) : view === "waiting" ? (
              <div data-requests-empty="waiting" className="rounded-xl border border-line bg-white shadow-xs">
                <EmptyState
                  icon={Inbox}
                  title={t("Aucune demande en attente", "No request is waiting")}
                  hint={t("Quand quelqu’un demande un accès et confirme son adresse, sa demande apparaît ici, la plus importante d’abord.", "When someone asks for access and confirms their address, their request appears here, most important first.")}
                />
                {mode === "demo" && (
                  <div className="-mt-9 flex flex-col items-center gap-3 px-6 pb-10 text-center">
                    <p className="max-w-sm text-[13px] leading-[19px] text-neutral-500">{t("Dans cette démonstration, personne d’autre ne peut en envoyer : faites-en une vous-même, comme un visiteur.", "In this demonstration nobody else can send one: make one yourself, as a visitor would.")}</p>
                    <Button icon={DoorOpen} onClick={() => void (window.location.hash = "#apply")}>
                      {t("Faire une demande d’essai", "Make a trial request")}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div data-requests-empty="decided" className="rounded-xl border border-line bg-white shadow-xs">
                <EmptyState
                  icon={ScrollText}
                  title={t("Aucune demande décidée", "No decided request yet")}
                  hint={t("Les demandes que vous approuvez ou refusez, et celles que leur auteur retire, sont conservées ici.", "Requests you approve or decline, and those their sender withdraws, are kept here.")}
                />
              </div>
            )}
          </div>

          {view === "waiting" && unverified > 0 && (
            <p data-unverified={unverified} className="mt-3 text-[12.5px] leading-[18px] text-neutral-500">
              {unverified === 1
                ? t(
                    "1 autre demande attend que son auteur confirme son adresse courriel. Elle entrera dans la file une fois l’adresse confirmée ; sinon, elle sera oubliée après un jour.",
                    "1 more request is waiting for its sender to confirm their email address. It enters the queue once the address is confirmed; otherwise it is forgotten after a day.",
                  )
                : t(
                    `${unverified} autres demandes attendent que leur auteur confirme son adresse courriel. Elles entreront dans la file une fois l’adresse confirmée ; sinon, elles seront oubliées après un jour.`,
                    `${unverified} more requests are waiting for their senders to confirm their email address. They enter the queue once the address is confirmed; otherwise they are forgotten after a day.`,
                  )}
            </p>
          )}
          {view === "decided" && decided.length >= 300 && <p className="mt-3 text-[12.5px] leading-[18px] text-neutral-500">{t("Seules les 300 décisions les plus récentes sont listées.", "Only the 300 most recent decisions are listed.")}</p>}
        </>
      )}

      {dialog?.action === "approve" && <ApproveDialog application={dialog.application} settings={settings.data} types={types} go={go} onClose={close} onDone={(updated) => void approved(updated)} onGone={(why) => void gone(why)} />}
      {dialog?.action === "decline" && <DeclineDialog application={dialog.application} onClose={close} onDone={(updated, told) => void declined(updated, told)} onGone={(why) => void gone(why)} />}
      {dialog?.action === "ask" && <AskDialog application={dialog.application} onClose={close} onDone={() => void asked()} onGone={(why) => void gone(why)} />}
      {dialog?.action === "priority" && <PriorityDialog application={dialog.application} settings={settings.data} onClose={close} onDone={(updated) => void prioritized(updated)} onGone={(why) => void gone(why)} />}
      {dialog?.action === "erase" && <EraseDialog application={dialog.application} onClose={close} onDone={() => void erased(dialog.application)} onGone={(why) => void gone(why)} />}
    </div>
  );
}
