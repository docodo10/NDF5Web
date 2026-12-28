/* NDF Visits: counts the visits to www.ndf5.com and shows them to the owner at www.ndf5.com/visits/.
   One file, no build step: it can be pasted in Cloudflare's editor. See CONNECT.md.

   Two records, kept apart:
   - Totals, for every visitor. Each page view adds to counters (page, day, hour, language; and per
     day: country, internet network, referring site). No cookie, no visitor number, no IP address:
     nothing here says who, or that two views come from the same person.
   - Readings under a name, only for a person who received a personal link AND accepted.
     The server checks that acceptance itself on every page view.

   Needs: a D1 database bound as DB, and a secret OWNER_PASSWORD (14 characters or more).
   The tables are created on first use. */

const BASE = "/visits";
const ZONE = "America/Toronto";      // Montréal time, for days and hours
const KEEP_READINGS_DAYS = 365;      // readings under a name; an acceptance also lasts this long
const DAILY_MAX = 15000;             // events a day; the free plan's daily writes are shared with the Vault
const PER_MINUTE = 60;               // events a minute from one address (in memory only, never stored)
const LANGS = ["en", "fr", "es", "it", "ja"];
const SECTIONS = ["saga", "story", "locations", "characters", "timeline", "production", "business-finance", "talent-reps", "creator"];
const LEGAL = ["confidentiality-agreement", "terms-of-use", "privacy-policy", "cookie-policy", "disclaimer"];
const ROBOTS = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|whatsapp|curl|wget|python|monitor/i;
const COOKIE = "__Secure-ndf-visits";

const TABLES = [
  "CREATE TABLE IF NOT EXISTS totals (day TEXT, hour INTEGER, page TEXT, lang TEXT, visits INTEGER DEFAULT 0, views INTEGER DEFAULT 0, seconds INTEGER DEFAULT 0, sends INTEGER DEFAULT 0, PRIMARY KEY (day, hour, page, lang)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS origins (day TEXT, kind TEXT, name TEXT, visits INTEGER DEFAULT 0, views INTEGER DEFAULT 0, PRIMARY KEY (day, kind, name)) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS people (code TEXT PRIMARY KEY, name TEXT, org TEXT, lang TEXT, created TEXT, status TEXT, answered TEXT) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS readings (id TEXT PRIMARY KEY, code TEXT, at TEXT, page TEXT, lang TEXT, country TEXT, seconds INTEGER DEFAULT 0) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS tries (at INTEGER)",
  "CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID",
];

/* ------------------------------------------------------------------ Tools */

const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex", ...headers } });
const text = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const isCode = (v) => typeof v === "string" && /^[a-z2-9]{12}$/.test(v);
const isView = (v) => typeof v === "string" && /^[a-f0-9]{16}$/.test(v);

function newCode() {
  const letters = "abcdefghijkmnpqrstuvwxyz23456789"; // 32 signs, without l, o, 0 and 1
  return [...crypto.getRandomValues(new Uint8Array(12))].map((b) => letters[b % 32]).join("");
}

/** Montréal day, hour and minute of an instant. */
function local(ms = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ms).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), at: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` };
}
const daysAgo = (n) => local(Date.now() - n * 864e5).day;

/** The page and language behind an address of the site; null for anything else, so that nobody can fill the tables with made-up pages. */
function pageOf(path) {
  if (typeof path !== "string" || path.length > 160) return null;
  const m = path.toLowerCase().match(/^(.*?)(?:\.(fr|es|it|ja))?\.html$/);
  const lang = (m && m[2]) || "en";
  const stem = m ? m[1] : path;
  if (stem === "/" || stem === "/index") return { page: "home", lang };
  const s = stem.match(/^\/([a-z-]+)-l2-assets\/([a-z-]+)-l2$/);
  if (s && s[1] === s[2] && SECTIONS.includes(s[1])) return { page: s[1], lang };
  const l = stem.match(/^\/legal\/([a-z-]+)$/);
  return l && LEGAL.includes(l[1]) ? { page: l[1], lang } : null;
}

let ready = null;
function tables(env) {
  ready = ready || env.DB.batch(TABLES.map((t) => env.DB.prepare(t))).catch((e) => { ready = null; throw e; });
  return ready;
}

const recent = new Map(); // address -> [minute, count]; lives in memory for a minute or so, never written anywhere
function tooFast(request) {
  const who = request.headers.get("cf-connecting-ip") || "?";
  const minute = Math.floor(Date.now() / 60000);
  if (recent.size > 5000) recent.clear();
  const r = recent.get(who);
  const n = r && r[0] === minute ? r[1] + 1 : 1;
  recent.set(who, [minute, n]);
  return n > PER_MINUTE;
}

/* ------------------------------------------------------------------ Owner */

async function hmac(key, message) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const setup = (env) => ({ database: !!env.DB, password: !env.OWNER_PASSWORD ? "missing" : env.OWNER_PASSWORD.length < 14 ? "short" : "ok" });

/** The key that signs sessions: a random value kept in the database, joined to the password, so that a new password closes every remembered device. */
async function signingKey(env) {
  await env.DB.prepare("INSERT OR IGNORE INTO settings (name, value) VALUES ('key', ?)").bind(hex(crypto.getRandomValues(new Uint8Array(32)))).run();
  const row = await env.DB.prepare("SELECT value FROM settings WHERE name = 'key'").first();
  return `${row.value}:${env.OWNER_PASSWORD}`;
}
async function isOwner(request, env) {
  const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([a-f0-9]{32})\\.([a-f0-9]{64})`));
  if (!m || setup(env).password !== "ok" || Number(m[1]) < Date.now()) return false;
  return same(m[3], await hmac(await signingKey(env), `${m[1]}.${m[2]}`));
}
const cookie = (value, seconds) => ({ "set-cookie": `${COOKIE}=${value}; Path=${BASE}; HttpOnly; Secure; SameSite=Strict${seconds === null ? "" : `; Max-Age=${seconds}`}` });

async function signIn(env, body) {
  const now = Date.now();
  const failed = await env.DB.prepare("SELECT COUNT(*) AS n FROM tries WHERE at > ?").bind(now - 15 * 60000).first();
  if (failed.n >= 20) return json({ error: "wait" }, 429);
  const key = await signingKey(env);
  if (!same(await hmac(key, String(body.password || "")), await hmac(key, env.OWNER_PASSWORD))) {
    await env.DB.prepare("INSERT INTO tries (at) VALUES (?)").bind(now).run();
    return json({ error: "password" }, 401);
  }
  await env.DB.prepare("DELETE FROM tries").run();
  const hours = body.remember === true ? 90 * 24 : 12;
  const stem = `${now + hours * 3600000}.${hex(crypto.getRandomValues(new Uint8Array(16)))}`;
  return json({ ok: true }, 200, cookie(`${stem}.${await hmac(key, stem)}`, body.remember === true ? hours * 3600 : null));
}

/* --------------------------------------------------------------- Counting */

/** The person behind a personal link, when their acceptance still holds. */
async function accepted(env, code) {
  if (!isCode(code)) return null;
  const p = await env.DB.prepare("SELECT code, status, answered FROM people WHERE code = ?").bind(code).first();
  return p && p.status === "accepted" && p.answered.slice(0, 10) > daysAgo(KEEP_READINGS_DAYS) ? p : null;
}
async function full(env, day) {
  const r = await env.DB.prepare("SELECT SUM(views + sends) AS n FROM totals WHERE day = ?").bind(day).first();
  return (r.n || 0) >= DAILY_MAX;
}
const saveReading = (env, id, code, now, where, country) =>
  env.DB.prepare("INSERT OR IGNORE INTO readings (id, code, at, page, lang, country) VALUES (?, ?, ?, ?, ?, ?)").bind(id, code, now.at, where.page, where.lang, country);

async function view(request, env, body) {
  const where = pageOf(body.p);
  if (!where) return json({ error: "page" }, 400);
  if (ROBOTS.test(request.headers.get("user-agent") || "bot") || (await isOwner(request, env))) return json({ counted: false });
  const now = local();
  if (await full(env, now.day)) return json({ counted: false });
  const cf = request.cf || {};
  const country = /^[A-Z]{2}$/.test(cf.country || "") ? cf.country : "";
  const visit = body.e === true ? 1 : 0;
  const origin = (kind, name) => env.DB.prepare("INSERT INTO origins (day, kind, name, visits, views) VALUES (?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET visits = visits + excluded.visits, views = views + 1").bind(now.day, kind, name, visit);
  const work = [env.DB.prepare("INSERT INTO totals (day, hour, page, lang, visits, views) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET visits = visits + excluded.visits, views = views + 1").bind(now.day, now.hour, where.page, where.lang, visit)];
  if (country) work.push(origin("country", country));
  if (text(cf.asOrganization, 80)) work.push(origin("network", text(cf.asOrganization, 80)));
  if (visit) work.push(origin("source", /^[a-z0-9.-]{3,80}$/.test(body.r || "") ? body.r.replace(/^www\./, "") : ""));
  const person = body.k ? await accepted(env, body.k) : null;
  if (person && isView(body.v)) work.push(saveReading(env, body.v, person.code, now, where, country));
  if (Math.random() < 0.02) work.push(forget(env));
  await env.DB.batch(work);
  return json({ counted: true, stopped: !!body.k && !person });
}

async function time(request, env, body) {
  const where = pageOf(body.p);
  const s = Math.min(1800, Math.round(Number(body.s)));
  if (!where || !(s >= 1)) return json({ error: "time" }, 400);
  if (ROBOTS.test(request.headers.get("user-agent") || "bot") || (await isOwner(request, env))) return json({ counted: false });
  const now = local();
  if (await full(env, now.day)) return json({ counted: false });
  const work = [env.DB.prepare("INSERT INTO totals (day, hour, page, lang, seconds, sends) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET seconds = seconds + excluded.seconds, sends = sends + 1").bind(now.day, now.hour, where.page, where.lang, s)];
  if (body.k && isView(body.v) && (await accepted(env, body.k))) work.push(env.DB.prepare("UPDATE readings SET seconds = seconds + ? WHERE id = ? AND code = ?").bind(s, body.v, body.k));
  await env.DB.batch(work);
  return json({ counted: true });
}

/** What the site shows before asking: the name the link was prepared for. */
async function link(env, code) {
  const p = isCode(code) ? await env.DB.prepare("SELECT name, org FROM people WHERE code = ?").bind(code).first() : null;
  return p ? json(p) : json({ error: "unknown" }, 404);
}
/** The person's own answer. A refusal is not written down: the owner sees "no answer yet". */
async function answer(request, env, body) {
  if (!isCode(body.k)) return json({ error: "unknown" }, 404);
  const now = local();
  if (body.yes === true) {
    const r = await env.DB.prepare("UPDATE people SET status = 'accepted', answered = ? WHERE code = ?").bind(now.at, body.k).run();
    if (!r.meta.changes) return json({ error: "unknown" }, 404);
    const where = pageOf(body.p);
    if (where && isView(body.v)) await saveReading(env, body.v, body.k, now, where, /^[A-Z]{2}$/.test((request.cf || {}).country || "") ? request.cf.country : "").run();
  } else {
    await env.DB.prepare("UPDATE people SET status = 'stopped', answered = ? WHERE code = ? AND status = 'accepted'").bind(now.at, body.k).run();
  }
  return json({ ok: true });
}
const forget = (env) => env.DB.prepare("DELETE FROM readings WHERE at < ?").bind(daysAgo(KEEP_READINGS_DAYS));

/* ----------------------------------------------------------- Owner's pages */

async function summary(env, days) {
  const from = daysAgo(days - 1);
  const sums = "SUM(visits) AS visits, SUM(views) AS views, SUM(seconds) AS seconds";
  const q = (sql) => env.DB.prepare(sql).bind(from);
  const [, byDay, byHour, byPage, byLang, origins] = await env.DB.batch([
    forget(env),
    q(`SELECT day, ${sums} FROM totals WHERE day >= ? GROUP BY day ORDER BY day`),
    q(`SELECT hour, ${sums} FROM totals WHERE day >= ? GROUP BY hour ORDER BY hour`),
    q(`SELECT page, ${sums} FROM totals WHERE day >= ? GROUP BY page ORDER BY views DESC`),
    q(`SELECT lang AS name, SUM(visits) AS visits, SUM(views) AS views FROM totals WHERE day >= ? GROUP BY lang ORDER BY views DESC`),
    q("SELECT kind, name, SUM(visits) AS visits, SUM(views) AS views FROM origins WHERE day >= ? GROUP BY kind, name ORDER BY views DESC LIMIT 400"),
  ]);
  const kind = (k) => origins.results.filter((o) => o.kind === k).slice(0, 12);
  return json({ from, today: local().day, days: byDay.results, hours: byHour.results, pages: byPage.results, langs: byLang.results, countries: kind("country"), networks: kind("network"), sources: kind("source") });
}
async function people(env) {
  const r = await env.DB.prepare("SELECT p.code, p.name, p.org, p.lang, p.created, p.status, p.answered, COUNT(r.id) AS views, COALESCE(SUM(r.seconds), 0) AS seconds, MAX(r.at) AS last FROM people p LEFT JOIN readings r ON r.code = p.code GROUP BY p.code ORDER BY COALESCE(MAX(r.at), p.created) DESC LIMIT 500").all();
  return json({ people: r.results });
}
async function addPerson(env, body) {
  const name = text(body.name, 80), org = text(body.org, 80);
  if (!name) return json({ error: "name" }, 400);
  const code = newCode();
  await env.DB.prepare("INSERT INTO people (code, name, org, lang, created, status) VALUES (?, ?, ?, ?, ?, 'waiting')").bind(code, name, org, LANGS.includes(body.lang) ? body.lang : "en", local().at).run();
  return json({ code });
}
async function person(env, code) {
  if (!isCode(code)) return json({ error: "unknown" }, 404);
  const r = await env.DB.prepare("SELECT at, page, lang, country, seconds FROM readings WHERE code = ? ORDER BY at DESC LIMIT 500").bind(code).all();
  return json({ readings: r.results });
}
async function removePerson(env, body) {
  if (!isCode(body.code)) return json({ error: "unknown" }, 404);
  await env.DB.batch([env.DB.prepare("DELETE FROM readings WHERE code = ?").bind(body.code), env.DB.prepare("DELETE FROM people WHERE code = ?").bind(body.code)]);
  return json({ ok: true });
}

/* ----------------------------------------------------------------- Routing */

async function api(request, env, url) {
  const what = url.pathname.slice(`${BASE}/api/`.length);
  if (!env.DB) return json({ error: "setup" }, 503);
  const post = request.method === "POST";
  if (post && request.headers.get("origin") !== url.origin) return json({ error: "origin" }, 403);
  if (!post && request.method !== "GET") return json({ error: "method" }, 405);
  if (tooFast(request)) return json({ error: "wait" }, 429);
  let body = {};
  if (post) {
    const raw = await request.text();
    try { body = raw.length <= 2000 ? JSON.parse(raw) : null; } catch { body = null; }
    if (!body || typeof body !== "object") return json({ error: "body" }, 400);
  }
  await tables(env);
  if (post && what === "view") return view(request, env, body);
  if (post && what === "time") return time(request, env, body);
  if (post && what === "answer") return answer(request, env, body);
  if (!post && what === "link") return link(env, url.searchParams.get("k"));
  if (setup(env).password !== "ok") return json({ error: "setup" }, 503);
  if (post && what === "signin") return signIn(env, body);
  if (post && what === "signout") return json({ ok: true }, 200, cookie("", 0));
  if (!(await isOwner(request, env))) return json({ error: "signin" }, 401);
  if (!post && what === "summary") return summary(env, Math.min(365, Math.max(1, Number(url.searchParams.get("days")) || 30)));
  if (!post && what === "people") return people(env);
  if (!post && what === "person") return person(env, url.searchParams.get("k"));
  if (post && what === "person-add") return addPerson(env, body);
  if (post && what === "person-delete") return removePerson(env, body);
  return json({ error: "unknown" }, 404);
}

function page(env) {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  return new Response(PAGE.replaceAll("%NONCE%", nonce).replace("%SETUP%", JSON.stringify(setup(env))), {
    headers: {
      "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-frame-options": "DENY",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === BASE) return Response.redirect(`${url.origin}${BASE}/`, 302);
    if (url.pathname === `${BASE}/`) return page(env);
    if (!url.pathname.startsWith(`${BASE}/api/`)) return new Response("Not found", { status: 404 });
    try { return await api(request, env, url); }
    catch (e) { console.error(e); return json({ error: "server" }, 500); }
  },
};

/* -------------------------------------------------------------------- Page */

const PAGE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>NDF Visits</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=Playfair+Display:wght@600;700&display=swap">
<style nonce="%NONCE%">
:root { color-scheme: light; --azure: #1159b0; --deep: #0c4488; --sky: #1c74cc; --gold: #ffd23f; --ink: #0a1230; --soft: #4a5470; --line: #dbe3ef; --wash: #f3f7fc; --ochre: #8a5a00; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--wash); color: var(--ink); font: 400 1rem/1.55 Manrope, system-ui, sans-serif; }
h1, h2, h3 { font-family: "Playfair Display", Georgia, serif; line-height: 1.2; margin: 0; }
button, input, select { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus-visible { outline: 3px solid var(--gold); outline-offset: 2px; box-shadow: 0 0 0 2px var(--ink); }
[hidden] { display: none !important; }
header { background: var(--azure); color: #fff; border-bottom: 4px solid var(--gold); }
.bar { max-width: 70rem; margin: 0 auto; padding: 1rem 1.25rem; display: flex; flex-wrap: wrap; align-items: center; gap: .6rem 1rem; }
.bar h1 { font-size: 1.6rem; margin-right: auto; }
.bar button { background: transparent; border: 1px solid rgba(255,255,255,.6); color: #fff; border-radius: 8px; padding: .4rem .8rem; min-height: 2.5rem; }
.bar button:hover { background: var(--deep); }
.tabs { max-width: 70rem; margin: 0 auto; padding: 0 1.25rem; display: flex; gap: .25rem; }
.tabs button { background: transparent; border: 0; color: #fff; padding: .65rem 1.1rem; font-weight: 600; border-radius: 8px 8px 0 0; }
.tabs button[aria-selected="true"] { background: var(--gold); color: var(--ink); }
main { max-width: 70rem; margin: 0 auto; padding: 1.5rem 1.25rem 4rem; }
.primary { background: var(--azure); color: #fff; border: 0; border-radius: 8px; padding: .65rem 1.2rem; font-weight: 600; min-height: 2.75rem; }
.primary:hover { background: var(--deep); }
.plain { background: #fff; border: 1px solid var(--azure); color: var(--azure); border-radius: 8px; padding: .5rem .9rem; font-weight: 600; min-height: 2.5rem; }
.plain:hover { background: var(--wash); }
.quiet { background: none; border: 0; padding: .3rem 0; color: var(--azure); text-decoration: underline; text-underline-offset: 3px; }
.card { background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 1.25rem; }
.card h2 { font-size: 1.2rem; margin-bottom: .2rem; }
.note { color: var(--soft); font-size: .9rem; margin: 0 0 1rem; }
label { display: block; font-weight: 600; font-size: .92rem; margin-bottom: .3rem; }
input[type=text], input[type=password], select { width: 100%; border: 1px solid #9fb0c9; border-radius: 8px; padding: .55rem .7rem; background: #fff; min-height: 2.75rem; }
#gate { max-width: 27rem; margin: 6vh auto 0; }
#gate h2 { font-size: 1.6rem; margin-bottom: 1rem; }
.check { display: flex; gap: .55rem; align-items: center; font-weight: 500; margin: .9rem 0 .1rem; }
.check input { width: 1.15rem; height: 1.15rem; accent-color: var(--azure); }
.error { color: var(--ochre); font-weight: 600; min-height: 1.5rem; margin: .6rem 0 0; }
.periods { display: flex; flex-wrap: wrap; gap: .4rem; margin-bottom: 1.1rem; }
.periods button { background: #fff; border: 1px solid #9fb0c9; border-radius: 999px; padding: .4rem 1rem; min-height: 2.5rem; }
.periods button[aria-pressed="true"] { background: var(--azure); border-color: var(--azure); color: #fff; font-weight: 600; }
.tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: .9rem; margin-bottom: .9rem; }
.tile .k { color: var(--soft); font-size: .9rem; }
.tile .v { font-size: 1.75rem; font-weight: 600; line-height: 1.25; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: .9rem; margin-top: .9rem; }
.wide { grid-column: 1 / -1; }
.busy { opacity: .55; }
.head { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; }
.chart { position: relative; height: 13rem; margin: .8rem 0 0 2.6rem; }
.chart .g { position: absolute; left: 0; right: 0; height: 1px; background: var(--line); }
.chart .g span { position: absolute; right: calc(100% + .5rem); top: -.7rem; font-size: .78rem; color: var(--soft); font-variant-numeric: tabular-nums; }
.cols { position: absolute; inset: 0; display: flex; align-items: flex-end; gap: 2px; }
.col { flex: 1 1 0; height: 100%; display: flex; align-items: flex-end; justify-content: center; min-width: 0; }
.col i { display: block; width: 100%; max-width: 24px; background: var(--azure); border-radius: 4px 4px 0 0; }
.col.on i { background: var(--sky); }
.col.on { background: linear-gradient(rgba(17,89,176,.08), rgba(17,89,176,.08)); }
.ticks { display: flex; justify-content: space-between; margin: .4rem 0 0 2.6rem; font-size: .8rem; color: var(--soft); }
.tip { position: absolute; bottom: calc(100% + .25rem); transform: translateX(-50%); background: var(--ink); color: #fff; border-radius: 8px; padding: .45rem .7rem; font-size: .85rem; white-space: nowrap; pointer-events: none; z-index: 2; }
.tip b { font-size: 1rem; }
table { width: 100%; border-collapse: collapse; font-size: .94rem; }
th { text-align: left; font-weight: 600; color: var(--soft); font-size: .84rem; border-bottom: 1px solid #9fb0c9; padding: .35rem .5rem .35rem 0; }
td { border-bottom: 1px solid var(--line); padding: .5rem .5rem .5rem 0; vertical-align: top; overflow-wrap: anywhere; }
tr:last-child td { border-bottom: 0; }
.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; padding-right: 0; padding-left: .7rem; }
.meter { height: 6px; border-radius: 0 4px 4px 0; background: var(--azure); margin-top: .3rem; min-width: 2px; }
.scroll { max-height: 22rem; overflow: auto; margin-top: .8rem; }
.add { display: grid; grid-template-columns: 1.2fr 1.2fr .8fr auto; gap: .8rem; align-items: end; }
.made { margin-top: 1rem; padding: .9rem 1rem; background: #fff8dc; border-left: 4px solid var(--gold); }
.made code { display: block; overflow-wrap: anywhere; margin: .3rem 0 .7rem; font-size: .95rem; }
.empty { color: var(--soft); margin: .6rem 0 0; }
.who { background: none; border: 0; padding: 0; color: var(--azure); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; text-align: left; }
.sub { display: block; color: var(--soft); font-size: .86rem; }
dialog { border: 0; border-radius: 14px; padding: 0; width: min(44rem, calc(100vw - 1.5rem)); max-height: 88vh; color: inherit; }
dialog::backdrop { background: rgba(10,18,48,.55); }
.dlg { padding: 1.3rem; }
.dlg h2 { font-size: 1.4rem; }
.row { display: flex; flex-wrap: wrap; gap: .6rem; margin-top: 1.2rem; }
.row .push { margin-left: auto; }
@media (max-width: 760px) {
  .tiles { grid-template-columns: 1fr 1fr; } .grid { grid-template-columns: 1fr; } .add { grid-template-columns: 1fr; }
  .tile { padding: .9rem 1rem; } .tile .v { font-size: 1.4rem; } .card { padding: 1rem; }
  .people th:nth-child(2), .people td:nth-child(2), .people th:nth-child(4), .people td:nth-child(4) { display: none; }
  .bar { flex-wrap: nowrap; gap: .5rem; } .bar h1 { font-size: 1.3rem; } .bar button { font-size: .88rem; padding: .4rem .6rem; }
}
@media (min-width: 761px) { .only-phone { display: none; } }
</style>
</head>
<body>
<header>
  <div class="bar"><h1>NDF Visits</h1><button id="lang" type="button"></button><button id="out" type="button" hidden></button></div>
  <div class="tabs" role="tablist" id="tabs" hidden><button role="tab" type="button" id="t-visits" aria-controls="visits"></button><button role="tab" type="button" id="t-people" aria-controls="people"></button></div>
</header>
<main>
  <section id="gate" class="card" hidden></section>
  <section id="visits" role="tabpanel" aria-labelledby="t-visits" hidden></section>
  <section id="people" role="tabpanel" aria-labelledby="t-people" hidden></section>
</main>
<dialog id="dlg"></dialog>
<script nonce="%NONCE%">
(function () {
"use strict";
var SETUP = %SETUP%;
var T = {
en: { other: "Français", out: "Sign out", visits: "Visits", people: "People", signin: "Sign in", password: "Password", remember: "Remember me on this device", rememberNote: "Only on your own device. You stay signed in for 90 days.", enter: "Sign in", wrong: "This password is not right. Try again.", wait: "Too many attempts. Try again in 15 minutes.", fail: "The counter did not answer. Try again in a moment.", forgot: "Forgot my password?", forgotText: "In Cloudflare, open the ndf-visits Worker, then Settings, then Variables and Secrets. Give OWNER_PASSWORD a new value and deploy. Every remembered device is then signed out.",
 setupTitle: "Almost connected", setupDb: "The database is missing. In Cloudflare, add a D1 database binding named DB to this Worker.", setupPw: "The password is missing. In Cloudflare, add a secret named OWNER_PASSWORD to this Worker.", setupShort: "The password is too short. Give OWNER_PASSWORD at least 14 characters.",
 p7: "7 days", p30: "30 days", p90: "90 days", p365: "12 months", pagesRead: "Pages read", perVisit: "Average time per visit", perPage: "Average time per page",
 byDay: "Visits per day", byMonth: "Visits per month", byHour: "When people read", byHourNote: "Pages read by hour of the day, Montréal time", what: "What people read", whatNote: "Every visitor, without names", page: "Page", views: "Views", avg: "Average time", sources: "Where they come from", countries: "Countries", networks: "Internet networks", networksNote: "Usually a home provider. A studio or company may show under its own name.", langs: "Languages", name: "Name", visit: "Visits", direct: "Direct (typed, email or message)", none: "Nothing counted in this period yet.", table: "Show as a table", chart: "Show as a chart", day: "Day", month: "Month", hour: "Hour", own: "Your own visits are not counted on a device where you are signed in.",
 addTitle: "Send a personal link", addNote: "The person is asked once if NDF5 may note what they read. If they accept, you see it here. If they refuse, they count only in the totals.", pname: "Name", porg: "Organization", plang: "Language", create: "Create the link", made: "Link for {name}. Send it only to this person.", copy: "Copy the link", copied: "Copied", listTitle: "People with a personal link", person: "Person", status: "Status", last: "Last visit", read: "Pages", time: "Time", waiting: "No answer yet", accepted: "Accepted on {d}", stopped: "Stopped on {d}", nobody: "No personal link yet.", close: "Close", del: "Delete this person", delSure: "Delete the link and all readings?", whenH: "When", noReading: "Nothing recorded yet.", country: "Country", keep: "Readings are deleted after 12 months.", never: "Never" },
fr: { other: "English", out: "Se déconnecter", visits: "Visites", people: "Personnes", signin: "Connexion", password: "Mot de passe", remember: "Se souvenir de moi sur cet appareil", rememberNote: "Seulement sur votre propre appareil. Vous restez connecté pendant 90 jours.", enter: "Se connecter", wrong: "Ce mot de passe n’est pas le bon. Réessayez.", wait: "Trop de tentatives. Réessayez dans 15 minutes.", fail: "Le compteur n’a pas répondu. Réessayez dans un instant.", forgot: "Mot de passe oublié?", forgotText: "Dans Cloudflare, ouvrez le Worker ndf-visits, puis Settings, puis Variables and Secrets. Donnez une nouvelle valeur à OWNER_PASSWORD et déployez. Tous les appareils mémorisés sont alors déconnectés.",
 setupTitle: "Presque connecté", setupDb: "Il manque la base de données. Dans Cloudflare, ajoutez à ce Worker une liaison D1 nommée DB.", setupPw: "Il manque le mot de passe. Dans Cloudflare, ajoutez à ce Worker un secret nommé OWNER_PASSWORD.", setupShort: "Le mot de passe est trop court. Donnez au moins 14 caractères à OWNER_PASSWORD.",
 p7: "7 jours", p30: "30 jours", p90: "90 jours", p365: "12 mois", pagesRead: "Pages lues", perVisit: "Temps moyen par visite", perPage: "Temps moyen par page",
 byDay: "Visites par jour", byMonth: "Visites par mois", byHour: "Quand on lit", byHourNote: "Pages lues selon l’heure, à l’heure de Montréal", what: "Ce qu’on lit", whatNote: "Tous les visiteurs, sans noms", page: "Page", views: "Vues", avg: "Temps moyen", sources: "D’où ils viennent", countries: "Pays", networks: "Réseaux Internet", networksNote: "Le plus souvent un fournisseur résidentiel. Un studio ou une entreprise peut paraître sous son propre nom.", langs: "Langues", name: "Nom", visit: "Visites", direct: "Accès direct (adresse, courriel ou message)", none: "Rien n’a encore été compté pour cette période.", table: "Afficher en tableau", chart: "Afficher en graphique", day: "Jour", month: "Mois", hour: "Heure", own: "Vos propres visites ne sont pas comptées sur un appareil où vous êtes connecté.",
 addTitle: "Envoyer un lien personnel", addNote: "On demande une fois à la personne si NDF5 peut noter ce qu’elle lit. Si elle accepte, vous le voyez ici. Si elle refuse, elle ne compte que dans les totaux.", pname: "Nom", porg: "Organisation", plang: "Langue", create: "Créer le lien", made: "Lien pour {name}. Envoyez-le seulement à cette personne.", copy: "Copier le lien", copied: "Copié", listTitle: "Personnes ayant un lien personnel", person: "Personne", status: "État", last: "Dernière visite", read: "Pages", time: "Temps", waiting: "Pas encore de réponse", accepted: "Accepté le {d}", stopped: "Arrêté le {d}", nobody: "Aucun lien personnel pour l’instant.", close: "Fermer", del: "Supprimer cette personne", delSure: "Supprimer le lien et toutes les lectures?", whenH: "Quand", noReading: "Rien n’a encore été noté.", country: "Pays", keep: "Les lectures sont supprimées après 12 mois.", never: "Jamais" }
};
var PAGES = {
en: { home: "Home", saga: "Saga", story: "Story", locations: "The Drago World", characters: "Characters", timeline: "Timeline", production: "Production", "business-finance": "Business & Finance", "talent-reps": "Talent & Representatives", creator: "Creator", "confidentiality-agreement": "Confidentiality Agreement", "terms-of-use": "Terms of Use", "privacy-policy": "Privacy Policy", "cookie-policy": "Cookie Policy", disclaimer: "Disclaimer" },
fr: { home: "Accueil", saga: "Saga", story: "Histoire", locations: "Le monde des Drago", characters: "Personnages", timeline: "Chronologie", production: "Production", "business-finance": "Affaires et financement", "talent-reps": "Talents et représentants", creator: "Créateur", "confidentiality-agreement": "Entente de confidentialité", "terms-of-use": "Conditions d’utilisation", "privacy-policy": "Politique de confidentialité", "cookie-policy": "Politique sur les témoins", disclaimer: "Avis de non-responsabilité" }
};
var TONGUES = ["en", "fr", "es", "it", "ja"];
var L = startLang(), days = 30, tab = "visits", data = null, folk = null, made = null, asTable = {};

function startLang() {
  try { var s = localStorage.getItem("ndf-lang"); if (s === "fr" || s === "en") return s; } catch (_) {}
  var zone = ""; try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (_) {}
  return /^fr/i.test(navigator.language || "") || /Toronto|Montreal/.test(zone) ? "fr" : "en";
}
function t(k, o) { var s = T[L][k]; for (var x in o || {}) s = s.replace("{" + x + "}", o[x]); return s; }
function $(id) { return document.getElementById(id); }
function h(tag, a) {
  var e = document.createElement(tag); a = a || {};
  Object.keys(a).forEach(function (k) {
    if (k === "text") e.textContent = a[k]; else if (k === "on") e.addEventListener(a.ev || "click", a[k]); else if (k === "css") for (var p in a.css) e.style.setProperty(p, a.css[p]);
    else if (k !== "ev" && a[k] !== false && a[k] != null) e.setAttribute(k, a[k] === true ? "" : a[k]);
  });
  for (var i = 2; i < arguments.length; i++) if (arguments[i]) e.appendChild(arguments[i]);
  return e;
}
function num(n) { return (n || 0).toLocaleString(L === "fr" ? "fr-CA" : "en-CA"); }
function span(s) { s = Math.round(s || 0); if (s < 60) return s + " s"; if (s < 3600) return Math.floor(s / 60) + " min " + (s % 60 ? (s % 60) + " s" : ""); return Math.floor(s / 3600) + " h " + Math.round((s % 3600) / 60) + " min"; }
function date(d, o) { return new Date(d.slice(0, 10) + "T12:00:00Z").toLocaleDateString(L === "fr" ? "fr-CA" : "en-CA", Object.assign({ timeZone: "UTC" }, o || { day: "numeric", month: "short", year: "numeric" })); }
function when(at) { return date(at) + (L === "fr" ? " à " : ", ") + at.slice(11); }
function clock(n) { return L === "fr" ? n + " h" : (n % 12 || 12) + (n < 12 ? " a.m." : " p.m."); }
function named(type, code) { try { return new Intl.DisplayNames([L], { type: type }).of(code) || code; } catch (_) { return code; } }
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function pageName(p) { return PAGES[L][p] || p; }

function api(what, body) {
  return fetch("/visits/api/" + what, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {})
    .then(function (r) { return r.json().then(function (j) { if (!r.ok) { var e = new Error(j.error); e.code = j.error; throw e; } return j; }); });
}
function trouble(e) { if (e.code === "signin") { data = folk = null; gate(); } else alertLine(t("fail")); }
function alertLine(s) { var m = $(tab); var p = m.querySelector(".error") || m.insertBefore(h("p", { "class": "error", role: "alert" }), m.firstChild); p.textContent = s; }

function frame(inside) {
  document.documentElement.lang = L;
  $("lang").textContent = t("other"); $("out").textContent = t("out"); $("t-visits").textContent = t("visits"); $("t-people").textContent = t("people");
  $("tabs").hidden = $("out").hidden = !inside; $("gate").hidden = inside;
  ["visits", "people"].forEach(function (x) { $(x).hidden = !inside || tab !== x; $("t-" + x).setAttribute("aria-selected", tab === x ? "true" : "false"); });
}

function gate() {
  frame(false);
  var g = $("gate"); g.innerHTML = "";
  var missing = !SETUP.database ? "setupDb" : SETUP.password === "missing" ? "setupPw" : SETUP.password === "short" ? "setupShort" : "";
  if (missing) { g.appendChild(h("h2", { text: t("setupTitle") })); g.appendChild(h("p", { text: t(missing) })); return; }
  var pw = h("input", { type: "password", id: "pw", autocomplete: "current-password", required: true }), keep = h("input", { type: "checkbox", id: "keep" }), err = h("p", { "class": "error", role: "alert" }), help = h("p", { "class": "note", hidden: true, text: t("forgotText") });
  var form = h("form", { ev: "submit", on: function (e) {
    e.preventDefault(); err.textContent = "";
    api("signin", { password: pw.value, remember: keep.checked }).then(function () { pw.value = ""; open(); }, function (x) { err.textContent = t(x.code === "password" ? "wrong" : x.code === "wait" ? "wait" : "fail"); pw.select(); });
  } }, h("label", { "for": "pw", text: t("password") }), pw, h("label", { "class": "check" }, keep, h("span", { text: t("remember") })), h("p", { "class": "note", text: t("rememberNote") }), h("button", { "class": "primary", type: "submit", text: t("enter") }), err);
  g.appendChild(h("h2", { text: t("signin") })); g.appendChild(form);
  g.appendChild(h("button", { "class": "quiet", type: "button", text: t("forgot"), on: function () { help.hidden = !help.hidden; } })); g.appendChild(help);
}

function open() { return tab === "visits" ? loadVisits() : loadPeople(); }
function loadVisits() { $("visits").classList.add("busy"); return api("summary?days=" + days).then(function (d) { data = d; frame(true); drawVisits(); }, trouble).then(function () { $("visits").classList.remove("busy"); }); }
function loadPeople() { return api("people").then(function (d) { folk = d.people; frame(true); drawPeople(); }, trouble); }

/* One series of columns: hover or arrow keys show a value; a table holds them all. */
function chart(id, title, note, items, unit, head) {
  var box = h("section", { "class": "card wide" }), body = h("div");
  var toggle = h("button", { "class": "quiet", type: "button", on: function () { asTable[id] = !asTable[id]; fill(); } });
  box.appendChild(h("div", { "class": "head" }, h("h2", { text: title }), toggle));
  if (note) box.appendChild(h("p", { "class": "note", text: note }));
  box.appendChild(body);
  function fill() {
    body.innerHTML = ""; toggle.textContent = t(asTable[id] ? "chart" : "table");
    if (asTable[id]) {
      var tb = h("tbody"); items.forEach(function (x) { tb.appendChild(h("tr", {}, h("td", { text: x.label }), h("td", { "class": "n", text: num(x.value) }))); });
      body.appendChild(h("div", { "class": "scroll", tabindex: "0" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", { text: head }), h("th", { "class": "n", text: unit }))), tb))); return;
    }
    var top = Math.max.apply(null, items.map(function (x) { return x.value; }).concat([1])), step = Math.pow(10, Math.floor(Math.log10(top)));
    var by = [1, 2, 5, 10].map(function (k) { return k * step / 2; }).find(function (s) { return s >= 1 && Math.floor(s) === s && top / s <= 4; }) || step * 5;
    var max = Math.ceil(top / by) * by, cols = h("div", { "class": "cols" }), tip = h("div", { "class": "tip", hidden: true });
    var plot = h("div", { "class": "chart", tabindex: "0", role: "img", "aria-label": title + ". " + items.map(function (x) { return x.label + ": " + x.value; }).join("; ") });
    for (var g = 0; g <= max; g += by) plot.appendChild(h("div", { "class": "g", css: { bottom: g / max * 100 + "%" } }, h("span", { text: num(g) })));
    var at = -1;
    function show(i) {
      if (cols.children[at]) cols.children[at].classList.remove("on"); at = i; tip.hidden = i < 0; if (i < 0) return;
      cols.children[i].classList.add("on"); tip.innerHTML = ""; tip.appendChild(h("b", { text: num(items[i].value) })); tip.appendChild(document.createTextNode(" " + unit.toLowerCase() + " · " + items[i].label));
      tip.style.left = Math.min(88, Math.max(12, (i + .5) / items.length * 100)) + "%";
    }
    items.forEach(function (x, i) { cols.appendChild(h("div", { "class": "col", ev: "pointerenter", on: function () { show(i); } }, h("i", { css: { height: x.value ? "max(3px, " + x.value / max * 100 + "%)" : "0" } }))); });
    plot.addEventListener("pointerleave", function () { show(-1); }); plot.addEventListener("blur", function () { show(-1); });
    plot.addEventListener("keydown", function (e) { var d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { e.preventDefault(); show(Math.min(items.length - 1, Math.max(0, at + d))); } });
    plot.appendChild(cols); plot.appendChild(tip); body.appendChild(plot);
    var mid = items[Math.floor((items.length - 1) / 2)];
    body.appendChild(h("div", { "class": "ticks", "aria-hidden": "true" }, h("span", { text: items[0].label }), items.length > 4 && h("span", { text: mid.label }), items.length > 1 && h("span", { text: items[items.length - 1].label })));
  }
  fill(); return box;
}
function list(title, note, rows, key) {
  var box = h("section", { "class": "card" }, h("h2", { text: title }), note && h("p", { "class": "note", text: note }));
  if (!rows.length) { box.appendChild(h("p", { "class": "empty", text: t("none") })); return box; }
  var tb = h("tbody"); rows.forEach(function (r) { tb.appendChild(h("tr", {}, h("td", { text: r.label }), h("td", { "class": "n", text: num(r[key]) }))); });
  box.appendChild(h("table", {}, h("thead", {}, h("tr", {}, h("th", { text: t("name") }), h("th", { "class": "n", text: t(key === "visits" ? "visit" : "views") }))), tb)); return box;
}
function drawVisits() {
  var m = $("visits"); m.innerHTML = "";
  var sum = function (k) { return data.days.reduce(function (a, d) { return a + d[k]; }, 0); }, v = sum("visits"), w = sum("views"), s = sum("seconds");
  var per = h("div", { "class": "periods", role: "group" }); [7, 30, 90, 365].forEach(function (n) { per.appendChild(h("button", { type: "button", "aria-pressed": n === days ? "true" : "false", text: t("p" + n), on: function () { days = n; loadVisits(); } })); });
  m.appendChild(per);
  var tiles = h("div", { "class": "tiles" }); [["visits", num(v)], ["pagesRead", num(w)], ["perVisit", v ? span(s / v) : "–"], ["perPage", w ? span(s / w) : "–"]].forEach(function (x) { tiles.appendChild(h("div", { "class": "card tile" }, h("div", { "class": "k", text: t(x[0]) }), h("div", { "class": "v", text: x[1] }))); });
  m.appendChild(tiles);
  var by = {}, items = [], grid = h("div", { "class": "grid" });
  if (days > 90) {
    data.days.forEach(function (d) { by[d.day.slice(0, 7)] = (by[d.day.slice(0, 7)] || 0) + d.visits; });
    for (var y = +data.from.slice(0, 4), o = +data.from.slice(5, 7), end = data.today.slice(0, 7), k = ""; k !== end; o === 12 ? (o = 1, y++) : o++) { k = y + "-" + (o < 10 ? "0" : "") + o; items.push({ label: date(k + "-01", { month: "short", year: "numeric" }), value: by[k] || 0 }); }
  } else {
    data.days.forEach(function (d) { by[d.day] = d.visits; });
    for (var c = new Date(data.from + "T12:00:00Z"); c.toISOString().slice(0, 10) <= data.today; c.setUTCDate(c.getUTCDate() + 1)) { var q = c.toISOString().slice(0, 10); items.push({ label: date(q, { day: "numeric", month: "short" }), value: by[q] || 0 }); }
  }
  grid.appendChild(chart("days", t(days > 90 ? "byMonth" : "byDay"), "", items, t("visit"), t(days > 90 ? "month" : "day")));
  var pages = h("section", { "class": "card wide" }, h("h2", { text: t("what") }), h("p", { "class": "note", text: t("whatNote") }));
  if (data.pages.length) {
    var top = data.pages[0].views || 1, tb = h("tbody");
    data.pages.forEach(function (p) { tb.appendChild(h("tr", {}, h("td", {}, h("span", { text: pageName(p.page) }), h("div", { "class": "meter", css: { width: p.views / top * 100 + "%" } })), h("td", { "class": "n", text: num(p.views) }), h("td", { "class": "n", text: p.views ? span(p.seconds / p.views) : "–" }))); });
    pages.appendChild(h("table", {}, h("thead", {}, h("tr", {}, h("th", { text: t("page") }), h("th", { "class": "n", text: t("views") }), h("th", { "class": "n", text: t("avg") }))), tb));
  } else pages.appendChild(h("p", { "class": "empty", text: t("none") }));
  grid.appendChild(pages);
  var hours = {}; data.hours.forEach(function (x) { hours[x.hour] = x.views; }); var H = []; for (var i = 0; i < 24; i++) H.push({ label: clock(i), value: hours[i] || 0 });
  grid.appendChild(chart("hours", t("byHour"), t("byHourNote"), H, t("views"), t("hour")));
  function lab(rows, f) { return rows.map(function (r) { r.label = f(r.name); return r; }); }
  grid.appendChild(list(t("sources"), "", lab(data.sources, function (n) { return n || t("direct"); }), "visits"));
  grid.appendChild(list(t("networks"), t("networksNote"), lab(data.networks, String), "views"));
  grid.appendChild(list(t("countries"), "", lab(data.countries, function (n) { return named("region", n); }), "views"));
  grid.appendChild(list(t("langs"), "", lab(data.langs, function (n) { return cap(named("language", n)); }), "views"));
  m.appendChild(grid); m.appendChild(h("p", { "class": "note", css: { "margin-top": "1.2rem" }, text: t("own") }));
}

function linkOf(p) { return location.origin + (p.lang === "en" ? "/" : "/index." + p.lang + ".html") + "?for=" + p.code; }
function state(p) { return p.status === "waiting" ? t("waiting") : t(p.status, { d: date(p.answered) }); }
function copier(p) {
  return h("button", { "class": "plain", type: "button", text: t("copy"), on: function (e) { var b = e.currentTarget; navigator.clipboard.writeText(linkOf(p)).then(function () { b.textContent = t("copied"); setTimeout(function () { b.textContent = t("copy"); }, 2000); }, function () { window.prompt(t("copy"), linkOf(p)); }); } });
}
function drawPeople() {
  var m = $("people"); m.innerHTML = "";
  var name = h("input", { type: "text", id: "pn", maxlength: "80", required: true, autocomplete: "off" }), org = h("input", { type: "text", id: "po", maxlength: "80", autocomplete: "off" }), lang = h("select", { id: "pl" });
  TONGUES.forEach(function (l) { lang.appendChild(h("option", { value: l, selected: l === L, text: cap(named("language", l)) })); });
  var form = h("form", { "class": "add", ev: "submit", on: function (e) {
    e.preventDefault(); var p = { name: name.value.trim(), org: org.value.trim(), lang: lang.value }; if (!p.name) return;
    api("person-add", p).then(function (r) { p.code = r.code; made = p; return loadPeople(); }).catch(trouble);
  } }, h("div", {}, h("label", { "for": "pn", text: t("pname") }), name), h("div", {}, h("label", { "for": "po", text: t("porg") }), org), h("div", {}, h("label", { "for": "pl", text: t("plang") }), lang), h("button", { "class": "primary", type: "submit", text: t("create") }));
  var add = h("section", { "class": "card" }, h("h2", { text: t("addTitle") }), h("p", { "class": "note", text: t("addNote") }), form);
  if (made) add.appendChild(h("div", { "class": "made", role: "status" }, h("strong", { text: t("made", { name: made.name }) }), h("code", { text: linkOf(made) }), copier(made)));
  m.appendChild(add);
  var box = h("section", { "class": "card people", css: { "margin-top": ".9rem" } }, h("h2", { text: t("listTitle") }), h("p", { "class": "note", text: t("keep") }));
  if (!folk.length) box.appendChild(h("p", { "class": "empty", text: t("nobody") }));
  else {
    var tb = h("tbody");
    folk.forEach(function (p) { tb.appendChild(h("tr", {}, h("td", {}, h("button", { "class": "who", type: "button", text: p.name, on: function () { detail(p); } }), p.org && h("span", { "class": "sub", text: p.org }), h("span", { "class": "sub only-phone", text: state(p) })), h("td", { text: state(p) }), h("td", { "class": "n", text: p.last ? date(p.last, { day: "numeric", month: "short" }) : t("never") }), h("td", { "class": "n", text: num(p.views) }), h("td", { "class": "n", text: p.views ? span(p.seconds) : "–" }))); });
    box.appendChild(h("table", {}, h("thead", {}, h("tr", {}, h("th", { text: t("person") }), h("th", { text: t("status") }), h("th", { "class": "n", text: t("last") }), h("th", { "class": "n", text: t("read") }), h("th", { "class": "n", text: t("time") }))), tb));
  }
  m.appendChild(box);
}
function detail(p) {
  api("person?k=" + p.code).then(function (d) {
    var D = $("dlg"), sure = false; D.innerHTML = "";
    var box = h("div", { "class": "dlg" }, h("h2", { text: p.name }), h("p", { "class": "note", text: (p.org ? p.org + " · " : "") + state(p) }));
    if (d.readings.length) {
      var tb = h("tbody"); d.readings.forEach(function (r) { tb.appendChild(h("tr", {}, h("td", { text: when(r.at) }), h("td", {}, h("span", { text: pageName(r.page) }), r.country && h("span", { "class": "sub", text: named("region", r.country) })), h("td", { "class": "n", text: span(r.seconds) }))); });
      box.appendChild(h("div", { "class": "scroll", tabindex: "0" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", { text: t("whenH") }), h("th", { text: t("page") }), h("th", { "class": "n", text: t("time") }))), tb)));
    } else box.appendChild(h("p", { "class": "empty", text: t("noReading") }));
    box.appendChild(h("div", { "class": "row" }, copier(p), h("button", { "class": "quiet", type: "button", text: t("del"), on: function (e) { if (!sure) { sure = true; e.currentTarget.textContent = t("delSure"); return; } api("person-delete", { code: p.code }).then(function () { if (made && made.code === p.code) made = null; D.close(); return loadPeople(); }).catch(trouble); } }), h("button", { "class": "primary push", type: "button", text: t("close"), on: function () { D.close(); } })));
    D.appendChild(box); D.showModal();
  }).catch(trouble);
}

$("lang").addEventListener("click", function () { L = L === "en" ? "fr" : "en"; try { localStorage.setItem("ndf-lang", L); } catch (_) {} if ($("tabs").hidden) gate(); else { frame(true); if (tab === "visits" && data) drawVisits(); if (tab === "people" && folk) drawPeople(); } });
$("out").addEventListener("click", function () { api("signout", {}).then(function () { data = folk = made = null; gate(); }, trouble); });
["visits", "people"].forEach(function (x) { $("t-" + x).addEventListener("click", function () { tab = x; frame(true); open(); }); });
if (!SETUP.database || SETUP.password !== "ok") gate(); else { frame(true); $("tabs").hidden = $("out").hidden = true; $("visits").hidden = true; open(); }
})();
</script>
</body>
</html>`;
