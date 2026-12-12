/**
 * What every part of the access server shares: what it is given to work
 * with, what it knows about the request in hand, how it refuses, how it
 * writes to the log, how it sends mail and how it counts attempts.
 */
import type { AccessSettings, ErrorCode, Lang, MailKind, Severity } from "../access/contract";
import { parse } from "./check";
import { hmac, randomId, seal, unseal } from "./crypto";
import { FOREVER, MAX_BOUND, type Db, type EventRow, type LicenseRow, type PersonRow, type SessionRow, type Tables } from "./db";
import { maskCode, renderMail, type MailData, type Mailer } from "./mail";
import { mergeSettings } from "./settings";

export interface Config {
  /** At least 32 characters, known only to the server. Everything hashed or sealed depends on it. */
  secret: string;
  ownerEmail: string;
  /** Where the page lives, for the links written in emails: "https://vault.example.com". */
  origin: string;
  /** True when the page is its own server and nothing leaves the browser. */
  demo: boolean;
  /** False only on a local test server reached over plain http. */
  cookieSecure: boolean;
  /** Accept the session token in a header instead of a cookie. For the demonstration and the tests only. */
  allowBearer: boolean;
  /** The owner must add an authenticator app before reaching the console. */
  requireOwnerTotp: boolean;
  /** Keep codes readable in the outbox. For the demonstration and the tests only. */
  exposeMail: boolean;
}

/** Where published documents are kept. */
export interface BlobStore {
  /** Stores the bytes and checks them against their fingerprint; throws when they do not match. */
  put(key: string, body: ArrayBuffer | ReadableStream<Uint8Array>, meta: { type: string; sha256: string; size: number }): Promise<void>;
  get(key: string): Promise<{ body: ArrayBuffer | ReadableStream<Uint8Array>; size: number } | null>;
  remove(key: string): Promise<void>;
}

/** An AI that answers with data. */
export interface Llm {
  /** What the owner is told wrote the advice. */
  name: string;
  /** True when it only runs with a person at the screen: then it is never called on its own. */
  interactive: boolean;
  /** `schema` describes the answer wanted, as JSON Schema: an AI that can be held to a shape is; the answer is checked again afterwards either way. */
  json(prompt: string, options: { maxTokens: number; schema: Record<string, unknown> }): Promise<unknown>;
}

/** Finds the JSON value in an answer that may have words or a code fence around it. Throws when there is none. */
export function looseJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.search(/[{[]/);
  const end = Math.max(body.lastIndexOf("}"), body.lastIndexOf("]"));
  if (start < 0 || end <= start) throw new Error("no JSON in the answer");
  return JSON.parse(body.slice(start, end + 1));
}

export interface Deps {
  db: Db;
  blobs: BlobStore;
  /** Null when no mail service is connected: messages are then only recorded. */
  mailer: Mailer | null;
  llm: Llm | null;
  now: () => number;
  config: Config;
  /** Finish this work after the answer has gone. Without it, the work is waited for. */
  defer?: (work: Promise<unknown>) => void;
}

/** A refusal: a status, a code the interface knows how to explain, and a note for developers. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: ErrorCode,
    message: string = code,
    public extra: { fields?: Record<string, string>; retryAfter?: number; attemptsLeft?: number } = {},
  ) {
    super(message);
  }
}

export const refuse = {
  invalid: (fields: Record<string, string>) => new HttpError(400, "invalid", "invalid request", { fields }),
  unauthorized: () => new HttpError(401, "unauthorized"),
  forbidden: (message = "forbidden") => new HttpError(403, "forbidden", message),
  notFound: () => new HttpError(404, "not_found"),
  conflict: (message = "conflict") => new HttpError(409, "conflict", message),
};

/** Everything known about the request in hand. */
export interface Ctx {
  deps: Deps;
  db: Db;
  config: Config;
  /** The moment the request arrived, in milliseconds and as text. */
  now: number;
  iso: string;
  req: Request;
  url: URL;
  params: Record<string, string>;
  body: unknown;
  ipHash: string;
  country: string;
  device: string;
  settings: () => Promise<AccessSettings>;
  session: SessionRow | null;
  person: PersonRow | null;
  license: LicenseRow | null;
  /** A cookie to set with the answer. */
  cookie: string | null;
  /** The session token behind that cookie ("" when it is being cleared). Only handed back where a header may carry it. */
  token: string | null;
  /** True when the request came through the Tor network, as the network in front of the server reports it. */
  tor?: boolean;
  /** A second cookie to set: the one that tells a browser someone signed in from apart from a stranger's. */
  known?: string | null;
  /** The last entry this request wrote to the log, so that its next one need not ask the database where the chain stands. */
  logTail?: { seq: number; mac: string } | null;
}

export const iso = (ms: number) => new Date(ms).toISOString();
export const addDays = (ms: number, days: number) => ms + days * 86_400_000;

/** "Chrome on Windows", from what the browser says about itself. Never relied on for a decision. */
export function deviceLabel(userAgent: string | null): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return [browser, system].filter(Boolean).join(" · ") || "Unknown device";
}

const SEALED = "sealed:";

/**
 * An invitation code lets its holder in, sometimes at once: where the
 * settings are kept it is sealed with the server's secret, like a license
 * key is hashed. A copy of the database alone does not hold one readable.
 */
async function invitationCodes(settings: unknown, change: (code: string) => Promise<string>): Promise<void> {
  const list = (settings as { priority?: { invitations?: unknown } } | null)?.priority?.invitations;
  if (!Array.isArray(list)) return;
  for (const item of list as { code?: unknown }[]) if (item && typeof item.code === "string") item.code = await change(item.code);
}

export async function loadSettings(db: Db, secret: string): Promise<AccessSettings> {
  const stored = parse<unknown>((await db.get("settings", { key: "access" }))?.value, null);
  await invitationCodes(stored, async (code) => (code.startsWith(SEALED) ? ((await unseal(secret, "invitation", code.slice(SEALED.length))) ?? "") : code));
  return mergeSettings(stored);
}

export async function saveSettings(ctx: Ctx, settings: AccessSettings): Promise<void> {
  const kept = JSON.parse(JSON.stringify(settings)) as AccessSettings;
  await invitationCodes(kept, async (code) => `${SEALED}${await seal(ctx.config.secret, "invitation", code)}`);
  const value = JSON.stringify(kept);
  if (!(await ctx.db.update("settings", { key: "access" }, { value, updated_at: ctx.iso }))) await ctx.db.insert("settings", { key: "access", value, updated_at: ctx.iso });
}

/** A small value the server keeps for itself: when it last tidied up, the last digest. */
export async function readNote<T>(db: Db, key: string, fallback: T): Promise<T> {
  return parse<T>((await db.get("settings", { key }))?.value, fallback);
}

export async function writeNote(db: Db, key: string, value: unknown, at: string): Promise<void> {
  const text = JSON.stringify(value);
  if (!(await db.update("settings", { key }, { value: text, updated_at: at }))) await db.insert("settings", { key, value: text, updated_at: at });
}

/* ----------------------------------------------------------------- Limits */

/**
 * Counts one attempt and refuses once there are too many in the window.
 * The count is taken in one step in the database, so that attempts made at
 * the same moment cannot slip through together.
 */
export async function limit(ctx: Ctx, name: string, who: string, max: number, windowSeconds: number): Promise<void> {
  // In the demonstration one person plays every visitor from one browser: the limits are kept, but far enough not to get in the way of trying things.
  if (ctx.config.demo) max *= 20;
  const window = Math.floor(ctx.now / 1000 / windowSeconds);
  const count = await ctx.db.bump(`rate:${name}:${who}`, window, (window + 2) * windowSeconds);
  if (count > max) throw new HttpError(429, "rate_limited", `too many attempts: ${name}`, { retryAfter: Math.max(1, (window + 1) * windowSeconds - Math.floor(ctx.now / 1000)) });
}

/** The next numbers in a series, taken in one step however many are asked for: 2026-0001, 2026-0002… */
export async function nextNumbers(ctx: Pick<Ctx, "db" | "now">, series: string, count: number): Promise<string[]> {
  const year = new Date(ctx.now).getUTCFullYear();
  const last = await ctx.db.bump(`seq:${series}:${year}`, 0, FOREVER, count);
  return Array.from({ length: count }, (_, i) => `${year}-${String(last - count + 1 + i).padStart(4, "0")}`);
}

export const nextNumber = async (ctx: Pick<Ctx, "db" | "now">, series: string): Promise<string> => (await nextNumbers(ctx, series, 1))[0];

/**
 * Rows by their ids, in as few statements as the database allows: it takes a
 * limited number of values per statement, and a limited number of statements
 * per request.
 */
export async function byIds<N extends "people" | "documents" | "licenses">(db: Db, table: N, ids: (string | null | undefined)[]): Promise<Tables[N][]> {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!wanted.length) return [];
  // Past two statements' worth, reading the table once costs less than asking for it piece by piece.
  if (wanted.length > MAX_BOUND * 2) {
    const set = new Set(wanted);
    return ((await db.find(table)) as Tables[N][]).filter((row) => set.has(row.id as string));
  }
  const out: Tables[N][] = [];
  for (let i = 0; i < wanted.length; i += MAX_BOUND) out.push(...((await db.find(table, { id: { in: wanted.slice(i, i + MAX_BOUND) } } as never)) as Tables[N][]));
  return out;
}

/** Counts something once per stretch of time, and says how many times that makes in the current stretch. Forgotten afterwards. */
export function tally(ctx: Pick<Ctx, "db" | "now">, key: string, stretchSeconds: number): Promise<number> {
  const window = Math.floor(ctx.now / 1000 / stretchSeconds);
  return ctx.db.bump(key, window, (window + 2) * stretchSeconds);
}

/**
 * Where a request comes from, as the counters know it. One home or one rented
 * machine holds a whole IPv6 network (2^64 addresses): counted address by
 * address, its limits would not exist. It is counted as one.
 */
export function originOf(ip: string): string {
  const address = ip.trim().toLowerCase();
  const mapped = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);
  if (mapped) return mapped[1];
  if (!address.includes(":")) return address;
  const [head, tail = ""] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = address.includes("::") ? [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** An address as the counters know it: what follows a "+" names the same mailbox, and is left out. */
export const mailboxOf = (email: string) => email.replace(/\+[^@]*(?=@)/, "");

/**
 * Whether the owner's rules let a guest come from where this request comes
 * from. Where the country is not known, a list of countries allowed refuses
 * and a list of countries refused lets through. The owner is never asked.
 */
export function placeAllowed(ctx: Pick<Ctx, "country" | "tor">, security: AccessSettings["security"]): boolean {
  if (security.blockTor && ctx.tor) return false;
  if (security.countryMode === "allow") return security.countries.includes(ctx.country);
  if (security.countryMode === "block") return !security.countries.includes(ctx.country);
  return true;
}

/** How many messages a day may go to addresses nobody has proven theirs. Past it, strangers wait; codes for people the room knows still go out. */
const UNPROVEN_MAIL_PER_DAY = 40;

/**
 * Counts one message to an address nobody has proven, and says whether the
 * day still allows it. The mail service's own allowance is what everyone's
 * sign-in depends on: strangers must not be able to spend it.
 */
export async function unprovenMail(ctx: Pick<Ctx, "db" | "now" | "config">): Promise<boolean> {
  return (await tally(ctx, "mail:unproven", 86_400)) <= UNPROVEN_MAIL_PER_DAY * (ctx.config.demo ? 20 : 1);
}

/** A stand-in for an address or an IP in a counter's name or in the log: the same input always gives the same value, and the value gives nothing back. */
export const fingerprint = async (config: Config, kind: string, value: string) => (await hmac(config.secret, `${kind}:${value}`)).slice(0, 24);

/* -------------------------------------------------------------------- Log */

export interface EventInput {
  action: string;
  severity?: Severity;
  /** Who did it, when it is not the person signed in. */
  actor?: { type: EventRow["actor_type"]; id: string; label: string };
  target?: { type: string; id: string; label: string };
  detail?: Record<string, string | number | boolean | null>;
}

const actorOf = (ctx: Ctx): { type: string; id: string; label: string } =>
  ctx.person && ctx.session ? { type: ctx.session.role, id: ctx.person.id, label: personLabel(ctx.person) } : { type: "anonymous", id: "", label: "" };

export const personLabel = (p: { name: string; email: string }) => (p.name ? `${p.name} <${p.email}>` : p.email);

/** What an entry's seal is computed from: every field that says what happened, and the seal of the entry before. */
/** What an entry's seal covers: everything the console shows of it, where it says it came from included, and the seal of the entry before. */
export const sealText = (e: Pick<EventRow, "seq" | "at" | "actor_type" | "actor_id" | "actor" | "action" | "target_type" | "target_id" | "target" | "detail" | "severity" | "country" | "device" | "ip_hash" | "prev">) =>
  [e.seq, e.at, e.actor_type, e.actor_id, e.actor, e.action, e.target_type, e.target_id, e.target, e.detail, e.severity, e.country, e.device, e.ip_hash, e.prev].join("\u001f");

/** A mark on the chain (where it starts after a trim, how far it has got), sealed so that it cannot be rewritten by hand. */
export interface ChainMark {
  seq: number;
  mac: string;
  sig: string;
}

export const markChain = async (config: Config, kind: "anchor" | "head", seq: number, mac: string): Promise<ChainMark> => ({ seq, mac, sig: await hmac(config.secret, `log-${kind}:${seq}:${mac}`) });

export const readMark = async (ctx: Pick<Ctx, "db" | "config">, kind: "anchor" | "head"): Promise<{ mark: ChainMark | null; forged: boolean }> => {
  const mark = await readNote<ChainMark | null>(ctx.db, `log_${kind}`, null);
  if (!mark) return { mark: null, forged: false };
  const good = typeof mark.seq === "number" && typeof mark.mac === "string" && typeof mark.sig === "string" && mark.sig === (await markChain(ctx.config, kind, mark.seq, mark.mac)).sig;
  return { mark: good ? mark : null, forged: !good };
};

/**
 * Notes how far the chain has got, once per request that wrote to it. An
 * entry removed from the end then shows: the chain stops short of its mark.
 * The mark only ever moves forward. (Someone able to rewrite the database
 * who also puts back an older copy of this mark is beyond what the database
 * alone can show: that takes a witness outside it.)
 */
export async function sealHead(ctx: Pick<Ctx, "db" | "config" | "iso" | "logTail">): Promise<void> {
  const tail = ctx.logTail;
  if (!tail) return;
  const value = JSON.stringify(await markChain(ctx.config, "head", tail.seq, tail.mac));
  // The note's date column holds the entry's number, so that "only forward" is one conditional statement.
  const at = String(tail.seq).padStart(15, "0");
  if (!(await ctx.db.update("settings", { key: "log_head", updated_at: { lt: at } }, { value, updated_at: at }))) await ctx.db.insert("settings", { key: "log_head", value, updated_at: at });
}

/**
 * Adds an entry to the log. Each entry is sealed with a key the database
 * does not hold, over its own content and the seal of the entry before it:
 * an entry changed or removed afterwards breaks the chain, and checking the
 * chain shows where.
 */
export async function logEvent(ctx: Pick<Ctx, "db" | "config" | "iso" | "ipHash" | "country" | "device" | "person" | "session" | "logTail">, input: EventInput): Promise<void> {
  const actor = input.actor ?? actorOf(ctx as Ctx);
  for (let attempt = 0; attempt < 16; attempt++) {
    // Several requests reaching for the next number at once: each steps aside for a moment that differs, so that they stop colliding.
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, Math.random() * 8 * attempt));
    // A request that has just written an entry knows where the chain stands; if someone else wrote in between, the number is taken and it asks again.
    const last = (attempt === 0 && ctx.logTail) || (await ctx.db.get("events", {}, { orderBy: [["seq", "desc"]] }));
    const row: EventRow = {
      seq: (last?.seq ?? 0) + 1,
      at: ctx.iso,
      actor_type: actor.type,
      actor_id: actor.id,
      actor: actor.label,
      action: input.action,
      target_type: input.target?.type ?? "",
      target_id: input.target?.id ?? "",
      target: input.target?.label ?? "",
      detail: JSON.stringify(input.detail ?? {}),
      severity: input.severity ?? "info",
      country: ctx.country,
      device: ctx.device,
      ip_hash: ctx.ipHash,
      prev: last?.mac ?? "",
      mac: "",
    };
    row.mac = await hmac(ctx.config.secret, `log:${sealText(row)}`);
    // Two requests at the same moment both see the same last entry; only one takes the next number, the other tries again.
    if (await ctx.db.insert("events", row)) {
      ctx.logTail = { seq: row.seq, mac: row.mac };
      return;
    }
    ctx.logTail = null;
  }
  throw new HttpError(503, "unavailable", "the log is busy");
}

/* ------------------------------------------------------------------- Mail */

/** Writes a message, records it, and sends it when a mail service is connected. */
export async function sendMail(ctx: Pick<Ctx, "db" | "deps" | "config" | "iso" | "settings">, kind: MailKind, to: string, lang: Lang, data: MailData): Promise<void> {
  if (!to) return;
  const settings = await ctx.settings();
  const mail = renderMail(kind, lang, data, settings);
  const id = randomId("mail");
  const mailer = ctx.deps.mailer;
  await ctx.db.insert("mail", { id, at: ctx.iso, to_email: to, kind, lang, subject: mail.subject, body: ctx.config.exposeMail ? mail.text : maskCode(mail.text, data.code).replace(/(#status-[A-Za-z0-9_-]+\.)[a-f0-9]{16,}/g, "$1••••••••"), status: mailer ? "queued" : "demo", error: "" });
  if (!mailer) return;
  const work = mailer.send({ to, fromName: settings.mail.fromName, replyTo: settings.mail.replyTo, subject: mail.subject, text: mail.text, html: mail.html }).then(
    () => ctx.db.update("mail", { id }, { status: "sent" }),
    (e: unknown) => ctx.db.update("mail", { id }, { status: "failed", error: String((e as Error)?.message ?? e).slice(0, 300) }),
  );
  // The answer does not wait for the mail service: how long it takes must not tell whether a message was sent.
  if (ctx.deps.defer) ctx.deps.defer(work);
  else await work;
}

/** A link into the page: "https://vault.example.com/#signin". */
export const link = (config: Config, hash: string) => `${config.origin}/#${hash}`;
