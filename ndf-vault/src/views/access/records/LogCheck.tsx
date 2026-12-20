"use client";

/**
 * Checking that nobody has touched the log.
 *
 * The server checks its chain of seals a stretch at a time, because a long
 * log is more than one request should compute: this asks for stretch after
 * stretch, says how far it has got, and at the end says plainly what was
 * found. When the chain breaks, the entry it breaks at is shown as it reads
 * now, so that "entry no. 3" is something the owner can look at.
 */
import { ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { LogEntry } from "@/access/contract";
import { Banner, ErrorNote } from "@/components/access/kit";
import { Button } from "@/components/ui";
import { AccessError } from "@/lib/access/client";
import { useOwnerApi } from "@/lib/access/provider";
import { count } from "@/lib/format";
import { t } from "@/lib/i18n";
import { EntryRow, localTime } from "./LogRows";

type State =
  | { step: "idle" }
  /** `total` is 0 until the first stretch has come back and the length of the log is known. */
  | { step: "running"; checked: number; total: number }
  | { step: "intact"; checked: number; at: string }
  | { step: "broken"; checked: number; brokenAt: number; entry: LogEntry | null }
  | { step: "failed"; error: AccessError };

export function LogCheck({ onChecked }: { onChecked: () => void }) {
  const api = useOwnerApi();
  const [state, setState] = useState<State>({ step: "idle" });
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const show = (next: State) => {
    if (alive.current) setState(next);
  };

  const check = async () => {
    show({ step: "running", checked: 0, total: 0 });
    try {
      // The number of the newest entry says how far there is to go.
      const newest = (await api.admin.log.list({ limit: 1 })).entries[0]?.seq ?? 0;
      let after = 0;
      let checked = 0;
      let first = 0;
      for (;;) {
        const stretch = await api.admin.log.verify(after);
        checked += stretch.checked;
        if (!stretch.ok) {
          const at = stretch.brokenAt ?? 0;
          const found = at > 0 ? (await api.admin.log.list({ before: at + 1, limit: 1 }).catch(() => null))?.entries[0] : undefined;
          show({ step: "broken", checked, brokenAt: at, entry: found?.seq === at ? found : null });
          break;
        }
        if (stretch.next === null) {
          show({ step: "intact", checked, at: new Date().toISOString() });
          break;
        }
        // Old entries may have been removed: the log does not always start at number one.
        if (!first) first = stretch.next - stretch.checked + 1;
        after = stretch.next;
        show({ step: "running", checked, total: Math.max(checked, newest - first + 1) });
      }
    } catch (e) {
      show({ step: "failed", error: e instanceof AccessError ? e : new AccessError(0, "network") });
      return;
    }
    // The check is itself an entry of the log now.
    if (alive.current) onChecked();
  };

  const running = state.step === "running";
  return (
    <section data-log-check data-check-state={state.step} className="rounded-xl border border-line bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-[640px]">
          <h3 className="text-[13.5px] font-semibold text-ink">{t("Le journal est-il intact ?", "Is the log intact?")}</h3>
          <p data-check-explains className="mt-1 text-[13px] leading-5 text-neutral-600">
            {t(
              "Chaque entrée est scellée avec celle qui la précède : cette vérification prouve qu’aucune entrée n’a été modifiée après coup et qu’aucune n’a été retirée entre deux autres.",
              "Each entry is sealed together with the one before it, so this check proves that no entry was changed after it was written and that none was taken out from between two others.",
            )}
          </p>
        </div>
        <Button icon={ShieldCheck} data-check-run disabled={running} onClick={() => void check()}>
          {running ? t("Vérification…", "Checking…") : t("Vérifier que le journal est intact", "Check that the log is intact")}
        </Button>
      </div>

      {state.step === "running" && (
        <div className="mt-3" data-check-progress>
          <div
            role="progressbar"
            aria-label={t("Vérification du journal", "Checking the log")}
            aria-valuemin={0}
            aria-valuemax={state.total || undefined}
            aria-valuenow={state.total ? state.checked : undefined}
            className="h-1.5 overflow-hidden rounded-full bg-neutral-200"
          >
            <div className={state.total ? "h-full rounded-full bg-ink transition-[width] duration-200" : "h-full w-1/3 animate-pulse rounded-full bg-neutral-400"} style={state.total ? { width: `${Math.min(100, Math.round((state.checked / state.total) * 100))}%` } : undefined} />
          </div>
          <p role="status" className="mt-1.5 text-[12.5px] tabular-nums text-neutral-500">
            {state.total ? t(`${state.checked} sur environ ${count(state.total, "entrée")} vérifiées…`, `${state.checked} of about ${count(state.total, "entry", "entries")} checked…`) : t("Lecture du journal…", "Reading the log…")}
          </p>
        </div>
      )}

      {state.step === "intact" && (
        <div className="mt-3" data-check-result="intact" data-checked={state.checked}>
          <Banner tone="ok" role="status" title={state.checked ? t(`${count(state.checked, "entrée vérifiée", "entrées vérifiées")}, aucune altérée`, `${count(state.checked, "entry", "entries")} checked, none altered`) : t("Le journal est vide : il n’y avait rien à vérifier", "The log is empty: there was nothing to check")}>
            {t(`Vérifié à ${localTime(state.at)}. Cette vérification est elle-même consignée au journal.`, `Checked at ${localTime(state.at)}. This check is itself recorded in the log.`)}
          </Banner>
        </div>
      )}

      {state.step === "broken" && (
        <div className="mt-3" data-check-result="broken" data-broken-at={state.brokenAt} data-checked={state.checked}>
          <Banner tone="error" title={t(`Le journal a été altéré à l’entrée nº ${state.brokenAt}`, `The log was altered at entry no. ${state.brokenAt}`)}>
            <p>{t("Cette entrée a été modifiée après avoir été écrite, ou des entrées qui la précédaient ont été retirées.", "This entry was changed after it was written, or entries just before it were removed.")}</p>
            <p className="mt-1">
              {state.checked > 0 &&
                t(
                  `${count(state.checked, "entrée qui la précède est intacte", "entrées qui la précèdent sont intactes")} ; `,
                  `The ${count(state.checked, "entry", "entries")} before it ${state.checked === 1 ? "is" : "are"} intact; `,
                )}
              {state.checked > 0 ? t("ce qui la suit n’a pas été vérifié.", "what follows it was not checked.") : t("Ce qui la suit n’a pas été vérifié.", "What follows it was not checked.")}{" "}
              {t("Cette vérification est consignée au journal comme une alerte.", "This check is recorded in the log as an alert.")}
            </p>
          </Banner>
          {state.entry && (
            <div className="mt-3">
              <p className="mb-1.5 text-[12.5px] font-medium text-neutral-600">{t("L’entrée, telle qu’elle se lit maintenant :", "The entry, as it reads now:")}</p>
              <ul data-broken-entry className="overflow-hidden rounded-xl border border-red-200 bg-white">
                <EntryRow entry={state.entry} />
              </ul>
            </div>
          )}
        </div>
      )}

      {state.step === "failed" && (
        <div className="mt-3" data-check-result="failed">
          <ErrorNote error={state.error} />
        </div>
      )}
    </section>
  );
}
