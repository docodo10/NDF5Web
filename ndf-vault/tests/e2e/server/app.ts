/**
 * The access server as the browser tests run it: the real code, on a real
 * SQL database (SQLite, in memory), with what a test needs around it: a
 * mailbox to read what was "sent", a clock that can be moved forward, an AI
 * that answers what it is told to, and a way to start again from nothing.
 */
import { DatabaseSync } from "node:sqlite";
import { createApp, type App } from "../../../src/server/app";
import type { BlobStore, Deps, Llm } from "../../../src/server/core";
import { sha256Bytes } from "../../../src/server/crypto";
import type { Row, Value } from "../../../src/server/db";
import { SqlDb } from "../../../src/server/db-sql";
import { PAGE_HEADERS } from "../../../worker/index";

export { PAGE_HEADERS };

export const OWNER = "owner@ndf5.test";

interface Sent {
  to: string;
  subject: string;
  text: string;
}

export interface TestServer {
  handle: (request: Request) => Promise<Response>;
  /** Answers the addresses under /__test/ that the tests use to look inside and to move time. */
  control: (path: string, query: URLSearchParams) => Promise<unknown>;
}

export function createTestServer(origin: string): TestServer {
  let app: App;
  let mailbox: Sent[] = [];
  let offset = 0;
  let reading: unknown = null;
  let deps: Deps;

  const llm: Llm = {
    name: "Test model",
    interactive: false,
    json: async () => {
      if (reading === null) throw new Error("no reading was set");
      return reading;
    },
  };

  const start = async () => {
    const sqlite = new DatabaseSync(":memory:");
    const db = new SqlDb({
      all: async (sql, params) => sqlite.prepare(sql).all(...(params as Value[])) as Row[],
      run: async (sql, params) => Number(sqlite.prepare(sql).run(...(params as Value[])).changes),
      exec: async (sql) => sqlite.exec(sql),
    });
    await db.migrate();
    const held = new Map<string, ArrayBuffer>();
    const blobs: BlobStore = {
      async put(key, body, meta) {
        const bytes = body instanceof ArrayBuffer ? body : await new Response(body).arrayBuffer();
        if (bytes.byteLength !== meta.size || (await sha256Bytes(bytes)) !== meta.sha256) throw new Error("fingerprint mismatch");
        held.set(key, bytes);
      },
      async get(key) {
        const bytes = held.get(key);
        return bytes ? { body: bytes, size: bytes.byteLength } : null;
      },
      async remove(key) {
        held.delete(key);
      },
    };
    mailbox = [];
    offset = 0;
    reading = null;
    deps = {
      db,
      blobs,
      mailer: { name: "test", send: async (mail) => void mailbox.push({ to: mail.to, subject: mail.subject, text: mail.text }) },
      llm: null,
      now: () => Date.now() + offset,
      // Plain http on this machine: the cookie cannot be marked for https only. Everything else is as on the real server.
      config: { secret: "the-browser-tests-secret-0123456789abcdef", ownerEmail: OWNER, origin, demo: false, cookieSecure: false, allowBearer: false, requireOwnerTotp: true, exposeMail: false },
    };
    app = createApp(deps);
  };
  const ready = start();

  return {
    handle: async (request) => {
      await ready;
      return app.handle(request);
    },
    control: async (path, query) => {
      await ready;
      switch (path) {
        case "ping":
          return { ok: true };
        case "reset":
          await start();
          return { ok: true };
        // The messages sent to an address, oldest first.
        case "mail":
          return mailbox.filter((m) => !query.get("to") || m.to === query.get("to"));
        case "advance":
          offset += Number(query.get("ms") ?? 0);
          return { now: new Date(Date.now() + offset).toISOString() };
        case "sweep":
          await app.sweep();
          return { ok: true };
        // Connects an AI that answers with the JSON given, or disconnects it.
        case "llm":
          reading = query.get("answer") ? JSON.parse(query.get("answer")!) : null;
          deps.llm = reading === null ? null : llm;
          return { connected: reading !== null };
        default:
          return null;
      }
    },
  };
}
