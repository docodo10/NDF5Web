import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

/**
 * The Worker exactly as it is published: the server with the page and its
 * files packed inside (worker/standalone.ts), run in Cloudflare's own local
 * runtime and visited with a real browser. `npm run test:e2e` builds the
 * page first, so what is tested is what would go up.
 */
const root = `${resolve(__dirname, "../..")}/`;
const PORT = 4175;
const ORIGIN = `http://127.0.0.1:${PORT}`;
let worker: Miniflare;

// One Worker on one port for both tests: they run one after the other, in one process.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const bundle = await build({
    entryPoints: [`${root}worker/standalone.ts`], bundle: true, write: false, format: "esm", target: "es2022", platform: "neutral", mainFields: ["browser", "module", "main"], conditions: ["workerd", "worker", "browser"], external: ["node:*"], logLevel: "silent",
    // As Cloudflare's bundler reads them: text for the page, its script and its styles; bytes for the font.
    loader: { ".html": "text", ".txt": "text", ".bin": "binary" },
  });
  worker = new Miniflare({
    modules: true, script: bundle.outputFiles[0].text, compatibilityDate: "2026-07-01", compatibilityFlags: ["nodejs_compat"], host: "127.0.0.1", port: PORT,
    d1Databases: ["DB"], r2Buckets: ["DOCUMENTS"],
    bindings: { VAULT_SECRET: "a-secret-for-this-test-only-0123456789abcdef", OWNER_EMAIL: "owner@ndf5.test", ORIGIN },
  } as never);
  const db = await worker.getD1Database("DB");
  for (const statement of readFileSync(`${root}worker/migrations/0001_init.sql`, "utf8").split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await db.prepare(statement).run();
  await worker.ready;
});

test.afterAll(async () => {
  await worker?.dispose();
});

test("the published Worker serves its own page, each file under its fingerprint, and nothing else", async ({ request }) => {
  const page = await request.get(`${ORIGIN}/`);
  expect(page.status()).toBe(200);
  expect(page.headers()["content-type"]).toContain("text/html");
  expect(page.headers()["cache-control"]).toBe("no-cache");
  expect(page.headers()["content-security-policy"]).toContain("script-src 'self'");
  const html = await page.text();
  const files = [...html.matchAll(/(?:src|href)="(\/app\.[^"]+)" integrity="(sha384-[^"]+)"/g)].map((m) => ({ path: m[1], seal: m[2] }));
  expect(files).toHaveLength(2);
  for (const { path, seal } of files) {
    const file = await request.get(`${ORIGIN}${path}`);
    expect(file.status(), path).toBe(200);
    // The bytes served are the bytes the page vouches for: a browser would refuse anything else.
    expect(`sha384-${createHash("sha384").update(await file.body()).digest("base64")}`, path).toBe(seal);
    expect(file.headers()["cache-control"]).toContain("immutable");
    expect(file.headers()["content-type"]).toContain(path.endsWith(".js") ? "text/javascript" : "text/css");
    expect(file.headers()["x-content-type-options"]).toBe("nosniff");
  }
  const font = await request.get(`${ORIGIN}/geist.woff2`);
  expect(font.status()).toBe(200);
  expect((await font.body()).subarray(0, 4).toString("latin1")).toBe("wOF2");
  // Nothing else is there to be found, and nothing but reading is taken.
  for (const path of ["/app.js", "/index.htm", "/.env", "/worker/index.ts", "/embedded/index.html"]) expect((await request.get(`${ORIGIN}${path}`)).status(), path).toBe(404);
  expect((await request.post(`${ORIGIN}/`, { data: "x" })).status()).toBe(405);
  // The server behind the page answers at the same address.
  const info = await request.get(`${ORIGIN}/api/public`);
  expect(await info.json()).toMatchObject({ service: "ndf-vault", demo: false, locked: false });
});

test("a browser opens the published page: the entrance shows, and nothing trips the page's own policy", async ({ page }) => {
  const refused: string[] = [];
  page.on("console", (m) => /Content Security Policy|Refused to|integrity/i.test(m.text()) && refused.push(m.text()));
  page.on("pageerror", (e) => refused.push(String(e)));
  await page.goto(`${ORIGIN}/`);
  await expect(page.locator("[data-entrance-brand]")).toBeVisible();
  await expect(page.locator("#enter-signin")).toBeVisible();
  // Nobody is anyone until they sign in: no vault, no demonstration.
  await expect(page.locator("#vault-main")).toHaveCount(0);
  await expect(page.locator("#demo-mailbox")).toHaveCount(0);
  expect(refused).toEqual([]);
});
