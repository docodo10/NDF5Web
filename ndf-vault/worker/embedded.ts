/**
 * The page and its files, carried inside the Worker itself.
 *
 * Cloudflare can also serve a Worker's files from a store of their own, but
 * filling that store takes a separate upload with a pass of its own. Packed
 * in the Worker, the page goes up with the server in one piece: there is one
 * thing to publish, and the page and the server it talks to can never be two
 * different versions.
 *
 * The four files are written by `npm run build:server` into worker/embedded/.
 */
import page from "./embedded/index.html";
import script from "./embedded/app.js.txt";
import styles from "./embedded/app.css.txt";
import font from "./embedded/geist.bin";

interface Kept {
  body: string | ArrayBuffer;
  type: string;
  /** True for a file named after its content: it can be kept by the browser for good. */
  lasting: boolean;
}

/** The address the page itself gives for its script and its styles: their names carry their fingerprint. */
const named = (pattern: RegExp): string => pattern.exec(page)?.[1] ?? "";

const FILES = new Map<string, Kept>([
  ["/", { body: page, type: "text/html; charset=utf-8", lasting: false }],
  ["/index.html", { body: page, type: "text/html; charset=utf-8", lasting: false }],
  [named(/<script src="(\/app\.[0-9a-f]+\.js)"/), { body: script, type: "text/javascript; charset=utf-8", lasting: true }],
  [named(/<link rel="stylesheet" href="(\/app\.[0-9a-f]+\.css)"/), { body: styles, type: "text/css; charset=utf-8", lasting: true }],
  ["/geist.woff2", { body: font, type: "font/woff2", lasting: true }],
]);

/** Answers as Cloudflare's own store of files would: the file asked for, or "not found". */
export const embedded = {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("method not allowed", { status: 405, headers: { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" } });
    const file = FILES.get(new URL(request.url).pathname);
    if (!file) return new Response("not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    return new Response(request.method === "HEAD" ? null : file.body, {
      headers: { "content-type": file.type, "cache-control": file.lasting ? "public, max-age=31536000, immutable" : "no-cache" },
    });
  },
};
