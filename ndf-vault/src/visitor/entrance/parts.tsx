"use client";

/**
 * What the entrance's screens are built from: a field with its label and
 * what is wrong with it, the button a step ends with, the links under a
 * form, and the few things every one of these screens has to get right the
 * same way (where the page scrolls, how long to wait after too many tries,
 * what the demonstration says about emails).
 */
import clsx from "clsx";
import { LoaderCircle, Mail } from "lucide-react";
import { useEffect, useState, type HTMLAttributes, type ReactNode } from "react";
import { Banner, FieldError, SELECT, TEXTAREA } from "@/components/access/kit";
import { INPUT } from "@/components/dialog-kit";
import { Button } from "@/components/ui";
import type { AccessError } from "@/lib/access/client";
import { useAccess } from "@/lib/access/provider";
import { fieldProblem } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { LINK } from "../frame";
import { openMailbox } from "./mail";

/** True when the page is its own server: nothing is emailed, and the screens say where to read what would be. */
export const useDemo = (): boolean => useAccess().mode === "demo";

/* ------------------------------------------------------------------ Fields */

// On a phone a field under 16px makes the browser zoom in when it is touched, and the page has to be pinched back.
const PHONE = "max-sm:h-10 max-sm:text-[16px]";
const LABEL = "mb-1.5 block text-[12.5px] font-medium text-neutral-700";

interface FieldProps {
  id: string;
  label: string;
  /** Marks a field the form does not require. */
  optional?: boolean;
  hint?: ReactNode;
  /** What the server found wrong with it, as it names problems: "required", "email"… */
  problem?: string;
  /** What is wrong, already in words: for a refusal that is not about the shape of what was typed. */
  error?: string;
}

function FieldShell({ id, label, optional, hint, problem, error, children }: FieldProps & { children: ReactNode }) {
  return (
    <div className="mb-4 last:mb-0">
      <label htmlFor={id} className={LABEL}>
        {label}
        {optional && <span className="font-normal text-neutral-400"> · {t("facultatif", "optional")}</span>}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">
          {hint}
        </p>
      )}
      <FieldError>{error || fieldProblem(problem)}</FieldError>
    </div>
  );
}

const described = (id: string, hint: ReactNode, problem?: string) => ({ "aria-invalid": problem ? true : undefined, "aria-describedby": hint ? `${id}-hint` : undefined });

export function TextField({
  value,
  onChange,
  type = "text",
  autoComplete,
  maxLength,
  placeholder,
  inputMode,
  autoFocus,
  disabled,
  mono,
  ...field
}: FieldProps & {
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "email";
  autoComplete?: string;
  maxLength?: number;
  placeholder?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  autoFocus?: boolean;
  disabled?: boolean;
  /** For what is copied letter by letter: a license key, a recovery code. */
  mono?: boolean;
}) {
  return (
    <FieldShell {...field}>
      <input
        id={field.id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        maxLength={maxLength}
        placeholder={placeholder}
        inputMode={inputMode}
        autoFocus={autoFocus}
        disabled={disabled}
        // Addresses, keys and codes are not words: a phone must not capitalize or correct them.
        {...(type === "email" || mono ? { autoCapitalize: mono ? "characters" : "none", autoCorrect: "off", spellCheck: false } : {})}
        {...described(field.id, field.hint, field.problem || field.error)}
        className={clsx(INPUT, PHONE, mono && "font-mono uppercase tracking-[0.04em] placeholder:tracking-normal")}
      />
    </FieldShell>
  );
}

export function AreaField({ value, onChange, rows = 4, maxLength, placeholder, autoFocus, ...field }: FieldProps & { value: string; onChange: (value: string) => void; rows?: number; maxLength?: number; placeholder?: string; autoFocus?: boolean }) {
  return (
    <FieldShell {...field}>
      <textarea id={field.id} value={value} onChange={(e) => onChange(e.target.value)} rows={rows} maxLength={maxLength} placeholder={placeholder} autoFocus={autoFocus} {...described(field.id, field.hint, field.problem)} className={clsx(TEXTAREA, "block max-sm:text-[16px]")} />
    </FieldShell>
  );
}

export function SelectField({ value, onChange, options, placeholder, ...field }: FieldProps & { value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; placeholder: string }) {
  return (
    <FieldShell {...field}>
      <select id={field.id} value={value} onChange={(e) => onChange(e.target.value)} {...described(field.id, field.hint, field.problem)} className={clsx(SELECT, PHONE, !value && "text-neutral-400")}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value} className="text-ink">
            {o.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

/**
 * Where the code of an authenticator app is typed: the same large field as
 * for a code received by email, but named by its own label, and forgiving of
 * the space those apps show in the middle of a code.
 */
export function DigitsField({ id, label, value, onChange, digits, hint, error, autoFocus, disabled }: { id: string; label: string; value: string; onChange: (value: string) => void; digits: number; hint?: ReactNode; /** What is wrong, already in words. */ error?: string; autoFocus?: boolean; disabled?: boolean }) {
  return (
    <div className="mb-4 last:mb-0">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input
        id={id}
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, digits))}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        placeholder={"•".repeat(digits)}
        {...described(id, hint, error)}
        className={clsx(INPUT, "h-12 text-center font-mono text-[22px] font-semibold tracking-[0.4em] placeholder:font-sans placeholder:tracking-[0.3em] placeholder:text-neutral-300")}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">
          {hint}
        </p>
      )}
      <FieldError>{error}</FieldError>
    </div>
  );
}

/**
 * An email address inside a sentence. It goes to the next line whole when it
 * can, and is only cut when it is longer than a line: never in the middle
 * for no reason.
 */
export function Address({ children }: { children: string }) {
  return <span className="font-medium text-ink [overflow-wrap:anywhere]">{children}</span>;
}

/** Puts the cursor in a field, once the screen has drawn it. */
export function focusField(id: string): void {
  requestAnimationFrame(() => document.getElementById(id)?.focus());
}

/* ----------------------------------------------------------------- Buttons */

/**
 * Around a small button of the shared kit that takes no class of its own
 * (the one that copies): on a phone it is made tall enough for a finger.
 */
export const TALL_ON_PHONE = "inline-flex max-sm:[&>button]:h-9";

/** Beside a refusal that trying again may get past. */
export function Retry({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" onClick={onClick} className="max-sm:h-9">
      {t("Réessayer", "Try again")}
    </Button>
  );
}

/** The one button a step ends with. */
export function Submit({ id, busy, disabled, onClick, children }: { id?: string; busy?: boolean; disabled?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    // Tall enough for a finger, and taller still when a label is too long for a narrow screen: it goes to a second line instead of being cut.
    <Button id={id} variant="primary" type={onClick ? "button" : "submit"} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined} className="!h-auto min-h-10 w-full !whitespace-normal py-2 text-center !text-[14px] leading-5">
      {busy && <LoaderCircle className="size-4 animate-spin" strokeWidth={2} />}
      {children}
    </Button>
  );
}

/** A quiet way out of a step, tall enough to be touched. */
export function TextLink({ id, onClick, disabled, children }: { id?: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" id={id} onClick={onClick} disabled={disabled} className={clsx(LINK, "inline-flex min-h-9 items-center text-left text-[12.5px] disabled:text-neutral-400 disabled:no-underline")}>
      {children}
    </button>
  );
}

/** The row of quiet links under a form, inside its card. */
export function LinkRow({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-0.5 border-t border-hair pt-2.5">{children}</div>;
}

/* ------------------------------------------------------------------- Steps */

/** Where a form in several steps stands. */
export function Steps({ labels, current }: { labels: string[]; current: number }) {
  return (
    <ol data-steps className="mb-6 flex gap-2" aria-label={t(`Étape ${current + 1} sur ${labels.length}`, `Step ${current + 1} of ${labels.length}`)}>
      {labels.map((label, i) => (
        <li key={label} className="min-w-0 flex-1" aria-current={i === current ? "step" : undefined}>
          <span className={clsx("block h-1 rounded-full", i <= current ? "bg-ink" : "bg-neutral-200")} />
          <span className={clsx("mt-1.5 block truncate text-[11.5px] font-medium", i === current ? "text-ink" : i < current ? "text-neutral-600" : "text-neutral-400")}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------------ Waiting */

/** The seconds left until a moment, counting down to zero. */
export function useSecondsUntil(until: number): number {
  const [, tick] = useState(0);
  // Read at each drawing rather than kept: a moment set after a long pause must not start from a stale clock.
  const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
  const waiting = left > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  return left;
}

/**
 * After the server said "too many attempts": the seconds left before another
 * try is worth making. Only a length of time is taken from the server, so a
 * device whose clock is wrong waits just as long.
 */
export function useRetryIn(error: AccessError | null): number {
  const [mark, setMark] = useState<{ error: AccessError | null; until: number }>({ error: null, until: 0 });
  // The server names the wait; when it does not, a minute is what `errorText` says too.
  if (mark.error !== error) setMark({ error, until: error?.code === "rate_limited" ? Date.now() + (error.retryAfter || 60) * 1000 : 0 });
  return useSecondsUntil(mark.error === error ? mark.until : 0);
}

/** "4:07" for a wait counted in seconds. */
export const countdown = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/* ------------------------------------------------------------ Demonstration */

/** In the demonstration: says that nothing was emailed, and where to read what would have been. */
export function DemoMailNote({ children }: { children: ReactNode }) {
  return (
    <div data-demo-mail-note>
      <Banner tone="warn">
        <p>{children}</p>
        <Button size="sm" icon={Mail} onClick={openMailbox} className="mt-2 max-sm:h-9">
          {t("Ouvrir la boîte de courriels", "Open the mailbox")}
        </Button>
      </Banner>
    </div>
  );
}

/* ------------------------------------------------------------------ Scroll */

/**
 * Brings the top of the page back when a step changes. The visitor's side
 * scrolls inside its own box, not the window, so the box has to be found.
 */
export function useTop(step: unknown): void {
  useEffect(() => {
    for (let el = document.getElementById("visitor-main")?.parentElement; el; el = el.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(el).overflowY)) {
        el.scrollTop = 0;
        return;
      }
    }
  }, [step]);
}
