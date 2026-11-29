"use client";

/**
 * The queue as the owner works through it: one row per request, the most
 * important first. Each row says who is asking, how important the request
 * is and what made it so, and offers the decision right there.
 */
import { Fragment } from "react";
import type { AccessSettings, Application, ScorePart } from "@/access/contract";
import { applicationTone, Badge, PriorityMeter, When } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { APPLICATION_STATUS } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import type { TabProps } from "../AccessView";
import { BandBadge, Flags } from "./parts";
import { categoryLabel, hasAnswered, isWaiting, roleLine, ruleLabel, ruleNote, signed, tellingParts } from "./words";

// One set of columns for the header and every row, so that they line up; below that width a row is a card.
const COLUMNS = "@min-[860px]:grid-cols-[184px_minmax(0,1fr)_128px_176px]";

/** A part of the score in as few words as a row allows. The line above already names the category. */
function reasonLabel(part: ScorePart, settings: AccessSettings | undefined): string {
  if (part.rule === "waiting") return t(`${ruleNote(part, settings)} d’attente`, `${ruleNote(part, settings)} waiting`);
  return ruleLabel(part);
}

/** What moved this request up or down from where every request starts. */
function Reasons({ application, settings }: { application: Application; settings: AccessSettings | undefined }) {
  const line = "mt-1 text-[12px] leading-[18px] text-neutral-500";
  if (application.prioritySource === "owner") {
    return (
      <p data-reasons className={line}>
        {t("Importance réglée à la main.", "Importance set by hand.")}
      </p>
    );
  }
  const parts = tellingParts(application);
  if (!parts.length) return null;
  return (
    <p data-reasons className={line}>
      <span className="sr-only">{t("Pourquoi : ", "Why: ")}</span>
      {parts.map((part, i) => (
        <Fragment key={`${part.rule}-${i}`}>
          {i > 0 && (
            <span aria-hidden className="mx-1.5 text-neutral-300">
              ·
            </span>
          )}
          <span className="whitespace-nowrap">
            {reasonLabel(part, settings)} <span className="font-medium tabular-nums text-neutral-700">{signed(part.points)}</span>
          </span>
        </Fragment>
      ))}
    </p>
  );
}

export function QueueList({
  applications,
  settings,
  view,
  onOpen,
  onApprove,
  onDecline,
  go,
}: {
  applications: Application[];
  settings: AccessSettings | undefined;
  view: "waiting" | "decided";
  onOpen: (id: string) => void;
  onApprove: (id: string) => void;
  onDecline: (id: string) => void;
  go: TabProps["go"];
}) {
  const when = view === "waiting" ? t("Reçue", "Received") : t("Décidée", "Decided");
  return (
    <div className="@container">
      <div data-request-list={view} className="overflow-hidden rounded-xl border border-line bg-white shadow-xs">
        <div aria-hidden className={`hidden h-11 items-center gap-x-4 border-b border-hair bg-subtle px-4 text-[12.5px] font-medium text-neutral-500 @min-[860px]:grid ${COLUMNS}`}>
          <span>{t("Importance", "Importance")}</span>
          <span>{t("Demandeur", "Applicant")}</span>
          <span>{when}</span>
          <span />
        </div>
        <ul aria-label={view === "waiting" ? t("Demandes en attente, la plus importante d’abord", "Requests waiting, most important first") : t("Demandes décidées, la plus récente d’abord", "Decided requests, most recent first")}>
          {applications.map((a) => {
            const waiting = isWaiting(a);
            const category = categoryLabel(settings, a.category);
            const role = roleLine(a);
            return (
              <li
                key={a.id}
                data-request={a.id}
                data-reference={a.reference}
                data-status={a.status}
                data-band={a.band}
                data-priority={a.priority}
                className={`relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 border-t border-hair px-4 py-3.5 transition-colors duration-150 first:border-t-0 hover:bg-subtle/70 @min-[860px]:py-3 ${COLUMNS}`}
              >
                <div data-cell="importance" className="col-[1] row-[1] flex items-center gap-2.5">
                  <span className="sr-only">{t("Importance :", "Importance:")}</span>
                  <PriorityMeter value={a.priority} band={a.band} />
                  <BandBadge band={a.band} />
                </div>

                <div data-cell="when" className="col-[2] row-[1] text-right text-[12.5px] text-neutral-500 @min-[860px]:col-[3] @min-[860px]:text-left @min-[860px]:text-neutral-600">
                  <span className="@min-[860px]:sr-only">{when} </span>
                  <When iso={view === "waiting" ? (a.verifiedAt ?? a.createdAt) : (a.decidedAt ?? a.createdAt)} />
                </div>

                <div data-cell="who" className="col-[1/-1] row-[2] min-w-0 @min-[860px]:col-[2] @min-[860px]:row-[1]">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {/* The name is the way in for a keyboard; its hit area covers the whole row for a pointer. */}
                    <button type="button" data-open onClick={() => onOpen(a.id)} className="min-w-0 max-w-full truncate text-left text-[14px] font-medium text-ink before:absolute before:inset-0 before:content-['']">
                      {a.name}
                    </button>
                    <Badge tone={applicationTone(a.status)}>{APPLICATION_STATUS[a.status]}</Badge>
                    {hasAnswered(a) && <Badge>{t("A répondu à votre question", "Answered your question")}</Badge>}
                    <Flags flags={a.flags} />
                  </div>
                  {(category || role) && (
                    <p className="mt-0.5 text-[12.5px] leading-[18px] text-neutral-500">
                      {category && <span className="font-medium text-neutral-700">{category}</span>}
                      {category && role && " · "}
                      {role}
                    </p>
                  )}
                  <Reasons application={a} settings={settings} />
                </div>

                {waiting ? (
                  <div data-cell="actions" className="relative z-[1] col-[1/-1] row-[3] flex gap-2 @min-[860px]:col-[4] @min-[860px]:row-[1] @min-[860px]:justify-end">
                    <Button size="sm" variant="ghost" className="@max-[859px]:h-9 @max-[859px]:flex-1 @max-[859px]:border @max-[859px]:border-line" aria-label={t(`Refuser la demande de ${a.name}`, `Decline ${a.name}’s request`)} onClick={() => onDecline(a.id)} data-decline>
                      {t("Refuser", "Decline")}
                    </Button>
                    <Button size="sm" className="@max-[859px]:h-9 @max-[859px]:flex-1" aria-label={t(`Approuver la demande de ${a.name}`, `Approve ${a.name}’s request`)} onClick={() => onApprove(a.id)} data-approve>
                      {t("Approuver", "Approve")}
                    </Button>
                  </div>
                ) : a.status === "approved" && a.licenseId ? (
                  <div data-cell="actions" className="relative z-[1] col-[1/-1] row-[3] flex gap-2 @min-[860px]:col-[4] @min-[860px]:row-[1] @min-[860px]:justify-end">
                    <Button size="sm" className="@max-[859px]:h-9" aria-label={t(`Ouvrir la licence de ${a.name}`, `Open ${a.name}’s license`)} onClick={() => go("licenses", a.licenseId ?? undefined)} data-license>
                      {t("Ouvrir la licence", "Open the license")}
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
