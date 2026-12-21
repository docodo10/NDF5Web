"use client";

import clsx from "clsx";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { Activity, ArrowUpRight, Bell, ChevronDown, ChevronRight, CircleHelp, CloudUpload, DoorOpen, LockKeyhole, LogOut, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, ShieldAlert } from "lucide-react";
import {
  ArchiveIcon,
  ClockIcon,
  FilesIcon,
  FolderIcon,
  FolderOpenIcon,
  GearSixIcon,
  HouseIcon,
  KanbanIcon,
  LockSimpleIcon,
  PulseIcon,
  StarIcon,
  UsersIcon,
  type Icon as PhosphorIcon,
  IdentificationBadgeIcon,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useVault } from "@/lib/store";
import { t } from "@/lib/i18n";
import { siteHome } from "@/lib/site";
import type { Folder, Route } from "@/lib/types";
import { CURRENT_USER_ID, USERS } from "@/lib/sample-data";
import { storageUsage } from "@/lib/db";
import { folderPath, formatSize } from "@/lib/format";
import type { Notice } from "@/lib/notices";
import { pickedFromDrop, type Picked } from "@/lib/uploads";
import { AppWatermark, Ndf5Logo, VaultLockup } from "./brand/Brand";
import { Avatar, IconButton, Kbd } from "./ui";
import { useFolderDrop } from "./files/drop";
import { LanguageSwitch } from "./LanguageSwitch";
import { useAccess, useSession } from "@/lib/access/provider";
import { InfoPanel } from "./files/InfoPanel";
import { MENU_CONTENT, MENU_ITEM, MENU_SEPARATOR } from "./files/menu-styles";

// Navigation uses filled icons, as in the dashboard reference; actions elsewhere stay outlined.
const NAV: { view: Route["view"]; label: string; icon: PhosphorIcon }[] = [
  { view: "home", get label() { return t("Accueil", "Home"); }, icon: HouseIcon },
  { view: "files", get label() { return t("Tous les fichiers", "All files"); }, icon: FilesIcon },
  { view: "projects", get label() { return t("Tous les projets", "All projects"); }, icon: KanbanIcon },
  { view: "private", get label() { return t("Fichiers privés", "Private files"); }, icon: LockSimpleIcon },
  { view: "shared", get label() { return t("Partagés avec moi", "Shared with me"); }, icon: UsersIcon },
  { view: "favorites", get label() { return t("Favoris", "Favorites"); }, icon: StarIcon },
  { view: "recent", get label() { return t("Fichiers récents", "Recent files"); }, icon: ClockIcon },
  { view: "archived", get label() { return t("Fichiers archivés", "Archived files"); }, icon: ArchiveIcon },
  { view: "access", get label() { return t("Accès", "Access"); }, icon: IdentificationBadgeIcon },
  { view: "activity", get label() { return t("Activité", "Activity"); }, icon: PulseIcon },
  { view: "preferences", get label() { return t("Réglages", "Settings"); }, icon: GearSixIcon },
];

/* -------------------------------------------------------------- Folder tree */

function TreeNode({ folder, depth, childrenOf, expanded, toggle }: { folder: Folder; depth: number; childrenOf: Map<string, Folder[]>; expanded: Set<string>; toggle: (id: string) => void }) {
  const { route, navigate } = useVault();
  const kids = childrenOf.get(folder.id) ?? [];
  const open = expanded.has(folder.id);
  const active = route.view === "folder" && route.id === folder.id;
  const isRoot = folder.parentId === null;
  const drop = useFolderDrop(folder.id);
  return (
    <li>
      <div
        {...drop.props}
        data-drop-folder={folder.id}
        className={clsx(
          "group flex h-[34px] items-center rounded-lg pr-1.5 text-[13.5px] font-medium transition-colors duration-150",
          drop.over ? "bg-ink text-white" : active ? "bg-neutral-200/60 text-ink" : "text-neutral-600 hover:bg-neutral-200/40 hover:text-ink",
        )}
        style={{ paddingLeft: 4 + depth * 14 }}
      >
        <button
          type="button"
          aria-label={open ? t(`Replier ${folder.name}`, `Collapse ${folder.name}`) : t(`Déplier ${folder.name}`, `Expand ${folder.name}`)}
          aria-expanded={kids.length ? open : undefined}
          onClick={() => kids.length && toggle(folder.id)}
          className={clsx("flex size-6 shrink-0 items-center justify-center rounded text-neutral-400 hover:text-ink", !kids.length && "invisible")}
        >
          <ChevronRight className={clsx("size-3.5 transition-transform duration-150", open && "rotate-90")} strokeWidth={2} />
        </button>
        <button type="button" onClick={() => navigate({ view: "folder", id: folder.id })} className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left">
          {isRoot ? null : folder.index ? (
            <span className={clsx("w-[18px] shrink-0 text-center text-[12px] font-semibold tabular-nums", active ? "text-neutral-800" : "text-neutral-400")}>{folder.index}</span>
          ) : open && kids.length ? (
            <FolderOpenIcon weight="fill" className={clsx("size-[18px] shrink-0", active ? "text-neutral-700" : "text-neutral-400")} />
          ) : (
            <FolderIcon weight="fill" className={clsx("size-[18px] shrink-0", active ? "text-neutral-700" : "text-neutral-400")} />
          )}
          <span className={clsx("truncate", isRoot && "text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500")}>{folder.name}</span>
          {folder.code && <span className="shrink-0 text-[11.5px] font-medium text-neutral-400">{folder.code}</span>}
        </button>
      </div>
      {open && kids.length > 0 && (
        <ul>
          {kids.map((k) => (
            <TreeNode key={k.id} folder={k} depth={depth + 1} childrenOf={childrenOf} expanded={expanded} toggle={toggle} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** The bell: dates that are close or past, and what is missing to protect the vault. */
function Notifications() {
  const { notices, navigate, openDialog, openInfo } = useVault();
  const run = (n: Notice) => {
    if (n.action.kind === "file") openInfo(n.action.fileId);
    else if (n.action.kind === "dialog") openDialog({ type: n.action.dialog });
    else navigate({ view: "archived" });
  };
  return (
    <Dropdown.Root>
      <span className="relative inline-flex max-sm:hidden">
        <Dropdown.Trigger asChild>
          <IconButton icon={Bell} label={notices.length ? `Notifications (${notices.length})` : "Notifications"} className="data-[state=open]:bg-fill" />
        </Dropdown.Trigger>
        {notices.length > 0 && (
          <span data-notice-count aria-hidden className="pointer-events-none absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-ink px-1 text-[10.5px] font-semibold tabular-nums text-white ring-2 ring-white">
            {notices.length}
          </span>
        )}
      </span>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8} collisionPadding={12} aria-label="Notifications" className={clsx(MENU_CONTENT, "w-[340px] max-w-[calc(100vw-24px)]")}>
          <p className="px-2.5 pb-1.5 pt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400">Notifications</p>
          {notices.length === 0 && <p className="px-2.5 pb-3 pt-1 text-[13px] text-neutral-500">{t("Rien à signaler : aucune échéance proche, et le Coffre est en ordre.", "Nothing to report: no due date coming up, and the Vault is in order.")}</p>}
          <div className="scroll-quiet max-h-[52vh] overflow-y-auto">
            {notices.map((n) => (
              <Dropdown.Item key={n.id} onSelect={() => run(n)} className={clsx(MENU_ITEM, "!h-auto !items-start gap-2.5 py-2")}>
                <span aria-hidden className={clsx("mt-[7px] size-2 shrink-0 rounded-full", n.tone === "alert" ? "bg-red-500" : "bg-amber-400")} />
                <span className="min-w-0">
                  <span className="block break-words text-[13px] font-medium leading-[18px] text-ink">{n.title}</span>
                  <span className="block text-[12px] leading-[17px] text-neutral-500">{n.detail}</span>
                </span>
              </Dropdown.Item>
            ))}
          </div>
          <Dropdown.Separator className="my-1 h-px bg-hair" />
          <Dropdown.Item onSelect={() => navigate({ view: "activity" })} className={MENU_ITEM}>
            <Activity className="size-4 text-neutral-500" strokeWidth={1.75} /> {t("Voir toute l’activité", "See all activity")}
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

/** How much of the space this browser grants is in use, as file services show it at the foot of their sidebar. */
function StorageMeter() {
  const { files, persistent } = useVault();
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const uploaded = files.filter((f) => !f.sample).length;
  useEffect(() => {
    if (!persistent) return;
    let alive = true;
    // A moment after a change: the browser's estimate lags behind the write.
    const timer = setTimeout(() => void storageUsage().then((u) => alive && setUsage(u)), 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [persistent, uploaded]);
  if (!usage || usage.quota <= 0) return null;
  const share = Math.min(1, usage.usage / usage.quota);
  return (
    <div data-storage-meter className="mb-3">
      <div className="h-1 overflow-hidden rounded-full bg-neutral-200" role="progressbar" aria-label={t("Espace utilisé", "Space used")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
        <div className={clsx("h-full rounded-full", share > 0.9 ? "bg-red-500" : "bg-ink")} style={{ width: `${Math.max(share * 100, 1.5)}%` }} />
      </div>
      <p className="mt-1.5 truncate text-[11.5px] text-neutral-500">
        {t(`${formatSize(usage.usage)} utilisés sur ${formatSize(usage.quota)}`, `${formatSize(usage.usage)} of ${formatSize(usage.quota)} used`)}
      </p>
    </div>
  );
}

function FolderTree() {
  const { folders, route } = useVault();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(["root"]));
  const childrenOf = useMemo(() => {
    const m = new Map<string, Folder[]>();
    for (const f of folders) {
      if (!f.parentId) continue;
      m.set(f.parentId, [...(m.get(f.parentId) ?? []), f]);
    }
    return m;
  }, [folders]);

  // Keep the active folder's ancestors open.
  const forced = useMemo(() => {
    if (route.view !== "folder") return expanded;
    const next = new Set(expanded);
    for (const f of folderPath(folders, route.id).slice(0, -1)) next.add(f.id);
    return next;
  }, [expanded, folders, route]);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(forced);
      if (prev.has(id) || forced.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const roots = folders.filter((f) => f.parentId === null);
  return (
    <ul>
      {roots.map((r) => (
        <TreeNode key={r.id} folder={r} depth={0} childrenOf={childrenOf} expanded={forced} toggle={toggle} />
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ Sidebar */

function Sidebar() {
  const { route, navigate, setSidebarOpen, openDialog, persistent, security } = useVault();
  const { waiting } = useAccess();
  const me = USERS.find((u) => u.id === CURRENT_USER_ID)!;
  return (
    <div className="flex h-full w-[264px] flex-col border-r border-line bg-subtle">
      <div className="flex h-14 shrink-0 items-center justify-between pl-5 pr-3">
        {/* The mark leads back to the site, in another tab: the vault stays open, and unlocked, behind it. The vault's own home is the first line of the menu. */}
        <a data-site-home href={siteHome()} target="_blank" rel="noopener noreferrer" aria-label={t("Site de NDF5 Productions (nouvel onglet)", "NDF5 Productions website (new tab)")} title={t("Site de NDF5 Productions", "NDF5 Productions website")} className="rounded-md py-1 transition-opacity duration-150 hover:opacity-75">
          <VaultLockup />
        </a>
        <IconButton icon={PanelLeftClose} label={t("Réduire le menu", "Collapse the menu")} variant="ghost" size="sm" onClick={() => setSidebarOpen(false)} />
      </div>

      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        <nav aria-label={t("Navigation principale", "Main navigation")} data-tour="nav">
          <ul className="space-y-0.5">
            {NAV.map(({ view, label, icon: Icon }) => {
              const active = route.view === view || (view === "projects" && route.view === "project");
              return (
                <li key={view}>
                  <button
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => navigate(view === "access" ? { view, tab: "overview" } : ({ view } as Route))}
                    className={clsx(
                      "flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-left text-[14px] transition-colors duration-150",
                      active ? "bg-neutral-200/60 font-semibold text-ink" : "font-medium text-neutral-600 hover:bg-neutral-200/40 hover:text-ink",
                    )}
                  >
                    <Icon weight="fill" className={clsx("size-5 shrink-0 transition-colors duration-150", active ? "text-neutral-800" : "text-neutral-400")} />
                    {label}
                    {view === "access" && waiting > 0 && (
                      <span data-waiting-badge aria-label={t(`${waiting} demande${waiting > 1 ? "s" : ""} en attente`, `${waiting} request${waiting === 1 ? "" : "s"} waiting`)} className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-ink px-1.5 text-[11px] font-semibold tabular-nums text-white">
                        {waiting}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="mx-1 my-4 h-px bg-line" />

        <div data-tour="folders">
          <div className="mb-1 flex h-7 items-center justify-between pl-2.5 pr-0.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400">{t("Explorateur", "Explorer")}</span>
            <IconButton icon={Plus} label={t("Nouveau dossier", "New folder")} variant="ghost" size="sm" className="!size-6 !rounded-md" onClick={() => openDialog({ type: "newFolder", parentId: route.view === "folder" ? route.id : "root" })} />
          </div>
          <nav aria-label={t("Dossiers", "Folders")}>
            <FolderTree />
          </nav>
        </div>
      </div>

      <div className="shrink-0 border-t border-line px-4 py-3">
        {/* On a phone the top bar has no room for it: the menu carries the switch instead. */}
        <LanguageSwitch className="mb-3 sm:hidden" />
        <a data-site-link href={siteHome()} target="_blank" rel="noopener noreferrer" className="-mx-1.5 mb-2.5 flex h-8 items-center gap-2 rounded-lg px-1.5 text-[12.5px] font-medium text-neutral-600 transition-colors duration-150 hover:bg-neutral-200/40 hover:text-ink">
          <ArrowUpRight className="size-4 shrink-0 text-neutral-400" strokeWidth={1.75} />
          {t("Retour au site ndf5.com", "Back to ndf5.com")}
        </a>
        <StorageMeter />
        <div className="flex items-center gap-2.5">
          <Avatar user={me} size={30} />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[13px] font-medium text-ink">{me.name}</p>
            <p className="truncate text-[11.5px] text-neutral-500">{!persistent ? t("Mémoire seulement", "Memory only") : security.protected ? t("Chiffré sur cet appareil", "Encrypted on this device") : t("Stocké sur cet appareil", "Stored on this device")}</p>
          </div>
          <Ndf5Logo className="h-[18px] w-auto shrink-0 text-neutral-300" />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- Topbar */

function Topbar() {
  const { sidebarOpen, setSidebarOpen, setPaletteOpen, navigate, startTour, security, lockNow, openDialog } = useVault();
  const { mode } = useAccess();
  const session = useSession();
  const me = USERS.find((u) => u.id === CURRENT_USER_ID)!;
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-white px-4 sm:px-6 lg:px-8">
      {!sidebarOpen && <IconButton icon={PanelLeftOpen} label={t("Ouvrir le menu", "Open the menu")} variant="ghost" onClick={() => setSidebarOpen(true)} className="-ml-2" />}
      {/* With the menu closed, its mark is out of sight: the bar carries it, so the way back to the site needs no menu. */}
      {!sidebarOpen && (
        <a data-site-home="topbar" href={siteHome()} target="_blank" rel="noopener noreferrer" aria-label={t("Site de NDF5 Productions (nouvel onglet)", "NDF5 Productions website (new tab)")} title={t("Site de NDF5 Productions", "NDF5 Productions website")} className="-ml-1 shrink-0 rounded-md p-1 transition-opacity duration-150 hover:opacity-75">
          <Ndf5Logo className="h-[26px] w-auto text-[#F00014]" />
        </a>
      )}
      <button
        type="button"
        data-tour="search"
        onClick={() => setPaletteOpen(true)}
        aria-label={t("Rechercher dans le Coffre", "Search the Vault")}
        className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-white px-3 text-left text-[13px] text-neutral-400 shadow-xs transition-colors duration-150 hover:border-neutral-300 sm:max-w-[340px]"
      >
        <Search className="size-4 shrink-0" strokeWidth={1.75} />
        <span className="flex-1 truncate">{t("Rechercher fichiers, dossiers, projets…", "Search files, folders, projects…")}</span>
        <span className="hidden items-center gap-1 sm:flex">
          <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>
      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <span data-tour="lock">
          {security.protected ? (
            <IconButton icon={LockKeyhole} label={t("Verrouiller le Coffre", "Lock the Vault")} onClick={() => void lockNow()} />
          ) : (
            <IconButton icon={ShieldAlert} label={t("Coffre non protégé : ajouter une phrase secrète", "Vault not protected: add a passphrase")} disabled={!security.available} onClick={() => openDialog({ type: "protect" })} />
          )}
        </span>
        <LanguageSwitch className="!h-9 max-sm:hidden" />
        <span data-tour="help">
          <IconButton icon={CircleHelp} label={t("Visite guidée", "Guided tour")} onClick={startTour} />
        </span>
        <Notifications />
        <span className="hidden h-6 w-px bg-line sm:block" />
        <Dropdown.Root>
          <Dropdown.Trigger asChild>
            <button type="button" className="flex items-center gap-2.5 rounded-lg py-1 pl-1 pr-1.5 transition-colors duration-150 hover:bg-fill" aria-label={t("Menu du compte", "Account menu")}>
              <Avatar user={me} size={32} />
              <span className="hidden text-left leading-tight sm:block">
                <span className="block text-[13px] font-medium text-ink">{me.name}</span>
                <span className="block text-[11.5px] text-neutral-500">{me.role}</span>
              </span>
              <ChevronDown className="hidden size-4 text-neutral-500 sm:block" strokeWidth={1.75} />
            </button>
          </Dropdown.Trigger>
          <Dropdown.Portal>
            <Dropdown.Content align="end" sideOffset={6} className={MENU_CONTENT}>
              <Dropdown.Item className={MENU_ITEM} onSelect={() => navigate({ view: "preferences" })}>
                <Settings className="size-4 text-neutral-500" strokeWidth={1.75} /> {t("Réglages", "Settings")}
              </Dropdown.Item>
              <Dropdown.Item className={MENU_ITEM} onSelect={() => navigate({ view: "activity" })}>
                <Activity className="size-4 text-neutral-500" strokeWidth={1.75} /> {t("Activité", "Activity")}
              </Dropdown.Item>
              <Dropdown.Item className={MENU_ITEM} onSelect={startTour}>
                <CircleHelp className="size-4 text-neutral-500" strokeWidth={1.75} /> {t("Visite guidée", "Guided tour")}
              </Dropdown.Item>
              {/* Connected to a server, the owner is signed in and can sign out. In the demonstration there is nobody to sign out: the entrance is one click away instead. */}
              <Dropdown.Separator className={MENU_SEPARATOR} />
              {mode === "remote" ? (
                <Dropdown.Item className={MENU_ITEM} onSelect={() => void session.signOut()}>
                  <LogOut className="size-4 text-neutral-500" strokeWidth={1.75} /> {t("Se déconnecter", "Sign out")}
                </Dropdown.Item>
              ) : (
                <Dropdown.Item className={MENU_ITEM} onSelect={() => void (window.location.hash = "#enter")}>
                  <DoorOpen className="size-4 text-neutral-500" strokeWidth={1.75} /> {t("Voir l’entrée des visiteurs", "See the visitors’ entrance")}
                </Dropdown.Item>
              )}
            </Dropdown.Content>
          </Dropdown.Portal>
        </Dropdown.Root>
      </div>
    </header>
  );
}

/* ---------------------------------------------------------------- Drop zone */

/** Dropping files anywhere on the window opens the upload dialog with them. */
function useWindowDrop(onFiles: (picked: Picked[]) => void, enabled: boolean) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const handler = useRef(onFiles);
  handler.current = onFiles;
  useEffect(() => {
    if (!enabled) return;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current++;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    };
    const dragover = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      // Whole folders are walked through to their files, keeping where each one sat.
      void pickedFromDrop(e.dataTransfer).then((picked) => picked.length && handler.current(picked));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", dragover);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", dragover);
      window.removeEventListener("drop", drop);
      depth.current = 0;
      setOver(false);
    };
  }, [enabled]);
  return over && enabled;
}

/* -------------------------------------------------------------------- Shell */

export function Shell({ children }: { children: ReactNode }) {
  const { sidebarOpen, setSidebarOpen, watermark, dialog, openDialog, route } = useVault();
  // While the upload dialog is open it handles drops itself.
  const dropping = useWindowDrop((picked) => openDialog({ type: "upload", folderId: route.view === "folder" ? route.id : null, picked }), dialog?.type !== "upload");
  return (
    <div className="flex h-full overflow-hidden bg-white">
      {/* Desktop: in-flow sidebar. Tablet/phone: slide-over drawer. */}
      <aside className={clsx("hidden shrink-0 lg:block", !sidebarOpen && "lg:hidden")}>
        <Sidebar />
      </aside>
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" aria-label={t("Fermer le menu", "Close the menu")} className="absolute inset-0 animate-fade bg-neutral-900/20 backdrop-blur-[2px]" onClick={() => setSidebarOpen(false)} />
          <aside className="relative h-full w-[264px] animate-fade shadow-modal">
            <Sidebar />
          </aside>
        </div>
      )}

      <div className="relative flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main id="vault-main" className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1360px] px-4 pb-16 pt-7 sm:px-6 lg:px-8">{children}</div>
        </main>
        {watermark && <AppWatermark />}
      </div>

      {/* Beside the content on a wide screen, so that nothing is hidden under it; over it on a narrow one. */}
      <InfoPanel />

      {dropping && (
        <div className="pointer-events-none fixed inset-0 z-[95] flex animate-fade items-center justify-center bg-white/80 p-6 backdrop-blur-sm">
          <div className="flex w-full max-w-[420px] flex-col items-center rounded-2xl border-2 border-dashed border-ink bg-white px-8 py-12 text-center shadow-modal">
            <span className="mb-4 flex size-12 items-center justify-center rounded-xl bg-ink text-white">
              <CloudUpload className="size-6" strokeWidth={1.75} />
            </span>
            <p className="text-[16px] font-semibold text-ink">{t("Déposez pour téléverser", "Drop to upload")}</p>
            <p className="mt-1 text-[13px] text-neutral-500">{t("PDF, DOCX, XLSX, PPTX, TXT, CSV et images", "PDF, DOCX, XLSX, PPTX, TXT, CSV and images")}</p>
          </div>
        </div>
      )}
    </div>
  );
}
