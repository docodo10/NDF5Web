/**
 * NDF Vault on Cloudflare, in one piece: the server of `index.ts`, with the
 * page and its files packed inside (see `embedded.ts`). This is what
 * `wrangler.jsonc` publishes.
 */
import { embedded } from "./embedded";
import worker, { type Env } from "./index";

type Settings = Omit<Env, "ASSETS">;
interface Execution {
  waitUntil(work: Promise<unknown>): void;
}

export default {
  fetch: (request: Request, env: Settings, execution: Execution): Promise<Response> => worker.fetch(request, { ...env, ASSETS: embedded }, execution),
  scheduled: (event: unknown, env: Settings, execution: Execution): Promise<void> => worker.scheduled(event, { ...env, ASSETS: embedded }, execution),
};
