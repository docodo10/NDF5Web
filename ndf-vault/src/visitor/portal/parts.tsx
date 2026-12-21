"use client";

/**
 * The pieces the screens of the guest's room are built from: the bar across
 * the top, a list of folders, a list of documents, the search box.
 *
 * Laid out for a phone first: one column, rows a thumb can hit, nothing
 * that needs a pointer to be discovered. Wider screens get more on a line,
 * never a different order.
 */
import clsx from "clsx";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { ArrowUpRight, ChevronDown, ChevronRight, Download, House, IdCard, LoaderCircle, Lock, LogOut, MessageCircleQuestionMark, Search, X } from "lucide-react";
import { FolderIcon } from "@phosphor-icons/react";
import { Fragment, type ReactNode } from "react";
import type { Me, Protection, RoomDocument, RoomFolder } from "@/access/contract";
import { Badge, FieldError } from "@/components/access/kit";
import { VaultLockup } from "@/components/brand/Brand";
import { INPUT } from "@/components/dialog-kit";
import { FileIcon } from "@/components/files/FileTable";
import { MENU_CONTENT, MENU_ITEM, MENU_SEPARATOR } from "@/components/files/menu-styles";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { IconButton } from "@/components/ui";
import { formatDay, formatInstant, ROOM_PROTECTION } from "@/lib/access/texts";
import { count, formatSize, KIND_LABEL } from "@/lib/format";
import { t } from "@/lib/i18n";
import { siteHome } from "@/lib/site";
import type { VisitorRoute } from "../frame";
import { folderRoute, HOME, usePortal } from "./context";
import { documentName, folderName } from "./room";

/** The width every screen of the room keeps to, so that the bar and the page line up. */
export const PAGE = "mx-auto w-full max-w-[1040px] px-4 sm:px-6";

/** A field of the room. On a phone the text is large enough that the browser does not zoom in when the field is touched. */
export const FIELD = clsx(INPUT, "max-sm:h-10 max-sm:text-[16px]");

/** A field with its label above, what it is for below, and what the server found wrong with it. */
export function LabeledField({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div className="mb-4 last:mb-0">
      <label htmlFor={id} className="mb-1.5 block text-[12.5px] font-medium text-neutral-700">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-[12px] leading-[17px] text-neutral-500">
          {hint}
        </p>
      )}
      <FieldError>{error}</FieldError>
    </div>
  );
}

/* --------------------------------------------------------------- Top bar */

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "·";
  const first = Array.from(words[0])[0] ?? "";
  const last = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? "") : "";
  return (first + last).toUpperCase();
}

type Section = Extract<VisitorRoute, { view: "portal" }>["section"];

/** The bar across the top: where the guest is, the language, and who they are signed in as. */
export function TopBar({ me, section, go, onSignOut }: { me: Me; section: Section | null; go: (route: VisitorRoute) => void; onSignOut: () => void }) {
  const name = me.person.name || me.person.email;
  const item = (id: string, current: boolean, icon: ReactNode, label: string, onSelect: () => void) => (
    <Dropdown.Item data-menu={id} aria-current={current ? "page" : undefined} className={clsx(MENU_ITEM, "max-sm:h-10")} onSelect={onSelect}>
      {icon}
      {label}
      {current && <span aria-hidden className="ml-auto size-1.5 rounded-full bg-ink" />}
    </Dropdown.Item>
  );
  const icon = "size-4 text-neutral-500";
  return (
    <header data-portal-bar className="relative shrink-0 bg-[#0B0806]">
      {/* The same ground as the entrance, and its line of gold: the room is one place, from the door in. */}
      <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#C5A065]/60 to-transparent" />
      <div className={clsx(PAGE, "flex h-14 items-center gap-2")}>
        {/* The mark leads back to the site, in another tab: the room stays open behind it. The room's own home is in the account menu. */}
        <a data-site-home href={siteHome()} target="_blank" rel="noopener noreferrer" aria-label={t("Site de NDF5 Productions (nouvel onglet)", "NDF5 Productions website (new tab)")} title={t("Site de NDF5 Productions", "NDF5 Productions website")} className="-ml-1.5 flex h-9 items-center rounded-md px-1.5 transition-opacity duration-150 hover:opacity-80">
          <VaultLockup onDark />
        </a>
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
          <LanguageSwitch className="!h-9" />
          <Dropdown.Root>
            <Dropdown.Trigger asChild>
              <button
                type="button"
                data-account-menu
                aria-label={t(`Menu du compte : ${name}`, `Account menu: ${name}`)}
                className="flex h-9 items-center gap-2 rounded-lg pl-1 pr-1.5 transition-colors duration-150 hover:bg-white/10 data-[state=open]:bg-white/10"
              >
                <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full border border-[#C5A065]/50 bg-white/5 text-[10.5px] font-semibold tracking-wide text-[#E8D5B0]">
                  {initials(name)}
                </span>
                <span className="max-w-[180px] truncate text-[13px] font-medium text-white max-sm:hidden">{name}</span>
                <ChevronDown className="size-4 shrink-0 text-white/60" strokeWidth={1.75} />
              </button>
            </Dropdown.Trigger>
            <Dropdown.Portal>
              <Dropdown.Content align="end" sideOffset={6} collisionPadding={12} className={clsx(MENU_CONTENT, "w-[252px] max-w-[calc(100vw-24px)]")}>
                <Dropdown.Label className="px-2.5 pb-2 pt-1.5">
                  <span data-account-name className="block truncate text-[13px] font-medium text-ink">
                    {me.person.name || t("Invité", "Guest")}
                  </span>
                  <span data-account-email className="block truncate text-[12px] text-neutral-500">
                    {me.person.email}
                  </span>
                </Dropdown.Label>
                <Dropdown.Separator className={MENU_SEPARATOR} />
                {item("home", section === "home" || section === "folder", <House className={icon} strokeWidth={1.75} />, t("Accueil", "Home"), () => go(HOME))}
                {item("license", section === "license", <IdCard className={icon} strokeWidth={1.75} />, t("Ma licence", "My license"), () => go({ view: "portal", section: "license" }))}
                {item("questions", section === "questions", <MessageCircleQuestionMark className={icon} strokeWidth={1.75} />, t("Questions", "Questions"), () => go({ view: "portal", section: "questions" }))}
                <Dropdown.Separator className={MENU_SEPARATOR} />
                {item("site", false, <ArrowUpRight className={icon} strokeWidth={1.75} />, t("Retour au site ndf5.com", "Back to ndf5.com"), () => void window.open(siteHome(), "_blank", "noopener,noreferrer"))}
                {item("signout", false, <LogOut className={icon} strokeWidth={1.75} />, t("Se déconnecter", "Sign out"), onSignOut)}
              </Dropdown.Content>
            </Dropdown.Portal>
          </Dropdown.Root>
        </div>
      </div>
    </header>
  );
}

/* ----------------------------------------------------------------- Titles */

export function Section({ title, aside, children, ...rest }: { title: string; aside?: ReactNode; children: ReactNode } & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <section className="space-y-3" {...rest}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
        {aside && <span className="shrink-0 text-[12.5px] tabular-nums text-neutral-500">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

export interface Crumb {
  label: string;
  onClick?: () => void;
}

/** Where this page sits in the room. Each step back is tall enough for a thumb. */
export function Crumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label={t("Fil d’Ariane", "Breadcrumb")}>
      <ol className="-my-1.5 flex flex-wrap items-center gap-x-1 text-[13px]">
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <Fragment key={`${i}-${c.label}`}>
              {i > 0 && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-neutral-300" strokeWidth={2} />}
              <li className="flex min-h-9 min-w-0 items-center">
                {c.onClick ? (
                  <button type="button" onClick={c.onClick} className="-mx-1 flex min-h-9 items-center rounded px-1 text-neutral-500 transition-colors duration-150 hover:text-ink">
                    {c.label}
                  </button>
                ) : (
                  <span aria-current={last ? "page" : undefined} className={clsx("truncate", last ? "font-medium text-ink" : "text-neutral-500")}>
                    {c.label}
                  </span>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

/** The title of a page of the room, with what leads back above it. */
export function PageTitle({ crumbs, title, lead, actions }: { crumbs?: Crumb[]; title: ReactNode; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <div>
      {crumbs && crumbs.length > 0 && (
        <div className="mb-2">
          <Crumbs items={crumbs} />
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.02em] text-ink sm:text-[26px]">{title}</h1>
          {lead && <p className="mt-1.5 max-w-[640px] text-[13.5px] leading-[21px] text-neutral-500">{lead}</p>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

/** The small dark label on what is new since the last visit. Drawn here rather than with the kit's badge, whose white ground wins over its dark tone. */
export function NewMark({ children }: { children: ReactNode }) {
  return (
    <span data-new className="inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-md bg-ink px-2 text-[11.5px] font-medium text-white">
      {children}
    </span>
  );
}

/* ---------------------------------------------------------------- Folders */

/** Folders as an index to read down: the number, the name, how much each one leads to. */
export function FolderList({ folders, label }: { folders: RoomFolder[]; label: string }) {
  const { tree, go } = usePortal();
  return (
    <ul aria-label={label} className="overflow-hidden rounded-xl border border-line bg-white shadow-xs">
      {folders.map((f) => {
        const documents = tree.count(f.id);
        const subfolders = tree.children(f.id).length;
        const fresh = tree.freshCount(f.id);
        return (
          <li key={f.id} className="border-t border-hair first:border-t-0">
            <button type="button" data-folder={f.id} onClick={() => go(folderRoute(f.id))} className="flex min-h-[60px] w-full items-center gap-3 px-3 py-2.5 text-left transition-colors duration-150 hover:bg-subtle sm:px-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-fill text-neutral-700">
                {f.index ? <span className="text-[13px] font-semibold tabular-nums">{f.index}</span> : <FolderIcon weight="fill" className="size-[19px]" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-ink">{folderName(f)}</span>
                <span className="block truncate text-[12.5px] text-neutral-500">
                  {f.code ? `${f.code} · ` : ""}
                  {count(documents, "document")}
                  {subfolders > 0 && ` · ${t(count(subfolders, "sous-dossier"), count(subfolders, "subfolder"))}`}
                </span>
              </span>
              {fresh > 0 && <NewMark>{t(`${fresh} ${fresh > 1 ? "nouveaux" : "nouveau"}`, `${fresh} new`)}</NewMark>}
              <ChevronRight aria-hidden className="size-4 shrink-0 text-neutral-400" strokeWidth={1.75} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/* -------------------------------------------------------------- Documents */

/** What a protection means to the person reading, in one line. */
export function protectionHint(protection: Protection): string {
  switch (protection) {
    case "standard":
      return t("S’ouvre ici et peut être téléchargé.", "Opens here and can be downloaded.");
    case "view":
      return t("Se lit ici, à l’écran. Ne peut pas être téléchargé.", "Read here, on screen. Cannot be downloaded.");
    case "high":
      return t("Se lit ici, une bande à la fois. Ne peut pas être téléchargé.", "Read here, one band at a time. Cannot be downloaded.");
  }
}

export function ProtectionBadge({ protection }: { protection: Protection }) {
  return (
    <Badge title={protectionHint(protection)}>
      {protection !== "standard" && <Lock aria-hidden className="size-3" strokeWidth={2} />}
      {ROOM_PROTECTION[protection]}
    </Badge>
  );
}

const Spinner = ({ className, strokeWidth }: { className?: string; strokeWidth?: number }) => <LoaderCircle className={clsx(className, "animate-spin")} strokeWidth={strokeWidth} />;

function DocumentRow({ doc, listIds, showFolder }: { doc: RoomDocument; listIds: string[]; showFolder: boolean }) {
  const { room, tree, docs, go } = usePortal();
  const full = documentName(doc);
  const opening = docs.opening === doc.id;
  const downloading = docs.downloading === doc.id;
  const path = showFolder ? tree.path(doc.folderId) : [];
  const folder = path[path.length - 1];
  return (
    <li
      data-doc={doc.id}
      data-doc-protection={doc.protection}
      aria-busy={opening || undefined}
      className="group relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-t border-hair px-3 py-3 transition-colors duration-150 first:border-t-0 hover:bg-subtle sm:grid-cols-[auto_minmax(0,1fr)_136px_auto] sm:px-4"
    >
      <span className="row-span-2 self-start sm:row-span-1 sm:self-center">
        <FileIcon kind={doc.kind} />
      </span>
      <div className="min-w-0">
        <div className="flex min-w-0 items-start gap-2">
          {/* The whole row opens the document: the name is the button, stretched over the row. */}
          <button
            type="button"
            data-open={doc.id}
            onClick={() => docs.open(doc.id, listIds)}
            aria-label={t(`Ouvrir ${full}`, `Open ${full}`)}
            className="min-w-0 text-left text-[14px] font-medium leading-5 text-ink before:absolute before:inset-0 before:content-[''] focus-visible:outline-none focus-visible:before:outline-2 focus-visible:before:-outline-offset-2 focus-visible:before:outline-ink"
          >
            <span className="line-clamp-2 break-words sm:line-clamp-1">{doc.name}</span>
          </button>
          {room.fresh.includes(doc.id) && <NewMark>{t("Nouveau", "New")}</NewMark>}
        </div>
        {/* No page count: the vault records one page for every uploaded file, whatever it holds. */}
        <p className="mt-0.5 text-[12.5px] leading-[18px] text-neutral-500">
          <span className={opening ? "max-sm:hidden" : undefined}>
            {KIND_LABEL[doc.kind]} · {formatSize(doc.size)} ·{" "}
            <time dateTime={doc.updatedAt} title={formatInstant(doc.updatedAt)}>
              {t(`Mis à jour le ${formatDay(doc.updatedAt)}`, `Updated ${formatDay(doc.updatedAt)}`)}
            </time>
          </span>
          {downloading && docs.preparing && (
            <span data-preparing role="status" className="block font-medium text-ink">
              {t(`Préparation de votre copie à votre nom… page ${docs.preparing.done} sur ${docs.preparing.total}`, `Preparing your copy with your name… page ${docs.preparing.done} of ${docs.preparing.total}`)}
            </span>
          )}
          {/* On a phone there is no "Open" button to say it: the line under the name does. */}
          {opening && (
            <span aria-hidden className="font-medium text-ink sm:hidden">
              {t("Ouverture…", "Opening…")}
            </span>
          )}
        </p>
        {folder && (
          <p className="mt-0.5 flex min-w-0 text-[12.5px] leading-[18px] text-neutral-500">
            <button type="button" onClick={() => go(folderRoute(folder.id))} className="relative z-10 -my-1 min-w-0 truncate py-1 text-left underline-offset-2 hover:text-ink hover:underline">
              {t("Dans", "In")} {path.map((f) => (f.index ? `${f.index} ${folderName(f)}` : folderName(f))).join(" › ")}
            </button>
          </p>
        )}
      </div>
      <div className="col-start-2 row-start-2 mt-1.5 justify-self-start sm:col-start-3 sm:row-start-1 sm:mt-0">
        <ProtectionBadge protection={doc.protection} />
      </div>
      <div className="col-start-3 row-span-2 row-start-1 flex items-center justify-end gap-1 sm:col-start-4 sm:row-span-1 sm:w-[156px] sm:gap-1.5">
        {doc.protection === "standard" && (
          <IconButton
            icon={downloading ? Spinner : Download}
            label={doc.kind === "docx" ? t(`Télécharger ${full} en PDF`, `Download ${full} as PDF`) : t(`Télécharger ${full}`, `Download ${full}`)}
            variant="ghost"
            data-download={doc.id}
            aria-busy={downloading || undefined}
            onClick={() => docs.download(doc.id)}
            className="relative z-10"
          />
        )}
        {/* What shows that the row can be opened. Not a control of its own: a click here lands on the row. */}
        <span aria-hidden className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-white px-3 text-[12.5px] font-medium text-neutral-800 shadow-xs transition-colors duration-150 group-hover:border-neutral-300 max-sm:hidden">
          {opening && <LoaderCircle className="size-3.5 animate-spin" strokeWidth={2} />}
          {opening ? t("Ouverture…", "Opening…") : t("Ouvrir", "Open")}
        </span>
        <span aria-hidden className="flex size-6 items-center justify-center text-neutral-400 sm:hidden">
          {opening ? <LoaderCircle className="size-4 animate-spin" strokeWidth={2} /> : <ChevronRight className="size-4" strokeWidth={1.75} />}
        </span>
      </div>
      {opening && (
        <span role="status" className="sr-only">
          {t(`Ouverture de ${full}…`, `Opening ${full}…`)}
        </span>
      )}
    </li>
  );
}

/**
 * Documents, one to a row: its name, what it is, how it is protected, and
 * one thing to do with it, which is to open it. `showFolder` adds where each
 * one is filed, for lists that gather documents from several folders.
 */
export function DocumentList({ documents, label, showFolder = false }: { documents: RoomDocument[]; label: string; showFolder?: boolean }) {
  const listIds = documents.map((d) => d.id);
  return (
    <ul aria-label={label} className="overflow-hidden rounded-xl border border-line bg-white shadow-xs">
      {documents.map((d) => (
        <DocumentRow key={d.id} doc={d} listIds={listIds} showFolder={showFolder} />
      ))}
    </ul>
  );
}

/* ----------------------------------------------------------------- Search */

/** Looks for a document by its name, across everything the license opens. */
export function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const label = t("Rechercher un document par son nom", "Search for a document by name");
  return (
    <div role="search" className="relative sm:max-w-[440px]">
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" strokeWidth={1.75} />
      <input
        id="room-search"
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            onChange("");
          }
        }}
        placeholder={label}
        aria-label={label}
        className={clsx(FIELD, "pl-9 pr-10")}
      />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label={t("Effacer la recherche", "Clear the search")} className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-neutral-400 transition-colors duration-150 hover:bg-fill hover:text-ink">
          <X className="size-4" strokeWidth={1.75} />
        </button>
      )}
    </div>
  );
}
