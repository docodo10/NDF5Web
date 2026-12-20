"use client";

/**
 * What the record tabs of the console share (people, documents, questions,
 * log, mail): the heading of a tab, the frame and cells of a table that
 * drops its less important columns as it narrows, and a few small marks.
 */
import clsx from "clsx";
import { Check, Minus } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { ErrorNote, LoadState } from "@/components/access/kit";
import { Avatar } from "@/components/ui";
import type { Loaded } from "@/lib/access/provider";
import { t } from "@/lib/i18n";

/** The name of a tab, one sentence on what it holds, and its actions. */
export function TabIntro({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-[620px]">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
        <p className="mt-1 text-[13px] leading-5 text-neutral-500">{children}</p>
      </div>
      {actions && <div className="flex w-full max-w-full flex-wrap items-center gap-2 sm:w-auto">{actions}</div>}
    </div>
  );
}

/**
 * What a load holds, like `LoadState`, and one thing more: when a later
 * reload is refused, what was on screen stays there with the refusal above
 * it, instead of the failure going unseen.
 */
export function LoadBlock<T>({ state, children }: { state: Loaded<T>; children: (data: T) => ReactNode }) {
  return (
    <>
      {state.data !== undefined && state.error && (
        <div className="mb-3">
          <ErrorNote error={state.error} />
        </div>
      )}
      <LoadState state={state}>{children}</LoadState>
    </>
  );
}

/* ------------------------------------------------------------------ Tables */

/** The frame of a table. Columns follow the width the table really has, not the window's. */
export function TableFrame({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="@container">
      <div className="overflow-hidden rounded-xl border border-line bg-white shadow-xs">
        <table aria-label={label} className="w-full table-fixed border-collapse">
          {children}
        </table>
      </div>
    </div>
  );
}

export const TH = "h-11 whitespace-nowrap px-3 text-left text-[12.5px] font-medium text-neutral-500";
export const TD = "px-3 py-3 align-middle text-[13px] text-neutral-700";
export const TR = "border-t border-hair transition-colors duration-150";

/** A white bordered box for a list that is not a table, or for an empty state. */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("overflow-hidden rounded-xl border border-line bg-white shadow-xs", className)}>{children}</div>;
}

/* ------------------------------------------------------------------- Marks */

/** The round initials of a person, in the vault's own style. */
export function PersonMark({ id, name, email, size = 32 }: { id: string; name: string; email: string; size?: number }) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? `${words[0][0]}${words[words.length - 1][0]}` : (words[0] ?? email).slice(0, 2)).toUpperCase();
  return <Avatar user={{ id, name, role: "", initials }} size={size} />;
}

/** Marks the owner's own entry. Not the kit's dark `Badge`: its white background stays under every tone and hides the white text of that one. */
export function OwnerMark() {
  return <span className="inline-flex h-[22px] items-center whitespace-nowrap rounded-md bg-ink px-2 text-[11.5px] font-medium text-white">{t("Propriétaire", "Owner")}</span>;
}

/** Done or not done, said with a word as well as a sign. */
export function Tick({ on, label, title }: { on: boolean; label: string; title?: string }) {
  const Icon = on ? Check : Minus;
  return (
    <span title={title} data-on={on} className={clsx("inline-flex items-center gap-1 whitespace-nowrap text-[12.5px]", on ? "text-emerald-700" : "text-neutral-400")}>
      <Icon aria-hidden className="size-3.5" strokeWidth={2} />
      {label}
    </span>
  );
}

/** Small grey facts on one line, separated by a middle dot, wrapping when there is no room. */
export function Facts({ items, className }: { items: ReactNode[]; className?: string }) {
  const shown = items.filter((item) => item !== null && item !== undefined && item !== false && item !== "");
  if (!shown.length) return null;
  return (
    <p className={clsx("flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] leading-[18px] text-neutral-500", className)}>
      {shown.map((item, i) => (
        <span key={i} className="inline-flex min-w-0 items-center gap-1.5">
          {i > 0 && <span aria-hidden className="text-neutral-300">·</span>}
          <span className="min-w-0 break-words">{item}</span>
        </span>
      ))}
    </p>
  );
}

/* ------------------------------------------------------------------- Focus */

/**
 * Another tab sent the owner here for one thing (`focusId`). Calls `open`
 * with it once, as soon as what was loaded holds it, and never again: closing
 * what was opened must not bring it back.
 */
export function useFocusOnce<T>(focusId: string, data: T | undefined, open: (data: T, id: string) => void): void {
  const done = useRef(false);
  const act = useRef(open);
  act.current = open;
  useEffect(() => {
    if (done.current || !focusId || data === undefined) return;
    done.current = true;
    act.current(data, focusId);
  }, [focusId, data]);
}

/** Brings one row into view and holds a ring around it for a moment. Give the row `data-focus-id`. */
export function showRow(id: string): void {
  // After the frame that renders the list: the row may not exist yet when this is called.
  requestAnimationFrame(() => {
    const row = Array.from(document.querySelectorAll<HTMLElement>("[data-focus-id]")).find((el) => el.dataset.focusId === id);
    if (!row) return;
    // Only the page's own scroller moves. `scrollIntoView` would also shift the frame around it, which nobody could scroll back.
    const scroller = row.closest<HTMLElement>("main");
    if (scroller) {
      const box = row.getBoundingClientRect();
      const frame = scroller.getBoundingClientRect();
      scroller.scrollTo({ top: scroller.scrollTop + box.top - frame.top - Math.max(0, (frame.height - box.height) / 2), behavior: "smooth" });
    }
    row.setAttribute("data-focused", "");
    setTimeout(() => row.removeAttribute("data-focused"), 2600);
  });
}

/** The ring `showRow` puts around a row, for the row's class list. */
export const FOCUS_RING = "data-[focused]:bg-amber-50 data-[focused]:shadow-[inset_0_0_0_2px_rgb(251_191_36)]";
