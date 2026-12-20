"use client";

/**
 * What someone who is not the owner sees: the entrance, the request for
 * access, signing in, and, once in, the room their license opens.
 * Which screen shows depends on two things only: whether someone is signed
 * in, and the address after the #.
 */
import { VaultLockup } from "@/components/brand/Brand";
import { LoadState } from "@/components/access/kit";
import { useAccess, useLoad, useSession, useVisitorApi } from "@/lib/access/provider";
import { t } from "@/lib/i18n";
import { Agreements } from "./Agreements";
import { Apply } from "./Apply";
import { DemoBar } from "./DemoBar";
import { Entrance } from "./Entrance";
import { ToastProvider, useVisitorRoute } from "./frame";
import { Portal } from "./Portal";
import { Redeem } from "./Redeem";
import { SignIn } from "./SignIn";
import { Status } from "./Status";

function Screen() {
  const api = useVisitorApi();
  const { me } = useSession();
  const [route, go] = useVisitorRoute();
  // What the entrance offers: whether requests are open, what the form asks, whether keys are accepted.
  const info = useLoad(() => api.pub.info(), []);

  if (me === undefined) {
    return (
      <div className="flex h-full items-center justify-center bg-[#0B0806]" aria-busy="true" aria-label={t("Chargement du Coffre NFD", "Loading NDF Vault")}>
        <span className="opacity-60">
          <VaultLockup onDark />
        </span>
      </div>
    );
  }

  // Signed in: a guest goes to what their license asks them to accept, then to the room. An owner part-way through signing in finishes there.
  if (me) {
    if (me.role === "owner") return <SignIn go={go} />;
    if (me.stage === "agreements") return <Agreements me={me} />;
    return <Portal me={me} route={route.view === "portal" ? route : { view: "portal", section: "home" }} go={go} />;
  }

  // Following a request needs no session: the link carries what proves whose it is.
  if (route.view === "status") return <Status token={route.token} go={go} />;
  // The room cannot be reached without signing in.
  if (route.view === "signin" || route.view === "portal") return <SignIn go={go} />;
  return (
    <div className="h-full">
      <LoadState state={info}>
        {(data) => (route.view === "apply" ? <Apply info={data} go={go} /> : route.view === "key" ? <Redeem info={data} go={go} /> : <Entrance info={data} go={go} />)}
      </LoadState>
    </div>
  );
}

export function VisitorApp() {
  const { mode } = useAccess();
  return (
    <ToastProvider>
      <div className="flex h-full flex-col bg-subtle">
        {mode === "demo" && <DemoBar />}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Screen />
        </div>
      </div>
    </ToastProvider>
  );
}
