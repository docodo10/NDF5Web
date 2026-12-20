"use client";

/**
 * How the interface reaches the access server, and who it is talking as.
 *
 * Two ways of running, decided when the page is built:
 * - connected: a real server answers at the same address as the page. Who
 *   sees what is decided by who is signed in.
 * - demonstration: no server. The page is its own (see `demo.ts`), the
 *   person at the screen is the owner, and the entrance guests would use can
 *   be tried from the same page.
 *
 * Screens never ask which one it is to do their work: they call
 * `useOwnerApi()` or `useVisitorApi()` and get the same calls either way.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type DependencyList, type ReactNode } from "react";
import type { AdminDocument, Me } from "@/access/contract";
import { useVault } from "@/lib/store";
import type { Folder, VaultFile } from "@/lib/types";
import { AccessError, createClient, remoteSend, type AccessApi } from "./client";
import { createDemoBackend, type DemoBackend } from "./demo";
import { hostLlm } from "./llm";

/** Set when the page is built for a real server: the address of its API ("/api" on the same site is ""). Empty for the demonstration. */
const SERVER = process.env.NEXT_PUBLIC_VAULT_SERVER ?? "";
export const CONNECTED = SERVER !== "";

interface AccessValue {
  /** "demo": the page is its own server and nothing leaves this browser. */
  mode: "demo" | "remote";
  owner: AccessApi;
  visitor: AccessApi;
  /** Requests waiting for a decision, for the badge in the menu. */
  waiting: number;
  /** Counts again. Call after anything that changes the queue. */
  recount: () => void;
  /** What the owner has published to the room, by the id of the vault's file. Empty for anyone but the owner. */
  published: Map<string, AdminDocument>;
  /** Reads that list again. Call after publishing, changing or taking out a document. */
  republished: () => void;
}

/** Who the visitor side is signed in as. `undefined` while that is being found out. */
interface SessionValue {
  me: Me | null | undefined;
  setMe: (me: Me | null) => void;
  refresh: () => Promise<Me | null>;
  signOut: () => Promise<void>;
}

const AccessCtx = createContext<AccessValue | null>(null);
const SessionCtx = createContext<SessionValue | null>(null);

export function useAccess(): AccessValue {
  const value = useContext(AccessCtx);
  if (!value) throw new Error("useAccess must be used inside an access provider");
  return value;
}

/** The calls the owner's console makes. */
export const useOwnerApi = () => useAccess().owner;
/** The calls the entrance and the guest's room make. */
export const useVisitorApi = () => useAccess().visitor;

export function useSession(): SessionValue {
  const value = useContext(SessionCtx);
  if (!value) throw new Error("useSession must be used inside an access provider");
  return value;
}

/* ------------------------------------------------------------- Surfaces */

/** The addresses that belong to the entrance and the guest's room, as opposed to the owner's vault. */
export const isVisitorHash = (hash: string) => /^#(enter|apply|signin|key|status(-.+)?|portal(-.+)?)$/.test(hash);

function useHash(): string {
  const [hash, setHash] = useState(() => (typeof window === "undefined" ? "" : window.location.hash));
  useEffect(() => {
    const read = () => setHash(window.location.hash);
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  return hash;
}

function useSessionState(api: AccessApi | null): SessionValue {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const refresh = useCallback(async () => {
    if (!api) return null;
    const next = await api.auth.me().catch(() => null);
    setMe(next);
    return next;
  }, [api]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const signOut = useCallback(async () => {
    await api?.auth.signOut().catch(() => undefined);
    setMe(null);
  }, [api]);
  return useMemo(() => ({ me, setMe, refresh, signOut }), [me, refresh, signOut]);
}

function useWaiting(owner: AccessApi | null, active: boolean): { waiting: number; recount: () => void } {
  const [waiting, setWaiting] = useState(0);
  const recount = useCallback(() => {
    if (!owner || !active) return;
    owner.admin.applications.list().then(
      (list) => setWaiting(list.queue.filter((a) => a.status === "pending").length),
      () => undefined,
    );
  }, [owner, active]);
  useEffect(() => {
    recount();
    if (!active) return;
    // Often enough to notice a new request, rarely enough not to matter.
    const timer = setInterval(recount, 60_000);
    const onFocus = () => document.visibilityState === "visible" && recount();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [recount, active]);
  return { waiting, recount };
}

/** What the demonstration leaves on `window.__ndfDemo` for the tests. */
export interface DemoHandle {
  owner: AccessApi;
  visitor: AccessApi;
  sweep: () => Promise<void>;
  setLlm: DemoBackend["setLlm"];
  vault: { files: () => VaultFile[]; folders: () => Folder[]; read: (fileId: string) => Promise<Blob | null> };
}

function usePublished(owner: AccessApi | null, active: boolean): { published: Map<string, AdminDocument>; republished: () => void } {
  const [published, setPublished] = useState(() => new Map<string, AdminDocument>());
  const republished = useCallback(() => {
    if (!owner || !active) return;
    owner.admin.documents.list().then(
      (room) => setPublished(new Map(room.documents.map((d) => [d.id, d]))),
      () => undefined,
    );
  }, [owner, active]);
  useEffect(() => republished(), [republished]);
  return { published, republished };
}

/**
 * The demonstration. Sits inside the vault, because what it holds is saved
 * with the vault. Shows the owner's vault, or, at one of the entrance's
 * addresses, what a visitor would see.
 */
export function DemoAccess({ children, visitor, fallback }: { children: ReactNode; visitor: ReactNode; fallback: ReactNode }) {
  const v = useVault();
  const [backend, setBackend] = useState<DemoBackend | null>(null);
  // The room reads published documents from the vault as it is now, not as it was when the demonstration started.
  const live = useRef(v);
  live.current = v;
  useEffect(() => {
    let alive = true;
    void createDemoBackend({
      snapshot: live.current.accessSnapshot,
      onChange: (snapshot) => alive && live.current.saveAccessSnapshot(snapshot),
      ownerEmail: live.current.profile.email,
      readDocument: async (fileId) => {
        const file = live.current.files.find((f) => f.id === fileId && !f.deleted);
        if (!file || file.sample) return null;
        const result = await live.current.readOriginal(file);
        return result.status === "ok" ? result.blob : null;
      },
    }).then((made) => {
      if (!alive) return;
      setBackend(made);
      // A handle for the tests, which seed and read the demonstration through it. There is nothing here to protect: it is this page's own data.
      const handle: DemoHandle = {
        owner: made.owner,
        visitor: made.visitor,
        sweep: made.sweep,
        setLlm: made.setLlm,
        vault: {
          files: () => live.current.files,
          folders: () => live.current.folders,
          read: async (fileId) => {
            const file = live.current.files.find((f) => f.id === fileId);
            const result = file ? await live.current.readOriginal(file) : null;
            return result?.status === "ok" ? result.blob : null;
          },
        },
      };
      (window as unknown as { __ndfDemo?: DemoHandle }).__ndfDemo = handle;
      void made.sweep().catch(() => undefined);
      void hostLlm().then((llm) => alive && made.setLlm(llm));
    });
    return () => {
      alive = false;
    };
  }, []);

  const hash = useHash();
  const visiting = isVisitorHash(hash);
  const session = useSessionState(backend?.visitor ?? null);
  // Coming to the visitors' side, the page asks again who is signed in there: the owner may have ended that license from the console in the meantime.
  const { refresh } = session;
  useEffect(() => {
    if (visiting) void refresh();
  }, [visiting, refresh]);
  const { waiting, recount } = useWaiting(backend?.owner ?? null, !visiting);
  const { published, republished } = usePublished(backend?.owner ?? null, !visiting);
  const value = useMemo<AccessValue | null>(
    () => (backend ? { mode: "demo", owner: backend.owner, visitor: backend.visitor, waiting, recount, published, republished } : null),
    [backend, waiting, recount, published, republished],
  );
  if (!value) return <>{fallback}</>;
  return (
    <AccessCtx.Provider value={value}>
      <SessionCtx.Provider value={session}>{visiting ? visitor : children}</SessionCtx.Provider>
    </AccessCtx.Provider>
  );
}

/**
 * Connected to a real server. Sits above everything: until the owner is
 * signed in, there is no vault to show, only the entrance.
 */
export function RemoteAccess({ children, visitor, fallback }: { children: ReactNode; visitor: ReactNode; fallback: ReactNode }) {
  const lost = useRef<() => void>(() => undefined);
  const api = useMemo(() => {
    const send = remoteSend(SERVER === "same-origin" ? "" : SERVER);
    return createClient(async (method, path, options) => {
      const response = await send(method, path, options);
      // The session ended while the console was open: back to the entrance.
      if (response.status === 401 && path.startsWith("/api/admin/")) lost.current();
      return response;
    });
  }, []);
  const session = useSessionState(api);
  lost.current = () => session.setMe(null);
  const ownerIn = session.me?.role === "owner" && session.me.stage === "ready";
  const { waiting, recount } = useWaiting(api, ownerIn);
  const { published, republished } = usePublished(api, ownerIn);
  const value = useMemo<AccessValue>(() => ({ mode: "remote", owner: api, visitor: api, waiting, recount, published, republished }), [api, waiting, recount, published, republished]);
  if (session.me === undefined) return <>{fallback}</>;
  return (
    <AccessCtx.Provider value={value}>
      <SessionCtx.Provider value={session}>{ownerIn ? children : visitor}</SessionCtx.Provider>
    </AccessCtx.Provider>
  );
}

/* ------------------------------------------------------------------ Hooks */

export interface Loaded<T> {
  data: T | undefined;
  /** Set when the last load failed. */
  error: AccessError | null;
  loading: boolean;
  /** Loads again, keeping what is on screen meanwhile. */
  reload: () => Promise<void>;
  /** Replaces what is on screen without asking the server: after a change whose result is already known. */
  set: (value: T) => void;
}

/** Loads something from the server when the screen opens, and again whenever `deps` change. */
export function useLoad<T>(load: () => Promise<T>, deps: DependencyList): Loaded<T> {
  const [state, setState] = useState<{ data: T | undefined; error: AccessError | null; loading: boolean }>({ data: undefined, error: null, loading: true });
  const latest = useRef(load);
  latest.current = load;
  const run = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++run.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await latest.current();
      // An answer that arrives after a newer question was asked is not the one to show.
      if (mine === run.current) setState({ data, error: null, loading: false });
    } catch (e) {
      if (mine === run.current) setState((s) => ({ ...s, error: e instanceof AccessError ? e : new AccessError(0, "network"), loading: false }));
    }
  }, []);
  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  const set = useCallback((value: T) => setState({ data: value, error: null, loading: false }), []);
  return { ...state, reload, set };
}

export interface Act {
  busy: boolean;
  error: AccessError | null;
  /** Runs a change. Resolves its result, or undefined when the server refused: the refusal is then in `error`. */
  run: <T>(work: () => Promise<T>) => Promise<T | undefined>;
  clear: () => void;
}

/** For a button that changes something: tracks that it is in progress, and what the server said if it refused. */
export function useAct(): Act {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AccessError | null>(null);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const run = useCallback(async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await work();
    } catch (e) {
      if (alive.current) setError(e instanceof AccessError ? e : new AccessError(0, "network"));
      return undefined;
    } finally {
      if (alive.current) setBusy(false);
    }
  }, []);
  const clear = useCallback(() => setError(null), []);
  return { busy, error, run, clear };
}
