"use client";

/**
 * Why a request scored what it did: every part of its score with its points,
 * adding up to the importance shown everywhere else. Nothing about the
 * figure is left for the owner to guess.
 */
import type { AccessSettings, Application, ScorePart } from "@/access/contract";
import { t } from "@/lib/i18n";
import { AdviceBadge } from "./parts";
import { ruleLabel, ruleNote, scoreSum, signed } from "./words";

/** One more line of plain words under the rules that need it. */
function hint(part: ScorePart): string {
  switch (part.rule) {
    case "base":
      return t("D’où part chaque demande.", "Where every request starts.");
    case "complete":
      return t("Entreprise, fonction et un vrai message.", "Company, title and a real message.");
    case "waiting":
      return t("Un peu chaque jour, pour qu’aucune demande ne soit oubliée.", "A little each day, so that no request is forgotten.");
    case "ai":
      return t("Dans la mesure que vos réglages permettent.", "As far as your settings allow.");
    case "owner":
      return t("L’écart entre votre chiffre et celui des règles.", "The gap between your figure and the rules’.");
    case "blockedDomain":
      return t("Un domaine exclu reste à zéro.", "A shut-out domain stays at zero.");
    default:
      return "";
  }
}

export function ScoreBreakdown({ application, settings }: { application: Application; settings: AccessSettings | undefined }) {
  const { kept } = scoreSum(application);
  const row = "border-t border-hair first:border-t-0";
  const label = "py-2 pr-3 text-left align-top font-normal text-neutral-700";
  const points = "w-14 py-2 text-right align-top font-medium tabular-nums text-ink";
  return (
    <table data-score className="w-full border-collapse text-[13px] leading-[19px]">
      <caption className="sr-only">{t("D’où vient l’importance de cette demande", "Where this request’s importance comes from")}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">{t("Règle", "Rule")}</th>
          <th scope="col">{t("Points", "Points")}</th>
        </tr>
      </thead>
      <tbody>
        {application.score.map((part, i) => {
          const note = ruleNote(part, settings);
          const more = hint(part);
          return (
            <tr key={`${part.rule}-${i}`} data-part={part.rule} data-points={part.points} className={row}>
              <th scope="row" className={label}>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    {ruleLabel(part)}
                    {note && <span className="text-neutral-500"> · {note}</span>}
                  </span>
                  {part.rule === "ai" && <AdviceBadge />}
                </span>
                {more && <span className="block text-[12px] leading-[17px] text-neutral-500">{more}</span>}
              </th>
              <td className={points}>{part.rule === "base" ? part.points : signed(part.points)}</td>
            </tr>
          );
        })}
        {kept !== 0 && (
          <tr data-part="kept" data-points={kept} className={row}>
            <th scope="row" className={label}>
              {t("Ramené entre 0 et 100", "Kept between 0 and 100")}
              <span className="block text-[12px] leading-[17px] text-neutral-500">{t("Une importance ne sort jamais de cette échelle.", "An importance never leaves this scale.")}</span>
            </th>
            <td className={points}>{signed(kept)}</td>
          </tr>
        )}
      </tbody>
      <tfoot>
        <tr data-total={application.priority} className="border-t border-line">
          <th scope="row" className="pt-2.5 text-left text-[13px] font-semibold text-ink">
            {t("Importance", "Importance")}
          </th>
          <td className="pt-2.5 text-right text-[15px] font-semibold tabular-nums text-ink">{application.priority}</td>
        </tr>
      </tfoot>
    </table>
  );
}
