"use client";

/**
 * The guest's room: what someone who was let in sees. Where they are, what
 * their license opens, and until when.
 *
 * The room holds only what the server hands over for this license, and every
 * document is asked of the server again each time it is opened. So the room
 * can end at any moment: the license is withdrawn, or runs out, or the
 * session does. When the server no longer knows the visitor, everything of
 * the room leaves the screen at once, a few kind words take its place, and
 * the sign-in page follows.
 */
import clsx from "clsx";
import { Hourglass, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Me, PortalRoom, RoomQuestion } from "@/access/contract";
import { Banner, Loading } from "@/components/access/kit";
import { Button, IconButton } from "@/components/ui";
import type { AccessError } from "@/lib/access/client";
import { useLoad, useSession, useVisitorApi } from "@/lib/access/provider";
import { errorText } from "@/lib/access/texts";
import { t } from "@/lib/i18n";
import { VisitorPage, type VisitorRoute } from "./frame";
import { folderRoute, HOME, PortalCtx, type DocumentActions, type PortalValue } from "./portal/context";
import { FolderSection } from "./portal/FolderSection";
import { HomeSection } from "./portal/HomeSection";
import { LicenseSection } from "./portal/LicenseSection";
import { PAGE, TopBar } from "./portal/parts";
import { QuestionsSection } from "./portal/QuestionsSection";
import { buildTree, documentName, type RoomTree } from "./portal/room";
import { RoomViewerProvider, useRoomViewer } from "./viewer";

type PortalRoute = Extract<VisitorRoute, { view: "portal" }>;

/** How long the words that say the visit has ended stay up before the sign-in page takes over by itself: long enough to read them. */
const ENDED_PAUSE_MS = 12_000;

/* ------------------------------------------------------------- The ending */

/** What takes the room's place when the server no longer knows the visitor. Nothing of the room stays behind it. */
function Ended({ onContinue }: { onContinue: () => Promise<void> }) {
  const [going, setGoing] = useState(false);
  return (
    <div data-portal-ended className="h-full">
      <VisitorPage
        icon={Hourglass}
        title={t("Votre session a pris fin", "Your session has ended")}
        lead={
          <div role="alert" className="space-y-2.5">
            <p>
              {t(
                "La salle se referme d’elle-même après un moment sans activité, ou lorsqu’une licence se termine ou est modifiée. Il n’y a rien à corriger de votre côté.",
                "The room closes by itself after a while without activity, or when a license ends or is changed. There is nothing to fix on your side.",
              )}
            </p>
            <p>{t("Connectez-vous de nouveau pour revenir. Si votre accès a pris fin, la personne qui vous a invité peut le renouveler.", "Sign in again to come back. If your access has ended, the person who invited you can renew it.")}</p>
          </div>
        }
      >
        <Button
          variant="primary"
          className="w-full"
          disabled={going}
          data-sign-in-again
          onClick={() => {
            setGoing(true);
            void onContinue().finally(() => setGoing(false));
          }}
        >
          {t("Se connecter de nouveau", "Sign in again")}
        </Button>
        <p className="mt-3 text-center text-[12.5px] text-neutral-500">{t("La page de connexion s’affichera d’elle-même dans un instant.", "The sign-in page will show by itself in a moment.")}</p>
      </VisitorPage>
    </div>
  );
}

/* ----------------------------------------------------------- Inside the room */

/** What stays in view at the top of the page whatever was scrolled: that a document is on its way, or why it did not come. */
function Notices({ error, about, busy, onDismiss }: { error: AccessError | null; about: { name: string; action: "open" | "download" } | null; busy: boolean; onDismiss: () => void }) {
  const what =
    about === null
      ? t("Le document n’a pas pu être ouvert.", "The document could not be opened.")
      : about.action === "download"
        ? t(`« ${about.name} » n’a pas pu être téléchargé.`, `“${about.name}” could not be downloaded.`)
        : t(`« ${about.name} » n’a pas pu être ouvert.`, `“${about.name}” could not be opened.`);
  return (
    <div className="sticky top-0 z-20">
      {busy && <div aria-hidden data-opening-line className="absolute inset-x-0 top-0 h-0.5 animate-pulse bg-ink" />}
      {error && (
        <div className={clsx(PAGE, "pt-3")}>
          <div data-open-error={error.code} className="rounded-[10px] bg-white shadow-menu">
            <Banner tone="error" title={what} action={<IconButton icon={X} label={t("Fermer ce message", "Dismiss this message")} variant="ghost" size="sm" onClick={onDismiss} className="-my-1 -mr-1 !text-red-800 hover:!bg-red-100" />}>
              {errorText(error)}
            </Banner>
          </div>
        </div>
      )}
    </div>
  );
}

interface RoomProps {
  me: Me;
  room: PortalRoom;
  route: PortalRoute;
  go: (route: VisitorRoute) => void;
  reload: () => Promise<void>;
  setQuestions: (questions: RoomQuestion[]) => void;
  lost: () => void;
}

/** The screens, once the room is there. Sits inside the viewer, which every screen can open a document in. */
function Screens({ me, room, tree, route, go, reload, setQuestions, lost }: RoomProps & { tree: RoomTree }) {
  const viewer = useRoomViewer();
  const [downloading, setDownloading] = useState<string | null>(null);
  const [preparing, setPreparing] = useState<{ done: number; total: number } | null>(null);
  // Which document the server was last asked for, to name it if the answer is a refusal.
  // Its name is kept, not looked up afterwards: a document refused because it left the room is no longer in the list.
  const [asked, setAsked] = useState<{ name: string; action: "open" | "download" } | null>(null);
  const documents = useRef(room.documents);
  documents.current = room.documents;
  const ask = useCallback((id: string, action: "open" | "download") => {
    const doc = documents.current.find((d) => d.id === id);
    setAsked(doc ? { name: documentName(doc), action } : null);
  }, []);

  const { opening, error } = viewer;
  // Openings started from inside the viewer (its previous and next arrows) pass through here too.
  useEffect(() => {
    if (opening) ask(opening, "open");
  }, [opening, ask]);

  useEffect(() => {
    if (!error) return;
    if (error.code === "unauthorized") lost();
    // A refusal means the list on screen is no longer what the license opens: ask for it again.
    else if (error.code !== "network" && error.code !== "rate_limited") void reload();
  }, [error, lost, reload]);

  const docs = useMemo<DocumentActions>(
    () => ({
      // One at a time: a second document asked for while the first is on its way would open over it.
      open: (id, listIds) => void (opening === null && viewer.open(id, listIds)),
      download: (id) => {
        if (downloading !== null) return;
        ask(id, "download");
        setDownloading(id);
        void viewer
          .download(id, (done, total) => setPreparing({ done, total }))
          .finally(() => {
            setDownloading(null);
            setPreparing(null);
          });
      },
      opening,
      downloading,
      preparing,
    }),
    [viewer, opening, downloading, preparing, ask],
  );

  const value = useMemo<PortalValue>(() => ({ me, room, tree, go, reload, setQuestions, lost, docs }), [me, room, tree, go, reload, setQuestions, lost, docs]);

  // The folder that stands for the room itself is the home page, whatever address led to it.
  const inFolder = route.section === "folder" && tree.root?.id !== route.id ? route.id : null;

  return (
    <PortalCtx.Provider value={value}>
      <Notices error={error && error.code !== "unauthorized" ? error : null} about={asked} busy={opening !== null} onDismiss={viewer.clearError} />
      <div className={clsx(PAGE, "pb-16 pt-6 sm:pt-8")}>
        {route.section === "questions" ? <QuestionsSection /> : route.section === "license" ? <LicenseSection /> : inFolder !== null ? <FolderSection key={inFolder} id={inFolder} /> : <HomeSection />}
        <p className="mt-12 text-center text-[11.5px] text-neutral-400">{t("Confidentiel · chaque accès est consigné", "Confidential · every access is logged")}</p>
      </div>
    </PortalCtx.Provider>
  );
}

function Room(props: RoomProps) {
  const { room, go } = props;
  const tree = useMemo(() => buildTree(room), [room]);
  // The viewer reloads what it is showing whenever this function becomes another one: it has to stay the same from one drawing to the next.
  const latest = useRef(tree);
  latest.current = tree;
  const onFolder = useCallback(
    (folderId: string) => {
      const { folder, root } = latest.current;
      go(folder(folderId) && root?.id !== folderId ? folderRoute(folderId) : HOME);
    },
    [go],
  );
  return (
    <RoomViewerProvider room={room} me={props.me} onFolder={onFolder}>
      <Screens {...props} tree={tree} />
    </RoomViewerProvider>
  );
}

/* ------------------------------------------------------------------ Portal */

export function Portal({ me, route, go }: { me: Me; route: PortalRoute; go: (route: VisitorRoute) => void }) {
  const api = useVisitorApi();
  const { refresh, signOut } = useSession();
  const room = useLoad(() => api.portal.room(), []);
  const [ended, setEnded] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const main = useRef<HTMLElement>(null);

  const { reload, set, data, error } = room;
  const lost = useCallback(() => setEnded(true), []);

  // Moving to another page of the room starts it at the top, and asks the server what the room holds now.
  const where = route.section === "folder" ? `folder:${route.id}` : route.section;
  const arrived = useRef(false);
  useEffect(() => {
    if (!arrived.current) {
      arrived.current = true;
      return;
    }
    main.current?.scrollTo({ top: 0 });
    main.current?.focus({ preventScroll: true });
    void reload();
  }, [where, reload]);

  useEffect(() => {
    if (error?.code === "unauthorized") setEnded(true);
    // Something stands between the guest and the room again (the terms changed, and are to be accepted anew): the session knows what, and the app shows it.
    else if (error?.code === "forbidden") void refresh();
  }, [error, refresh]);

  /** Finds out where the visitor stands. Signed out, the app shows the sign-in page by itself; still in after all, the room opens again. */
  const backIn = useCallback(async () => {
    const still = await refresh();
    if (still) {
      setEnded(false);
      void reload();
    }
  }, [refresh, reload]);

  useEffect(() => {
    if (!ended) return;
    const timer = setTimeout(() => void backIn(), ENDED_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [ended, backIn]);

  const latest = useRef(data);
  latest.current = data;
  const setQuestions = useCallback(
    (questions: RoomQuestion[]) => {
      // The documents keep the list they had: the viewer is not told that anything about them changed.
      if (latest.current) set({ ...latest.current, questions });
    },
    [set],
  );

  const leave = async () => {
    setLeaving(true);
    await signOut();
    go({ view: "enter" });
  };

  if (ended) return <Ended onContinue={backIn} />;
  if (leaving) {
    return (
      <div data-portal-leaving className="flex h-full items-center justify-center bg-subtle">
        <Loading label={t("Déconnexion…", "Signing out…")} />
      </div>
    );
  }

  return (
    <div data-portal={route.section} className="flex h-full flex-col bg-subtle">
      <TopBar me={me} section={route.section} go={go} onSignOut={() => void leave()} />
      <main ref={main} id="portal-main" tabIndex={-1} className="scroll-quiet min-h-0 flex-1 overflow-y-auto focus:outline-none">
        {data ? (
          <Room me={me} room={data} route={route} go={go} reload={reload} setQuestions={setQuestions} lost={lost} />
        ) : (
          <div data-portal-loading className={clsx(PAGE, "py-8")}>
            {error && error.code !== "unauthorized" ? (
              <Banner tone="error" action={<Button size="sm" onClick={() => void reload()}>{t("Réessayer", "Try again")}</Button>}>
                {errorText(error)}
              </Banner>
            ) : (
              <Loading label={t("Ouverture de la salle…", "Opening the room…")} />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
