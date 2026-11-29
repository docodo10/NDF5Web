"use client";

/**
 * What deserves the owner's attention, most pressing first, as the server
 * found it by looking at the whole room. Each line leads to where it can be
 * dealt with.
 */
import { ChevronRight, CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { AccessTab, Insight } from "@/access/contract";
import { Card } from "@/components/access/kit";
import { say } from "@/lib/access/texts";
import { localized, t } from "@/lib/i18n";
import type { TabProps } from "../AccessView";

/** The tabs of the console, named as the console names them. */
export const TAB_LABEL: Record<AccessTab, string> = localized({
  overview: ["Vue d’ensemble", "Overview"],
  requests: ["Demandes", "Requests"],
  licenses: ["Licences", "Licenses"],
  people: ["Personnes", "People"],
  documents: ["Documents", "Documents"],
  questions: ["Questions", "Questions"],
  log: ["Journal", "Log"],
  mail: ["Courriels", "Mail"],
  settings: ["Réglages", "Settings"],
});

const SEVERITY: Record<Insight["severity"], string> = localized({ urgent: ["Urgent", "Urgent"], attention: ["À surveiller", "To watch"], info: ["Pour information", "For information"] });

function Mark({ severity }: { severity: Insight["severity"] }) {
  const Icon = severity === "urgent" ? CircleAlert : severity === "attention" ? TriangleAlert : Info;
  const color = severity === "urgent" ? "text-red-600" : severity === "attention" ? "text-amber-500" : "text-neutral-400";
  return (
    <span className="mt-0.5 shrink-0">
      <Icon aria-hidden className={`size-[18px] ${color}`} strokeWidth={1.75} />
      <span className="sr-only">{t(`${SEVERITY[severity]} : `, `${SEVERITY[severity]}: `)}</span>
    </span>
  );
}

export function Attention({ insights, go }: { insights: Insight[]; go: TabProps["go"] }) {
  return (
    <Card title={t("À voir", "Needs your attention")} flush>
      {insights.length === 0 ? (
        <p data-attention="none" className="flex items-center gap-2.5 px-4 py-4 text-[13px] text-neutral-600">
          <CircleCheck aria-hidden className="size-[18px] shrink-0 text-emerald-600" strokeWidth={1.75} />
          {t("Rien ne demande votre attention pour le moment.", "Nothing needs your attention right now.")}
        </p>
      ) : (
        <ul data-attention={insights.length}>
          {insights.map((insight) => (
            <li key={insight.id} data-insight={insight.kind} data-severity={insight.severity} className="border-t border-hair first:border-t-0 last:[&>button]:rounded-b-[11px]">
              <button type="button" onClick={() => go(insight.tab, insight.refId || undefined)} className="group flex w-full items-start gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-subtle">
                <Mark severity={insight.severity} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium leading-5 text-ink">{say(insight.title)}</span>
                  <span className="block text-[12.5px] leading-[18px] text-neutral-500">{say(insight.detail)}</span>
                </span>
                <span className="mt-0.5 flex shrink-0 items-center gap-1 text-[12.5px] text-neutral-500 transition-colors duration-150 group-hover:text-ink">
                  {TAB_LABEL[insight.tab]}
                  <ChevronRight aria-hidden className="size-4" strokeWidth={1.75} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
