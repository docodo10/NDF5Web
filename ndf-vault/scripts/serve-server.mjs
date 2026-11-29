// Serves the page as a real server would host it (worker/public, built by `npm run build:server`) together with the
// access server, on http://127.0.0.1:4174, for the browser tests of the connected mode. No dependencies but esbuild.
import { build } from "esbuild";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const site = resolve(root, "worker/public");
const port = Number(process.env.SERVER_PORT ?? 4174);
const origin = `http://127.0.0.1:${port}`;
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2" };

const bundle = await build({ entryPoints: [resolve(root, "tests/e2e/server/app.ts")], bundle: true, write: false, format: "esm", platform: "node", target: "node22", logLevel: "silent" });
const { createTestServer, PAGE_HEADERS } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
const server = createTestServer(origin);

// Sent over plain http on this machine: asking the browser to insist on https would break the test, not prove anything.
const pageHeaders = Object.fromEntries(Object.entries(PAGE_HEADERS).filter(([name]) => name !== "strict-transport-security"));

async function body(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", origin);
    if (url.pathname.startsWith("/__test/")) {
      const result = await server.control(url.pathname.slice(8), url.searchParams);
      res.writeHead(result === null ? 404 : 200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(result));
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) if (typeof value === "string") headers.set(name, value);
      const hasBody = req.method !== "GET" && req.method !== "HEAD";
      const response = await server.handle(new Request(url, { method: req.method, headers, body: hasBody ? await body(req) : undefined }));
      const out = {};
      response.headers.forEach((value, name) => (out[name] = value));
      // Several cookies are several headers, not one with commas in it.
      const cookies = response.headers.getSetCookie();
      if (cookies.length) out["set-cookie"] = cookies;
      res.writeHead(response.status, out).end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
    const file = join(site, path === "/" || path === "\\" ? "index.html" : path);
    if (!file.startsWith(site)) {
      res.writeHead(403).end();
      return;
    }
    const content = await readFile(file);
    res.writeHead(200, { ...pageHeaders, "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(content);
  } catch (e) {
    if (e?.code === "ENOENT") res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    else res.writeHead(500, { "content-type": "text/plain" }).end("server error");
  }
}).listen(port, "127.0.0.1", () => console.log(`connected page and access server on ${origin}`));
