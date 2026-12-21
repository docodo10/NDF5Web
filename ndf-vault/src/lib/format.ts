import { getLang, localized, t } from "./i18n";
import type { FileKind, FileStatus, Folder, VaultFile } from "./types";

// i18n-ok: paired with MONTHS_EN.
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juill.", "août", "sept.", "oct.", "nov.", "déc."];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14 nov. 2026" in French, "Nov 14, 2026" in English. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (getLang() === "en") return `${MONTHS_EN[m - 1]} ${d}, ${y}`;
  return `${d === 1 ? "1er" : d} ${MONTHS[m - 1]} ${y}`;
}

/** "15 h 04" in French, "3:04 PM" in English. */
export function formatTime(iso: string): string {
  const [h, min] = iso.slice(11, 16).split(":").map(Number);
  if (getLang() === "en") return `${h % 12 === 0 ? 12 : h % 12}:${String(min).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  return `${h} h ${String(min).padStart(2, "0")}`;
}

/**
 * The Vault keeps New York time, whatever device it is read on: the owner's
 * hours, the same for a guest in Los Angeles or London, and on the copies
 * they take away.
 */
export const VAULT_TIME_ZONE = "America/New_York";
const EASTERN = new Intl.DateTimeFormat("en-US", { timeZone: VAULT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

/** The clock in New York at a moment, as "2026-12-20T22:42:05". */
export function easternIso(when: Date | string | number = new Date()): string {
  const parts: Record<string, string> = {};
  for (const p of EASTERN.formatToParts(new Date(when))) parts[p.type] = p.value;
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}:${parts.second}`;
}

/** The day it is in New York at a moment: "2026-12-20". */
export const easternDay = (when: Date | string | number = new Date()): string => easternIso(when).slice(0, 10);

/** The day before or after a calendar day: "2026-03-01" and −1 give "2026-02-28". */
export function shiftDay(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The moment a New York clock shows a given time: "2026-12-12T23:59:59" → the instant, whatever the season. */
export function fromEastern(wallClock: string): Date {
  const [day, time = "00:00:00"] = wallClock.split("T");
  const [y, m, d] = day.split("-").map(Number);
  const [h, min, s = 0] = time.split(":").map(Number);
  const wanted = Date.UTC(y, m - 1, d, h, min, s);
  // New York is 4 or 5 hours behind; two rounds settle it, even on the night the clocks change.
  let at = wanted;
  for (let i = 0; i < 2; i++) {
    const shown = Date.parse(`${easternIso(at)}Z`);
    at += wanted - shown;
  }
  return new Date(at);
}

/** What the times say they are in: "ET" (Eastern Time), « HE » (heure de l’Est). */
export const zoneLabel = (): string => t("HE", "ET"); // i18n-ok: Eastern Time, not the French word

/** A moment in New York time: "14 nov. 2026, 15 h 04 HE", "Nov 14, 2026, 3:04 PM ET". */
export function formatMoment(when: Date | string): string {
  const d = typeof when === "string" ? new Date(when) : when;
  if (Number.isNaN(d.getTime())) return "";
  const eastern = easternIso(d);
  return `${formatDate(eastern)}, ${formatTime(eastern)} ${zoneLabel()}`;
}

/** "2,4 Mo" in French, "2.4 MB" in English. */
export function formatSize(bytes: number): string {
  const en = getLang() === "en";
  const decimal = (n: number) => (en ? n.toFixed(1) : n.toFixed(1).replace(".", ","));
  const [b, k, m, g] = en ? ["B", "KB", "MB", "GB"] : ["o", "Ko", "Mo", "Go"];
  if (bytes < 1024) return `${bytes} ${b}`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} ${k}`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? decimal(mb) : Math.round(mb)} ${m}`;
  return `${decimal(mb / 1024)} ${g}`;
}

export const KIND_LABEL: Record<FileKind, string> = localized({
  pdf: ["PDF", "PDF"],
  docx: ["Document", "Document"],
  xlsx: ["Tableur", "Spreadsheet"],
  pptx: ["Présentation", "Presentation"],
  txt: ["Texte", "Text"],
  csv: ["CSV", "CSV"],
  image: ["Image", "Image"],
});

/** Statuses keep their internal English ids; this is what the interface shows. */
export const STATUS_LABEL: Record<FileStatus, string> = localized({
  Draft: ["Brouillon", "Draft"],
  "In Review": ["En révision", "In review"],
  Approved: ["Approuvé", "Approved"],
  Final: ["Final", "Final"],
  Archived: ["Archivé", "Archived"],
});

/** "1 fichier", "3 fichiers"; "1 file", "3 files". The caller gives the noun in the current language. */
export function count(n: number, singular: string, plural = `${singular}s`): string {
  // French keeps the singular for zero ("0 fichier"); English does not ("0 files").
  const many = getLang() === "en" ? n !== 1 : n > 1;
  return `${n} ${many ? plural : singular}`;
}

/** A length of time, short: "45 s", "4 min 12 s", "1 h 05 min". The same in both languages. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

export function fullName(f: Pick<VaultFile, "name" | "ext">): string {
  return `${f.name}.${f.ext}`;
}

export function folderPath(folders: Folder[], id: string): Folder[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out: Folder[] = [];
  let cur = byId.get(id);
  while (cur) {
    out.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}

export function descendantIds(folders: Folder[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return out;
}

export function folderLabel(f: Folder): string {
  if (f.index) return `${f.index} ${f.name}`;
  return f.code ? `${f.name} (${f.code})` : f.name;
}

export const MAX_NAME_LEN = 120;

/**
 * Clean a name typed by the user or taken from an uploaded file, before it is
 * stored. Control characters and bidirectional overrides are removed (the
 * latter can make "exe.pdf" display as "fdp.exe"), path separators become
 * dashes, runs of whitespace collapse, leading dots go (no hidden or "../"
 * names) and the length is capped. Display is safe either way, since React
 * escapes text; this keeps names safe as storage keys, ZIP paths and download
 * filenames too.
 */
export function sanitizeName(raw: string): string {
  return (
    raw
      .normalize("NFC")
      .replace(/\s+/g, " ")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
      .replace(/[\\/:]/g, "-")
      .replace(/[<>"|?*]/g, "")
      .replace(/ {2,}/g, " ")
      .replace(/^[.\s]+/, "")
      .trim()
      .slice(0, MAX_NAME_LEN)
      .trim()
  );
}
