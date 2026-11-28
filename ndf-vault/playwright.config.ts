import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against what gets hosted: the self-contained page
 * (`npm run build:page`), and the page a real server hosts together with the
 * access server (`npm run build:server`).
 */
// Without a UTF-8 locale, headless Chromium replaces any download name that has an accent with "download".
const utf8 = /utf-?8/i.test(process.env.LC_ALL ?? process.env.LANG ?? "") ? {} : { LANG: "C.UTF-8", LC_ALL: "C.UTF-8" };

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  timeout: 45_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL: "http://127.0.0.1:4173",
    locale: "fr-CA",
    timezoneId: "America/Toronto",
    trace: "off",
    viewport: { width: 1440, height: 900 },
    launchOptions: { env: { ...(process.env as Record<string, string>), ...utf8 } },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: [
    // The page that is its own server, as hosted for review.
    { command: "node scripts/serve-dist.mjs", url: "http://127.0.0.1:4173/preview.html", reuseExistingServer: !process.env.CI, timeout: 20_000 },
    // The page as a real server hosts it, with the access server behind it (see tests/e2e/server/app.ts).
    { command: "node scripts/serve-server.mjs", url: "http://127.0.0.1:4174/__test/ping", reuseExistingServer: !process.env.CI, timeout: 30_000 },
  ],
});
