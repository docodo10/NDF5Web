import type { APIRequestContext, Page } from "@playwright/test";

/**
 * Helpers for the connected mode: the page as a real server hosts it, with
 * the access server behind it (scripts/serve-server.mjs). The tests look
 * inside that server, and move its clock, through the addresses under
 * /__test/, which exist only there.
 */
export const SERVER = "http://127.0.0.1:4174";
export const OWNER = "owner@ndf5.test";

interface Sent {
  to: string;
  subject: string;
  text: string;
}

const control = async <T>(request: APIRequestContext, path: string): Promise<T> => (await request.get(`${SERVER}/__test/${path}`)).json() as Promise<T>;

/** Starts the server again from nothing: no people, no requests, no licenses, no mail, the clock at now. */
export const reset = (request: APIRequestContext) => control<{ ok: true }>(request, "reset");

/** The messages the server sent to an address, oldest first. */
export const mailTo = (request: APIRequestContext, to: string) => control<Sent[]>(request, `mail?to=${encodeURIComponent(to)}`);

/** The code in the last message sent to an address. */
export async function mailedCode(request: APIRequestContext, to: string): Promise<string> {
  const code = (await mailTo(request, to)).filter((m) => /^\d{6,10}$/m.test(m.text)).at(-1)?.text.match(/^\d{6,10}$/m)?.[0];
  if (!code) throw new Error(`no code was sent to ${to}`);
  return code;
}

/** Moves the server's clock forward. */
export const advance = (request: APIRequestContext, ms: number) => control<{ now: string }>(request, `advance?ms=${ms}`);

/** Runs what the server does on its schedule: ends what time has ended, sends reminders. */
export const sweep = (request: APIRequestContext) => control<{ ok: true }>(request, "sweep");

/** Connects an AI that gives this answer to whatever it is asked, or, with null, disconnects it. */
export const setAi = (request: APIRequestContext, answer: unknown | null) => control<{ connected: boolean }>(request, `llm${answer === null ? "" : `?answer=${encodeURIComponent(JSON.stringify(answer))}`}`);

/** Opens the connected page. Nobody is signed in until they sign in. */
export async function openServer(page: Page, hash = "", options: { lang?: "en" | "fr"; tour?: boolean } = {}): Promise<void> {
  if (!options.tour) {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("ndf-vault-tour-done", "1");
      } catch {
        /* storage refused */
      }
    });
  }
  await page.goto(`${SERVER}/${options.lang ? `?lang=${options.lang}` : ""}${hash ? `#${hash}` : ""}`);
}
