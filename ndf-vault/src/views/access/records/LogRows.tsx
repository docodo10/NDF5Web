"use client";

/**
 * The log, as it is read: entries grouped by day, each one a sentence, with
 * a mark for how much it matters. Alerts stand out from the rest.
 */
import clsx from "clsx";
import { BadgeCheck, Circle, FileText, Inbox, KeyRound, ListChecks, MessageCircleQuestion, ShieldAlert, Signature, SlidersHorizontal, UserRound } from "lucide-react";
import { useMemo, type ComponentType } from "react";
import type { LogEntry, Severity } from "@/access/contract";
import { Badge } from "@/components/access/kit";
import { Chip } from "@/components/ui";
import { formatDay, formatInstant } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { countryName, deviceName, knownDevice, sayEntry, SEVERITY } from "./log-words";
import { Facts, FOCUS_RING } from "./parts";

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;

/** One sign per kind of thing an entry is about, so that a column of entries can be scanned. */
const FAMILY: Record<string, IconType> = {
  application: Inbox,
  license: BadgeCheck,
  license_type: BadgeCheck,
  auth: KeyRound,
  agreement: Signature,
  document: FileText,
  question: MessageCircleQuestion,
  settings: SlidersHorizontal,
  person: UserRound,
  log: ListChecks,
  alert: ShieldAlert,
};

const MARK: Record<Severity, string> = {
  info: "bg-fill text-neutral-500",
  notice: "bg-white text-ink ring-1 ring-inset ring-neutral-300",
  warning: "bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-300",
  alert: "bg-red-600 text-white",
};

const two = (n: number) => String(n).padStart(2, "0");

/** The day an instant falls on, on this device: "2026-11-28". */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The time of day of an instant, on this device: "10:04 AM". */
export const localTime = (iso: string): string => formatInstant(iso).split(", ").pop() ?? "";

/** An instant to the second, for whoever needs to quote it: "Nov 28, 2026, 10:04 AM and 05 s". */
export function exactInstant(iso: string): string {
  const seconds = two(new Date(iso).getSeconds());
  return t(`${formatInstant(iso)} et ${seconds} s`, `${formatInstant(iso)} and ${seconds} s`);
}

export function EntryRow({ entry }: { entry: LogEntry }) {
  const said = sayEntry(entry);
  const Icon = FAMILY[entry.action.split(".")[0]] ?? Circle;
  const alert = entry.severity === "alert";
  return (
    <li
      data-log-entry={entry.seq}
      data-action={entry.action}
      data-severity={entry.severity}
      data-focus-id={`log-${entry.seq}`}
      className={clsx("flex items-start gap-3 border-t border-hair px-4 py-3 first:border-t-0", alert && "bg-red-50/70 shadow-[inset_3px_0_0_rgb(220_38_38)]", FOCUS_RING)}
    >
      <span title={SEVERITY[entry.severity]} className={clsx("mt-px flex size-[30px] shrink-0 items-center justify-center rounded-full", MARK[entry.severity])}>
        <Icon className="size-4" strokeWidth={1.75} />
        <span className="sr-only">{SEVERITY[entry.severity]}</span>
      </span>
      <div className="min-w-0 flex-1">
        <p data-log-sentence className={clsx("text-[13px] leading-[19px]", alert ? "font-medium text-red-900" : "text-neutral-600")}>
          {said.who && <span className="font-medium text-ink">{said.who} </span>}
          {said.unknown ? <code className="rounded bg-fill px-1 py-px font-mono text-[12px] text-neutral-700">{said.what}</code> : said.what}
          {said.target && <span className={clsx("break-words font-medium", alert ? "text-red-900" : "text-ink")}> {said.target}</span>}
        </p>
        <Facts
          className="mt-1"
          items={[
            said.by && t(`Par ${said.by}`, `By ${said.by}`),
            said.email,
            said.code && (
              <span data-code title={t("Code de consultation, imprimé dans le filigrane de cette ouverture", "Viewing code, printed in the watermark of this opening")} className="inline-flex">
                <Chip className="font-mono tracking-wide">{said.code}</Chip>
              </span>
            ),
            ...said.facts,
            entry.country && countryName(entry.country),
            // An entry the server wrote on its own has no device behind it, and a device nobody could name says nothing.
            entry.actorType !== "system" && knownDevice(entry.device) && deviceName(entry.device),
            <span key="seq" className="tabular-nums text-neutral-400">
              {t(`nº ${entry.seq}`, `no. ${entry.seq}`)}
            </span>,
          ]}
        />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <time dateTime={entry.at} title={exactInstant(entry.at)} className="whitespace-nowrap text-[12.5px] tabular-nums text-neutral-400">
          {localTime(entry.at)}
        </time>
        {entry.severity === "alert" && <Badge tone="red">{SEVERITY.alert}</Badge>}
        {entry.severity === "warning" && <Badge tone="amber">{SEVERITY.warning}</Badge>}
      </div>
    </li>
  );
}

/** Entries grouped by the day they happened on, newest first, as the server gives them. */
export function EntryList({ entries }: { entries: LogEntry[] }) {
  const days = useMemo(() => {
    const out: { day: string; entries: LogEntry[] }[] = [];
    for (const entry of entries) {
      const day = localDay(entry.at);
      const last = out[out.length - 1];
      if (last && last.day === day) last.entries.push(entry);
      else out.push({ day, entries: [entry] });
    }
    return out;
  }, [entries]);
  const now = new Date();
  const today = localDay(now.toISOString());
  // By the calendar, not by 24 hours: a day is not always that long.
  const before = new Date(now);
  before.setDate(before.getDate() - 1);
  const yesterday = localDay(before.toISOString());
  return (
    <div className="space-y-6" data-log-list>
      {days.map(({ day, entries: dayEntries }) => (
        <section key={day} data-log-day={day}>
          <h3 className="mb-2 flex items-baseline gap-2 text-[12.5px] font-medium text-neutral-500">
            {day === today ? t("Aujourd’hui", "Today") : day === yesterday ? t("Hier", "Yesterday") : formatDay(dayEntries[0].at)}
            {(day === today || day === yesterday) && <span className="font-normal text-neutral-400">{formatDay(dayEntries[0].at)}</span>}
          </h3>
          <ul className="overflow-hidden rounded-xl border border-line bg-white shadow-xs">
            {dayEntries.map((entry) => (
              <EntryRow key={entry.seq} entry={entry} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
