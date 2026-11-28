import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CSRF_HEADER } from "@/access/contract";
import { looseJson } from "@/server/core";
import { sha256Bytes, totpAt, totpCounter } from "@/server/crypto";
import { claudeLlm, workersAiLlm } from "../../../worker/llm";
import { resendMailer } from "../../../worker/mail";

/**
 * The server as Cloudflare runs it: the real Worker, in Cloudflare's own
 * runtime, with a real D1 database and a real R2 bucket, all on this
 * machine. Only the mail service is stood in for, to read what was sent.
 */
const root = fileURLToPath(new URL("../../..", import.meta.url));
const ORIGIN = "https://vault.test";
const OWNER = "owner@ndf5.test";

let mf: Miniflare;
const mailbox: { to: string; subject: string; text: string; from: string }[] = [];

async function start(bindings: Record<string, string>): Promise<Miniflare> {
  const bundle = await build({ entryPoints: [`${root}worker/index.ts`], bundle: true, write: false, format: "esm", target: "es2022", platform: "neutral", mainFields: ["browser", "module", "main"], conditions: ["workerd", "worker", "browser"], external: ["node:*"], logLevel: "silent" });
  const worker = new Miniflare({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-07-01",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: ["DB"],
    r2Buckets: ["DOCUMENTS"],
    bindings,
    serviceBindings: { ASSETS: () => new Response("<!doctype html><title>NDF Vault</title>", { headers: { "content-type": "text/html; charset=utf-8" } }) },
    // What the Worker sends out is caught here instead of reaching the mail service.
    outboundService: async (request: Request) => {
      if (new URL(request.url).host !== "api.resend.com") return new Response("blocked", { status: 502 });
      const body = (await request.json()) as { to: string[]; subject: string; text: string; from: string };
      mailbox.push({ to: body.to[0], subject: body.subject, text: body.text, from: body.from });
      return Response.json({ id: "sent" });
    },
  } as never);
  const db = await worker.getD1Database("DB");
  for (const statement of readFileSync(`${root}worker/migrations/0001_init.sql`, "utf8").split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await db.prepare(statement).run();
  return worker;
}

/** One browser: it keeps the cookies it is given. */
function browser(worker: Miniflare, ip = "203.0.113.7") {
  let cookie = "";
  const call = async (method: string, path: string, body?: unknown, raw?: ArrayBuffer) => {
    const headers: Record<string, string> = { "cf-connecting-ip": ip, origin: ORIGIN };
    if (cookie) headers.cookie = cookie;
    if (method !== "GET") headers[CSRF_HEADER] = "1";
    if (raw) headers["content-length"] = String(raw.byteLength);
    else if (method !== "GET") headers["content-type"] = "application/json";
    const response = await worker.dispatchFetch(`${ORIGIN}${path}`, { method, headers, body: raw ?? (method === "GET" ? undefined : JSON.stringify(body ?? {})) });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
    const json = (response.headers.get("content-type") ?? "").includes("json");
    return { status: response.status, body: (json ? await response.json() : await response.text()) as Record<string, any>, headers: response.headers };
  };
  return { call, cookie: () => cookie };
}

const codeFor = (to: string) => mailbox.filter((m) => m.to === to).at(-1)!.text.match(/^\d{6}$/m)![0];

beforeAll(async () => {
  mf = await start({ VAULT_SECRET: "a-secret-long-enough-for-the-worker-0123456789", OWNER_EMAIL: OWNER, ORIGIN, RESEND_API_KEY: "re_test", MAIL_FROM: "vault@ndf5.test" });
}, 60_000);

afterAll(async () => {
  await mf?.dispose();
});

describe("the Worker", () => {
  it("serves the page with headers that forbid inline scripts, framing and talking to other sites", async () => {
    const page = await mf.dispatchFetch(`${ORIGIN}/`);
    expect(await page.text()).toContain("NDF Vault");
    const csp = page.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(page.headers.get("x-frame-options")).toBe("DENY");
    expect(page.headers.get("strict-transport-security")).toContain("max-age=31536000");
    expect(page.headers.get("cache-control")).toBe("no-cache");
  });

  it("answers the API from D1, and says it is not a demonstration", async () => {
    const { call } = browser(mf);
    const info = await call("GET", "/api/public");
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({ service: "ndf-vault", demo: false, applyOpen: true });
    expect(info.headers.get("cache-control")).toBe("no-store");
  });

  it("takes a request from the form to a signed-in guest, with real mail, a real cookie and the owner's second step", async () => {
    const visitor = browser(mf, "198.51.100.20");
    const email = "avery@northlight.test";
    const applied = await visitor.call("POST", "/api/apply", { email, name: "Avery Chen", company: "Northlight", title: "SVP", category: "studio", message: "We would like to review the saga overview.", referral: "", invitationCode: "", answers: {}, lang: "en", website: "", elapsedMs: 9000 });
    expect(applied.status).toBe(200);
    expect(mailbox.at(-1)).toMatchObject({ to: email, subject: "Confirm your email address", from: "NDF Vault <vault@ndf5.test>" });
    const confirmed = await visitor.call("POST", "/api/auth/verify", { challengeId: applied.body.challengeId, code: codeFor(email) });
    expect(confirmed.body).toMatchObject({ kind: "application", status: { status: "pending", reference: expect.stringMatching(/^R-\d{4}-0001$/) } });
    expect(mailbox.some((m) => m.to === OWNER && m.subject.includes("New request for access: Avery Chen"))).toBe(true);
    // The code never sits readable in the database on a real server.
    const stored = await (await mf.getD1Database("DB")).prepare("SELECT body FROM mail WHERE kind = 'code.apply'").all<{ body: string }>();
    expect(stored.results[0].body).toContain("••••••");

    // The owner: a code by email, then an authenticator app, before the console opens.
    const owner = browser(mf, "203.0.113.50");
    const start = await owner.call("POST", "/api/auth/start", { email: OWNER });
    const first = await owner.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: codeFor(OWNER) });
    expect(first.body.me).toMatchObject({ role: "owner", stage: "totp-enroll" });
    expect(owner.cookie()).toMatch(/^__Host-ndfv=/);
    expect(first.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Lax; .*Secure/);
    // The token does not travel in a header on a real server.
    expect(first.headers.get("x-ndf-session")).toBeNull();
    expect((await owner.call("GET", "/api/admin/applications")).status).toBe(403);
    const setup = await owner.call("POST", "/api/auth/totp/setup");
    const enabled = await owner.call("POST", "/api/auth/totp/enable", { code: await totpAt(setup.body.secret, totpCounter(Date.now())) });
    expect(enabled.body.recoveryCodes).toHaveLength(8);

    const queue = await owner.call("GET", "/api/admin/applications");
    expect(queue.body.queue).toHaveLength(1);
    const approved = await owner.call("POST", `/api/admin/applications/${queue.body.queue[0].id}/approve`, { typeId: "type_guest" });
    expect(approved.body).toMatchObject({ status: "approved" });
    expect(mailbox.at(-1)).toMatchObject({ to: email, subject: "Your access to NDF Vault is approved" });
    expect(mailbox.at(-1)!.text).toContain(`${ORIGIN}/#signin`);

    const signin = await visitor.call("POST", "/api/auth/start", { email });
    const session = await visitor.call("POST", "/api/auth/verify", { challengeId: signin.body.challengeId, code: codeFor(email) });
    expect(session.body.me).toMatchObject({ role: "guest", stage: "agreements", license: { level: 1, status: "active" } });
    await visitor.call("POST", "/api/portal/agreements", { versions: { terms: "sample" } });

    // A document goes to R2, checked against its fingerprint by R2 itself, and comes back to the guest.
    const bytes = new TextEncoder().encode("the saga overview").buffer as ArrayBuffer;
    await owner.call("PUT", "/api/admin/folders", { folders: [{ id: "start", parentId: null, name: "Start Here", code: "", index: "00", sort: 0 }] });
    const published = await owner.call("PUT", "/api/admin/documents/f-1", { folderId: "start", name: "Overview", ext: "txt", kind: "txt", mime: "text/plain", size: bytes.byteLength, sha256: await sha256Bytes(bytes), pages: 1, level: 1, protection: "view" });
    expect(published.body.needsContent).toBe(true);
    const wrong = await owner.call("PUT", "/api/admin/documents/f-1/content", undefined, new TextEncoder().encode("the saga overvieW").buffer as ArrayBuffer);
    expect(wrong.body).toMatchObject({ error: "invalid", fields: { sha256: "mismatch" } });
    expect((await owner.call("PUT", "/api/admin/documents/f-1/content", undefined, bytes)).body).toEqual({ stored: true });
    const room = await visitor.call("GET", "/api/portal/room");
    expect(room.body.documents.map((d: { name: string }) => d.name)).toEqual(["Overview"]);
    const opened = await visitor.call("GET", "/api/portal/documents/f-1/content");
    expect(opened.body).toBe("the saga overview");
    expect(opened.headers.get("x-opening-code")).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(opened.headers.get("cache-control")).toBe("no-store, private");
    // Someone who is not signed in gets nothing, and learns nothing about whether the document exists.
    expect((await browser(mf).call("GET", "/api/portal/documents/f-1/content")).status).toBe(401);

    const log = await owner.call("POST", "/api/admin/log/verify", {});
    expect(log.body).toMatchObject({ ok: true, brokenAt: null });
  }, 60_000);

  it("refuses a change that comes from another site, or without the header a page elsewhere cannot set", async () => {
    const foreign = await mf.dispatchFetch(`${ORIGIN}/api/auth/start`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.test", [CSRF_HEADER]: "1" }, body: JSON.stringify({ email: OWNER }) });
    expect(foreign.status).toBe(403);
    const bare = await mf.dispatchFetch(`${ORIGIN}/api/auth/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: OWNER }) });
    expect(bare.status).toBe(403);
  });

  it("tidies up on its schedule", async () => {
    const worker = (await mf.getWorker()) as unknown as { scheduled: (options: { cron: string }) => Promise<{ outcome: string }> };
    const result = await worker.scheduled({ cron: "17 * * * *" });
    expect(result.outcome).toBe("ok");
    const noted = await (await mf.getD1Database("DB")).prepare("SELECT value FROM settings WHERE key = 'swept_at'").first<{ value: string }>();
    expect(Date.now() - Date.parse(JSON.parse(noted!.value))).toBeLessThan(60_000);
  });

  it("says plainly that it is not set up when its settings are missing, and nothing more", async () => {
    const bare = await start({ OWNER_EMAIL: "", ORIGIN, VAULT_SECRET: "short" });
    try {
      const reply = await bare.dispatchFetch(`${ORIGIN}/api/public`);
      expect(reply.status).toBe(503);
      expect(await reply.json()).toEqual({ error: "unavailable", message: "the server is not set up yet" });
    } finally {
      await bare.dispose();
    }
  }, 60_000);
});

describe("the mail service", () => {
  it("is given the message, with a sender nobody can rewrite from a name", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const mailer = resendMailer("re_key", "vault@ndf5.test", (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response("{}", { status: 200 });
    }) as never);
    await mailer.send({ to: "a@x.test", fromName: `NDF "Vault" <evil@x.test>\r\nBcc: b@x.test`, replyTo: "owner@ndf5.test", subject: "Hello", text: "Text", html: "<p>Text</p>" });
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe("Bearer re_key");
    const body = JSON.parse(calls[0].init.body as string);
    expect(body).toMatchObject({ from: "NDF Vault evil@x.testBcc: b@x.test <vault@ndf5.test>", to: ["a@x.test"], subject: "Hello", reply_to: "owner@ndf5.test" });
  });

  it("reports a refusal, so that the outbox can say the message did not go", async () => {
    const mailer = resendMailer("re_key", "vault@ndf5.test", (async () => new Response("no", { status: 422 })) as never);
    await expect(mailer.send({ to: "a@x.test", fromName: "NDF Vault", replyTo: "", subject: "s", text: "t", html: "h" })).rejects.toThrow("mail service answered 422");
  });
});

describe("the AIs", () => {
  const schema = { type: "object" };

  it("reads JSON out of an answer with words or a code fence around it", () => {
    expect(looseJson('{"a":1}')).toEqual({ a: 1 });
    expect(looseJson('Here it is:\n```json\n{"a": [1, 2]}\n```\nHope it helps.')).toEqual({ a: [1, 2] });
    expect(looseJson('Sure! {"a": {"b": "}"}} Done.')).toEqual({ a: { b: "}" } });
    expect(() => looseJson("no json here")).toThrow();
  });

  it("asks Cloudflare's AI for an answer of the right shape, and reads it whether it comes as an object or as text", async () => {
    const asked: Record<string, unknown>[] = [];
    const llm = workersAiLlm({ run: async (model, input) => (asked.push({ model, ...input }), { response: { priority: 80 } }) });
    expect(await llm.json("prompt", { maxTokens: 500, schema })).toEqual({ priority: 80 });
    expect(asked[0]).toMatchObject({ model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", max_tokens: 500, response_format: { type: "json_schema", json_schema: schema } });
    expect(llm).toMatchObject({ interactive: false, name: "Workers AI (llama-3.3-70b-instruct-fp8-fast)" });
    const asText = workersAiLlm({ run: async () => ({ response: 'Answer: {"priority": 70}' }) }, "@cf/other/model");
    expect(await asText.json("prompt", { maxTokens: 500, schema })).toEqual({ priority: 70 });
    await expect(workersAiLlm({ run: async () => ({}) }).json("prompt", { maxTokens: 500, schema })).rejects.toThrow("no answer");
  });

  it("asks Claude with the answer held to a schema, and treats a refusal or a cut-off answer as no answer", async () => {
    const asked: Record<string, unknown>[] = [];
    const client = (reply: Record<string, unknown>) => ({ beta: { messages: { create: async (params: Record<string, unknown>) => (asked.push(params), reply) } } }) as never;
    const llm = claudeLlm("key", undefined, client({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: '{"priority": 90}' }] }));
    expect(await llm.json("prompt", { maxTokens: 1200, schema })).toEqual({ priority: 90 });
    expect(asked[0]).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default", betas: ["server-side-fallback-2026-07-01"], output_config: { effort: "low", format: { type: "json_schema", schema } }, messages: [{ role: "user", content: "prompt" }] });
    expect(asked[0]).not.toHaveProperty("thinking");
    expect(llm.name).toBe("Claude (claude-opus-5-5)");
    await expect(claudeLlm("key", "claude-haiku-5-5", client({ stop_reason: "refusal", content: [] })).json("p", { maxTokens: 100, schema })).rejects.toThrow("declined");
    await expect(claudeLlm("key", undefined, client({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"a":' }] })).json("p", { maxTokens: 100, schema })).rejects.toThrow("cut short");
  });
});
