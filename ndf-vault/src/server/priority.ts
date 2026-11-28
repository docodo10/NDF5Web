/**
 * How important a request is: a score from 0 to 100, worked out by rules the
 * owner sets, with every point accounted for so that the owner can see why a
 * request sits where it does in the queue.
 */
import type { AccessSettings, Band, InvitationCode, PriorityRules, ScorePart } from "../access/contract";
import { emailDomain } from "./check";
import { normalizeInvitation } from "./settings";

/** Mail services anyone can sign up to. An address there says nothing about who is writing. Not exhaustive. */
const FREE = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "hotmail.ca", "live.com", "live.ca", "msn.com", "yahoo.com", "yahoo.ca", "yahoo.fr", "ymail.com", "icloud.com", "me.com", "mac.com",
  "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "mail.com", "zoho.com", "yandex.com", "fastmail.com", "hey.com", "videotron.ca", "sympatico.ca", "bell.net", "rogers.com", "shaw.ca", "telus.net", "qq.com", "163.com",
]);

/** Services that give out addresses meant to be thrown away. Not exhaustive. */
const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "sharklasers.com", "10minutemail.com", "tempmail.com", "temp-mail.org", "yopmail.com", "yopmail.fr", "trashmail.com", "getnada.com", "dispostable.com", "maildrop.cc",
  "throwawaymail.com", "fakeinbox.com", "mailnesia.com", "emailondeck.com", "tempmailo.com", "moakt.com", "mohmal.com", "burnermail.io", "spamgourmet.com", "mintemail.com", "tempr.email", "discard.email",
]);

export type EmailKind = "business" | "free" | "disposable";

export function emailKind(email: string): EmailKind {
  const domain = emailDomain(email);
  if (DISPOSABLE.has(domain)) return "disposable";
  return FREE.has(domain) ? "free" : "business";
}

/** True when the domain is the listed one or one of its subdomains. */
const under = (domain: string, list: string[]) => list.some((d) => domain === d || domain.endsWith(`.${d}`));

export interface ScoreInput {
  email: string;
  category: string;
  company: string;
  title: string;
  message: string;
  referral: string;
  invitationCode: string;
  /** Requests this address made before, and how many of them were declined. */
  previous: number;
  declinedBefore: number;
}

export interface Score {
  priority: number;
  parts: ScorePart[];
  flags: string[];
  invitation: InvitationCode | null;
}

export function findInvitation(rules: PriorityRules, typed: string): InvitationCode | null {
  const key = normalizeInvitation(typed);
  if (!key) return null;
  return rules.invitations.find((i) => i.active && normalizeInvitation(i.code) === key) ?? null;
}

export function scoreApplication(input: ScoreInput, settings: AccessSettings): Score {
  const rules = settings.priority;
  const parts: ScorePart[] = [{ rule: "base", points: rules.base, note: "" }];
  const flags: string[] = [];
  const add = (rule: string, points: number, note = "") => points !== 0 && parts.push({ rule, points, note });
  const domain = emailDomain(input.email);

  const category = settings.form.categories.find((c) => c.id === input.category);
  if (category) add("category", category.points, category.id);

  const kind = emailKind(input.email);
  if (under(domain, rules.vipDomains)) add("vipDomain", rules.vipPoints, domain);
  else if (kind === "business") add("businessEmail", rules.businessEmailPoints, domain);
  else if (kind === "free") add("freeEmail", rules.freeEmailPoints, domain);
  if (kind === "disposable") {
    add("disposableEmail", rules.disposableEmailPoints, domain);
    flags.push("disposable_email");
  }

  if (input.referral.trim().length >= 3) add("referral", rules.referralPoints);
  if (input.company.trim() && input.title.trim() && input.message.trim().length >= 80) add("complete", rules.completePoints);

  const invitation = findInvitation(rules, input.invitationCode);
  if (invitation) add("invitation", invitation.points, invitation.label || invitation.code);
  else if (input.invitationCode.trim()) flags.push("unknown_invitation");

  if (input.declinedBefore > 0) {
    add("declinedBefore", -15, String(input.declinedBefore));
    flags.push("declined_before");
  }
  if (input.previous >= 3) flags.push("repeated_requests");

  let priority = Math.max(0, Math.min(100, parts.reduce((sum, p) => sum + p.points, 0)));
  // A domain the owner has shut out stays at the bottom whatever else the request says.
  if (under(domain, rules.blockedDomains)) {
    flags.push("blocked_domain");
    parts.push({ rule: "blockedDomain", points: -priority, note: domain });
    priority = 0;
  }
  return { priority, parts, flags, invitation };
}

/**
 * The rules' score and the AI's reading, combined. The AI moves the score by
 * the share the owner allows, never past half; a request the rules held at
 * zero stays there.
 */
export function blend(rulesPriority: number, aiPriority: number | null, weight: number, flags: string[]): number {
  if (aiPriority === null || weight <= 0 || flags.includes("blocked_domain")) return rulesPriority;
  const w = Math.min(50, Math.max(0, weight)) / 100;
  return Math.max(0, Math.min(100, Math.round(rulesPriority * (1 - w) + aiPriority * w)));
}

/** What a request scores today: its priority plus what it has gained by waiting. The owner's own figure does not move. */
export function aged(priority: number, source: string, verifiedAt: string | null, nowMs: number, rules: PriorityRules): number {
  if (source === "owner" || !verifiedAt || priority === 0) return priority;
  const days = Math.max(0, Math.floor((nowMs - Date.parse(verifiedAt)) / 86_400_000));
  return Math.min(100, priority + Math.min(rules.agingMax, days * rules.agingPerDay));
}

export const bandOf = (priority: number, rules: PriorityRules): Band => (priority >= rules.highFrom ? "high" : priority < rules.lowBelow ? "low" : "normal");
