/**
 * An entry of the log, as a sentence a person reads: "Avery Chen opened
 * Option agreement.pdf".
 *
 * The log is what lets the owner answer "who opened what, and when". The
 * server records each entry as fields (who, which action, on what, a few
 * details); this turns them into words. The verb comes from the shared
 * vocabulary (`logAction`): one that starts in lower case follows whoever
 * did it ("opened"), one that starts with a capital stands by itself ("End
 * of the license"). The same words go on screen and into the CSV export.
 */
import type { LogEntry } from "@/access/contract";
import { formatDay, levelLabel, LICENSE_STATUS, logAction, MAIL_KIND, ROOM_PROTECTION, SCORE_FLAG } from "@/lib/access/texts";
import { count, formatDuration } from "@/lib/format";
import { getLang, localized, t } from "@/lib/i18n";

export interface Said {
  /** Who did it, to start the sentence with. Empty when the sentence stands without a subject. */
  who: string;
  /** What happened: the verb after `who`, or the whole phrase when there is no subject. */
  what: string;
  /** What it was done to. */
  target: string;
  /** For a sentence without a subject that a person nonetheless caused: who, to say after it. */
  by: string;
  /** The address of whoever did it, when the sentence gives their name instead. */
  email: string;
  /** The code of one opening of one document, as printed in its watermark. */
  code: string;
  /** What else is worth knowing, a few words each. */
  facts: string[];
  /** True when there are no words for this action: it is shown under its own name. */
  unknown: boolean;
}

/** "Name <address>", a bare address, or a bare label: split into what to call them and how to reach them. */
function parts(label: string): { name: string; email: string } {
  const both = label.match(/^(.*?)\s*<([^<>]+)>$/);
  if (both) return { name: both[1], email: both[2] };
  return label.includes("@") && !label.includes(" ") ? { name: "", email: label } : { name: label, email: "" };
}

/** The names the settings' sections go by on screen, for the entry that says which ones were changed. */
const SECTION: Record<string, string> = localized({
  entrance: ["Entrée", "Entrance"],
  form: ["Formulaire de demande", "Request form"],
  priority: ["Importance", "Importance"],
  licenses: ["Licences", "Licenses"],
  agreements: ["Ententes", "Agreements"],
  mail: ["Courriels", "Emails"],
  security: ["Sécurité", "Security"],
  ai: ["IA", "AI"],
});

/** What a license allows, by the name of each term, for the entry that says which ones were changed. */
const TERM: Record<string, string> = localized({
  level: ["niveau", "level"],
  folders: ["dossiers ouverts", "folders opened"],
  protection: ["protection", "protection"],
  allowDownload: ["téléchargement", "downloads"],
  maxDevices: ["nombre d’appareils", "number of devices"],
  requireTerms: ["conditions d’accès", "terms of access"],
  requireNda: ["entente de confidentialité", "confidentiality agreement"],
  idleMinutes: ["délai d’inactivité", "idle time"],
});

const AGREEMENT: Record<string, string> = localized({
  terms: ["les conditions d’accès", "the terms of access"],
  nda: ["l’entente de confidentialité", "the confidentiality agreement"],
});

/** The name of a country from its two letters, in the language of the interface; the letters themselves when the browser has no name for them. */
export function countryName(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return code;
  try {
    return new Intl.DisplayNames([getLang()], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** What the server writes when a browser did not say what it was. */
const UNKNOWN_DEVICE = "Unknown device";
export const knownDevice = (device: string): boolean => device !== "" && device !== UNKNOWN_DEVICE;

/** What the browser said it was. The one label the server writes in words is put in the language of the interface. */
export const deviceName = (device: string): string => (device === UNKNOWN_DEVICE ? t("Appareil inconnu", "Unknown device") : device);

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const whole = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** What an entry was done to, as words: a document's name, a license's number, a question's subject. */
function targetOf(entry: LogEntry): string {
  const label = entry.target;
  switch (entry.targetType) {
    case "agreement":
      return AGREEMENT[label] ?? label;
    case "settings":
      return label
        .split(",")
        .map((section) => SECTION[section.trim()] ?? section.trim())
        .filter(Boolean)
        .join(", ");
    case "question":
      return label ? t(`« ${label} »`, `“${label}”`) : "";
    default:
      return label;
  }
}

/** The details of an entry worth a few words: which license, how many, until when. */
function factsOf(entry: LogEntry): string[] {
  const d = entry.detail;
  const out: string[] = [];
  const add = (fact: string | false | null | undefined) => {
    if (fact) out.push(fact);
  };
  // The license an opening or a sign-in was made under is worth saying wherever the server noted it.
  const license = text(d.license);
  if (license) add(t(`Licence ${license}`, `License ${license}`));

  switch (entry.action) {
    case "application.submitted": {
      const priority = whole(d.priority);
      if (priority !== null) add(t(`Importance : ${priority} sur 100`, `Importance: ${priority} out of 100`));
      for (const flag of text(d.flags).split(",").filter(Boolean)) add(SCORE_FLAG[flag] ?? flag);
      break;
    }
    case "application.approved":
      add(d.automatic === true && t("Automatiquement, par un code d’invitation", "Automatically, through an invitation code"));
      break;
    case "application.declined":
      add(d.told === true ? t("Avec un message au demandeur", "With a message to the applicant") : d.told === false ? t("Sans en aviser le demandeur", "Without telling the applicant") : "");
      break;
    case "application.priority_set": {
      const priority = whole(d.priority);
      add(priority === null ? t("Rendue aux règles", "Given back to the rules") : t(`Réglée à ${priority} sur 100`, `Set to ${priority} out of 100`));
      break;
    }
    case "license.issued": {
      const to = text(d.to);
      add(to === "key" ? t("Sous forme de clé", "As a key") : to ? t(`À ${to}`, `To ${to}`) : "");
      const level = whole(d.level);
      if (level !== null) add(levelLabel(level));
      const days = whole(d.days);
      if (days !== null) add(t(count(days, "jour"), count(days, "day")));
      break;
    }
    case "license.activated": {
      const until = text(d.expiresAt);
      add(until && t(`Jusqu’au ${formatDay(until)}`, `Until ${formatDay(until)}`));
      break;
    }
    case "license.changed": {
      const terms = text(d.changed)
        .split(",")
        .filter(Boolean)
        .map((term) => TERM[term] ?? term);
      add(terms.length > 0 && t(`Modifié : ${terms.join(", ")}`, `Changed: ${terms.join(", ")}`));
      break;
    }
    case "license.extended": {
      const until = text(d.until);
      const days = whole(d.days);
      // Days without a date: the license has not been used yet, and will simply last that long once it is.
      add(days !== null ? t(`Durera ${count(days, "jour")} une fois utilisée`, `Will last ${count(days, "day")} once it is used`) : until ? t(`Jusqu’au ${formatDay(until)}`, `Until ${formatDay(until)}`) : t("Sans date de fin", "No end date"));
      break;
    }
    case "license.suspended":
    case "license.revoked": {
      const ended = whole(d.sessionsEnded);
      add(ended !== null && ended > 0 && t(count(ended, "appareil déconnecté", "appareils déconnectés"), count(ended, "device signed out", "devices signed out")));
      break;
    }
    case "license.devices_ended": {
      const ended = whole(d.ended);
      add(ended !== null && t(count(ended, "appareil déconnecté", "appareils déconnectés"), count(ended, "device signed out", "devices signed out")));
      break;
    }
    case "license.expired":
      add(d.used === false && t("Jamais utilisée", "Never used"));
      break;
    case "license.reminded": {
      const left = whole(d.daysLeft);
      add(left !== null && t(count(left, "jour restant", "jours restants"), count(left, "day left", "days left")));
      break;
    }
    case "auth.signin":
      add(d.second === "app" ? t("Avec l’application d’authentification", "With the authenticator app") : d.second === "recovery" ? t("Avec un code de secours", "With a recovery code") : "");
      break;
    case "auth.code_wrong": {
      const purpose = text(d.purpose);
      add(purpose === "signin" ? MAIL_KIND["code.signin"] : purpose === "apply" ? MAIL_KIND["code.apply"] : purpose === "redeem" ? MAIL_KIND["code.redeem"] : "");
      const left = whole(d.attemptsLeft);
      add(left !== null && t(count(left, "essai restant", "essais restants"), count(left, "try left", "tries left")));
      break;
    }
    case "auth.license_ended": {
      const status = text(d.status);
      add(status in LICENSE_STATUS && t(`Licence ${LICENSE_STATUS[status as keyof typeof LICENSE_STATUS].toLowerCase()}`, `License ${LICENSE_STATUS[status as keyof typeof LICENSE_STATUS].toLowerCase()}`));
      break;
    }
    case "auth.recovery_code_used": {
      const left = whole(d.left);
      add(left !== null && t(count(left, "code de secours restant", "codes de secours restants"), count(left, "recovery code left", "recovery codes left")));
      break;
    }
    case "agreement.accepted": {
      const version = text(d.version);
      add(d.sample === true ? t("Texte d’exemple", "Sample text") : version && t(`Version ${version}`, `Version ${version}`));
      break;
    }
    case "document.published":
    case "document.changed": {
      const level = whole(d.level);
      if (level !== null) add(levelLabel(level));
      const protection = text(d.protection);
      add(protection in ROOM_PROTECTION && ROOM_PROTECTION[protection as keyof typeof ROOM_PROTECTION]);
      add(entry.action === "document.changed" && d.newContent === true && t("Nouveau contenu", "New content"));
      add(d.pdfVersionRemoved === true && t("Version PDF retirée : elle venait de l’ancien fichier Word", "PDF version removed: it came from the old Word file"));
      break;
    }
    case "document.downloaded":
      add(d.as === "owner_pdf" && t("Remis en PDF : votre version PDF, à son nom", "Given as a PDF: your PDF version, with their name"));
      add(d.as === "pdf" && t("Remis en PDF, à son nom", "Given as a PDF, with their name"));
      add(d.burned === true && t("Copie gravée dans la page, avec marque cachée", "Copy burned into the page, with a hidden mark"));
      break;
    case "document.copies_changed":
      add(d.burned === true ? t("Copies gravées dans la page, avec marque cachée", "Copies burned into the page, with a hidden mark") : t("Copies en texte", "Copies as text"));
      break;
    case "document.read": {
      const seconds = whole(d.seconds);
      add(seconds !== null && t(`Pendant ${formatDuration(seconds)}`, `For ${formatDuration(seconds)}`));
      break;
    }
    case "document.refused": {
      const level = whole(d.level);
      const held = whole(d.licenseLevel);
      add(level !== null && held !== null && t(`Document de niveau ${level}, licence de niveau ${held}`, `Level ${level} document, level ${held} license`));
      break;
    }
    case "question.asked":
      add(d.kind === "extension" && t("Demande de prolongation", "Request for more time"));
      break;
    case "log.checked": {
      const upTo = whole(d.upTo);
      const broken = whole(d.brokenAt);
      add(d.ok === false ? broken !== null && t(`Rupture à l’entrée nº ${broken}`, `Broken at entry no. ${broken}`) : upTo !== null && upTo > 0 && t(`Intact jusqu’à l’entrée nº ${upTo}`, `Intact up to entry no. ${upTo}`));
      break;
    }
    case "log.trimmed": {
      const removed = whole(d.removed);
      const days = whole(d.keepDays);
      add(removed !== null && days !== null && t(`${count(removed, "entrée")} de plus de ${count(days, "jour")}`, `${count(removed, "entry", "entries")} older than ${count(days, "day")}`));
      break;
    }
    case "alert.wrong_codes": {
      const n = whole(d.count);
      add(n !== null && t(`${count(n, "code erroné", "codes erronés")} en une heure`, `${count(n, "wrong code")} within an hour`));
      break;
    }
    case "alert.many_opens": {
      const n = whole(d.count);
      add(n !== null && t(`${count(n, "document ouvert", "documents ouverts")} en une heure`, `${count(n, "document")} opened within an hour`));
      break;
    }
    case "alert.new_country":
      add(countryName(text(d.country)));
      break;
    case "alert.totp_wrong": {
      const n = whole(d.tries);
      add(n !== null && t(count(n, "essai"), count(n, "try", "tries")));
      break;
    }
  }
  return out;
}

/** An entry, in words. */
export function sayEntry(entry: LogEntry): Said {
  const phrase = logAction(entry.action);
  const unknown = phrase === entry.action;
  // A phrase that starts with a capital is a sentence by itself: nobody comes before it.
  const standalone = !unknown && /^\p{Lu}/u.test(phrase);
  const { name, email } = parts(entry.actor);
  const target = targetOf(entry);
  const code = text(entry.detail.code);
  const facts = factsOf(entry);

  if (standalone) {
    // A wrong code is recorded under the address it was typed for: that address is what the entry is about, not who did it.
    const about = target || (entry.actorType === "anonymous" ? entry.actor : "");
    const person = entry.actorType === "owner" ? name || t("le propriétaire", "the owner") : entry.actorType === "guest" || entry.actorType === "applicant" ? name || email : "";
    return { who: "", what: phrase, target: about, by: person, email: person && name ? email : "", code, facts, unknown };
  }

  let who: string;
  let shownEmail = name ? email : "";
  if (entry.actorType === "system") who = entry.actor ? t(`Le système (${entry.actor})`, `The system (${entry.actor})`) : t("Le système", "The system");
  else if (entry.actorType === "owner") {
    who = name || t("Le propriétaire", "The owner");
    shownEmail = email;
  } else if (entry.actorType === "anonymous") who = entry.actor || t("Quelqu’un qui n’est pas connecté", "Someone not signed in");
  else who = name || email || t("Quelqu’un", "Someone");
  return { who, what: phrase, target, by: "", email: shownEmail, code, facts, unknown };
}

/** The whole sentence, as plain text. */
export const sentence = (said: Said): string => [said.who, said.what, said.target].filter(Boolean).join(" ");

export const SEVERITY: Record<LogEntry["severity"], string> = localized({
  info: ["Information", "Information"],
  notice: ["À noter", "To note"],
  warning: ["Avertissement", "Warning"],
  alert: ["Alerte", "Alert"],
});

/** One entry as a line of the CSV export: the same words as on screen, and the exact instant as the server recorded it. */
export function csvRow(entry: LogEntry, localTime: string): string[] {
  const said = sayEntry(entry);
  const who = said.who || said.by || (entry.actorType === "system" ? t("Le système", "The system") : entry.actorType === "anonymous" ? t("Quelqu’un qui n’est pas connecté", "Someone not signed in") : "");
  const details = [said.code && t(`Code de consultation ${said.code}`, `Viewing code ${said.code}`), ...said.facts].filter(Boolean).join(t(" ; ", "; "));
  return [String(entry.seq), entry.at, localTime, SEVERITY[entry.severity], who, said.email, said.what, said.target, details, countryName(entry.country), entry.actorType === "system" ? "" : deviceName(entry.device)];
}

export const csvHeader = (): string[] =>
  t(
    ["Nº", "Instant (UTC)", "Date et heure locales", "Importance", "Qui", "Courriel", "Quoi", "Sur quoi", "Détails", "Pays", "Appareil"],
    ["No.", "Instant (UTC)", "Local date and time", "Severity", "Who", "Email", "What", "On what", "Details", "Country", "Device"],
  );
