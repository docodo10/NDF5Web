import { DatabaseSync } from "node:sqlite";
import { CSRF_HEADER } from "@/access/contract";
import { createApp, type App } from "@/server/app";
import type { BlobStore, Config, Llm } from "@/server/core";
import { sha256Bytes, totpAt, totpCounter } from "@/server/crypto";
import type { Db, Row, Value } from "@/server/db";
import { MemoryDb } from "@/server/db-memory";
import { SqlDb, type SqlDriver } from "@/server/db-sql";
import type { Mailer, OutgoingMail } from "@/server/mail";

export const OWNER = "owner@ndf5.test";
export const SECRET = "test-secret-that-is-long-enough-0123456789";

/** SQLite in memory, behind the same driver interface as Cloudflare D1. */
export function sqliteDriver(): SqlDriver {
  const db = new DatabaseSync(":memory:");
  return {
    all: async (sql, params) => db.prepare(sql).all(...(params as Value[])) as Row[],
    run: async (sql, params) => Number(db.prepare(sql).run(...(params as Value[])).changes),
    exec: async (sql) => db.exec(sql),
  };
}

export async function sqlDb(): Promise<SqlDb> {
  const db = new SqlDb(sqliteDriver());
  await db.migrate();
  return db;
}

/** Published documents kept in memory, with the same fingerprint check as the real store. */
export function memoryBlobs(): BlobStore & { keys: () => string[] } {
  const held = new Map<string, ArrayBuffer>();
  return {
    keys: () => [...held.keys()],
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
}

export interface Reply<T = Record<string, unknown>> {
  status: number;
  body: T;
  headers: Headers;
  raw: Response;
}

export interface World {
  app: App;
  db: Db;
  blobs: ReturnType<typeof memoryBlobs>;
  /** Mail handed to the mail service. */
  sent: OutgoingMail[];
  /** Moves the clock forward. */
  advance: (ms: number) => void;
  now: () => number;
  call: <T = Record<string, unknown>>(method: string, path: string, body?: unknown, options?: { token?: string | null; ip?: string; headers?: Record<string, string>; raw?: BodyInit; country?: string }) => Promise<Reply<T>>;
  /** The last message recorded for an address, optionally of one kind. */
  lastMail: (to: string, kind?: string) => Promise<{ subject: string; body: string; kind: string } | null>;
  mailCount: (to: string, kind?: string) => Promise<number>;
  /** The code in the last message sent to an address. */
  code: (to: string) => Promise<string>;
  /** Signs the owner in, all the way. */
  owner: () => Promise<string>;
  /** Signs a guest in with the code mailed to them. */
  signIn: (email: string, options?: { ip?: string; country?: string }) => Promise<{ token: string; me: Record<string, unknown> }>;
  /** A confirmed request for access; resolves its id. */
  apply: (overrides?: Record<string, unknown>) => Promise<{ id: string; token: string; reference: string }>;
  /** A request approved with a license type; resolves the license id. */
  approved: (email: string, typeId?: string, overrides?: Record<string, unknown>) => Promise<string>;
  totp: () => Promise<string>;
}

export const DAY = 86_400_000;
export const MINUTE = 60_000;

export async function world(options: { db?: Db; llm?: Llm | null; config?: Partial<Config>; mailer?: boolean; failMail?: boolean } = {}): Promise<World> {
  const db = options.db ?? new MemoryDb();
  const blobs = memoryBlobs();
  const sent: OutgoingMail[] = [];
  let clock = Date.parse("2026-11-28T15:00:00.000Z");
  const mailer: Mailer | null =
    options.mailer === false
      ? null
      : {
          name: "test",
          send: async (mail) => {
            if (options.failMail) throw new Error("mail service down");
            sent.push(mail);
          },
        };
  const config: Config = { secret: SECRET, ownerEmail: OWNER, origin: "https://vault.test", demo: false, cookieSecure: true, allowBearer: true, requireOwnerTotp: false, exposeMail: true, ...options.config };
  const app = createApp({ db, blobs, mailer, llm: options.llm ?? null, now: () => clock, config });
  let ownerSecret = "";

  const call: World["call"] = async (method, path, body, opts = {}) => {
    const headers: Record<string, string> = { "cf-connecting-ip": opts.ip ?? "203.0.113.7", "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0", ...(opts.country && { "cf-ipcountry": opts.country }) };
    if (method !== "GET") headers[CSRF_HEADER] = "1";
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    let payload: BodyInit | undefined;
    if (opts.raw !== undefined) {
      payload = opts.raw;
      const size = typeof opts.raw === "string" ? Buffer.byteLength(opts.raw) : (opts.raw as ArrayBuffer).byteLength;
      headers["content-length"] = String(size);
    } else if (method !== "GET") {
      payload = JSON.stringify(body ?? {});
      headers["content-type"] = "application/json";
    }
    const raw = await app.handle(new Request(`https://vault.test${path}`, { method, headers: { ...headers, ...opts.headers }, body: payload, ...(payload && { duplex: "half" }) } as RequestInit));
    const type = raw.headers.get("content-type") ?? "";
    return { status: raw.status, body: (type.includes("json") ? await raw.clone().json() : {}) as never, headers: raw.headers, raw };
  };

  const mails = async (to: string, kind?: string) => (await db.find("mail", { to_email: to, ...(kind && { kind }) })).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const lastMail: World["lastMail"] = async (to, kind) => {
    const list = await mails(to, kind);
    // Messages of the same instant are told apart by the order they were written in.
    const all = await db.find("mail", {});
    const last = list.sort((a, b) => all.findIndex((m) => m.id === a.id) - all.findIndex((m) => m.id === b.id)).at(-1);
    return last ? { subject: last.subject, body: last.body, kind: last.kind } : null;
  };
  const code: World["code"] = async (to) => {
    const all = await db.find("mail", { to_email: to });
    const withCode = all.filter((m) => m.kind.startsWith("code.")).at(-1);
    const found = withCode?.body.match(/^\d{6}$/m)?.[0];
    if (!found) throw new Error(`no code was mailed to ${to}`);
    return found;
  };

  const signIn: World["signIn"] = async (email, opts = {}) => {
    const start = await call<{ challengeId: string }>("POST", "/api/auth/start", { email }, opts);
    if (start.status !== 200) throw new Error(`start failed: ${JSON.stringify(start.body)}`);
    const verify = await call<{ me: Record<string, unknown> }>("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: await code(email) }, opts);
    if (verify.status !== 200) throw new Error(`verify failed: ${JSON.stringify(verify.body)}`);
    const token = (verify.headers.get("set-cookie") ?? "").match(/=([^;]+)/)?.[1] ?? "";
    return { token, me: verify.body.me };
  };

  const totp = () => totpAt(ownerSecret, totpCounter(clock));

  let ownerToken = "";
  const owner: World["owner"] = async () => {
    // The same session is used for as long as it lasts, as a person would.
    if (ownerToken && (await call<{ me: { role?: string; stage?: string } | null }>("GET", "/api/me", undefined, { token: ownerToken })).body.me?.stage === "ready") return ownerToken;
    const token = await freshOwner();
    ownerToken = token;
    return token;
  };
  const freshOwner = async () => {
    const { token, me } = await signIn(OWNER);
    if (me.stage === "totp-enroll") {
      const setup = await call<{ secret: string }>("POST", "/api/auth/totp/setup", {}, { token });
      ownerSecret = setup.body.secret;
      await call("POST", "/api/auth/totp/enable", { code: await totp() }, { token });
    } else if (me.stage === "totp") {
      clock += 30_000;
      await call("POST", "/api/auth/totp", { code: await totp() }, { token });
    }
    return token;
  };

  let applicant = 0;
  const apply: World["apply"] = async (overrides = {}) => {
    const n = ++applicant;
    const input = { email: `guest${n}@studio.test`, name: `Guest ${n}`, company: "Studio", title: "Producer", category: "producer", message: "We would like to review the saga overview and the screenplays.", referral: "", invitationCode: "", answers: {}, lang: "en", website: "", elapsedMs: 9000, ...overrides };
    const start = await call<{ challengeId: string }>("POST", "/api/apply", input, { ip: `198.51.100.${n % 250}` });
    if (start.status !== 200) throw new Error(`apply failed: ${JSON.stringify(start.body)}`);
    const verify = await call<{ token: string; status: { reference: string } }>("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: await code(input.email as string) }, { ip: `198.51.100.${n % 250}` });
    if (verify.status !== 200) throw new Error(`confirm failed: ${JSON.stringify(verify.body)}`);
    return { id: verify.body.token.split(".")[0], token: verify.body.token, reference: verify.body.status.reference };
  };

  const approved: World["approved"] = async (email, typeId = "type_guest", overrides) => {
    const { id } = await apply({ email });
    const token = await owner();
    const reply = await call<{ licenseId: string }>("POST", `/api/admin/applications/${id}/approve`, { typeId, ...(overrides && { terms: overrides }) }, { token });
    if (reply.status !== 200) throw new Error(`approve failed: ${JSON.stringify(reply.body)}`);
    return reply.body.licenseId;
  };

  return { app, db, blobs, sent, advance: (ms) => void (clock += ms), now: () => clock, call, lastMail, mailCount: async (to, kind) => (await mails(to, kind)).length, code, owner, signIn, apply, approved, totp };
}

/** An AI that answers what the test tells it to, and remembers what it was asked. */
export function fakeLlm(reply: unknown | ((prompt: string) => unknown), interactive = false): Llm & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    name: "test-model",
    interactive,
    prompts,
    json: async (prompt) => {
      prompts.push(prompt);
      const value = typeof reply === "function" ? (reply as (p: string) => unknown)(prompt) : reply;
      if (value instanceof Error) throw value;
      return value;
    },
  };
}
