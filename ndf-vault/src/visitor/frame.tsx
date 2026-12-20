"use client";

/**
 * What the entrance and the guest's room share: where they are (the address
 * after the #), the page a single task sits on, and the short messages that
 * confirm something was done.
 */
import clsx from "clsx";
import { Check, Hourglass, ScrollText, UserCheck } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { VaultLockup } from "@/components/brand/Brand";
import { getLang, t } from "@/lib/i18n";
import { CONNECTED } from "@/lib/access/provider";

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

/** The home page of the public site, in each language. */
const SITE_HOME = { en: "https://www.ndf5.com/", fr: "https://www.ndf5.com/index.fr.html" } as const;

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;

/**
 * The page one task of the entrance sits on: the lockup, one card, one thing
 * to do. `wide` is for a card that holds a form with several fields.
 */
export function VisitorPage({ icon: Icon, title, lead, children, footer, wide, back }: { icon?: IconType; title: string; lead?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean; back?: { label: string; onClick: () => void } }) {
  // What the room is, said once beside every screen of the entrance: three things that are true of it, not a promise.
  const assurances: [IconType, string, string][] = [
    [UserCheck, t("Sur invitation", "By invitation"), t("Chaque accès est accordé par le propriétaire, personne par personne.", "Each access is granted by the owner, person by person.")],
    [Hourglass, t("Pour un temps donné", "For a set time"), t("Une licence dit jusqu’où elle va, et jusqu’à quand.", "A license says how far it goes, and until when.")],
    [ScrollText, t("Tout est consigné", "Everything is on record"), t("Chaque document ouvert est inscrit au journal, au nom de la personne qui l’ouvre.", "Each document opened is written to the log, under the name of whoever opens it.")],
  ];
  return (
    <div data-entrance className="relative flex min-h-full flex-col bg-[#0B0806] lg:flex-row">
      {/* The ground around the card is the site's own: near-black, with its gold rising from a corner. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(75%_65%_at_100%_100%,rgba(197,160,101,0.30)_0%,rgba(197,160,101,0.09)_42%,transparent_72%)]" />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_40%_at_100%_0%,rgba(197,160,101,0.16)_0%,transparent_70%)]" />
      {/* The brand's own ground, as on the site: dark, with its warm gold. Beside the form on a wide screen, a band above it on a narrow one. */}
      <aside data-entrance-brand className="relative shrink-0 overflow-hidden bg-[#0B0806] text-white lg:flex lg:w-[42%] lg:max-w-[560px] lg:flex-col lg:justify-between">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_70%_at_0%_0%,rgba(197,160,101,0.20)_0%,rgba(197,160,101,0.05)_45%,transparent_72%)]" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#C5A065]/80 to-transparent lg:inset-x-auto lg:inset-y-0 lg:right-0 lg:h-auto lg:w-px lg:bg-gradient-to-b" />
        <div className="relative flex items-center justify-between px-5 py-4 lg:px-12 lg:pt-12">
          {/* The mark leads back to the site the visitor came from, on its French side for whoever reads French. */}
          <a
            data-site-home
            href={SITE_HOME[getLang()]}
            {...(CONNECTED ? {} : { target: "_blank", rel: "noopener noreferrer" })}
            aria-label={t("Retour au site de NDF5 Productions", "Back to the NDF5 Productions website")}
            title={t("Retour au site de NDF5 Productions", "Back to the NDF5 Productions website")}
            className="-m-2 rounded-lg p-2 transition-opacity duration-150 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C5A065]"
          >
            <VaultLockup onDark />
          </a>
          {/* Whoever cannot read the page must be able to change its language before anything else. */}
          <LanguageSwitch onDark className="lg:hidden" />
        </div>
        <div className="relative hidden px-12 lg:block">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#C5A065]">NDF5 Productions</p>
          <p className="mt-4 max-w-[400px] text-[32px] font-light leading-[1.18] tracking-[-0.025em] text-white">{t("Salle de documents confidentielle", "Confidential document room")}</p>
          <ul className="mt-10 max-w-[380px] space-y-6">
            {assurances.map(([Mark, name, says]) => (
              <li key={name} className="flex gap-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-[#C5A065]/35 text-[#C5A065]">
                  <Mark className="size-4" strokeWidth={1.5} />
                </span>
                <span>
                  <span className="block text-[13.5px] font-medium text-white">{name}</span>
                  <span className="mt-0.5 block text-[12.5px] leading-[19px] text-white/60">{says}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative hidden px-12 pb-10 text-[11.5px] tracking-[0.02em] text-white/40 lg:block">{t("Confidentiel · chaque accès est consigné", "Confidential · every access is logged")}</p>
      </aside>
      <div className="relative flex min-h-0 flex-1 flex-col items-center px-4 py-8 lg:overflow-y-auto lg:py-12">
        <LanguageSwitch onDark className="absolute right-5 top-5 max-lg:hidden" />
      <div className="my-auto flex w-full flex-col items-center">
        <main id="visitor-main" className={clsx("relative w-full rounded-2xl border border-[#C5A065]/70 bg-white p-6 shadow-[0_30px_90px_-24px_rgba(0,0,0,0.9),0_0_0_6px_rgba(197,160,101,0.10),0_0_70px_-12px_rgba(197,160,101,0.38)] sm:p-8", wide ? "max-w-[560px]" : "max-w-[440px]")}>
          <span aria-hidden className="pointer-events-none absolute inset-x-8 top-0 h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#C5A065] to-transparent" />
          {Icon && (
            <span className="flex size-11 items-center justify-center rounded-xl bg-[#0B0806] text-[#C5A065]">
              <Icon className="size-5" strokeWidth={1.75} />
            </span>
          )}
          <h1 className={clsx("text-[20px] font-semibold tracking-[-0.02em] text-ink", Icon && "mt-5")}>{title}</h1>
          {lead && <div className="mt-1.5 text-[13.5px] leading-[21px] text-neutral-600">{lead}</div>}
          <div className="mt-6">{children}</div>
        </main>
        {(back || footer) && (
          <div data-entrance-links className="mt-5 flex w-full max-w-[420px] flex-col items-center gap-2 text-center text-[12.5px] text-white/55 [&_a:hover]:text-[#C5A065] [&_a]:text-white/75 [&_button:enabled:hover]:text-[#C5A065] [&_button:enabled]:text-white/75">
            {back && (
              <button type="button" onClick={back.onClick} className="font-medium underline-offset-2 hover:underline">
                {back.label}
              </button>
            )}
            {footer}
          </div>
        )}
        <p className="mt-8 text-[11.5px] text-white/40 lg:hidden">{t("Confidentiel · chaque accès est consigné", "Confidential · every access is logged")}</p>
      </div>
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
