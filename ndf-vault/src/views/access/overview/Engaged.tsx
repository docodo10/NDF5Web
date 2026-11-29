"use client";

/**
 * Who read the most: a sign of interest the owner can act on. Ranked by how
 * many different documents each person opened, as the server ranks them.
 */
import { ChevronRight } from "lucide-react";
import type { Overview } from "@/access/contract";
import { Card, When } from "@/components/access/kit";
import { count } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { TabProps } from "../AccessView";

export function Engaged({ engagement, go }: { engagement: Overview["engagement"]; go: TabProps["go"] }) {
  const most = Math.max(1, ...engagement.map((e) => e.documents));
  return (
    <Card title={t("Les plus engagés", "Most engaged")} flush>
      {engagement.length === 0 ? (
        <p data-engaged="none" className="px-4 py-4 text-[13px] leading-[19px] text-neutral-500">
          {t("Personne n’a encore ouvert de document. Quand vos invités liront, ceux qui lisent le plus apparaîtront ici.", "Nobody has opened a document yet. Once your guests read, those who read the most will appear here.")}
        </p>
      ) : (
        <>
          <p className="px-4 pt-3 text-[12.5px] leading-[18px] text-neutral-500">{t("Qui a ouvert le plus de documents différents ces 30 derniers jours : un signe d’intérêt.", "Who opened the most different documents in the last 30 days: a sign of interest.")}</p>
          {/* The rows follow the width this card really has. */}
          <ol data-engaged={engagement.length} className="@container mt-2">
            {engagement.map((e) => (
              <li key={e.personId} data-person={e.personId} className="border-t border-hair last:[&>button]:rounded-b-[11px]">
                <button type="button" onClick={() => go("people", e.personId)} className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-2.5 text-left transition-colors duration-150 hover:bg-subtle @min-[560px]:grid-cols-[minmax(0,1fr)_minmax(0,220px)_auto]">
                  <span className="col-[1] row-[1] min-w-0">
                    <span className="block truncate text-[13.5px] font-medium text-ink">{e.name}</span>
                    {(e.company || e.lastSeenAt) && (
                      <span className="block truncate text-[12.5px] text-neutral-500">
                        {e.company}
                        {e.company && e.lastSeenAt && " · "}
                        {e.lastSeenAt && (
                          <>
                            {t("vu ", "seen ")}
                            <When iso={e.lastSeenAt} />
                          </>
                        )}
                      </span>
                    )}
                  </span>
                  <span className="col-[1/-1] row-[2] flex items-center gap-2.5 @min-[560px]:col-[2] @min-[560px]:row-[1]">
                    {/* Its length is this person's share of what the keenest reader opened. */}
                    <span aria-hidden className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-neutral-200">
                      <span className="block h-full rounded-full bg-ink" style={{ width: `${(e.documents / most) * 100}%` }} />
                    </span>
                    <span className="text-[12.5px] tabular-nums text-neutral-600">
                      <span className="font-medium text-ink">{t(count(e.documents, "document"), count(e.documents, "document"))}</span>
                      {" · "}
                      {t(count(e.opens, "ouverture"), count(e.opens, "opening"))}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="col-[2] row-[1] size-4 text-neutral-400 transition-colors duration-150 group-hover:text-ink @min-[560px]:col-[3]" strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
    </Card>
  );
}
