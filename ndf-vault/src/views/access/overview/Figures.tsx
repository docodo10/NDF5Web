"use client";

/** The room in eight figures. Each one leads to the tab where it can be acted on. */
import type { Overview } from "@/access/contract";
import { Stat } from "@/components/access/kit";
import { t } from "@/lib/i18n";
import type { TabProps } from "../AccessView";

export function Figures({ counts, go }: { counts: Overview["counts"]; go: TabProps["go"] }) {
  const waitingHint = [
    counts.highPending > 0 && t(`${counts.highPending} prioritaire${counts.highPending > 1 ? "s" : ""}`, `${counts.highPending} high priority`),
    // A request with a question out is waiting on its sender, not on the owner: it is counted apart.
    counts.infoRequested > 0 && t(`${counts.infoRequested} de plus avec une question posée`, `${counts.infoRequested} more with a question asked`),
  ].filter(Boolean);
  const week = t("Ces 7 derniers jours", "In the last 7 days");
  // Each tile stretches to the height of its row, and keeps its figure at the top when a neighbor's hint runs to a second line.
  const cell = "grid [&>button]:flex [&>button]:flex-col [&>button]:justify-start";
  return (
    <div className="@container">
      <div data-figures className="grid grid-cols-2 gap-3 @min-[760px]:grid-cols-4">
        <div data-figure="pending" className={cell}>
          <Stat label={t("Demandes en attente", "Requests waiting")} value={counts.pending} hint={waitingHint.join(" · ") || (counts.pending === 0 ? t("La file est vide", "The queue is empty") : t("À décider", "To decide"))} onClick={() => go("requests")} />
        </div>
        <div data-figure="activeLicenses" className={cell}>
          <Stat
            label={t("Licences actives", "Active licenses")}
            value={counts.activeLicenses}
            hint={counts.issuedLicenses > 0 ? t(`${counts.issuedLicenses} émise${counts.issuedLicenses > 1 ? "s" : ""}, pas encore utilisée${counts.issuedLicenses > 1 ? "s" : ""}`, `${counts.issuedLicenses} issued, not used yet`) : t("Leurs titulaires peuvent entrer", "Their holders can come in")}
            onClick={() => go("licenses")}
          />
        </div>
        <div data-figure="expiringSoon" className={cell}>
          <Stat label={t("Fin d’ici 7 jours", "Ending within 7 days")} value={counts.expiringSoon} hint={t("Licences actives", "Active licenses")} tone={counts.expiringSoon > 0 ? "attention" : "plain"} onClick={() => go("licenses")} />
        </div>
        <div data-figure="openQuestions" className={cell}>
          <Stat label={t("Questions sans réponse", "Questions without an answer")} value={counts.openQuestions} hint={t("Posées par vos invités", "Asked by your guests")} onClick={() => go("questions")} />
        </div>
        <div data-figure="people" className={cell}>
          <Stat label={t("Personnes", "People")} value={counts.people} hint={t("Demandeurs et invités", "Applicants and guests")} onClick={() => go("people")} />
        </div>
        <div data-figure="documents" className={cell}>
          <Stat label={t("Documents dans la salle", "Documents in the room")} value={counts.documents} hint={t("Publiés pour vos invités", "Published for your guests")} onClick={() => go("documents")} />
        </div>
        <div data-figure="opens7d" className={cell}>
          <Stat label={t("Documents ouverts", "Documents opened")} value={counts.opens7d} hint={week} onClick={() => go("log")} />
        </div>
        <div data-figure="alerts7d" className={cell}>
          <Stat label={t("Alertes de sécurité", "Security alerts")} value={counts.alerts7d} hint={week} tone={counts.alerts7d > 0 ? "urgent" : "plain"} onClick={() => go("log")} />
        </div>
      </div>
    </div>
  );
}
