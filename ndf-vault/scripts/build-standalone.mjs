// Builds the vault as a page.
//
//   node scripts/build-standalone.mjs            one self-contained HTML page (dist/ndf-vault.html) that is its own
//                                                 server, as a demonstration: JS, CSS and font all inside the page.
//   node scripts/build-standalone.mjs --server   the page a real server hosts (worker/public/): the script and the
//                                                 styles in files of their own, so that the page can forbid inline
//                                                 scripts, and the access server at the same address.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const hosted = process.argv.includes("--server");
if (hosted) process.env.VAULT_SERVER = "same-origin";
const out = resolve(root, "dist");
mkdirSync(out, { recursive: true });

const js = await build({
  entryPoints: [resolve(root, "standalone/main.tsx")],
  bundle: true,
  minify: true,
  write: false,
  format: "iife",
  target: "es2022",
  jsx: "automatic",
  alias: { "@": resolve(root, "src") },
  // VAULT_SERVER names the access server the page talks to ("same-origin" when it is served by that server). Empty: the page is its own, as a demonstration.
  define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_VAULT_SERVER": JSON.stringify(process.env.VAULT_SERVER ?? "") },
  logOverride: { "module-level-directive": "silent" },
  legalComments: "none",
});
const script = js.outputFiles[0].text;

execFileSync(resolve(root, "node_modules/.bin/tailwindcss"), ["-i", "src/app/globals.css", "-o", "dist/app.css", "--minify"], { cwd: root, stdio: "pipe" });

if (hosted) {
  const site = resolve(root, "worker/public");
  mkdirSync(site, { recursive: true });
  // Files are named after their content: a browser may keep them for good, and a new build is never mistaken for an old one.
  for (const old of readdirSync(site)) if (/^(app\.[0-9a-f]+\.(js|css)|geist\.woff2|index\.html)$/.test(old)) rmSync(resolve(site, old));
  const stamp = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);
  const styles = `@font-face{font-family:"Geist";src:url(/geist.woff2) format("woff2");font-weight:100 900;font-display:swap}:root{--font-geist:"Geist";color-scheme:light}html,body,#vault-root{height:100%}body{margin:0}` + readFileSync(resolve(out, "app.css"), "utf8");
  const jsName = `app.${stamp(script)}.js`;
  const cssName = `app.${stamp(styles)}.css`;
  writeFileSync(resolve(site, jsName), script);
  writeFileSync(resolve(site, cssName), styles);
  copyFileSync(resolve(root, "src/app/fonts/geist-latin-wght-normal.woff2"), resolve(site, "geist.woff2"));
  // No script and no style inside the page itself: the server tells the browser to run nothing that is.
  // Each file is named with its fingerprint: a file altered on the way, or swapped on the server, is one the browser refuses to run.
  const seal = (content) => `sha384-${createHash("sha384").update(content).digest("base64")}`;
  writeFileSync(
    resolve(site, "index.html"),
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>NDF Vault</title><link rel="stylesheet" href="/${cssName}" integrity="${seal(styles)}"></head><body><div id="vault-root"></div><script src="/${jsName}" integrity="${seal(script)}" defer></script></body></html>\n`,
  );
  // The same four files once more, under endings the Worker's bundler reads as text and as bytes: packed inside the Worker, they go up with it in one piece.
  const packed = resolve(root, "worker/embedded");
  rmSync(packed, { recursive: true, force: true });
  mkdirSync(packed, { recursive: true });
  copyFileSync(resolve(site, "index.html"), resolve(packed, "index.html"));
  writeFileSync(resolve(packed, "app.js.txt"), script);
  writeFileSync(resolve(packed, "app.css.txt"), styles);
  copyFileSync(resolve(site, "geist.woff2"), resolve(packed, "geist.bin"));
  console.log(`worker/public/index.html  (${jsName} ${(script.length / 1024).toFixed(0)} KB, ${cssName} ${(styles.length / 1024).toFixed(0)} KB)`);
  process.exit(0);
}

const font = readFileSync(resolve(root, "src/app/fonts/geist-latin-wght-normal.woff2")).toString("base64");
const css =
  `@font-face{font-family:"Geist";src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900;font-display:swap}` +
  `:root{--font-geist:"Geist"}` +
  readFileSync(resolve(out, "app.css"), "utf8");

if (/<\/script/i.test(script)) throw new Error("bundle contains a closing script tag");
if (/<\/style/i.test(css)) throw new Error("css contains a closing style tag");

// The host wraps this content in its own document skeleton, so there is no doctype, head or body here.
const page = `<title>NDF Vault</title>
<style>${css}</style>
<div id="vault-root" style="height:100%"></div>
<script>${script}</script>
`;
writeFileSync(resolve(out, "ndf-vault.html"), page);

// Same content inside a document shaped like the host's skeleton (charset, viewport and its small reset), to open locally.
const reset = `:root{color-scheme:light;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}`;
writeFileSync(
  resolve(out, "preview.html"),
  `<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>${reset}</style></head><body>${page}</body></html>`,
);
console.log(`dist/ndf-vault.html  ${(page.length / 1024).toFixed(0)} KB  (js ${(script.length / 1024).toFixed(0)} KB, css ${(css.length / 1024).toFixed(0)} KB)`);
