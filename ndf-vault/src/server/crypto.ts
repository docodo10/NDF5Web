/**
 * The cryptography the access server needs, all from the Web Crypto API:
 * the same code runs on Cloudflare, in Node and in a browser.
 *
 * Nothing secret is ever stored as it is. Codes, session tokens and license
 * keys are kept as keyed hashes: reading the database gives nothing that
 * can be typed in.
 */

const encoder = new TextEncoder();

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** Crockford's alphabet: no I, L, O or U, so nothing read aloud or copied by hand is mistaken for something else. */
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function base32(bytes: Uint8Array, alphabet: string): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
  return out;
}

/** An identifier nobody can guess: a prefix that says what it is, and 100 random bits. */
export function randomId(prefix: string): string {
  return `${prefix}_${base32(randomBytes(13), CROCKFORD).slice(0, 20).toLowerCase()}`;
}

/** A token for a session or a status link: 256 random bits. */
export function randomToken(): string {
  return base32(randomBytes(32), CROCKFORD).toLowerCase();
}

/** Decimal digits, each equally likely. */
export function randomDigits(length: number): string {
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      // 250 is the largest multiple of 10 a byte can hold: beyond it, the low digits would come up more often.
      if (byte < 250 && out.length < length) out += String(byte % 10);
    }
  }
  return out;
}

/**
 * What a license or a request is called, "7K3M-9QXD": eight letters and
 * digits drawn at random, in letters that survive a phone call. Drawn, not
 * counted: a number in a series would tell whoever holds one how many were
 * given before it, and so how many people have access.
 */
export function randomReference(): string {
  const body = base32(randomBytes(5), CROCKFORD).slice(0, 8);
  return `${body.slice(0, 4)}-${body.slice(4, 8)}`;
}

/** A license key, "NDF5-XXXXX-XXXXX-XXXXX": 75 random bits, in letters that survive a phone call. */
export function randomLicenseKey(): string {
  const body = base32(randomBytes(10), CROCKFORD).slice(0, 15);
  return `NDF5-${body.slice(0, 5)}-${body.slice(5, 10)}-${body.slice(10, 15)}`;
}

/** What someone typed, brought to the form keys are stored in; null when it cannot be a key. */
export function normalizeLicenseKey(input: string): string | null {
  const clean = input
    .toUpperCase()
    .replace(/[\s\-_.]/g, "")
    // The letters the alphabet leaves out are read as the digits they look like.
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  const body = clean.startsWith("NDF5") ? clean.slice(4) : clean;
  if (body.length !== 15 || [...body].some((c) => !CROCKFORD.includes(c))) return null;
  return `NDF5-${body.slice(0, 5)}-${body.slice(5, 10)}-${body.slice(10, 15)}`;
}

const hmacKeys = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string, hash: "SHA-256" | "SHA-1" = "SHA-256"): Promise<CryptoKey> {
  const id = `${hash}:${secret}`;
  let key = hmacKeys.get(id);
  if (!key) {
    key = crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash }, false, ["sign"]);
    hmacKeys.set(id, key);
  }
  return key;
}

/** A keyed hash, as hex. Without the secret, it can be neither computed nor checked. */
export async function hmac(secret: string, message: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(message))));
}

export async function hmacSha1(key: Uint8Array<ArrayBuffer>, message: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, message));
}

export async function sha256(text: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))));
}

export async function sha256Bytes(data: ArrayBuffer): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
}

/** Compares without stopping at the first difference, so that the time taken says nothing about where it is. */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* -------------------------------------------------------------- Sealing */

async function sealingKey(secret: string, purpose: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: encoder.encode("ndf-vault"), info: encoder.encode(purpose) }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Encrypts a short text with a key the database does not hold. */
export async function seal(secret: string, purpose: string, text: string): Promise<string> {
  const iv = randomBytes(12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await sealingKey(secret, purpose), encoder.encode(text)));
  return `${toBase64(iv)}.${toBase64(data)}`;
}

/** Null when the text was not sealed with this secret, or was changed since. */
export async function unseal(secret: string, purpose: string, sealed: string): Promise<string | null> {
  try {
    const [iv, data] = sealed.split(".");
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, await sealingKey(secret, purpose), fromBase64(data));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/* ----------------------------------------------------------------- TOTP */

const RFC4648 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** A new secret for an authenticator app: 160 random bits, in the letters those apps expect. */
export function totpSecret(): string {
  return base32(randomBytes(20), RFC4648);
}

function base32Decode(text: string): Uint8Array<ArrayBuffer> {
  const clean = text.toUpperCase().replace(/[^A-Z2-7]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 5) / 8));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const char of clean) {
    value = (value << 5) | RFC4648.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      out[at++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return out;
}

/** The six digits an authenticator app shows during one 30-second step (RFC 6238). */
export async function totpAt(secret: string, counter: number): Promise<string> {
  const message = new Uint8Array(8);
  new DataView(message.buffer).setUint32(4, counter);
  new DataView(message.buffer).setUint32(0, Math.floor(counter / 2 ** 32));
  const mac = await hmacSha1(base32Decode(secret), message);
  const offset = mac[mac.length - 1] & 15;
  const code = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(code % 1_000_000).padStart(6, "0");
}

export const totpCounter = (nowMs: number) => Math.floor(nowMs / 30_000);

/**
 * The step a code belongs to, or null when it is wrong. One step either side
 * is accepted, for clocks that disagree; a step already used, or an earlier
 * one, is refused, so a code seen over someone's shoulder cannot be replayed.
 */
export async function totpVerify(secret: string, code: string, nowMs: number, lastCounter: number): Promise<number | null> {
  const typed = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(typed)) return null;
  const now = totpCounter(nowMs);
  let found: number | null = null;
  for (const counter of [now - 1, now, now + 1]) {
    // Every candidate is computed and compared, whichever one matches.
    if (sameText(await totpAt(secret, counter), typed) && counter > lastCounter) found = counter;
  }
  return found;
}

/** What an authenticator app reads from a QR code. */
export function otpauthUri(secret: string, account: string, issuer: string): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/** A recovery code for the owner's second step: "XXXXX-XXXXX". */
export function randomRecoveryCode(): string {
  const body = base32(randomBytes(7), CROCKFORD).slice(0, 10);
  return `${body.slice(0, 5)}-${body.slice(5)}`;
}

export const normalizeRecoveryCode = (input: string) => input.toUpperCase().replace(/[\s\-_.]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
