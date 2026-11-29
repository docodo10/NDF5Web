"use client";

/**
 * How the room was used, day by day: documents opened and guests' sign-ins,
 * each as a small column chart on its own scale, one above the other on the
 * same days. The two are different measures, so they never share an axis;
 * each scale starts at zero and names its top. Every figure can be read
 * without the picture: by pointing at a day, with the arrow keys, or as a
 * table.
 */
import clsx from "clsx";
import { Table2 } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import type { Overview } from "@/access/contract";
import { Card } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { count, formatDate } from "@/lib/format";
import { getLang, t } from "@/lib/i18n";

type Day = Overview["activity"][number];

const number = (n: number) => n.toLocaleString(getLang() === "fr" ? "fr-CA" : "en-US");

/** A day of the server's calendar, without its year: "Nov 28". The days are the server's own (universal time), so nothing is converted. */
const shortDay = (day: string) => formatDate(day).replace(/,? \d{4}$/, "");

/** The top of a scale: a round number at or above the highest day, and never under 4, so that one opening does not fill the chart. */
function ceiling(peak: number): number {
  if (peak <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(peak));
  for (const step of [1, 2, 2.5, 5, 10]) if (peak <= step * magnitude) return step * magnitude;
  return 10 * magnitude;
}

const opened = (n: number) => t(count(n, "document ouvert", "documents ouverts"), count(n, "document opened", "documents opened"));
const signedIn = (n: number) => t(count(n, "connexion d’invité", "connexions d’invités"), count(n, "guest sign-in"));

/** One measure over the days: its total, then a column per day. */
function Plot({ days, value, total, caption, active, onActive, name }: { days: Day[]; value: (day: Day) => number; total: number; caption: string; active: number | null; onActive: (index: number) => void; name: string }) {
  const top = ceiling(Math.max(...days.map(value)));
  return (
    <div data-plot={name}>
      <p className="flex items-baseline gap-1.5">
        <span className="text-[18px] font-semibold leading-6 tracking-[-0.01em] text-ink">{number(total)}</span>
        <span className="text-[12.5px] text-neutral-500">{caption}</span>
      </p>
      <div className="mt-2 flex h-16 items-stretch">
        {/* The scale: zero at the baseline, and the figure the top line stands for. */}
        <div aria-hidden className="relative w-7 shrink-0 text-[10.5px] tabular-nums leading-none text-neutral-400">
          <span className="absolute right-1.5 top-0 -translate-y-1/2">{number(top)}</span>
          <span className="absolute bottom-0 right-1.5 translate-y-1/2">0</span>
        </div>
        <div className="relative min-w-0 flex-1 border-b border-t border-b-neutral-300 border-t-hair">
          <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
            {days.map((day, i) => {
              const v = value(day);
              return (
                <div key={day.day} data-day={day.day} data-value={v} onPointerEnter={() => onActive(i)} className={clsx("flex items-end justify-center transition-colors duration-100", active === i && "bg-fill")}>
                  {/* A thin column, round at the end that carries the figure, square on the baseline. A day with nothing draws nothing. */}
                  {v > 0 && <span className="w-[46%] max-w-4 rounded-t-[4px] bg-ink" style={{ height: `max(2px, ${(v / top) * 100}%)` }} />}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ActivityChart({ activity }: { activity: Overview["activity"] }) {
  const [active, setActive] = useState<number | null>(null);
  const [figures, setFigures] = useState(false);
  const days = activity;
  const n = days.length;
  const opens = days.reduce((sum, d) => sum + d.opens, 0);
  const signins = days.reduce((sum, d) => sum + d.signins, 0);
  const title = t(`Activité sur ${n} jours`, `Activity, last ${n} days`);

  if (n === 0 || opens + signins === 0) {
    return (
      <Card title={title}>
        <p data-activity="quiet" className="text-[13px] leading-[19px] text-neutral-500">
          {t(
            "Aucun document ouvert et aucune connexion d’invité pendant cette période. Dès qu’un invité entrera et lira, l’activité de chaque jour s’affichera ici.",
            "No document opened and no guest sign-in over this period. As soon as a guest comes in and reads, each day’s activity will show here.",
          )}
        </p>
      </Card>
    );
  }

  const busiest = days.reduce((best, d) => (d.opens > best.opens ? d : best), days[0]);
  const summary =
    t(`Du ${shortDay(days[0].day)} au ${shortDay(days[n - 1].day)} : ${opened(opens)}, ${signedIn(signins)}.`, `From ${shortDay(days[0].day)} to ${shortDay(days[n - 1].day)}: ${opened(opens)}, ${signedIn(signins)}.`) +
    (busiest.opens > 0 ? t(` Jour le plus actif : le ${shortDay(busiest.day)}, ${opened(busiest.opens)}.`, ` Busiest day: ${shortDay(busiest.day)}, ${opened(busiest.opens)}.`) : "");
  const current = active === null ? null : days[active];
  // The axis names the first day, the middle one and the last; the others are read by pointing.
  const ticks = new Set([0, Math.floor(n / 2), n - 1]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") return setActive(null);
    const at = active ?? n - 1;
    const to = e.key === "ArrowLeft" ? Math.max(0, at - 1) : e.key === "ArrowRight" ? Math.min(n - 1, at + 1) : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (to === null) return;
    e.preventDefault();
    setActive(to);
  };

  return (
    <Card
      title={title}
      aside={
        <Button size="sm" variant="ghost" icon={Table2} aria-expanded={figures} aria-controls="activity-figures" onClick={() => setFigures((shown) => !shown)} data-activity-figures>
          {figures ? t("Masquer les chiffres", "Hide the figures") : t("Voir les chiffres", "Show the figures")}
        </Button>
      }
    >
      <figure data-activity="chart" className="m-0">
        <div
          role="group"
          tabIndex={0}
          aria-label={`${summary} ${t("Les flèches gauche et droite lisent chaque jour.", "The left and right arrow keys read each day.")}`}
          onKeyDown={onKey}
          onFocus={() => setActive((at) => at ?? n - 1)}
          onBlur={() => setActive(null)}
          // A finger leaves the moment it lifts: the day it touched stays read until another is touched.
          onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
          className="relative rounded-lg outline-offset-4"
        >
          <div className="space-y-5">
            <Plot name="opens" days={days} value={(d) => d.opens} total={opens} caption={opens === 1 ? t("document ouvert", "document opened") : t("documents ouverts", "documents opened")} active={active} onActive={setActive} />
            <Plot name="signins" days={days} value={(d) => d.signins} total={signins} caption={signins === 1 ? t("connexion d’invité", "guest sign-in") : t("connexions d’invités", "guest sign-ins")} active={active} onActive={setActive} />
          </div>

          <div aria-hidden className="ml-7 mt-1.5 grid text-[11px] leading-4 text-neutral-500" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {days.map((day, i) => (
              <span key={day.day} className={clsx("flex justify-center whitespace-nowrap", active === i && "font-medium text-ink")}>
                {/* The day being read is always named; a neighbor's name steps aside for it. */}
                {(active === i || (ticks.has(i) && (active === null || Math.abs(active - i) > 1))) && shortDay(day.day)}
              </span>
            ))}
          </div>

          {current && active !== null && (
            <div
              data-activity-tip={current.day}
              // Under the axis, where it hides no column. Kept inside the card: against the left edge for the first days, the right edge for the last, centered on its day otherwise.
              className={clsx("pointer-events-none absolute top-full z-10 mt-1.5 w-max max-w-[220px] rounded-[10px] border border-line bg-white px-3 py-2 text-[12.5px] leading-[18px] shadow-menu", active < n / 4 ? "left-7" : active >= (3 * n) / 4 ? "right-0" : "-translate-x-1/2")}
              style={active < n / 4 || active >= (3 * n) / 4 ? undefined : { left: `calc(28px + (100% - 28px) * ${(active + 0.5) / n})` }}
            >
              <p className="font-medium text-neutral-500">{shortDay(current.day)}</p>
              <p className="mt-0.5 text-neutral-600">
                <span className="font-semibold tabular-nums text-ink">{number(current.opens)}</span> {current.opens === 1 ? t("document ouvert", "document opened") : t("documents ouverts", "documents opened")}
              </p>
              <p className="text-neutral-600">
                <span className="font-semibold tabular-nums text-ink">{number(current.signins)}</span> {current.signins === 1 ? t("connexion d’invité", "guest sign-in") : t("connexions d’invités", "guest sign-ins")}
              </p>
            </div>
          )}
          <p aria-live="polite" className="sr-only">
            {current ? t(`${shortDay(current.day)} : ${opened(current.opens)}, ${signedIn(current.signins)}`, `${shortDay(current.day)}: ${opened(current.opens)}, ${signedIn(current.signins)}`) : ""}
          </p>
        </div>

        <figcaption className="mt-3 text-[12px] leading-[17px] text-neutral-500">
          {t("Chaque colonne est un jour, compté en temps universel (UTC). Les deux échelles partent de zéro et sont indépendantes.", "Each column is one day, counted in universal time (UTC). The two scales start at zero and are independent.")}
        </figcaption>

        {figures && (
          <div id="activity-figures" className="mt-3 overflow-hidden rounded-lg border border-line">
            <table className="w-full border-collapse text-[12.5px]">
              <caption className="sr-only">{title}</caption>
              <thead>
                <tr className="bg-subtle text-left text-neutral-500">
                  <th scope="col" className="h-9 px-3 font-medium">
                    {t("Jour", "Day")}
                  </th>
                  <th scope="col" className="h-9 px-3 text-right font-medium">
                    {t("Documents ouverts", "Documents opened")}
                  </th>
                  <th scope="col" className="h-9 px-3 text-right font-medium">
                    {t("Connexions d’invités", "Guest sign-ins")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {days.map((day) => (
                  <tr key={day.day} className="border-t border-hair">
                    <th scope="row" className="h-8 px-3 text-left font-normal text-neutral-700">
                      {formatDate(day.day)}
                    </th>
                    <td className="h-8 px-3 text-right tabular-nums text-ink">{number(day.opens)}</td>
                    <td className="h-8 px-3 text-right tabular-nums text-ink">{number(day.signins)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line">
                  <th scope="row" className="h-9 px-3 text-left font-semibold text-ink">
                    {t("Total", "Total")}
                  </th>
                  <td className="h-9 px-3 text-right font-semibold tabular-nums text-ink">{number(opens)}</td>
                  <td className="h-9 px-3 text-right font-semibold tabular-nums text-ink">{number(signins)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </figure>
    </Card>
  );
}
