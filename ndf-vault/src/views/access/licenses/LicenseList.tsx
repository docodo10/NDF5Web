"use client";

/**
 * Every license, with who holds it, what it is, where it stands and when
 * it ends. A table where there is room, a list of cards where there is not.
 */
import clsx from "clsx";
import { ChevronRight, IdCard, KeyRound, Search, SearchX, UserRound, UserRoundX } from "lucide-react";
import { useState, type ComponentType } from "react";
import type { License, LicenseStatus } from "@/access/contract";
import { Badge, licenseTone, When } from "@/components/access/kit";
import { INPUT } from "@/components/dialog-kit";
import { Button, EmptyState } from "@/components/ui";
import { LICENSE_STATUS, LICENSE_STATUS_HINT, levelLabel, say } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { useNarrow } from "./parts";
import { endsCell, fold, holderDetail, holderKind, holderName, searchText, type EndsCell, type HolderKind } from "./words";

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;
type Filter = "all" | LicenseStatus;

/** In force first, then what could come in, then what cannot. */
const STATUSES: LicenseStatus[] = ["active", "issued", "suspended", "expired", "revoked"];
const HOLDER_ICON: Record<HolderKind, IconType> = { person: UserRound, key: KeyRound, erased: UserRoundX };
const ENDS_TONE: Record<EndsCell["tone"], string> = { plain: "text-ink", soon: "font-medium text-amber-700", over: "text-neutral-500", quiet: "text-neutral-700" };

function HolderTile({ license }: { license: License }) {
  const Icon = HOLDER_ICON[holderKind(license)];
  return (
    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-fill text-neutral-600">
      <Icon className="size-4" strokeWidth={1.75} />
    </span>
  );
}

const StatusBadge = ({ status }: { status: LicenseStatus }) => (
  <Badge tone={licenseTone(status)} title={LICENSE_STATUS_HINT[status]}>
    {LICENSE_STATUS[status]}
  </Badge>
);

/** "1 of 2 devices": how many are signed in right now, out of how many the license allows at once. */
const devicesLabel = (l: License) => t(`${l.devices} sur ${l.maxDevices} appareil${l.maxDevices > 1 ? "s" : ""}`, `${l.devices} of ${l.maxDevices} device${l.maxDevices === 1 ? "" : "s"}`);
const devicesTitle = (l: License) => t(`${l.devices} appareil${l.devices > 1 ? "s" : ""} connecté${l.devices > 1 ? "s" : ""} en ce moment, sur ${l.maxDevices} permis à la fois`, `${l.devices} signed in right now, out of ${l.maxDevices} allowed at once`);
/** "Level 2 · Business" on two lines: the number, then what it is. */
const levelParts = (level: number): [string, string] => {
  const [head, ...rest] = levelLabel(level).split(" · ");
  return [head, rest.join(" · ")];
};

export function LicenseList({ licenses, onOpen }: { licenses: License[]; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [ref, narrow] = useNarrow<HTMLDivElement>(680);

  const counts = new Map<LicenseStatus, number>();
  for (const l of licenses) counts.set(l.status, (counts.get(l.status) ?? 0) + 1);
  const needle = fold(query.trim());
  const shown = licenses.filter((l) => (filter === "all" || l.status === filter) && (!needle || fold(searchText(l)).includes(needle)));
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: t("Toutes", "All"), count: licenses.length },
    // A status nobody is in is left out, unless it is the one being looked at.
    ...STATUSES.filter((s) => counts.has(s) || filter === s).map((s) => ({ id: s as Filter, label: LICENSE_STATUS[s], count: counts.get(s) ?? 0 })),
  ];

  const th = "h-11 whitespace-nowrap px-3 text-left text-[12.5px] font-medium text-neutral-500";
  const td = "px-3 align-middle";

  return (
    <div ref={ref} className="@container" data-license-list>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div role="group" aria-label={t("Filtrer par état", "Filter by status")} className="scroll-quiet -mx-1 flex max-w-full items-center gap-1 overflow-x-auto px-1 py-0.5">
          {filters.map((f) => {
            const on = f.id === filter;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={on}
                data-status-filter={f.id}
                title={f.id === "all" ? undefined : LICENSE_STATUS_HINT[f.id]}
                onClick={() => setFilter(f.id)}
                className={clsx(
                  "inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border px-3 text-[13px] font-medium transition-colors duration-150",
                  on ? "border-line bg-white text-ink shadow-xs" : "border-transparent text-neutral-500 hover:text-neutral-800",
                )}
              >
                {f.label}
                <span className="text-[11.5px] font-normal tabular-nums text-neutral-400">{f.count}</span>
              </button>
            );
          })}
        </div>
        <label className="relative block w-full sm:w-[300px]">
          <span className="sr-only">{t("Chercher une licence", "Search for a license")}</span>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-2.5 size-4 text-neutral-400" strokeWidth={1.75} />
          <input id="licenses-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Nom, courriel ou numéro", "Name, email or number")} autoComplete="off" spellCheck={false} className={clsx(INPUT, "pl-9")} />
        </label>
      </div>

      {shown.length === 0 ? (
        <div className="rounded-xl border border-line bg-white">
          {licenses.length === 0 ? (
            <EmptyState
              icon={IdCard}
              title={t("Aucune licence pour l’instant", "No license yet")}
              hint={t("Une licence apparaît ici quand vous approuvez une demande, ou quand vous en émettez une vous-même avec « Émettre une licence ».", "A license appears here when you approve a request, or when you issue one yourself with “Issue a license”.")}
            />
          ) : (
            <>
              <EmptyState icon={SearchX} title={t("Aucune licence ne correspond", "No license matches")} hint={t("Essayez un autre nom, ou regardez dans tous les états.", "Try another name, or look in every status.")} />
              <div className="-mt-10 flex justify-center pb-10">
                <Button
                  size="sm"
                  onClick={() => {
                    setFilter("all");
                    setQuery("");
                  }}
                >
                  {t("Tout afficher", "Show everything")}
                </Button>
              </div>
            </>
          )}
        </div>
      ) : narrow ? (
        <ul className="space-y-3">
          {shown.map((l) => {
            const ends = endsCell(l);
            return (
              <li key={l.id} data-license={l.id} data-status={l.status}>
                <button type="button" onClick={() => onOpen(l.id)} className="block w-full rounded-xl border border-line bg-white p-3.5 text-left shadow-xs transition-colors duration-150 hover:border-neutral-300 active:bg-subtle">
                  <span className="flex items-start gap-3">
                    <HolderTile license={l} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="min-w-0 break-words text-[14px] font-medium leading-5 text-ink">{holderName(l)}</span>
                        <StatusBadge status={l.status} />
                      </span>
                      <span className="block break-words text-[12.5px] text-neutral-500">{holderDetail(l)}</span>
                    </span>
                  </span>
                  <span className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-t border-hair pt-2.5 text-[12.5px] leading-[18px] text-neutral-600">
                    <span>
                      <span data-license-number className="font-medium tabular-nums text-ink">
                        {l.number}
                      </span>
                      {" · "}
                      {say(l.typeName) || "—"}
                    </span>
                    <span title={levelLabel(l.level)}>{levelParts(l.level)[0]}</span>
                  </span>
                  <span className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-[12.5px] leading-[18px]">
                    <span>
                      <span className="text-neutral-500">{t("Fin : ", "Ends: ")}</span>
                      <span className={ENDS_TONE[ends.tone]}>{ends.main}</span>
                    </span>
                    {ends.sub && <span className="text-neutral-500">{ends.sub}</span>}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-[12.5px] leading-[18px] text-neutral-500">
                    <span>
                      {t("Dernière visite : ", "Last seen: ")}
                      <When iso={l.lastSeenAt} />
                    </span>
                    <span title={devicesTitle(l)}>{devicesLabel(l)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-white">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-subtle">
                <th scope="col" className={clsx(th, "pl-4")}>
                  {t("Titulaire", "Holder")}
                </th>
                <th scope="col" className={clsx(th, "w-[168px]")}>
                  {t("Licence", "License")}
                </th>
                <th scope="col" className={clsx(th, "hidden w-[150px] @min-[1000px]:table-cell")}>
                  {t("Niveau", "Level")}
                </th>
                <th scope="col" className={clsx(th, "w-[108px]")}>
                  {t("État", "Status")}
                </th>
                <th scope="col" className={clsx(th, "w-[236px]")}>
                  {t("Fin", "Ends")}
                </th>
                <th scope="col" className={clsx(th, "hidden w-[128px] @min-[860px]:table-cell")}>
                  {t("Dernière visite", "Last seen")}
                </th>
                <th scope="col" className="w-9">
                  <span className="sr-only">{t("Ouvrir", "Open")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => {
                const ends = endsCell(l);
                const level = levelParts(l.level);
                return (
                  <tr key={l.id} data-license={l.id} data-status={l.status} onClick={() => onOpen(l.id)} className="group h-[60px] cursor-pointer border-t border-hair transition-colors duration-150 hover:bg-subtle/70">
                    <td className={clsx(td, "max-w-0 pl-4")}>
                      <div className="flex items-center gap-3">
                        <HolderTile license={l} />
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(l.id);
                            }}
                            title={t(`Ouvrir la licence ${l.number}`, `Open license ${l.number}`)}
                            className="block max-w-full truncate text-left text-[13.5px] font-medium text-ink underline-offset-2 hover:underline"
                          >
                            {holderName(l)}
                          </button>
                          <p className="truncate text-[12.5px] text-neutral-500">{holderDetail(l) || " "}</p>
                        </div>
                      </div>
                    </td>
                    <td className={td}>
                      <p data-license-number className="truncate text-[13px] font-medium tabular-nums text-ink">
                        {l.number}
                      </p>
                      <p className="truncate text-[12.5px] text-neutral-500">
                        {say(l.typeName) || "—"}
                        <span className="@min-[1000px]:hidden"> · {level[0]}</span>
                      </p>
                    </td>
                    <td className={clsx(td, "hidden @min-[1000px]:table-cell")} title={levelLabel(l.level)}>
                      <p className="truncate text-[13px] text-ink">{level[0]}</p>
                      <p className="truncate text-[12.5px] text-neutral-500">{level[1]}</p>
                    </td>
                    <td className={td}>
                      <StatusBadge status={l.status} />
                    </td>
                    <td className={clsx(td, "py-2")} title={ends.exact || undefined}>
                      <p className={clsx("text-[13px] leading-[18px]", ENDS_TONE[ends.tone])}>{ends.main}</p>
                      {ends.sub && <p className="text-[12.5px] leading-[18px] text-neutral-500">{ends.sub}</p>}
                    </td>
                    <td className={clsx(td, "hidden @min-[860px]:table-cell")}>
                      <p className="text-[13px] text-neutral-700">
                        <When iso={l.lastSeenAt} />
                      </p>
                      <p className="truncate text-[12.5px] tabular-nums text-neutral-500" title={devicesTitle(l)}>
                        {devicesLabel(l)}
                      </p>
                    </td>
                    <td className="pr-3 text-right">
                      <ChevronRight aria-hidden className="ml-auto size-4 text-neutral-300 transition-colors duration-150 group-hover:text-neutral-500" strokeWidth={1.75} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {shown.length > 0 && shown.length < licenses.length && (
        <p className="mt-3 text-[12.5px] text-neutral-500" data-license-count>
          {t(`${shown.length} licence${shown.length > 1 ? "s" : ""} sur ${licenses.length}`, `${shown.length} of ${licenses.length} licenses`)}
        </p>
      )}
    </div>
  );
}
