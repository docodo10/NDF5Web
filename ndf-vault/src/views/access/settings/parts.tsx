"use client";

/**
 * What the sections of the settings screen are built from: the layout (a
 * title and a sentence on the left, the controls on the right), the controls
 * the kit does not have, and the way a remark from the server finds the
 * field it is about.
 */
import clsx from "clsx";
import { ArrowDown, ArrowUp, ChevronDown, Minus, Plus, Trash2 } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type KeyboardEvent, type ReactNode, type SelectHTMLAttributes } from "react";
import type { Bi } from "@/access/contract";
import { FieldError } from "@/components/access/kit";
import { INPUT } from "@/components/dialog-kit";
import { IconButton } from "@/components/ui";
import { fieldProblem } from "@/lib/access/texts";
import { LANGS, t } from "@/lib/i18n";
import type { SectionId } from "./model";

/* ------------------------------------------------------------------ Remarks */

/**
 * What the server said when it last refused to save. `at` gives its remark
 * on one field, by the field's path ("priority.vipDomains.0"): empty when it
 * said nothing, or when the field has been changed since. `under` says
 * whether anything below a path still has a remark, for a part of the screen
 * that is folded away and must open to show it.
 */
export interface Problems {
  at: (path: string) => string;
  under: (prefix: string) => boolean;
}
export const NO_PROBLEMS: Problems = { at: () => "", under: () => false };
export const ProblemsContext = createContext<Problems>(NO_PROBLEMS);
export const useProblem = (path: string | undefined): string => useContext(ProblemsContext).at(path ?? "");
export const useProblemsUnder = (prefix: string): boolean => useContext(ProblemsContext).under(prefix);

/** The id of the control that edits a setting: "set-security-codeMinutes" for "security.codeMinutes". */
export const fieldId = (path: string): string => `set-${path.replace(/\./g, "-")}`;

/**
 * A remark in words. `range` adds the limits when the remark is about them;
 * `words` replaces the general sentence where the screen can say more
 * exactly what is wrong ("at least two choices are needed").
 */
function problemText(problem: string, range?: readonly [number, number], words?: string): string {
  if (!problem) return "";
  if (words) return words;
  if (problem === "range" && range) return `${fieldProblem(problem)} ${t(`Choisissez entre ${range[0]} et ${range[1]}.`, `Choose between ${range[0]} and ${range[1]}.`)}`;
  return fieldProblem(problem);
}

/** Any control, with the server's remark about it underneath. */
export function Field({ path, range, words, className, children }: { path: string; range?: readonly [number, number]; words?: string; className?: string; children: ReactNode }) {
  const problem = useProblem(path);
  return (
    <div data-field={path} data-invalid={problem ? "true" : undefined} className={className}>
      {children}
      <FieldError>{problemText(problem, range, words)}</FieldError>
    </div>
  );
}

/* ------------------------------------------------------------------- Layout */

/** One section of the settings: what the list at the top jumps to. */
export function Group({ id, title, lead, notice, children }: { id: SectionId; title: string; lead: string; notice?: ReactNode; children: ReactNode }) {
  return (
    <section id={`settings-${id}`} data-settings-section={id} aria-labelledby={`settings-${id}-title`} className="scroll-mt-16 border-t border-line pt-9 first:border-t-0 first:pt-2">
      <div className="mb-7 max-w-[640px]">
        <h2 id={`settings-${id}-title`} className="text-[19px] font-semibold leading-7 tracking-[-0.015em] text-ink">
          {title}
        </h2>
        <p className="mt-1 text-[13.5px] leading-5 text-neutral-500">{lead}</p>
      </div>
      {notice && <div className="mb-6">{notice}</div>}
      <div className="pb-9">{children}</div>
    </section>
  );
}

/** A subject within a section: its name and a sentence on the left, its controls on the right. */
export function Panel({ id, title, description, children }: { id?: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div id={id} className="grid scroll-mt-16 gap-x-10 gap-y-3 border-t border-hair py-6 first:border-t-0 first:pt-0 last:pb-0 lg:grid-cols-[240px_minmax(0,1fr)]">
      <div>
        <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
        {description && <div className="mt-1 text-[13px] leading-[19px] text-neutral-500">{description}</div>}
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </div>
  );
}

/** The white box the controls of a panel sit in. */
export function Box({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("rounded-xl border border-line bg-white px-4 py-1.5 shadow-xs", className)}>{children}</div>;
}

/** One setting on a line: what it is and what it does on the left, its control on the right. */
export function Line({ label, hint, path, range, words, htmlFor, children }: { label: string; hint?: ReactNode; path?: string; range?: readonly [number, number]; words?: string; htmlFor?: string; children: ReactNode }) {
  const problem = useProblem(path);
  const name = "block text-[13px] font-medium text-ink";
  return (
    <div data-field={path} data-invalid={problem ? "true" : undefined} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hair py-2.5 first:border-t-0">
      <div className="min-w-0 flex-1 basis-[220px]">
        {htmlFor ? (
          <label htmlFor={htmlFor} className={name}>
            {label}
          </label>
        ) : (
          <p className={name}>{label}</p>
        )}
        {hint && <p className="text-[12px] leading-[17px] text-neutral-500">{hint}</p>}
        <FieldError>{problemText(problem, range, words)}</FieldError>
      </div>
      <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/** One setting that needs the full width: its control under its name. */
export function Stack({ label, hint, path, words, htmlFor, children }: { label?: string; hint?: ReactNode; path?: string; words?: string; htmlFor?: string; children: ReactNode }) {
  const problem = useProblem(path);
  return (
    <div data-field={path} data-invalid={problem ? "true" : undefined} className="border-t border-hair py-3 first:border-t-0">
      {label && (
        <label htmlFor={htmlFor} className="mb-1.5 block text-[12.5px] font-medium text-neutral-700">
          {label}
        </label>
      )}
      {children}
      {hint && <p className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">{hint}</p>}
      <FieldError>{problemText(problem, undefined, words)}</FieldError>
    </div>
  );
}

/** A sentence inside a box that belongs to no single setting. */
export function Aside({ children }: { children: ReactNode }) {
  return <p className="border-t border-hair py-2.5 text-[12px] leading-[17px] text-neutral-500 first:border-t-0">{children}</p>;
}

/** What a number counts, after its field: "minutes", "points". */
export function Unit({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx("text-[12.5px] text-neutral-500", className)}>{children}</span>;
}

/**
 * A mark in black with white writing: "High", "Your wording". The kit's
 * badge has an "ink" tone for this, but there its white background wins over
 * the black one and the writing disappears.
 */
export function InkBadge({ children }: { children: ReactNode }) {
  return <span className="inline-flex h-[22px] items-center whitespace-nowrap rounded-md border border-ink bg-ink px-2 text-[11.5px] font-medium text-white">{children}</span>;
}

/** A jump to another part of the settings, written inside a sentence. */
export function Jump({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="font-medium text-neutral-700 underline decoration-neutral-300 underline-offset-2 transition-colors duration-150 hover:text-ink hover:decoration-ink">
      {children}
    </button>
  );
}

/* ----------------------------------------------------------------- Controls */

/** On or off. The line it sits on carries its name; the switch repeats it for screen readers. */
export function Switch({ id, on, onChange, label, disabled }: { id: string; on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      // The area that takes a tap is wider than the switch that is drawn.
      className={clsx("relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150 before:absolute before:-inset-2 before:content-[''] disabled:opacity-50", on ? "bg-ink" : "bg-neutral-300")}
    >
      <span className={clsx("absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow-xs transition-transform duration-150", on && "translate-x-4")} />
    </button>
  );
}

/**
 * A list to pick from, with the arrow that says it opens. As wide as what it
 * holds unless told otherwise ("block w-full"). The arrow is drawn here: the
 * kit's own style for a select hides the browser's arrow, and the one it
 * means to put in its place does not come through the build.
 */
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={clsx("relative inline-block max-w-full", className)}>
      <select {...rest} className={clsx(INPUT, "appearance-none truncate pr-9")}>
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-neutral-500" strokeWidth={1.75} />
    </span>
  );
}

/** One choice among a few, all visible. Real radio buttons underneath, so the arrow keys work. */
export function Segmented<T extends string>({ name, label, value, options, onChange }: { name: string; label: string; value: T; options: { id: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex min-h-9 max-w-full flex-wrap items-center gap-0.5 rounded-[10px] bg-fill p-[3px]">
      {options.map((option) => (
        <label key={option.id} data-value={option.id} className="relative cursor-pointer">
          <input type="radio" id={`${name}-${option.id}`} name={name} checked={option.id === value} onChange={() => onChange(option.id)} className="peer sr-only" />
          <span className="inline-flex h-[30px] items-center whitespace-nowrap rounded-[7px] px-3 text-[13px] font-medium text-neutral-500 transition-all duration-150 hover:text-neutral-800 peer-checked:bg-white peer-checked:text-ink peer-checked:shadow-[0_1px_2px_rgb(10_10_10/0.08),0_0_0_1px_rgb(10_10_10/0.04)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink">
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
}

/** One choice among a few that each need a sentence: one under the other, with what each one does. */
export function RadioList<T extends string>({ name, label, value, options, onChange }: { name: string; label: string; value: T; options: { id: T; label: string; hint?: ReactNode }[]; onChange: (value: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="space-y-0.5">
      {options.map((option) => (
        <label key={option.id} data-value={option.id} className="flex cursor-pointer items-start gap-2.5 py-1.5">
          <input type="radio" id={`${name}-${option.id}`} name={name} checked={option.id === value} onChange={() => onChange(option.id)} className="mt-0.5 size-4 shrink-0 accent-ink" />
          <span className="min-w-0">
            <span className="block text-[13px] font-medium text-ink">{option.label}</span>
            {option.hint && <span className="block text-[12px] leading-[17px] text-neutral-500">{option.hint}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * A whole number, with a button on each side to lower or raise it. Typed as
 * text, not in a number field: a number field changes its value when the
 * page is scrolled over it, which on a long page of settings is a change
 * nobody meant to make.
 */
export function NumberField({ id, label, value, onChange, min, max, step = 1 }: { id: string; label: string; value: number; onChange: (value: number) => void; min: number; max: number; step?: number }) {
  // What is being typed, while it is being typed. Outside that, the field shows the number the settings hold.
  const [typing, setTyping] = useState<string | null>(null);
  const within = (n: number) => Math.min(max, Math.max(min, n));
  const read = (raw: string): number | null => {
    const clean = raw.trim().replace(/[−–]/g, "-");
    return /^-?\d{1,5}$/.test(clean) ? Number(clean) : null;
  };
  const move = (by: number) => {
    setTyping(null);
    onChange(within(value + by));
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    move(e.key === "ArrowUp" ? step : -step);
  };
  const side = "flex w-9 shrink-0 items-center justify-center text-neutral-500 transition-colors duration-150 hover:bg-fill hover:text-ink disabled:opacity-35 disabled:hover:bg-transparent";
  return (
    <div className="inline-flex h-9 shrink-0 items-stretch overflow-hidden rounded-lg border border-line bg-white shadow-xs transition-colors duration-150 focus-within:border-neutral-400 hover:border-neutral-300">
      {/* Like the arrows of a number field, the two buttons are left out of the tab order: the arrow keys do the same from the field. */}
      <button type="button" tabIndex={-1} aria-label={t(`Diminuer : ${label}`, `Lower: ${label}`)} disabled={value <= min} onClick={() => move(-step)} className={side}>
        <Minus className="size-3.5" strokeWidth={2} />
      </button>
      <input
        id={id}
        value={typing ?? String(value)}
        inputMode={min < 0 ? "text" : "numeric"}
        autoComplete="off"
        aria-label={label}
        onChange={(e) => {
          setTyping(e.target.value);
          const n = read(e.target.value);
          // A number is taken as it is typed, even one out of bounds: the server says so on saving. Anything else waits.
          if (n !== null) onChange(n);
        }}
        onBlur={() => setTyping(null)}
        onKeyDown={onKey}
        className="w-12 min-w-0 border-x border-hair bg-transparent text-center text-[13px] font-medium tabular-nums text-ink"
      />
      <button type="button" tabIndex={-1} aria-label={t(`Augmenter : ${label}`, `Raise: ${label}`)} disabled={value >= max} onClick={() => move(step)} className={side}>
        <Plus className="size-3.5" strokeWidth={2} />
      </button>
    </div>
  );
}

/** A short text in both languages, for the lines of a list: English beside French where the line is wide enough for both, one above the other where it is not. */
export function BiInline({ id, label, value, onChange, maxLength }: { id: string; label: string; value: Bi; onChange: (value: Bi) => void; maxLength?: number }) {
  const field = (lang: "en" | "fr") => (
    <div className="relative min-w-0">
      <span aria-hidden className="pointer-events-none absolute left-2.5 top-[9px] text-[10.5px] font-semibold uppercase tracking-[0.06em] text-neutral-400">
        {lang}
      </span>
      <input
        id={`${id}-${lang}`}
        lang={lang}
        value={value[lang]}
        maxLength={maxLength}
        aria-label={`${label} (${LANGS.find((l) => l.id === lang)?.label})`}
        onChange={(e) => onChange({ ...value, [lang]: e.target.value })}
        className={clsx(INPUT, "pl-9")}
      />
    </div>
  );
  return (
    // Measured against the room this text has, not the screen: the same line is wide in one list and narrow in another.
    <div className="@container min-w-0">
      <div className="grid gap-2 @md:grid-cols-2">
        {field("en")}
        {field("fr")}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- Lists */

/** The same list with one item moved to another place. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Up, down and remove, for one line of a list. `name` says which line, for whoever cannot see it. */
export function RowActions({ name, index, count, onMove, onRemove }: { name: string; index: number; count: number; onMove?: (to: number) => void; onRemove: () => void }) {
  return (
    <div className="flex shrink-0 items-center">
      {onMove && (
        <>
          <IconButton icon={ArrowUp} variant="ghost" label={t(`Monter : ${name}`, `Move up: ${name}`)} disabled={index === 0} onClick={() => onMove(index - 1)} />
          <IconButton icon={ArrowDown} variant="ghost" label={t(`Descendre : ${name}`, `Move down: ${name}`)} disabled={index === count - 1} onClick={() => onMove(index + 1)} />
        </>
      )}
      <IconButton icon={Trash2} variant="ghost" label={t(`Retirer : ${name}`, `Remove: ${name}`)} onClick={onRemove} />
    </div>
  );
}

/**
 * Removing a line of a list, with a way back. Nothing is final before the
 * owner saves, but a line removed by a slip of the finger would take what
 * was typed in it along: the line just removed can be put back until the
 * list is changed again.
 */
export function useRemovable<T>(list: T[], onChange: (next: T[]) => void, nameOf: (item: T) => string): { remove: (index: number) => void; undo: ReactNode } {
  const [gone, setGone] = useState<{ item: T; index: number; after: T[] } | null>(null);
  const remove = (index: number) => {
    const after = list.filter((_, i) => i !== index);
    setGone({ item: list[index], index, after });
    onChange(after);
  };
  // Still offered only while the list is exactly as the removal left it.
  const pending = gone && gone.after === list ? gone : null;
  const undo = pending && (
    <p data-removed role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-dashed border-line bg-subtle px-3 py-2 text-[12.5px] text-neutral-600">
      <span className="min-w-0 flex-1">{t(`Retiré : ${nameOf(pending.item)}.`, `Removed: ${nameOf(pending.item)}.`)}</span>
      <button
        type="button"
        onClick={() => {
          const back = [...list];
          back.splice(pending.index, 0, pending.item);
          setGone(null);
          onChange(back);
        }}
        className="font-medium text-ink underline decoration-neutral-300 underline-offset-2 hover:decoration-ink"
      >
        {t("Remettre", "Put it back")}
      </button>
    </p>
  );
  return { remove, undo };
}

/** Puts the cursor in a field by its id once the screen has been drawn again: in the line that was just added to a list. */
export function useFocusOnceDrawn(): (id: string) => void {
  const [target, setTarget] = useState<{ id: string } | null>(null);
  useEffect(() => {
    if (target) document.getElementById(target.id)?.focus();
  }, [target]);
  return useCallback((id: string) => setTarget({ id }), []);
}

/** A number with its sign, as one term of a sum: "+10", "−40", "0". */
export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");
