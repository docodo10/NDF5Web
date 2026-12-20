"use client";

import { useSyncExternalStore } from "react";
import { getLang, subscribeLang, t } from "@/lib/i18n";
import { VaultProvider, useVault } from "@/lib/store";
import { Shell } from "@/components/Shell";
import { Dialogs, ToastHost } from "@/components/Dialogs";
import { PreviewModal } from "@/components/viewer/PreviewModal";
import { CommandPalette } from "@/components/CommandPalette";
import { Tour } from "@/components/Tour";
import { LockScreen } from "@/components/security/LockScreen";
import { PrivacyVeil } from "@/components/security/PrivacyVeil";
import { VaultLockup } from "@/components/brand/Brand";
import { Home } from "@/views/Home";
import { FilesView } from "@/views/FilesView";
import { FolderView } from "@/views/FolderView";
import { ProjectsView } from "@/views/ProjectsView";
import { ProjectView } from "@/views/ProjectView";
import { ActivityView } from "@/views/ActivityView";
import { SettingsView } from "@/views/SettingsView";
import { AccessView } from "@/views/access/AccessView";
import { VisitorApp } from "@/visitor/VisitorApp";
import { CONNECTED, DemoAccess, RemoteAccess } from "@/lib/access/provider";

function CurrentView() {
  const { route } = useVault();
  switch (route.view) {
    case "home":
      return <Home />;
    case "files":
    case "private":
    case "shared":
    case "favorites":
    case "recent":
    case "archived":
      return <FilesView key={route.view} mode={route.view} />;
    case "projects":
      return <ProjectsView />;
    case "project":
      return <ProjectView key={route.id} id={route.id} />;
    case "folder":
      return <FolderView key={route.id} id={route.id} />;
    case "activity":
      return <ActivityView />;
    case "preferences":
      return <SettingsView />;
    case "access":
      return <AccessView tab={route.tab} />;
  }
}

const subscribe = () => () => {};

/**
 * Client root. The vault reads `location.hash` for routing and the current
 * date for filters, so nothing but a quiet splash is rendered until the
 * component is running in the browser.
 */
export function VaultApp() {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  // Read here, at the top, so that a change of language draws the whole interface again, lock screen included.
  useSyncExternalStore(subscribeLang, getLang, getLang);

  const splash = (
    <div className="flex h-full items-center justify-center bg-white" aria-busy="true" aria-label={t("Chargement du Coffre NFD", "Loading NDF Vault")}>
      <span className="opacity-40">
        <VaultLockup />
      </span>
    </div>
  );
  if (!mounted) return splash;

  const vault = (
    <>
      <Shell>
        <CurrentView />
      </Shell>
      <PreviewModal />
      <Dialogs />
      <CommandPalette />
      <ToastHost />
      <Tour />
      <PrivacyVeil />
    </>
  );

  // Connected to a server: nothing of the vault exists until the owner has signed in. Everyone else gets the entrance.
  if (CONNECTED) {
    return (
      <RemoteAccess fallback={splash} visitor={<VisitorApp />}>
        <VaultProvider fallback={splash} lockScreen={(props) => <LockScreen {...props} />}>
          {vault}
        </VaultProvider>
      </RemoteAccess>
    );
  }
  // No server: the page is its own. The person at the screen is the owner, and can look at the entrance as a visitor would.
  return (
    <VaultProvider fallback={splash} lockScreen={(props) => <LockScreen {...props} />}>
      <DemoAccess fallback={splash} visitor={<VisitorApp />}>
        {vault}
      </DemoAccess>
    </VaultProvider>
  );
}
