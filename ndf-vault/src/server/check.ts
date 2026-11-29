/**
 * Reading what a request sent. Nothing that arrives is trusted: every field
 * is checked for its kind, its length and its range before anything uses it,
 * and what is wrong is reported field by field.
 */
import type { Bi, Lang } from "../access/contract";

/** Collects what is wrong with each field of one request. */
export class Check {
  fields: Record<string, string> = {};

  fail(field: string, problem: string): void {
    if (!this.fields[field]) this.fields[field] = problem;
  }

  get ok(): boolean {
    return Object.keys(this.fields).length === 0;
  }

  /** Text, trimmed, without control characters. */
  text(source: unknown, field: string, options: { max: number; min?: number; required?: boolean; lines?: boolean }): string {
    const raw = isRecord(source) ? source[field] : undefined;
    if (raw === undefined || raw === null || raw === "") {
      if (options.required) this.fail(field, "required");
      return "";
    }
    if (typeof raw !== "string") {
      this.fail(field, "text");
      return "";
    }
    const clean = cleanText(raw, options.lines === true);
    if (!clean && options.required) this.fail(field, "required");
    else if (clean.length > options.max) this.fail(field, "too_long");
    else if (clean && options.min && clean.length < options.min) this.fail(field, "too_short");
    return clean.slice(0, options.max);
  }

  email(source: unknown, field: string, required = true): string {
    const raw = isRecord(source) ? source[field] : undefined;
    if (typeof raw !== "string" || !raw.trim()) {
      if (required) this.fail(field, "required");
      return "";
    }
    const email = normalizeEmail(raw);
    if (!email) this.fail(field, "email");
    return email ?? "";
  }

  int(source: unknown, field: string, options: { min: number; max: number; fallback?: number }): number {
    const raw = isRecord(source) ? source[field] : undefined;
    if (raw === undefined || raw === null) {
      if (options.fallback === undefined) this.fail(field, "required");
      return options.fallback ?? options.min;
    }
    if (typeof raw !== "number" || !Number.isInteger(raw)) {
      this.fail(field, "number");
      return options.fallback ?? options.min;
    }
    if (raw < options.min || raw > options.max) this.fail(field, "range");
    return Math.min(options.max, Math.max(options.min, raw));
  }

  /** A whole number, or null for "none". */
  intOrNull(source: unknown, field: string, options: { min: number; max: number }): number | null {
    const raw = isRecord(source) ? source[field] : undefined;
    if (raw === undefined || raw === null) return null;
    return this.int(source, field, options);
  }

  bool(source: unknown, field: string, fallback?: boolean): boolean {
    const raw = isRecord(source) ? source[field] : undefined;
    if (typeof raw === "boolean") return raw;
    if (fallback === undefined) this.fail(field, "required");
    return fallback ?? false;
  }

  oneOf<T extends string | number>(source: unknown, field: string, choices: readonly T[], fallback?: T): T {
    const raw = isRecord(source) ? source[field] : undefined;
    if (choices.includes(raw as T)) return raw as T;
    if (fallback === undefined || (raw !== undefined && raw !== null)) this.fail(field, "choice");
    return fallback ?? choices[0];
  }

  /** Text in both languages. */
  bi(source: unknown, field: string, options: { max: number; required?: boolean; lines?: boolean }): Bi {
    const raw = isRecord(source) ? source[field] : undefined;
    if (!isRecord(raw)) {
      if (options.required) this.fail(field, "required");
      return { en: "", fr: "" };
    }
    const en = typeof raw.en === "string" ? cleanText(raw.en, options.lines === true) : "";
    const fr = typeof raw.fr === "string" ? cleanText(raw.fr, options.lines === true) : "";
    if (options.required && !en && !fr) this.fail(field, "required");
    if (en.length > options.max || fr.length > options.max) this.fail(field, "too_long");
    return { en: en.slice(0, options.max), fr: fr.slice(0, options.max) };
  }

  list<T>(source: unknown, field: string, max: number, read: (item: unknown, index: number) => T): T[] {
    const raw = isRecord(source) ? source[field] : undefined;
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) {
      this.fail(field, "list");
      return [];
    }
    if (raw.length > max) this.fail(field, "too_many");
    return raw.slice(0, max).map(read);
  }

  /** Runs a check on a nested object, reporting its fields as "outer.inner". */
  inside<T>(source: unknown, field: string, read: (inner: unknown, check: Check) => T): T {
    const raw = isRecord(source) ? source[field] : undefined;
    const inner = new Check();
    const value = read(isRecord(raw) ? raw : {}, inner);
    if (!isRecord(raw)) this.fail(field, "required");
    for (const [name, problem] of Object.entries(inner.fields)) this.fail(`${field}.${name}`, problem);
    return value;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Trims, removes control characters and invisible direction marks, and flattens line breaks unless they are wanted. */
export function cleanText(raw: string, lines = false): string {
  let out = raw.normalize("NFC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, "");
  out = lines ? out.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n") : out.replace(/\s+/g, " ");
  return out.trim();
}

/** A person's name as it is kept: the log writes people as "Name <address>", so a name carries no angle bracket of its own. */
export const personName = (name: string) => name.replace(/[<>]/g, "").trim();

/** An address in the one form it is stored and compared in; null when it is not an address. */
export function normalizeEmail(raw: string): string | null {
  const email = raw.normalize("NFC").trim().toLowerCase();
  if (email.length > 254 || /[\s<>()\[\]\\,;:"]/.test(email)) return null;
  const at = email.lastIndexOf("@");
  if (at < 1 || at !== email.indexOf("@")) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null;
  // Plain characters only: nothing invisible, nothing that reads one way and is another.
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) return null;
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain)) return null;
  return email;
}

export const emailDomain = (email: string) => email.slice(email.lastIndexOf("@") + 1);

export const asLang = (value: unknown): Lang => (value === "fr" ? "fr" : "en");

/** Reads JSON kept in a column; the fallback when it is missing or damaged. */
export function parse<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}
