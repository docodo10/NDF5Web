/**
 * Reading the log, and checking that nobody has touched it.
 */
import type { LogEntry } from "../access/contract";
import { Check, isRecord, parse } from "./check";
import { logEvent, markChain, readMark, sealText, writeNote, type Ctx } from "./core";
import { hmac, sameText } from "./crypto";
import type { EventRow } from "./db";

export const entryView = (row: EventRow): LogEntry => ({
  seq: row.seq, at: row.at, actorType: row.actor_type as LogEntry["actorType"], actorId: row.actor_id, actor: row.actor, action: row.action, targetType: row.target_type, targetId: row.target_id, target: row.target,
  detail: parse<LogEntry["detail"]>(row.detail, {}), severity: row.severity as LogEntry["severity"], country: row.country, device: row.device,
});

/** What each filter of the log shows. Written out, so that a filter is a list of exact names and never a pattern. */
export const LOG_GROUPS: Record<string, string[]> = {
  requests: ["application.submitted", "application.updated", "application.approved", "application.declined", "application.info_requested", "application.replied", "application.withdrawn", "application.priority_set", "application.assessed", "application.erased"],
  licenses: ["license.issued", "license.activated", "license.changed", "license.extended", "license.suspended", "license.resumed", "license.revoked", "license.expired", "license.reminded", "license.redeemed", "license.devices_ended", "license_type.created", "license_type.changed", "license_type.archived", "license_type.deleted"],
  signins: ["auth.signin", "auth.signout", "auth.code_wrong", "auth.license_ended", "auth.totp_enabled", "auth.totp_disabled", "auth.totp_wrong", "auth.recovery_code_used", "auth.unknown_address", "agreement.accepted"],
  documents: ["document.published", "document.changed", "document.unpublished", "document.pdf_attached", "document.pdf_removed", "document.copies_changed", "document.opened", "document.read", "document.downloaded", "document.refused", "document.download_refused", "document.capture_key", "document.print", "folders.synced"],
  questions: ["question.asked", "question.answered", "question.closed"],
  alerts: ["alert.wrong_codes", "alert.many_opens", "alert.new_country", "alert.capture_key", "alert.totp_wrong", "alert.ended_license"],
  admin: ["settings.changed", "person.blocked", "person.unblocked", "person.erased", "person.noted", "person.renamed", "log.checked", "log.trimmed", "mail.failed"],
};

/** One page of the log, newest first. */
export async function listLog(ctx: Ctx): Promise<{ entries: LogEntry[]; next: number | null }> {
  const q = ctx.url.searchParams;
  const before = Number(q.get("before")) || 0;
  const limit = Math.min(200, Math.max(1, Number(q.get("limit")) || 100));
  const group = LOG_GROUPS[q.get("group") ?? ""];
  const rows = await ctx.db.find(
    "events",
    { ...(before > 0 && { seq: { lt: before } }), ...(group && { action: { in: group } }), ...(q.get("actor") && { actor_id: q.get("actor")! }), ...(q.get("target") && { target_id: q.get("target")! }) },
    { orderBy: [["seq", "desc"]], limit: limit + 1 },
  );
  return { entries: rows.slice(0, limit).map(entryView), next: rows.length > limit ? rows[limit - 1].seq : null };
}

/** How many entries one request checks: each takes a keyed hash, and a request is allowed only so much computing. */
const STRETCH = 150;

/**
 * Checks a stretch of the chain: that each entry's seal is the one its
 * content gives, and that it names the seal of the entry before it. Done in
 * stretches, because a long log is more than one request should compute.
 */
export async function verifyLog(ctx: Ctx): Promise<{ ok: boolean; checked: number; next: number | null; brokenAt: number | null }> {
  const check = new Check();
  const after = isRecord(ctx.body) && ctx.body.after !== undefined ? check.int(ctx.body, "after", { min: 0, max: Number.MAX_SAFE_INTEGER }) : 0;
  const rows = await ctx.db.find("events", { seq: { gt: after } }, { orderBy: [["seq", "asc"]], limit: STRETCH + 1 });
  const page = rows.slice(0, STRETCH);
  const broken = async (at: number, checked: number) => {
    await logEvent(ctx, { action: "log.checked", severity: "alert", detail: { ok: false, brokenAt: at } });
    return { ok: false, checked, next: null, brokenAt: at };
  };
  // Where the stretch starts from: the entry before it, or, at the very start, what was noted when old entries were removed. Without such a note the log starts at its first entry.
  const { mark: anchor, forged: anchorForged } = await readMark(ctx, "anchor");
  if (anchorForged) return broken(page[0]?.seq ?? 0, 0);
  let prev = after > 0 ? ((await ctx.db.get("events", { seq: after }))?.mac ?? null) : (anchor?.mac ?? "");
  let expected = after > 0 ? after + 1 : anchor ? anchor.seq + 1 : 1;
  for (const row of page) {
    const good = prev !== null && row.seq === expected && row.prev === prev && sameText(await hmac(ctx.config.secret, `log:${sealText(row)}`), row.mac);
    if (!good) return broken(row.seq, page.indexOf(row));
    prev = row.mac;
    expected = row.seq + 1;
  }
  const next = rows.length > STRETCH ? page[page.length - 1].seq : null;
  if (next === null) {
    // The end of the chain is set against the mark of how far it had got: entries removed from the end, or all of them, leave it short.
    const { mark: head, forged } = await readMark(ctx, "head");
    const last = page[page.length - 1] ?? (after > 0 ? await ctx.db.get("events", { seq: after }) : null);
    const reached = last?.seq ?? anchor?.seq ?? 0;
    if (forged) return broken(reached, page.length);
    if (head) {
      if (reached < head.seq) return broken(head.seq, page.length);
      const marked = reached === head.seq ? (last?.mac ?? anchor?.mac) : (await ctx.db.get("events", { seq: head.seq }))?.mac;
      // A mark older than the log's start was passed by a trim, which keeps its own.
      if (marked !== head.mac && !(anchor && head.seq <= anchor.seq)) return broken(head.seq, page.length);
    } else if (reached > 0) return broken(reached, page.length);
    await logEvent(ctx, { action: "log.checked", detail: { ok: true, upTo: reached } });
  }
  return { ok: true, checked: page.length, next, brokenAt: null };
}

/** Removes entries older than the owner chose to keep, and notes where the chain now starts so that it can still be checked. */
export async function trimLog(ctx: Ctx, keepDays: number): Promise<void> {
  if (keepDays <= 0) return;
  const cutoff = new Date(ctx.now - keepDays * 86_400_000).toISOString();
  const last = await ctx.db.get("events", { at: { lt: cutoff } }, { orderBy: [["seq", "desc"]] });
  if (!last) return;
  await writeNote(ctx.db, "log_anchor", await markChain(ctx.config, "anchor", last.seq, last.mac), ctx.iso);
  const removed = await ctx.db.remove("events", { seq: { lte: last.seq } });
  await logEvent(ctx, { action: "log.trimmed", actor: { type: "system", id: "", label: "" }, detail: { removed, keepDays } });
}
