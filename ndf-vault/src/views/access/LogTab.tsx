"use client";

/**
 * The log: who did what, to what, and when. It is what lets the owner
 * answer "who opened this document?", so each entry reads as a sentence
 * (see `records/log-words`), a hundred at a time, newest first, with a way
 * to check that nobody has touched it and a way to take it away as a file.
 */
import { Download, History } from "lucide-react";
import { useRef, useState } from "react";
import type { LogEntry } from "@/access/contract";
import { ErrorNote } from "@/components/access/kit";
import { Button, EmptyState, TextTabs } from "@/components/ui";
import { useAct, useLoad, useOwnerApi } from "@/lib/access/provider";
import { formatInstant, LOG_GROUPS } from "@/lib/access/texts";
import { toCsv } from "@/lib/csv";
import { count } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import { saveToDisk } from "@/lib/uploads";
import type { TabProps } from "./AccessView";
import { LogCheck } from "./records/LogCheck";
import { EntryList, localDay } from "./records/LogRows";
import { csvHeader, csvRow } from "./records/log-words";
import { LoadBlock, Panel, TabIntro } from "./records/parts";

/** The filter that shows everything has no name of its own on the server; a tab needs one. */
const ALL = "all";

/** The pages after the first, as "Show older" fetched them, and the filter they were fetched under. */
interface Older {
  group: string;
  entries: LogEntry[];
  next: number | null;
}

export function LogTab({ focusId }: TabProps) {
  const api = useOwnerApi();
  const { notify } = useVault();
  // Another tab may send the owner here for one kind of entry: `go("log", "alerts")`.
  const [group, setGroup] = useState(() => (LOG_GROUPS.some((g) => g.id && g.id === focusId) ? focusId : ""));
  // What is on screen says which filter it was read under: while another one loads, the two must not be mixed.
  const first = useLoad(async () => ({ group, ...(await api.admin.log.list({ group })) }), [group]);
  const [older, setOlder] = useState<Older | null>(null);
  const more = useAct();
  const wanted = useRef(group);
  wanted.current = group;

  const loaded = first.data;
  const held = older && loaded && older.group === loaded.group ? older : null;
  const entries = loaded ? [...loaded.entries, ...(held?.entries ?? [])] : [];
  const next = held ? held.next : (loaded?.next ?? null);

  const showOlder = async () => {
    if (next === null || !loaded) return;
    const asked = loaded.group;
    const page = await more.run(() => api.admin.log.list({ group: asked, before: next }));
    // An answer that arrives after the filter changed belongs to a list that is no longer shown.
    if (page && wanted.current === asked) setOlder({ group: asked, entries: [...(held?.entries ?? []), ...page.entries], next: page.next });
  };

  // Back to the newest page: what was fetched after it would no longer follow on from it.
  const refresh = () => {
    setOlder(null);
    void first.reload();
  };

  const exportCsv = async () => {
    const rows = [csvHeader(), ...entries.map((entry) => csvRow(entry, formatInstant(entry.at)))];
    const day = localDay(new Date().toISOString());
    const result = await saveToDisk(t(`journal-acces-ndf-vault-${day}.csv`, `access-log-ndf-vault-${day}.csv`), new Blob([toCsv(rows)], { type: "text/csv" }));
    if (result === "failed") notify(t("L’export n’est pas disponible dans cette vue.", "Export is not available in this view."));
    else if (result === "saved") notify(t(`Journal exporté : ${count(entries.length, "entrée")}`, `Log exported: ${count(entries.length, "entry", "entries")}`));
  };

  const filtered = group !== "";
  return (
    <div data-log data-log-group={group || ALL} data-log-shown={loaded ? loaded.group || ALL : undefined}>
      <TabIntro
        title={t("Journal", "Log")}
        actions={
          <Button icon={Download} data-log-export disabled={entries.length === 0} onClick={() => void exportCsv()}>
            {t("Exporter (CSV)", "Export (CSV)")}
          </Button>
        }
      >
        {t(
          "Qui a fait quoi, et quand : chaque connexion, chaque document ouvert, chaque décision. Les entrées les plus récentes sont en haut ; rien ne peut y être modifié.",
          "Who did what, and when: every sign-in, every document opened, every decision. The newest entries are at the top; nothing in it can be edited.",
        )}
      </TabIntro>

      <LogCheck onChecked={refresh} />

      <div className="mb-4 mt-5">
        <TextTabs label={t("Filtrer le journal", "Filter the log")} items={LOG_GROUPS.map((g) => ({ id: g.id || ALL, label: g.label }))} value={group || ALL} onChange={(id) => setGroup(id === ALL ? "" : id)} />
      </div>

      <LoadBlock state={first}>
        {() =>
          entries.length === 0 ? (
            <Panel>
              <EmptyState
                icon={History}
                title={filtered ? t("Aucune entrée de ce genre", "No entries of this kind") : t("Le journal est vide", "The log is empty")}
                hint={
                  filtered
                    ? t("Choisissez « Tout » pour voir le journal entier.", "Choose “Everything” to see the whole log.")
                    : t("Dès que quelqu’un demande un accès, se connecte ou ouvre un document, c’est consigné ici.", "As soon as someone asks for access, signs in or opens a document, it is recorded here.")
                }
              />
            </Panel>
          ) : (
            <div className={first.loading ? "opacity-60 transition-opacity duration-150" : "transition-opacity duration-150"} aria-busy={first.loading}>
              <EntryList entries={entries} />
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-[12.5px] text-neutral-500" data-log-count={entries.length}>
                  {next === null
                    ? t(`${count(entries.length, "entrée")} : c’est tout ce que le journal contient${filtered ? " de ce genre" : ""}.`, `${count(entries.length, "entry", "entries")}: that is everything the log holds${filtered ? " of this kind" : ""}.`)
                    : t(`Les ${entries.length} entrées les plus récentes${filtered ? " de ce genre" : ""}. Il y en a de plus anciennes.`, `The ${entries.length} most recent entries${filtered ? " of this kind" : ""}. There are older ones.`)}
                </p>
                {next !== null && (
                  <Button data-log-older disabled={more.busy || first.loading} onClick={() => void showOlder()}>
                    {more.busy ? t("Chargement…", "Loading…") : t("Afficher les plus anciennes", "Show older")}
                  </Button>
                )}
              </div>
              {more.error && (
                <div className="mt-3">
                  <ErrorNote error={more.error} />
                </div>
              )}
            </div>
          )
        }
      </LoadBlock>
    </div>
  );
}
