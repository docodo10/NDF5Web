"use client";

/**
 * The pieces the access screens are built from, on top of the vault's own
 * kit (`components/ui`, `components/dialog-kit`): cards, badges for states,
 * banners, a field for text in two languages, the field a code is typed in.
 */
import clsx from "clsx";
import { Check, CircleAlert, Copy, Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import type { ApplicationStatus, Band, Bi, LicenseStatus } from "@/access/contract";
import type { AccessError } from "@/lib/access/client";
import type { Loaded } from "@/lib/access/provider";
import { errorText, formatInstant, fromNow } from "@/lib/access/texts";
import { LANGS, t } from "@/lib/i18n";
import { INPUT, ModalShell } from "../dialog-kit";
import { Button } from "../ui";

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;

/* ------------------------------------------------------------------ Cards */

/** A white bordered block. With a title, the title sits in a header of its own. */
export function Card({ title, aside, children, className, flush }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={clsx("rounded-xl border border-line bg-white shadow-xs", className)}>
      {(title || aside) && (
        <div className="flex min-h-12 items-center justify-between gap-3 border-b border-hair px-4 py-2.5">
          <h2 className="min-w-0 truncate text-[13.5px] font-semibold text-ink">{title}</h2>
          {aside && <div className="flex shrink-0 items-center gap-2">{aside}</div>}
        </div>
      )}
      <div className={flush ? undefined : "p-4"}>{children}</div>
    </section>
  );
}

/** One figure with its name: the tiles at the top of an overview. */
export function Stat({ label, value, hint, tone = "plain", onClick }: { label: string; value: ReactNode; hint?: string; tone?: "plain" | "attention" | "urgent"; onClick?: () => void }) {
  const inner = (
    <>
      <p className="text-[12px] font-medium text-neutral-500">{label}</p>
      <p className={clsx("mt-1 text-[26px] font-semibold leading-8 tracking-[-0.02em] tabular-nums", tone === "urgent" ? "text-red-600" : tone === "attention" ? "text-amber-600" : "text-ink")}>{value}</p>
      {hint && <p className="mt-0.5 text-[12px] text-neutral-500">{hint}</p>}
    </>
  );
  const box = "rounded-xl border border-line bg-white p-4 text-left shadow-xs";
  return onClick ? (
    <button type="button" onClick={onClick} className={clsx(box, "transition-colors duration-150 hover:border-neutral-300 hover:bg-subtle")}>
      {inner}
    </button>
  ) : (
    <div className={box}>{inner}</div>
  );
}

/** A label and its value on one line, for a list of facts about something. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-t border-hair py-2 text-[13px] first:border-t-0">
      <dt className="shrink-0 text-neutral-500">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-ink">{children}</dd>
    </div>
  );
}

/* ----------------------------------------------------------------- Badges */

export type Tone = "neutral" | "ink" | "green" | "amber" | "red" | "blue";

const TONES: Record<Tone, string> = {
  neutral: "border-neutral-300 text-neutral-600",
  ink: "border-ink bg-ink text-white",
  green: "border-emerald-300 text-emerald-700",
  amber: "border-amber-300 text-amber-700",
  red: "border-red-300 text-red-700",
  blue: "border-sky-300 text-sky-700",
};

export function Badge({ tone = "neutral", children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={clsx("inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-md border bg-white px-2 text-[11.5px] font-medium", TONES[tone])}>
      {children}
    </span>
  );
}

export const licenseTone = (status: LicenseStatus): Tone => (status === "active" ? "green" : status === "issued" ? "blue" : status === "suspended" ? "amber" : status === "revoked" ? "red" : "neutral");
export const applicationTone = (status: ApplicationStatus): Tone => (status === "approved" ? "green" : status === "pending" ? "blue" : status === "info_requested" ? "amber" : status === "declined" ? "red" : "neutral");
export const bandTone = (band: Band): Tone => (band === "high" ? "ink" : band === "low" ? "neutral" : "blue");

/** The importance of a request: its score in a small meter, dark when high. */
export function PriorityMeter({ value, band }: { value: number; band: Band }) {
  return (
    <span className="inline-flex items-center gap-2" title={t(`Importance : ${value} sur 100`, `Importance: ${value} out of 100`)}>
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-neutral-200">
        <span className={clsx("block h-full rounded-full", band === "high" ? "bg-ink" : band === "low" ? "bg-neutral-400" : "bg-neutral-600")} style={{ width: `${Math.max(4, value)}%` }} />
      </span>
      <span className="w-6 text-right text-[12.5px] font-semibold tabular-nums text-ink">{value}</span>
    </span>
  );
}

/* ---------------------------------------------------------------- Banners */

const BANNER: Record<"info" | "warn" | "error" | "ok", { box: string; icon: IconType; color: string }> = {
  info: { box: "border-line bg-subtle text-neutral-700", icon: Info, color: "text-neutral-400" },
  warn: { box: "border-amber-200 bg-amber-50 text-amber-900", icon: TriangleAlert, color: "text-amber-500" },
  error: { box: "border-red-200 bg-red-50 text-red-900", icon: CircleAlert, color: "text-red-500" },
  ok: { box: "border-emerald-200 bg-emerald-50 text-emerald-900", icon: Check, color: "text-emerald-600" },
};

/** A message that stays on the page: a notice, a warning, a refusal, a confirmation. */
export function Banner({ tone = "info", title, children, action, role }: { tone?: "info" | "warn" | "error" | "ok"; title?: string; children?: ReactNode; action?: ReactNode; role?: "alert" | "status" }) {
  const { box, icon: Icon, color } = BANNER[tone];
  return (
    <div role={role ?? (tone === "error" ? "alert" : undefined)} className={clsx("flex items-start gap-2.5 rounded-[10px] border px-3 py-2.5 text-[12.5px] leading-[18px]", box)}>
      <Icon className={clsx("mt-px size-4 shrink-0", color)} strokeWidth={1.75} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "mt-0.5" : undefined}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** What the server refused, in words. Renders nothing when there is no error. */
export function ErrorNote({ error }: { error: AccessError | null | undefined }) {
  if (!error) return null;
  return <Banner tone="error">{errorText(error)}</Banner>;
}

/** Under a field: what is wrong with it. Renders nothing when the text is empty. */
export function FieldError({ children }: { children?: string }) {
  if (!children) return null;
  return (
    <span role="alert" className="mt-1.5 block text-[12px] font-medium text-red-600">
      {children}
    </span>
  );
}

/* ---------------------------------------------------------------- Loading */

export function Loading({ label }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 px-6 py-14 text-[13px] text-neutral-500">
      <LoaderCircle className="size-4 animate-spin" strokeWidth={1.75} />
      {label ?? t("Chargement…", "Loading…")}
    </div>
  );
}

/** Shows what a `useLoad` holds: a spinner the first time, the refusal with a way to retry, or the content. */
export function LoadState<T>({ state, children }: { state: Loaded<T>; children: (data: T) => ReactNode }) {
  if (state.data !== undefined) return <>{children(state.data)}</>;
  if (state.error) {
    return (
      <Banner tone="error" action={<Button size="sm" onClick={() => void state.reload()}>{t("Réessayer", "Try again")}</Button>}>
        {errorText(state.error)}
      </Banner>
    );
  }
  return <Loading />;
}

/* ------------------------------------------------------------------ Fields */

export const TEXTAREA = clsx(INPUT, "h-auto resize-y py-2 leading-5");
export const SELECT = clsx(INPUT, "appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23737373%22 stroke-width=%221.75%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[length:16px] bg-[right_10px_center] bg-no-repeat pr-9");

/** A text the owner writes for guests, in both languages. The French may be left empty: guests then read the English. */
export function BiField({ label, hint, value, onChange, rows, id, maxLength }: { label: string; hint?: string; value: Bi; onChange: (value: Bi) => void; rows?: number; id: string; maxLength?: number }) {
  const field = (lang: "en" | "fr") => {
    const common = { id: `${id}-${lang}`, lang, value: value[lang], maxLength, "aria-label": `${label} (${LANGS.find((l) => l.id === lang)?.label})`, onChange: (e: { target: { value: string } }) => onChange({ ...value, [lang]: e.target.value }) };
    return (
      <div className="relative">
        <span aria-hidden className="pointer-events-none absolute left-2.5 top-[9px] text-[10.5px] font-semibold uppercase tracking-[0.06em] text-neutral-400">
          {lang}
        </span>
        {rows ? <textarea {...common} rows={rows} className={clsx(TEXTAREA, "pl-9")} /> : <input {...common} className={clsx(INPUT, "pl-9")} />}
      </div>
    );
  };
  return (
    <div className="mb-4 last:mb-0">
      <p className="mb-1.5 text-[12.5px] font-medium text-neutral-700">{label}</p>
      <div className="grid gap-2">
        {field("en")}
        {field("fr")}
      </div>
      {hint && <p className="mt-1.5 text-[12px] text-neutral-500">{hint}</p>}
    </div>
  );
}

/** Where a code received by email is typed: digits only, large, offered by the phone's keyboard when it knows the code. */
export function CodeInput({ id, value, onChange, digits, autoFocus, disabled }: { id: string; value: string; onChange: (value: string) => void; digits: number; autoFocus?: boolean; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);
  return (
    <input
      ref={ref}
      id={id}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, digits))}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]*"
      maxLength={digits}
      placeholder={"•".repeat(digits)}
      aria-label={t("Code reçu par courriel", "Code received by email")}
      className={clsx(INPUT, "h-12 text-center font-mono text-[22px] font-semibold tracking-[0.4em] placeholder:font-sans placeholder:tracking-[0.3em] placeholder:text-neutral-300")}
    />
  );
}

/** Copies a text, and says so for a moment. */
export function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Button size="sm" icon={copied ? Check : Copy} onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => undefined)}>
      {copied ? t("Copié", "Copied") : (label ?? t("Copier", "Copy"))}
    </Button>
  );
}

/** A moment, said as "3 days ago" with the exact date on hover. */
export function When({ iso, exact }: { iso: string | null | undefined; exact?: boolean }) {
  if (!iso) return <span className="text-neutral-400">—</span>;
  return (
    <time dateTime={iso} title={formatInstant(iso)} className="whitespace-nowrap">
      {exact ? formatInstant(iso) : fromNow(iso)}
    </time>
  );
}

/* ----------------------------------------------------------------- Dialogs */

/** Asks before doing something that cannot be undone, or that someone else will notice. */
export function Confirm({ title, children, confirmLabel, danger, busy, error, onConfirm, onClose }: { title: string; children: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean; error?: AccessError | null; onConfirm: () => void; onClose: () => void }) {
  return (
    <ModalShell
      title={title}
      onClose={onClose}
      onSubmit={onConfirm}
      footer={
        <>
          <Button onClick={onClose}>{t("Annuler", "Cancel")}</Button>
          <Button type="submit" variant="primary" disabled={busy} className={danger ? "!bg-red-600 hover:!bg-red-700" : undefined}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-[13px] leading-5 text-neutral-600">{children}</div>
      {error && (
        <div className="mt-3">
          <ErrorNote error={error} />
        </div>
      )}
    </ModalShell>
  );
}
