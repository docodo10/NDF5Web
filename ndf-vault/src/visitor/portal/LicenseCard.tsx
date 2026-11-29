"use client";

/**
 * The license, as the first thing a guest reads: what it is, and until when.
 */
import clsx from "clsx";
import { useState } from "react";
import type { LicenseView, RoomQuestion } from "@/access/contract";
import { Badge, licenseTone } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { formatDay, formatInstant, fromNow, levelLabel, LICENSE_STATUS, LICENSE_STATUS_HINT, say } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { LINK } from "../frame";
import { usePortal } from "./context";
import { MoreTimeDialog } from "./MoreTime";
import { endingSoon, shareUsed, timeLeft, type TimeLeft } from "./room";

/** How much time a license has left, in words. */
export function leftText(left: TimeLeft): string {
  switch (left.kind) {
    case "open-ended":
      return t("Sans date de fin", "No end date");
    case "over":
      return t("Arrivée à son terme", "Reached its end");
    case "hours":
      if (left.hours < 1) return t("Il reste moins d’une heure", "Less than an hour left");
      return t(`Il reste environ ${left.hours} heure${left.hours > 1 ? "s" : ""}`, `About ${left.hours} hour${left.hours === 1 ? "" : "s"} left`);
    case "days":
      return t(`Il reste ${left.days} jour${left.days > 1 ? "s" : ""}`, `${left.days} day${left.days === 1 ? "" : "s"} left`);
  }
}

export const licenseName = (license: LicenseView): string => say(license.typeName) || t("Licence", "License");

/** A request for more time the owner has not dealt with yet, if there is one. */
export const pendingExtension = (questions: RoomQuestion[]): RoomQuestion | undefined => questions.find((q) => q.kind === "extension" && q.status === "open");

/** The thin line that fills as the license's time goes by. Nothing when the license has no end. */
export function TimeLine({ license }: { license: LicenseView }) {
  const used = shareUsed(license.activatedAt, license.expiresAt);
  if (used === null) return null;
  const soon = endingSoon(timeLeft(license.expiresAt));
  return (
    <div
      data-license-progress
      role="progressbar"
      aria-label={t("Part écoulée de la durée de la licence", "Share of the license’s time that has passed")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(used * 100)}
      className="h-1 overflow-hidden rounded-full bg-neutral-200"
    >
      <div className={clsx("h-full rounded-full", soon ? "bg-amber-500" : "bg-ink")} style={{ width: `${Math.max(used * 100, 1.5)}%` }} />
    </div>
  );
}

/** "Ask for more time", or what became of the request already made. Nothing for a license without an end. */
export function MoreTime() {
  const { room, go } = usePortal();
  const [asking, setAsking] = useState(false);
  if (!room.license.expiresAt) return null;
  const waiting = pendingExtension(room.questions);
  if (waiting) {
    return (
      <p data-more-time-waiting className="text-[12.5px] leading-[18px] text-neutral-600">
        {t(`Vous avez demandé plus de temps ${fromNow(waiting.createdAt)}. La réponse est attendue.`, `You asked for more time ${fromNow(waiting.createdAt)}. Waiting for an answer.`)}{" "}
        <button type="button" onClick={() => go({ view: "portal", section: "questions" })} className={LINK}>
          {t("Voir la demande", "See the request")}
        </button>
      </p>
    );
  }
  return (
    <>
      <Button data-more-time onClick={() => setAsking(true)}>
        {t("Demander plus de temps", "Ask for more time")}
      </Button>
      {asking && <MoreTimeDialog onClose={() => setAsking(false)} />}
    </>
  );
}

export function LicenseCard() {
  const { room, go } = usePortal();
  const license = room.license;
  const left = timeLeft(license.expiresAt);
  return (
    <section data-license-card aria-labelledby="license-card-title" className="rounded-xl border border-line bg-white shadow-xs">
      <div className="grid gap-x-10 gap-y-4 p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:items-center">
        <div className="min-w-0">
          <h2 id="license-card-title" className="text-[12px] font-medium text-neutral-500">
            {t("Votre licence", "Your license")}
          </h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span data-license-type className="min-w-0 break-words text-[17px] font-semibold leading-6 tracking-[-0.01em] text-ink">
              {licenseName(license)}
            </span>
            <Badge tone={licenseTone(license.status)} title={LICENSE_STATUS_HINT[license.status]}>
              {LICENSE_STATUS[license.status]}
            </Badge>
          </p>
          <p className="mt-0.5 text-[12.5px] text-neutral-500">{levelLabel(license.level)}</p>
        </div>
        <div>
          {license.expiresAt ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[13px]">
                <p className="text-neutral-600" title={formatInstant(license.expiresAt)}>
                  {t(
                    <>
                      Valide jusqu’au <span className="font-semibold text-ink">{formatDay(license.expiresAt)}</span>
                    </>,
                    <>
                      Valid until <span className="font-semibold text-ink">{formatDay(license.expiresAt)}</span>
                    </>,
                  )}
                </p>
                <p data-days-left className={clsx("font-medium tabular-nums", endingSoon(left) ? "text-amber-700" : "text-ink")}>
                  {leftText(left)}
                </p>
              </div>
              <div className="mt-2.5">
                <TimeLine license={license} />
              </div>
            </>
          ) : (
            <p data-days-left className="text-[13px] font-medium text-ink">
              {leftText(left)}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hair px-4 py-3 sm:px-5">
        <MoreTime />
        <button type="button" data-license-details onClick={() => go({ view: "portal", section: "license" })} className={clsx(LINK, "ml-auto flex min-h-9 items-center text-[13px]")}>
          {t("Détails de la licence", "License details")}
        </button>
      </div>
    </section>
  );
}
