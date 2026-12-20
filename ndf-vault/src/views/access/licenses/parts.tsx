"use client";

/**
 * Small pieces the license screens share: what a license allows as a list
 * of facts, the truth about whether an email really leaves, and a way to
 * know how much room a block has.
 */
import clsx from "clsx";
import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import type { LicenseTerms } from "@/access/contract";
import { Banner, Fact } from "@/components/access/kit";
import { useAccess, useLoad, useOwnerApi } from "@/lib/access/provider";
import { levelHint, levelLabel, ROOM_PROTECTION } from "@/lib/access/texts";
import { folderLabel } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useVault } from "@/lib/store";
import { TermsEditor } from "../parts/TermsEditor";
import { agreementsText, idleText } from "./words";

/* ------------------------------------------------------------------- Mail */

/**
 * What happens to a message the console "sends":
 * "demo" the page is its own server, nothing leaves this browser;
 * "recorded" a real server without a mail service: written down, not sent;
 * "sent" really sent; "unknown" the server has not said yet.
 */
export type MailDelivery = "demo" | "recorded" | "sent" | "unknown";

/** Finds out, once, whether emails really leave: the screens must not promise a message that goes nowhere. */
export function useMailDelivery(): MailDelivery {
  const { mode } = useAccess();
  const api = useOwnerApi();
  // The demonstration never sends anything: no need to ask.
  const readiness = useLoad(async () => (mode === "demo" ? null : (await api.admin.overview()).readiness), [mode]);
  if (mode === "demo") return "demo";
  if (!readiness.data) return "unknown";
  return readiness.data.mail ? "sent" : "recorded";
}

/** Under a "tell them by email" choice: where the message really goes, when it is not to the person. Nothing when emails are sent. */
export function MailNote({ delivery }: { delivery: MailDelivery }) {
  if (delivery === "demo") {
    return <Banner tone="info">{t("Démonstration : aucun courriel n’est envoyé. Le message s’affichera sous « Courriels », où vous pourrez le lire.", "Demonstration: no email is sent. The message will appear under “Mail”, where you can read it.")}</Banner>;
  }
  if (delivery === "recorded") {
    return <Banner tone="warn">{t("Aucun service de courriel n’est connecté : le message sera consigné sous « Courriels », mais personne ne le recevra.", "No mail service is connected: the message will be recorded under “Mail”, but nobody will receive it.")}</Banner>;
  }
  return null;
}

/** The end of a toast after something the holder was to be told about. Says nothing when it is not known whether mail leaves. */
export function toldSuffix(delivery: MailDelivery): string {
  switch (delivery) {
    case "demo":
      return t(" Démonstration : le courriel n’est pas envoyé, il est sous « Courriels ».", " Demonstration: the email is not sent, it is under “Mail”.");
    case "recorded":
      return t(" Aucun service de courriel n’est connecté : le message est consigné sous « Courriels », sans être envoyé.", " No mail service is connected: the message is recorded under “Mail”, not sent.");
    case "sent":
      return t(" Un courriel part vers son titulaire.", " An email is on its way to its holder.");
    default:
      return "";
  }
}

/* ------------------------------------------------------------------ Terms */

/** The folders a license opens, by name. */
export function useFolderNames(): (ids: string[]) => string {
  const { folders } = useVault();
  return (ids) => {
    if (ids.includes("*")) return t("Tous les dossiers", "All folders");
    const names = ids.map((id) => {
      const folder = folders.find((f) => f.id === id);
      // A folder deleted from the vault since: the license still lists it, and it opens nothing.
      return folder ? folderLabel(folder) : t("(dossier supprimé)", "(deleted folder)");
    });
    return names.length ? names.join(", ") : t("Aucun", "None");
  };
}

/**
 * Draws the arrow of every dropdown inside the block that carries it. The
 * kit's `SELECT` means to draw one, but writes its picture with spaces in it,
 * which cuts the class name in pieces: nothing is drawn, and a dropdown looks
 * like a box to type in. This is the same picture, written without spaces.
 */
export const SELECT_ARROWS =
  "[&_select]:bg-[url(data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2716%27%20height=%2716%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23737373%27%20stroke-width=%271.75%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27m6%209%206%206%206-6%27/%3E%3C/svg%3E)]";

/**
 * The shared form for what a license allows, with three things held in place
 * from outside, the form itself being shared and left as it is.
 * Its dropdowns get their arrow (see above).
 * Its two "number of days" boxes are meant to be narrow, but the full-width
 * rule of an input comes later in the stylesheet and wins, which squeezes the
 * choice beside each box ("A number of days" or none) down to nothing: their
 * width is set here.
 * And the last field of each of its rows loses its bottom margin, which
 * leaves "Devices at once" stuck under the hint of the deadline: the margin
 * is given back.
 */
export function TermsForm(props: ComponentProps<typeof TermsEditor>) {
  return (
    <div className={clsx(SELECT_ARROWS, "[&_input[id$=-days]]:!w-20 [&_input[id$=-within]]:!w-20 [&_[data-terms-editor]>.grid>label:last-child]:!mb-4")}>
      <TermsEditor {...props} />
    </div>
  );
}

/** What a license allows, fact by fact, in the words of the form that edits it. */
export function TermsFacts({ terms }: { terms: LicenseTerms }) {
  const folderNames = useFolderNames();
  return (
    <dl data-terms-facts>
      <Fact label={t("Niveau", "Level")}>
        {levelLabel(terms.level)}
        <span className="block text-[12px] font-normal text-neutral-500">{levelHint(terms.level)}</span>
      </Fact>
      <Fact label={t("Dossiers ouverts", "Folders opened")}>{folderNames(terms.folders)}</Fact>
      <Fact label={t("Protection des documents", "Document protection")}>{ROOM_PROTECTION[terms.protection]}</Fact>
      <Fact label={t("Téléchargement", "Downloads")}>{terms.allowDownload ? t("Permis, pour les documents qui le permettent", "Allowed, for documents that allow it") : t("Non permis", "Not allowed")}</Fact>
      <Fact label={t("Appareils en même temps", "Devices at once")}>{terms.maxDevices}</Fact>
      <Fact label={t("Déconnexion après inactivité", "Sign out when idle for")}>{idleText(terms.idleMinutes)}</Fact>
      <Fact label={t("À accepter avant d’entrer", "To accept before entering")}>{agreementsText(terms)}</Fact>
    </dl>
  );
}

/* ----------------------------------------------------------------- Layout */

/**
 * On a phone, the small buttons inside the block that carries this grow from
 * 32 to 36 pixels: a thumb needs that much. It reaches the kit's own small
 * buttons too (copy, try again, the second-level tabs), which are shared and
 * cannot be changed here.
 */
export const TAP = "[&_button.h-8]:max-sm:h-9";

/**
 * Whether a block is narrower than `limit` pixels. A table that does not fit
 * becomes a list of cards; what decides is the room the block really has
 * (the menu beside it can be open or closed), not the width of the window.
 */
export function useNarrow<T extends HTMLElement>(limit: number): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.innerWidth < limit);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setNarrow(el.clientWidth < limit);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [limit]);
  return [ref, narrow];
}

/** A choice among a few, each with a sentence that says what it does. One is always chosen. */
export function ChoiceCard({ id, name, checked, onChange, title, children, disabled }: { id: string; name: string; checked: boolean; onChange: () => void; title: string; children?: ReactNode; disabled?: boolean }) {
  return (
    <label htmlFor={id} className={clsx("flex cursor-pointer items-start gap-3 rounded-[10px] border px-3 py-2.5 transition-colors duration-150", checked ? "border-ink bg-white" : "border-line bg-white hover:border-neutral-300", disabled && "cursor-not-allowed opacity-50")}>
      <input id={id} type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} className="mt-[3px] size-4 shrink-0 accent-black" />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-ink">{title}</span>
        {children && <span className="mt-0.5 block text-[12.5px] leading-[18px] text-neutral-500">{children}</span>}
      </span>
    </label>
  );
}

/** A switch with its sentence, for the choices inside a dialog. */
export function Tick({ id, checked, onChange, children, disabled }: { id: string; checked: boolean; onChange: (on: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label htmlFor={id} className={clsx("flex min-h-9 cursor-pointer items-start gap-2.5 py-1.5 text-[13px] leading-5 text-ink", disabled && "cursor-not-allowed opacity-50")}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-black" />
      <span className="min-w-0">{children}</span>
    </label>
  );
}
