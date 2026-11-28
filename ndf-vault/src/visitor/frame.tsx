"use client";

/**
 * What the entrance and the guest's room share: where they are (the address
 * after the #), the page a single task sits on, and the short messages that
 * confirm something was done.
 */
import clsx from "clsx";
import { Check } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { VaultLockup } from "@/components/brand/Brand";
import { t } from "@/lib/i18n";

/* ----------------------------------------------------------------- Routes */

export type VisitorRoute =
  | { view: "enter" }
  | { view: "apply" }
  | { view: "signin" }
  | { view: "key" }
  /** Following a request. The token comes from the link in the email; without one, the token kept on this device is used. */
  | { view: "status"; token: string }
  | { view: "portal"; section: "home" | "questions" | "license" }
  | { view: "portal"; section: "folder"; id: string };

export function visitorRouteToHash(r: VisitorRoute): string {
  if (r.view === "status") return r.token ? `#status-${r.token}` : "#status";
  if (r.view === "portal") return r.section === "home" ? "#portal" : r.section === "folder" ? `#portal-folder-${r.id}` : `#portal-${r.section}`;
  return `#${r.view}`;
}

export function hashToVisitorRoute(hash: string): VisitorRoute {
  const h = hash.replace(/^#/, "");
  if (h === "apply" || h === "signin" || h === "key") return { view: h };
  if (h === "status") return { view: "status", token: "" };
  if (h.startsWith("status-")) return { view: "status", token: h.slice(7) };
  if (h === "portal") return { view: "portal", section: "home" };
  if (h === "portal-questions" || h === "portal-license") return { view: "portal", section: h.slice(7) as "questions" | "license" };
  if (h.startsWith("portal-folder-")) return { view: "portal", section: "folder", id: h.slice(14) };
  return { view: "enter" };
}

/** Where the visitor is, and how to go elsewhere. The address bar follows, so the back button works. */
export function useVisitorRoute(): [VisitorRoute, (route: VisitorRoute) => void] {
  const [route, setRoute] = useState<VisitorRoute>(() => hashToVisitorRoute(typeof window === "undefined" ? "" : window.location.hash));
  useEffect(() => {
    const read = () => setRoute(hashToVisitorRoute(window.location.hash));
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const go = useCallback((next: VisitorRoute) => {
    setRoute(next);
    const hash = visitorRouteToHash(next);
    if (window.location.hash !== hash) window.location.hash = hash;
    window.scrollTo({ top: 0 });
  }, []);
  return [route, go];
}

/** The token that lets this device follow the request it sent. Kept here so that "#status" works without the email link. */
const STATUS_KEY = "ndf-vault-request";
export const statusToken = {
  read(): string {
    try {
      return localStorage.getItem(STATUS_KEY) ?? "";
    } catch {
      return "";
    }
  },
  write(token: string): void {
    try {
      if (token) localStorage.setItem(STATUS_KEY, token);
      else localStorage.removeItem(STATUS_KEY);
    } catch {
      /* storage refused: the link in the email still works */
    }
  },
};

/* ----------------------------------------------------------------- Toasts */

const ToastCtx = createContext<(message: string) => void>(() => undefined);

/** Shows a short confirmation at the bottom of the screen. */
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((message: string) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: Date.now(), message });
    timer.current = setTimeout(() => setToast(null), 4500);
  }, []);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return (
    <ToastCtx.Provider value={notify}>
      {children}
      {toast && (
        <div key={toast.id} role="status" data-toast className="fixed bottom-5 left-1/2 z-[120] flex max-w-[calc(100vw-32px)] -translate-x-1/2 animate-rise items-center gap-2.5 rounded-xl bg-ink px-4 py-3 text-[13px] font-medium text-white shadow-modal">
          <Check className="size-4 shrink-0 text-emerald-400" strokeWidth={2.25} />
          {toast.message}
        </div>
      )}
    </ToastCtx.Provider>
  );
}

/* ------------------------------------------------------------------ Pages */

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;

/**
 * The page one task of the entrance sits on: the lockup, one card, one thing
 * to do. `wide` is for a card that holds a form with several fields.
 */
export function VisitorPage({ icon: Icon, title, lead, children, footer, wide, back }: { icon?: IconType; title: string; lead?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean; back?: { label: string; onClick: () => void } }) {
  return (
    <div className="relative flex min-h-full flex-col items-center bg-subtle px-4 py-10">
      {/* Whoever cannot read the page must be able to change its language before anything else. */}
      <LanguageSwitch className="absolute right-4 top-4" />
      <div className="my-auto flex w-full flex-col items-center">
        <div className="mb-8">
          <VaultLockup />
        </div>
        <main id="visitor-main" className={clsx("w-full rounded-2xl border border-line bg-white p-6 shadow-menu sm:p-7", wide ? "max-w-[560px]" : "max-w-[420px]")}>
          {Icon && (
            <span className="flex size-11 items-center justify-center rounded-xl bg-ink text-white">
              <Icon className="size-5" strokeWidth={1.75} />
            </span>
          )}
          <h1 className={clsx("text-[20px] font-semibold tracking-[-0.02em] text-ink", Icon && "mt-5")}>{title}</h1>
          {lead && <div className="mt-1.5 text-[13.5px] leading-[21px] text-neutral-600">{lead}</div>}
          <div className="mt-6">{children}</div>
        </main>
        {(back || footer) && (
          <div className="mt-5 flex w-full max-w-[420px] flex-col items-center gap-2 text-center text-[12.5px] text-neutral-500">
            {back && (
              <button type="button" onClick={back.onClick} className="font-medium text-neutral-600 underline-offset-2 hover:text-ink hover:underline">
                {back.label}
              </button>
            )}
            {footer}
          </div>
        )}
        <p className="mt-8 text-[11.5px] text-neutral-400">{t("Confidentiel · chaque accès est consigné", "Confidential · every access is logged")}</p>
      </div>
    </div>
  );
}

export const LINK = "font-medium text-neutral-600 underline-offset-2 hover:text-ink hover:underline";

/** Memoizes a value that depends on the language as well as on the usual things. */
export function useStable<T>(make: () => T, deps: unknown[]): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(make, deps);
}
