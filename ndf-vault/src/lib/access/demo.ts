/**
 * The demonstration: the access server, running inside the page.
 *
 * When no server is connected, the page is its own server. Everything the
 * real one does works here too, and with the same code, but nothing leaves
 * this browser: requests "sent" by a visitor arrive only here, and emails
 * are shown in a mailbox instead of being sent. It is a way to try every
 * screen, not a way to let anyone in.
 *
 * Two people use the demonstration from the same page: the owner, signed in
 * by definition, and a visitor, who goes through the entrance like anyone.
 * Each has their own session.
 */
import { CSRF_HEADER, SIZE_HEADER } from "@/access/contract";
import { createApp, SESSION_HEADER, type App } from "@/server/app";
import type { BlobStore, Deps, Llm } from "@/server/core";
import { randomToken, sha256Bytes } from "@/server/crypto";
import { MemoryDb, type Snapshot } from "@/server/db-memory";
import { createClient, type AccessApi, type Send } from "./client";

/** Where demonstration emails say the page lives. Links to it are followed inside the page. */
export const DEMO_ORIGIN = "https://demo.ndf-vault";
const DEMO_OWNER = "owner@demo.ndf-vault";

const VISITOR_TOKEN = "ndf-vault-demo-visitor";

export interface DemoBackend {
  owner: AccessApi;
  visitor: AccessApi;
  /** Connects, or disconnects, the AI that reads requests. */
  setLlm(llm: Llm | null): void;
  /** Marks what time has ended and sends the reminders that are due, as the real server does on a schedule. */
  sweep(): Promise<void>;
}

export interface DemoOptions {
  snapshot: Snapshot | null;
  /** Called, a moment after any change, with everything to keep. */
  onChange: (snapshot: Snapshot) => void;
  /** The owner's address, when the profile has one. */
  ownerEmail: string;
  /** The bytes of a document of the vault, by file id; null when it is gone or cannot be read. */
  readDocument: (fileId: string) => Promise<Blob | null>;
}

/** The visitor's session: kept in memory, and in the tab's storage too where the browser allows, so that a reload does not sign the visitor out. */
function visitorSession() {
  let held = "";
  try {
    held = sessionStorage.getItem(VISITOR_TOKEN) ?? "";
  } catch {
    /* storage refused: the session lasts until the page is reloaded */
  }
  return {
    get: () => held,
    set(token: string): void {
      held = token;
      try {
        if (token) sessionStorage.setItem(VISITOR_TOKEN, token);
        else sessionStorage.removeItem(VISITOR_TOKEN);
      } catch {
        /* storage refused */
      }
    },
  };
}

/** Sends a call straight into the server in the page, as one of the two people. */
function localSend(app: App, token: { get: () => string; set: (t: string) => void }): Send {
  return async (method, path, options) => {
    const headers: Record<string, string> = { "user-agent": typeof navigator === "undefined" ? "" : navigator.userAgent, [CSRF_HEADER]: "1" };
    const current = token.get();
    if (current) headers.authorization = `Bearer ${current}`;
    let body: BodyInit | undefined;
    if (options?.blob) {
      const bytes = await options.blob.arrayBuffer();
      body = bytes;
      // A browser does not let a page set the standard length header on a request it builds.
      headers[SIZE_HEADER] = String(bytes.byteLength);
    } else if (options?.json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(options.json);
    }
    const response = await app.handle(new Request(`${DEMO_ORIGIN}${path}`, { method, headers, body }));
    // A browser will not let a page read a cookie off a response it built itself: the token comes in a header of its own.
    const next = response.headers.get(SESSION_HEADER);
    if (next !== null) token.set(next);
    return response;
  };
}

export async function createDemoBackend(options: DemoOptions): Promise<DemoBackend> {
  const db = MemoryDb.from(options.snapshot);

  // The secret everything is sealed with has to stay the same from one visit to the next, or license keys and the log's chain would stop checking.
  const stored = await db.get("settings", { key: "demo_secret" });
  const secret = stored?.value && stored.value.length >= 40 ? stored.value : randomToken();
  if (!stored) await db.insert("settings", { key: "demo_secret", value: secret, updated_at: new Date().toISOString() });

  // In the demonstration a published document is not copied: the room reads it from the vault, where it already is.
  // A PDF version given for a Word document is not in the vault: it is kept here for as long as the page is open.
  const extra = new Map<string, ArrayBuffer>();
  const blobs: BlobStore = {
    async put(key, body, meta) {
      const bytes = body instanceof ArrayBuffer ? body : await new Response(body).arrayBuffer();
      if (bytes.byteLength !== meta.size || (await sha256Bytes(bytes)) !== meta.sha256) throw new Error("fingerprint mismatch");
      if (!key.startsWith("doc/")) extra.set(key, bytes);
    },
    async get(key) {
      if (!key.startsWith("doc/")) {
        const kept = extra.get(key);
        return kept ? { body: kept.slice(0), size: kept.byteLength } : null;
      }
      const blob = await options.readDocument(key.replace(/^doc\//, ""));
      if (!blob) return null;
      const bytes = await blob.arrayBuffer();
      return { body: bytes, size: bytes.byteLength };
    },
    async remove(key) {
      extra.delete(key);
    },
  };

  const deps: Deps = {
    db,
    blobs,
    mailer: null,
    llm: null,
    now: () => Date.now(),
    config: { secret, ownerEmail: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(options.ownerEmail) ? options.ownerEmail : DEMO_OWNER, origin: DEMO_ORIGIN, demo: true, cookieSecure: false, allowBearer: true, requireOwnerTotp: false, exposeMail: true },
  };
  const app = createApp(deps);

  let ownerToken = await app.demoOwnerToken();
  const owner = createClient(localSend(app, { get: () => ownerToken, set: (t) => void (ownerToken = t || ownerToken) }));
  const visitor = createClient(localSend(app, visitorSession()));

  // Saved a moment after the last change of a burst, not once per row written.
  let timer: ReturnType<typeof setTimeout> | null = null;
  db.onChange = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => options.onChange(db.snapshot()), 150);
  };
  options.onChange(db.snapshot());

  return { owner, visitor, setLlm: (llm) => void (deps.llm = llm), sweep: () => app.sweep() };
}
