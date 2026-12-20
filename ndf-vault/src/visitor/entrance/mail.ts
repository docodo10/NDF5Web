/**
 * What ties the entrance's screens to the demonstration's mailbox.
 *
 * In the demonstration no email leaves the browser: what the server would
 * send is read in a mailbox that sits in the bar above the visitor's side.
 * A screen that just asked for a code has to be able to say "it is in the
 * mailbox" and open it, without holding the bar: both sides only know the
 * two signals below. Connected to a real server nobody listens, and the
 * signals do nothing.
 */
import { DEMO_ORIGIN } from "@/lib/access/demo";

const OPEN = "ndf-vault-mailbox-open";
const CHANGED = "ndf-vault-mailbox-changed";

/** Opens the demonstration's mailbox. */
export const openMailbox = (): void => void window.dispatchEvent(new Event(OPEN));

/** Says that a call may have written a message: the mailbox counts again. */
export const mailChanged = (): void => void window.dispatchEvent(new Event(CHANGED));

/** For the mailbox itself: be told of both signals. Returns the function that stops it. */
export function listenMailbox(on: { open: () => void; changed: () => void }): () => void {
  window.addEventListener(OPEN, on.open);
  window.addEventListener(CHANGED, on.changed);
  return () => {
    window.removeEventListener(OPEN, on.open);
    window.removeEventListener(CHANGED, on.changed);
  };
}

/* ------------------------------------------------------- Reading a message */

export type MailPart = { kind: "text"; text: string } | { kind: "link"; text: string; hash: string };
export type MailLine = { kind: "code"; code: string } | { kind: "line"; parts: MailPart[] };

const ORIGIN = DEMO_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// The demonstration's own address, when it is not the start of a longer host name.
const LINK = new RegExp(`${ORIGIN}(?![\\w-]|\\.\\w)(?:/\\S*)?`, "g");

/**
 * A message's text, line by line, with the two things a person acts on set
 * apart: a code alone on its line, and the links that lead back into this
 * page. Everything else stays as it was written.
 */
export function readMailText(text: string): MailLine[] {
  return text.split("\n").map((line): MailLine => {
    const alone = line.trim();
    // A code has as many digits as the owner chose, six to ten.
    if (/^\d{6,10}$/.test(alone)) return { kind: "code", code: alone };
    const parts: MailPart[] = [];
    let at = 0;
    for (const match of line.matchAll(LINK)) {
      // The punctuation that ends a sentence is not part of the address.
      const url = match[0].replace(/[.,;:!?)»”]+$/, "");
      if (match.index > at) parts.push({ kind: "text", text: line.slice(at, match.index) });
      const hash = url.indexOf("#");
      parts.push({ kind: "link", text: url, hash: hash >= 0 ? url.slice(hash) : "" });
      at = match.index + url.length;
    }
    if (at < line.length) parts.push({ kind: "text", text: line.slice(at) });
    return { kind: "line", parts };
  });
}

/* ------------------------------------------------- What was already looked at */

const SEEN_KEY = "ndf-vault-demo-mail-seen";

/** The messages already looked at on this device, by id. */
export const seenMail = {
  read(): Set<string> {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
      return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : []);
    } catch {
      return new Set();
    }
  },
  write(ids: Set<string>): void {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify([...ids]));
    } catch {
      /* storage refused: the count starts again at the next visit */
    }
  },
};
