/**
 * NDF Vault on Cloudflare: one Worker that serves the page and answers the
 * access server's API, with D1 for its data and R2 for published documents.
 *
 * Everything that decides anything is in `src/server`; this file only
 * connects it to Cloudflare. Secrets are never in the code or in
 * `wrangler.jsonc`: they are set with `wrangler secret put` (see DEPLOY.md).
 */
import { createApp } from "../src/server/app";
import type { BlobStore, Deps, Llm } from "../src/server/core";
import { d1Driver, SqlDb, type D1Like } from "../src/server/db-sql";
import { claudeLlm, workersAiLlm, type AiBinding } from "./llm";
import { resendMailer } from "./mail";

/** The part of an R2 bucket used here. */
interface R2Like {
  put(key: string, value: ReadableStream | ArrayBuffer, options?: { httpMetadata?: { contentType?: string }; sha256?: string }): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream; size: number } | null>;
  delete(key: string): Promise<void>;
}

export interface Env {
  DB: D1Like;
  DOCUMENTS: R2Like;
  /** The page and its files. */
  ASSETS: { fetch(request: Request): Promise<Response> };
  AI?: AiBinding;
  /** Secret, at least 32 characters. Everything hashed or sealed depends on it; changing it signs everyone out and invalidates license keys. */
  VAULT_SECRET: string;
  /** Whoever receives mail at this address owns the room. */
  OWNER_EMAIL: string;
  /** Where the page lives: "https://vault.example.com". */
  ORIGIN: string;
  /** Secret. Without it no mail is sent, and nobody can sign in. */
  RESEND_API_KEY?: string;
  /** The address mail comes from, on a domain the mail service knows. */
  MAIL_FROM?: string;
  /** "workers-ai" (the default when the AI binding exists), "claude", or "none". */
  AI_PROVIDER?: string;
  AI_MODEL?: string;
  /** Secret, for "claude". */
  ANTHROPIC_API_KEY?: string;
  /** "false" lets the owner in with the emailed code alone. Leave it unset. */
  REQUIRE_OWNER_2FA?: string;
}

interface Execution {
  waitUntil(work: Promise<unknown>): void;
}

function documents(bucket: R2Like): BlobStore {
  return {
    // R2 checks the bytes against the fingerprint itself, and refuses them when they differ: the Worker never has to read them.
    put: async (key, body, meta) => void (await bucket.put(key, body, { httpMetadata: { contentType: meta.type }, sha256: meta.sha256 })),
    get: async (key) => {
      const object = await bucket.get(key);
      return object ? { body: object.body as ReadableStream<Uint8Array>, size: object.size } : null;
    },
    remove: (key) => bucket.delete(key),
  };
}

function ai(env: Env): Llm | null {
  const provider = env.AI_PROVIDER ?? (env.AI ? "workers-ai" : "none");
  if (provider === "claude" && env.ANTHROPIC_API_KEY) return claudeLlm(env.ANTHROPIC_API_KEY, env.AI_MODEL || undefined);
  if (provider === "workers-ai" && env.AI) return workersAiLlm(env.AI, env.AI_MODEL || undefined);
  return null;
}

function app(env: Env, execution: Execution) {
  const deps: Deps = {
    db: new SqlDb(d1Driver(env.DB)),
    blobs: documents(env.DOCUMENTS),
    mailer: env.RESEND_API_KEY && env.MAIL_FROM ? resendMailer(env.RESEND_API_KEY, env.MAIL_FROM) : null,
    llm: ai(env),
    now: () => Date.now(),
    // What can finish after the answer has gone (sending a message, an AI's reading) does not hold the answer back.
    defer: (work) => execution.waitUntil(work),
    config: { secret: env.VAULT_SECRET ?? "", ownerEmail: env.OWNER_EMAIL ?? "", origin: env.ORIGIN ?? "", demo: false, cookieSecure: true, allowBearer: false, requireOwnerTotp: env.REQUIRE_OWNER_2FA !== "false", exposeMail: false },
  };
  return createApp(deps);
}

/**
 * What the browser is told about the page: run only this site's own scripts,
 * talk only to this site, never sit inside another site's frame. A script
 * that someone managed to inject would not run.
 */
export const PAGE_HEADERS: Record<string, string> = {
  "content-security-policy": [
    "default-src 'none'",
    "script-src 'self'",
    // Styles set by the page's own code as it draws; no script can come in this way.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; "),
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "cross-origin-opener-policy": "same-origin",
  // Nothing of this site is for another site to load, and no plug-in policy file opens it to one.
  "cross-origin-resource-policy": "same-origin",
  "x-permitted-cross-domain-policies": "none",
  "origin-agent-cluster": "?1",
};

export default {
  async fetch(request: Request, env: Env, execution: Execution): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await app(env, execution).handle(request);
      } catch {
        // A missing or malformed setting: said plainly to whoever is setting the server up, with nothing of the settings in it.
        return Response.json({ error: "unavailable", message: "the server is not set up yet" }, { status: 503, headers: { "cache-control": "no-store" } });
      }
    }
    const page = await env.ASSETS.fetch(request);
    const headers = new Headers(page.headers);
    for (const [name, value] of Object.entries(PAGE_HEADERS)) headers.set(name, value);
    // The page itself is always asked for again, so that a new version is seen at once; its files are named after their content and can be kept.
    if ((headers.get("content-type") ?? "").includes("text/html")) headers.set("cache-control", "no-cache");
    return new Response(page.body, { status: page.status, headers });
  },

  /**
   * Runs on the schedule in `wrangler.jsonc`: ends what time has ended, sends
   * the reminders that are due, forgets what is too old to matter. One run
   * does one bounded piece of that (a run, like a request, is allowed only so
   * many calls to the database), and the runs come often.
   */
  async scheduled(_event: unknown, env: Env, execution: Execution): Promise<void> {
    execution.waitUntil(app(env, execution).tick());
  },
};
