/**
 * The emails the access server writes: codes, news of a request, news of a
 * license, and what the owner should know. Each is written in the language
 * of the person who receives it.
 *
 * Every message is recorded in the outbox, whether or not a mail service is
 * connected. Without one (the demonstration inside the page), the outbox is
 * where messages are read. With one, codes are masked in the record: a code
 * must never sit readable in the database.
 */
import type { AccessSettings, Lang, MailKind } from "../access/contract";
import { formatDay, pick, tr } from "./lang";

export interface OutgoingMail {
  to: string;
  fromName: string;
  replyTo: string;
  subject: string;
  text: string;
  html: string;
}

/** Something that really sends mail. */
export interface Mailer {
  name: string;
  send(mail: OutgoingMail): Promise<void>;
}

export interface MailData {
  /** Who the message greets. */
  name?: string;
  code?: string;
  minutes?: number;
  reference?: string;
  /** Where the message leads. */
  link?: string;
  /** Words written by the owner, or by a guest, quoted in the message. */
  message?: string;
  licenseNumber?: string;
  licenseType?: string;
  /** When access ends, as an instant; empty for no end. */
  until?: string;
  /** For a license that starts at the first sign-in: how many days it will last. */
  days?: number;
  email?: string;
  company?: string;
  category?: string;
  band?: string;
  priority?: number;
  subject?: string;
  /** Lines of a digest or an alert. */
  lines?: string[];
}

interface Parts {
  subject: string;
  intro: string;
  lines: string[];
  action?: string;
}

/** The built-in wording of each message. */
function write(kind: MailKind, lang: Lang, d: MailData): Parts {
  const L = (fr: string, en: string) => tr(lang, fr, en);
  const access: string[] = [];
  if (d.licenseType) access.push(L(`Licence : ${d.licenseType}${d.licenseNumber ? ` (${d.licenseNumber})` : ""}`, `License: ${d.licenseType}${d.licenseNumber ? ` (${d.licenseNumber})` : ""}`));
  if (d.until) access.push(L(`Accès jusqu’au ${formatDay(d.until, lang)}.`, `Access until ${formatDay(d.until, lang)}.`));
  else if (d.days) access.push(L(`Accès pendant ${d.days} jours à compter de votre première connexion.`, `Access for ${d.days} days from your first sign-in.`));
  if (d.email) access.push(L(`Connectez-vous avec cette adresse : ${d.email}`, `Sign in with this address: ${d.email}`));
  // Words someone else wrote are marked line by line, as a quoted reply is: they cannot pass for the room's own lines.
  const said = d.message ? [d.message.split("\n").map((line) => `> ${line}`).join("\n")] : [];
  const code = d.code ? [d.code] : [];
  const valid = L(`Il est valable ${d.minutes ?? 10} minutes, et seulement dans le navigateur où vous l’avez demandé.`, `It is valid for ${d.minutes ?? 10} minutes, and only in the browser where you asked for it.`);
  const ignore = L("Si vous n’avez rien demandé, ignorez ce message : personne ne peut entrer sans ce code.", "If you did not ask for it, ignore this message: nobody can get in without this code.");

  switch (kind) {
    case "code.signin":
      return { subject: L("Votre code de connexion NDF Vault", "Your NDF Vault sign-in code"), intro: L("Voici le code pour vous connecter à NDF Vault :", "Here is the code to sign in to NDF Vault:"), lines: [...code, valid, ignore] };
    case "code.apply":
      return { subject: L("Confirmez votre adresse courriel", "Confirm your email address"), intro: L("Voici le code pour confirmer votre demande d’accès à NDF Vault :", "Here is the code to confirm your request for access to NDF Vault:"), lines: [...code, valid, ignore] };
    case "code.redeem":
      return { subject: L("Confirmez votre adresse pour activer votre licence", "Confirm your address to activate your license"), intro: L("Voici le code pour activer votre licence NDF Vault :", "Here is the code to activate your NDF Vault license:"), lines: [...code, valid, ignore] };
    case "apply.received":
      return {
        subject: L(`Nous avons reçu votre demande (${d.reference})`, `We received your request (${d.reference})`),
        intro: L("Votre demande d’accès à NDF Vault est dans la file d’attente.", "Your request for access to NDF Vault is in the queue."),
        lines: [L(`Référence : ${d.reference}`, `Reference: ${d.reference}`), L("Vous recevrez un courriel dès qu’une décision sera prise.", "You will receive an email as soon as a decision is made.")],
        action: L("Suivre ma demande", "Follow my request"),
      };
    case "apply.approved":
      return { subject: L("Votre accès à NDF Vault est approuvé", "Your access to NDF Vault is approved"), intro: L("Votre demande d’accès a été approuvée.", "Your request for access has been approved."), lines: [...said, ...access], action: L("Se connecter", "Sign in") };
    case "apply.declined":
      return { subject: L("À propos de votre demande d’accès à NDF Vault", "About your request for access to NDF Vault"), intro: L("Nous ne pouvons pas donner suite à votre demande d’accès pour le moment.", "We are not able to grant your request for access at this time."), lines: said };
    case "apply.info":
      return {
        subject: L(`Une question sur votre demande (${d.reference})`, `A question about your request (${d.reference})`),
        intro: L("Avant de décider, nous avons besoin d’une précision :", "Before deciding, we need a little more information:"),
        lines: said,
        action: L("Répondre", "Answer"),
      };
    case "license.issued":
      return { subject: L("Un accès à NDF Vault vous a été accordé", "You have been given access to NDF Vault"), intro: L("Un accès à NDF Vault vous a été accordé.", "You have been given access to NDF Vault."), lines: [...said, ...access], action: L("Se connecter", "Sign in") };
    case "license.expiring":
      return {
        subject: L(`Votre accès à NDF Vault se termine dans ${d.days} jour${(d.days ?? 0) > 1 ? "s" : ""}`, `Your access to NDF Vault ends in ${d.days} day${d.days === 1 ? "" : "s"}`),
        intro: L(`Votre accès à NDF Vault se termine le ${formatDay(d.until ?? "", lang)}.`, `Your access to NDF Vault ends on ${formatDay(d.until ?? "", lang)}.`),
        lines: [L("Vous pouvez demander une prolongation depuis l’espace documentaire.", "You can ask for more time from inside the document room.")],
        action: L("Ouvrir NDF Vault", "Open NDF Vault"),
      };
    case "license.expired":
      return { subject: L("Votre accès à NDF Vault a pris fin", "Your access to NDF Vault has ended"), intro: L("Votre accès à NDF Vault est arrivé à son terme.", "Your access to NDF Vault has reached its end."), lines: [L("Pour le prolonger, répondez à ce message.", "To extend it, reply to this message.")] };
    case "license.suspended":
      return { subject: L("Votre accès à NDF Vault est suspendu", "Your access to NDF Vault is suspended"), intro: L("Votre accès à NDF Vault est suspendu pour le moment.", "Your access to NDF Vault is suspended for the moment."), lines: said };
    case "license.revoked":
      return { subject: L("Votre accès à NDF Vault a été retiré", "Your access to NDF Vault has been withdrawn"), intro: L("Votre accès à NDF Vault a été retiré.", "Your access to NDF Vault has been withdrawn."), lines: said };
    case "license.extended":
      return {
        subject: L("Votre accès à NDF Vault est prolongé", "Your access to NDF Vault has been extended"),
        intro: d.until ? L(`Votre accès à NDF Vault est prolongé jusqu’au ${formatDay(d.until, lang)}.`, `Your access to NDF Vault has been extended until ${formatDay(d.until, lang)}.`) : L("Votre accès à NDF Vault n’a plus de date de fin.", "Your access to NDF Vault no longer has an end date."),
        lines: [],
        action: L("Ouvrir NDF Vault", "Open NDF Vault"),
      };
    case "question.answered":
      return { subject: L("Une réponse à votre question", "An answer to your question"), intro: L(`Voici la réponse à votre question « ${d.subject} » :`, `Here is the answer to your question “${d.subject}”:`), lines: said, action: L("Ouvrir NDF Vault", "Open NDF Vault") };
    case "signin.new_device":
      return {
        subject: L("Nouvelle connexion à votre accès NDF Vault", "New sign-in to your NDF Vault access"),
        intro: L("Votre accès à NDF Vault vient d’être utilisé depuis un navigateur qui ne s’y était jamais connecté.", "Your access to NDF Vault was just used from a browser that had not signed in with it before."),
        lines: [...(d.lines ?? []), L("Si c’était vous, il n’y a rien à faire. Sinon, répondez à ce message sans attendre : l’accès pourra être coupé.", "If this was you, there is nothing to do. If it was not, reply to this message right away: the access can be cut.")],
      };
    case "signin.none":
      return {
        subject: L("Aucun accès à NDF Vault pour cette adresse", "No access to NDF Vault for this address"),
        intro: L("Quelqu’un, probablement vous, a tenté de se connecter à NDF Vault avec cette adresse. Aucun accès actif n’y est associé.", "Someone, probably you, tried to sign in to NDF Vault with this address. There is no active access for it."),
        lines: [L("Si vous souhaitez un accès, vous pouvez en faire la demande.", "If you would like access, you can request it.")],
        action: L("Demander un accès", "Request access"),
      };
    case "owner.application":
      return {
        subject: L(`${d.band === "high" ? "[Prioritaire] " : ""}Nouvelle demande d’accès : ${d.name}${d.company ? `, ${d.company}` : ""}`, `${d.band === "high" ? "[High] " : ""}New request for access: ${d.name}${d.company ? `, ${d.company}` : ""}`),
        intro: L(`${d.name} demande un accès à NDF Vault.`, `${d.name} is asking for access to NDF Vault.`),
        lines: [
          L(`Référence : ${d.reference}`, `Reference: ${d.reference}`),
          L(`Courriel : ${d.email}`, `Email: ${d.email}`),
          ...(d.company ? [L(`Société : ${d.company}`, `Company: ${d.company}`)] : []),
          ...(d.category ? [L(`Catégorie : ${d.category}`, `Category: ${d.category}`)] : []),
          L(`Importance : ${d.priority} sur 100`, `Importance: ${d.priority} out of 100`),
          ...said,
        ],
        action: L("Examiner la demande", "Review the request"),
      };
    case "owner.reply":
      return { subject: L(`${d.name} a répondu (${d.reference})`, `${d.name} answered (${d.reference})`), intro: L(`${d.name} a répondu à votre question sur sa demande d’accès :`, `${d.name} answered your question about their request for access:`), lines: said, action: L("Examiner la demande", "Review the request") };
    case "owner.question":
      return { subject: L(`Question de ${d.name} : ${d.subject}`, `Question from ${d.name}: ${d.subject}`), intro: L(`${d.name} (${d.email}) a écrit depuis l’espace documentaire :`, `${d.name} (${d.email}) wrote from the document room:`), lines: said, action: L("Répondre", "Answer") };
    case "owner.alert":
      return { subject: L(`Alerte de sécurité NDF Vault : ${d.subject}`, `NDF Vault security alert: ${d.subject}`), intro: L("Un événement inhabituel a été relevé dans NDF Vault :", "Something unusual was noticed in NDF Vault:"), lines: d.lines ?? [], action: L("Ouvrir le journal", "Open the log") };
    case "owner.digest":
      return { subject: L("NDF Vault : ce qui demande votre attention", "NDF Vault: what needs your attention"), intro: L("Voici où en est l’accès à NDF Vault :", "Here is where access to NDF Vault stands:"), lines: d.lines ?? [], action: L("Ouvrir la console d’accès", "Open the access console") };
  }
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Replaces {name}, {reference} and the like in the owner's own wording. */
function fill(template: string, d: MailData, lang: Lang): string {
  const values: Record<string, string> = {
    name: d.name ?? "",
    reference: d.reference ?? "",
    number: d.licenseNumber ?? "",
    license: d.licenseType ?? "",
    date: d.until ? formatDay(d.until, lang) : "",
    days: d.days ? String(d.days) : "",
  };
  return template.replace(/\{(name|reference|number|license|date|days)\}/g, (_, key: string) => values[key]);
}

export interface Rendered {
  subject: string;
  /** What is recorded and, without a mail service, shown. */
  text: string;
  html: string;
}

export function renderMail(kind: MailKind, lang: Lang, data: MailData, settings: AccessSettings): Rendered {
  const parts = write(kind, lang, data);
  const custom = settings.mail.custom[kind];
  const subject = (custom && fill(pick(lang, custom.subject), data, lang)) || parts.subject;
  const intro = (custom && fill(pick(lang, custom.intro), data, lang)) || parts.intro;
  const greeting = data.name && !kind.startsWith("owner.") ? tr(lang, `Bonjour ${data.name},`, `Hello ${data.name},`) : "";
  const signature = pick(lang, settings.mail.signature);
  const link = parts.action && data.link ? data.link : "";

  const blocks = [greeting, intro, ...parts.lines.filter(Boolean)];
  if (link) blocks.push(tr(lang, `${parts.action} : ${link}`, `${parts.action}: ${link}`));
  if (signature) blocks.push(signature);
  const text = blocks.filter(Boolean).join("\n\n");

  const paragraph = (line: string) => `<p style="margin:0 0 16px">${escapeHtml(line).replace(/\n/g, "<br>")}</p>`;
  const html =
    `<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:15px;line-height:22px;color:#0a0a0a;max-width:520px">` +
    [greeting, intro].filter(Boolean).map(paragraph).join("") +
    parts.lines
      .filter(Boolean)
      .map((line) => (data.code && line === data.code ? `<p style="margin:0 0 16px;font-size:28px;letter-spacing:6px;font-weight:600;font-family:ui-monospace,monospace">${escapeHtml(line)}</p>` : paragraph(line)))
      .join("") +
    (link ? `<p style="margin:0 0 16px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#0a0a0a;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:500">${escapeHtml(parts.action ?? "")}</a></p>` : "") +
    (signature ? `<p style="margin:24px 0 0;color:#737373">${escapeHtml(signature).replace(/\n/g, "<br>")}</p>` : "") +
    `</div>`;
  return { subject: subject.replace(/[\r\n]+/g, " ").slice(0, 200), text, html };
}

/** The same text with its code hidden, for the record kept on a real server. */
export const maskCode = (text: string, code: string | undefined) => (code ? text.split(code).join("•".repeat(code.length)) : text);
