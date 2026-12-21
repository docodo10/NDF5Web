/**
 * The words the access screens share, in both languages: what each state is
 * called, what each refusal from the server means to a person, how a date is
 * said. Kept in one place so that the console and the entrance say the same
 * thing the same way.
 */
import type { ApplicationStatus, Band, Bi, Level, LicenseStatus, MailKind, Protection } from "@/access/contract";
import { formatMoment } from "@/lib/format";
import { getLang, localized, t } from "@/lib/i18n";
import type { AccessError } from "./client";

/** Text the owner wrote for guests, in the language of the interface; the other language when that one was left empty. */
export const say = (text: Bi | null | undefined): string => (!text ? "" : getLang() === "fr" ? text.fr || text.en : text.en || text.fr);

export const APPLICATION_STATUS: Record<ApplicationStatus, string> = localized({
  unverified: ["Adresse non confirmée", "Address not confirmed"],
  pending: ["En attente", "Waiting"],
  info_requested: ["Question posée", "Question asked"],
  approved: ["Approuvée", "Approved"],
  declined: ["Refusée", "Declined"],
  withdrawn: ["Retirée", "Withdrawn"],
});

export const LICENSE_STATUS: Record<LicenseStatus, string> = localized({
  issued: ["Émise", "Issued"],
  active: ["Active", "Active"],
  suspended: ["Suspendue", "Suspended"],
  revoked: ["Retirée", "Withdrawn"],
  expired: ["Terminée", "Ended"],
});

/** One line on what a license status means, for a tooltip or a hint. */
export const LICENSE_STATUS_HINT: Record<LicenseStatus, string> = localized({
  issued: ["Pas encore utilisée : la durée commence à la première connexion, ou court déjà, selon le type.", "Not used yet: its time starts at the first sign-in, or is already running, depending on its type."],
  active: ["En cours : son titulaire peut entrer.", "In force: its holder can come in."],
  suspended: ["En pause : son titulaire ne peut plus entrer jusqu’à la reprise.", "On hold: its holder cannot come in until it is resumed."],
  revoked: ["Retirée pour de bon. Pour redonner un accès, émettez une nouvelle licence.", "Withdrawn for good. To give access again, issue a new license."],
  expired: ["Arrivée à son terme. Une prolongation la remet en service.", "Reached its end. Extending it puts it back in force."],
});

export const BAND: Record<Band, string> = localized({ high: ["Prioritaire", "High"], normal: ["Normale", "Normal"], low: ["Basse", "Low"] });

const LEVELS = localized({ l1: ["Niveau 1 · Invité", "Level 1 · Guest"], l2: ["Niveau 2 · Affaires", "Level 2 · Business"], l3: ["Niveau 3 · Salle de négociation", "Level 3 · Deal room"] });
export const levelLabel = (level: Level | number): string => (level === 3 ? LEVELS.l3 : level === 2 ? LEVELS.l2 : LEVELS.l1);

const LEVEL_HINTS = localized({
  l1: ["Présentation générale. Une entente de confidentialité s’applique.", "General presentation. A confidentiality agreement applies."],
  l2: ["Documents d’affaires. Une entente de confidentialité s’applique.", "Business documents. A confidentiality agreement applies."],
  l3: ["Tout ce qui est publié, pour une contrepartie précise.", "Everything published, for one counterparty."],
});
export const levelHint = (level: Level | number): string => (level === 3 ? LEVEL_HINTS.l3 : level === 2 ? LEVEL_HINTS.l2 : LEVEL_HINTS.l1);

export const ROOM_PROTECTION: Record<Protection, string> = localized({
  standard: ["Standard", "Standard"],
  view: ["Consultation seule", "View only"],
  high: ["Haute protection", "High protection"],
});

/** What each part of a request's score is, in the breakdown the owner sees. */
export const SCORE_RULE: Record<string, string> = localized({
  base: ["Point de départ", "Starting point"],
  category: ["Catégorie", "Category"],
  vipDomain: ["Domaine prioritaire", "Priority domain"],
  businessEmail: ["Adresse d’entreprise", "Company address"],
  freeEmail: ["Adresse d’un service gratuit", "Address at a free service"],
  disposableEmail: ["Adresse jetable", "Throwaway address"],
  referral: ["Recommandation indiquée", "Referral given"],
  complete: ["Demande complète", "Complete request"],
  invitation: ["Code d’invitation", "Invitation code"],
  declinedBefore: ["Refus antérieur", "Declined before"],
  blockedDomain: ["Domaine exclu", "Shut-out domain"],
  ai: ["Lecture de l’IA", "AI reading"],
  waiting: ["Jours d’attente", "Days waiting"],
  owner: ["Réglé à la main", "Set by hand"],
});

/** What the rules flagged on a request. */
export const SCORE_FLAG: Record<string, string> = localized({
  disposable_email: ["Adresse jetable", "Throwaway address"],
  unknown_invitation: ["Code d’invitation inconnu", "Unknown invitation code"],
  declined_before: ["Déjà refusé une fois", "Declined once before"],
  repeated_requests: ["Demandes répétées", "Repeated requests"],
  blocked_domain: ["Domaine exclu", "Shut-out domain"],
});

export const MAIL_KIND: Record<MailKind, string> = localized({
  "code.signin": ["Code de connexion", "Sign-in code"],
  "code.apply": ["Code de confirmation d’une demande", "Request confirmation code"],
  "code.redeem": ["Code d’activation d’une clé", "Key activation code"],
  "apply.received": ["Demande reçue", "Request received"],
  "apply.approved": ["Demande approuvée", "Request approved"],
  "apply.declined": ["Demande refusée", "Request declined"],
  "apply.info": ["Question au demandeur", "Question to the applicant"],
  "license.issued": ["Licence émise", "License issued"],
  "license.expiring": ["Rappel de fin de licence", "License ending reminder"],
  "license.expired": ["Licence terminée", "License ended"],
  "license.suspended": ["Licence suspendue", "License suspended"],
  "license.revoked": ["Licence retirée", "License withdrawn"],
  "license.extended": ["Licence prolongée", "License extended"],
  "question.answered": ["Réponse à une question", "Answer to a question"],
  "signin.none": ["Aucun accès pour cette adresse", "No access for this address"],
  "signin.new_device": ["Connexion depuis un nouveau navigateur", "Sign-in from a new browser"],
  "owner.application": ["Nouvelle demande (au propriétaire)", "New request (to the owner)"],
  "owner.reply": ["Réponse d’un demandeur (au propriétaire)", "Applicant’s answer (to the owner)"],
  "owner.question": ["Question d’un invité (au propriétaire)", "Guest’s question (to the owner)"],
  "owner.alert": ["Alerte de sécurité (au propriétaire)", "Security alert (to the owner)"],
  "owner.digest": ["Résumé périodique (au propriétaire)", "Regular summary (to the owner)"],
});

/** What each entry of the log says happened. An action not listed here is shown under its own name. */
const LOG_ACTIONS: Record<string, string> = localized({
  "application.submitted": ["a demandé un accès", "asked for access"],
  "application.updated": ["a mis à jour sa demande", "updated their request"],
  "application.approved": ["a approuvé la demande", "approved the request"],
  "application.declined": ["a refusé la demande", "declined the request"],
  "application.info_requested": ["a posé une question sur la demande", "asked a question about the request"],
  "application.replied": ["a répondu à la question sur sa demande", "answered the question about their request"],
  "application.withdrawn": ["a retiré sa demande", "withdrew their request"],
  "application.priority_set": ["a réglé l’importance de la demande", "set the importance of the request"],
  "application.assessed": ["a lu la demande", "read the request"],
  "application.erased": ["a effacé la demande", "erased the request"],
  "license.issued": ["a émis la licence", "issued the license"],
  "license.activated": ["a utilisé pour la première fois la licence", "used for the first time the license"],
  "license.changed": ["a modifié la licence", "changed the license"],
  "license.extended": ["a prolongé la licence", "extended the license"],
  "license.suspended": ["a suspendu la licence", "suspended the license"],
  "license.resumed": ["a remis en service la licence", "resumed the license"],
  "license.revoked": ["a retiré la licence", "withdrew the license"],
  "license.expired": ["Fin de la licence", "End of the license"],
  "license.reminded": ["Rappel de fin envoyé pour la licence", "Ending reminder sent for the license"],
  "license.redeemed": ["a activé avec une clé la licence", "activated with a key the license"],
  "license.devices_ended": ["a déconnecté des appareils de la licence", "signed devices out of the license"],
  "license_type.created": ["a créé le type de licence", "created the license type"],
  "license_type.changed": ["a modifié le type de licence", "changed the license type"],
  "license_type.archived": ["a archivé le type de licence", "archived the license type"],
  "license_type.deleted": ["a supprimé le type de licence", "deleted the license type"],
  "auth.signin": ["s’est connecté", "signed in"],
  "auth.signout": ["s’est déconnecté", "signed out"],
  "auth.code_wrong": ["Code erroné pour", "Wrong code for"],
  "auth.license_ended": ["a tenté d’entrer avec une licence terminée :", "tried to come in with an ended license:"],
  "auth.totp_enabled": ["a ajouté une application d’authentification", "added an authenticator app"],
  "auth.totp_disabled": ["a retiré l’application d’authentification", "removed the authenticator app"],
  "auth.totp_wrong": ["Code d’authentification erroné", "Wrong authenticator code"],
  "auth.recovery_code_used": ["a utilisé un code de secours", "used a recovery code"],
  "agreement.accepted": ["a accepté", "accepted"],
  "document.published": ["a publié", "published"],
  "document.changed": ["a modifié la publication de", "changed the publication of"],
  "document.unpublished": ["a retiré de la salle", "took out of the room"],
  "document.pdf_attached": ["a joint la version PDF de", "attached the PDF version of"],
  "document.pdf_removed": ["a retiré la version PDF de", "removed the PDF version of"],
  "document.copies_changed": ["a changé les copies des invités de", "changed the guests’ copies of"],
  "document.opened": ["a ouvert", "opened"],
  "document.read": ["a lu", "read"],
  "document.downloaded": ["a téléchargé", "downloaded"],
  "document.refused": ["s’est vu refuser", "was refused"],
  "document.download_refused": ["a tenté de télécharger", "tried to download"],
  "document.capture_key": ["a pressé une touche de capture pendant la consultation de", "pressed a capture key while reading"],
  "document.print": ["a tenté d’imprimer", "tried to print"],
  "question.asked": ["a posé la question", "asked the question"],
  "question.answered": ["a répondu à la question", "answered the question"],
  "question.closed": ["a classé la question", "closed the question"],
  "settings.changed": ["a modifié les réglages :", "changed the settings:"],
  "person.blocked": ["a bloqué", "blocked"],
  "person.unblocked": ["a débloqué", "unblocked"],
  "person.erased": ["a effacé une personne", "erased a person"],
  "person.renamed": ["a changé son nom ou sa société", "changed their name or company"],
  "log.checked": ["a vérifié le journal", "checked the log"],
  "log.trimmed": ["Anciennes entrées du journal retirées", "Old log entries removed"],
  "alert.wrong_codes": ["Alerte : codes erronés à répétition pour", "Alert: repeated wrong codes for"],
  "alert.many_opens": ["Alerte : nombre inhabituel de documents ouverts par", "Alert: unusual number of documents opened by"],
  "alert.new_country": ["Alerte : connexion depuis un nouveau pays pour", "Alert: sign-in from a new country for"],
  "alert.capture_key": ["Alerte : touche de capture pendant la consultation de", "Alert: capture key while reading"],
  "alert.totp_wrong": ["Alerte : codes d’authentification erronés pour", "Alert: wrong authenticator codes for"],
});
export const logAction = (action: string): string => LOG_ACTIONS[action] ?? action;

/** The filters of the log, in the order they are offered. The ids are what the server expects as `group`. */
export const LOG_GROUPS: { id: string; label: string }[] = [
  { id: "", get label() { return t("Tout", "Everything"); } },
  { id: "alerts", get label() { return t("Alertes", "Alerts"); } },
  { id: "signins", get label() { return t("Connexions", "Sign-ins"); } },
  { id: "documents", get label() { return t("Documents", "Documents"); } },
  { id: "requests", get label() { return t("Demandes", "Requests"); } },
  { id: "licenses", get label() { return t("Licences", "Licenses"); } },
  { id: "questions", get label() { return t("Questions", "Questions"); } },
  { id: "admin", get label() { return t("Administration", "Administration"); } },
];

/* ----------------------------------------------------------------- Errors */

/** What is wrong with one field, as the server names it. */
export function fieldProblem(problem: string | undefined): string {
  switch (problem) {
    case undefined:
    case "":
      return "";
    case "required":
      return t("Ce champ est requis.", "This field is required.");
    case "too_long":
      return t("Ce texte est trop long.", "This text is too long.");
    case "too_short":
      return t("Ce texte est trop court.", "This text is too short.");
    case "email":
      return t("Cette adresse courriel n’est pas valide.", "This email address is not valid.");
    case "disposable":
      return t(
        "Les adresses courriel temporaires ne sont pas acceptées. Utilisez votre adresse professionnelle ou personnelle.",
        "Temporary email addresses are not accepted. Please use your work or personal address.",
      );
    case "choice":
      return t("Choisissez une des options proposées.", "Choose one of the options offered.");
    case "number":
      return t("Un nombre entier est attendu.", "A whole number is expected.");
    case "range":
      return t("Cette valeur est hors des limites permises.", "This value is outside the allowed range.");
    case "duplicate":
      return t("Cette valeur est déjà utilisée.", "This value is already used.");
    case "domain":
      return t("Ce n’est pas un nom de domaine (exemple : studio.com).", "This is not a domain name (example: studio.com).");
    case "too_many":
      return t("Il y en a trop.", "There are too many.");
    default:
      return t("Cette valeur n’est pas acceptée.", "This value is not accepted.");
  }
}

/** A refusal from the server, in words for the person who caused it. Empty when there is none. */
export function errorText(error: AccessError | null | undefined): string {
  if (!error) return "";
  switch (error.code) {
    case "unmarked":
      return t(
        "Votre nom n’a pas pu être inscrit sur cette copie : elle n’a donc pas été enregistrée. Réessayez, ou lisez le document dans la salle.",
        "Your name could not be put on this copy, so it was not saved. Try again, or read the document in the room.",
      );
    case "network":
      return t("Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.", "The server cannot be reached. Check your connection, then try again.");
    case "invalid":
      return t("Certains champs sont à corriger.", "Some fields need correcting.");
    case "rate_limited": {
      const minutes = Math.max(1, Math.ceil(error.retryAfter / 60));
      return t(`Trop de tentatives. Réessayez dans ${minutes} minute${minutes > 1 ? "s" : ""}.`, `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
    }
    case "unauthorized":
      return t("Votre session a pris fin. Connectez-vous de nouveau.", "Your session has ended. Sign in again.");
    case "forbidden":
      return t("Cette action ne vous est pas permise.", "You are not allowed to do this.");
    case "not_found":
      return t("Introuvable. L’élément a peut-être été retiré.", "Not found. It may have been removed.");
    case "conflict":
      return t("La situation a changé entre-temps. Rechargez, puis réessayez.", "Things changed in the meantime. Reload, then try again.");
    case "code_wrong": {
      const left = error.attemptsLeft;
      if (left === null) return t("Ce code n’est pas le bon.", "That code is not right.");
      if (left === 0) return t("Ce code n’est pas le bon, et il ne reste plus d’essai. Demandez un nouveau code.", "That code is not right, and no tries are left. Ask for a new code.");
      return t(`Ce code n’est pas le bon. Il reste ${left} essai${left > 1 ? "s" : ""}.`, `That code is not right. ${left} ${left === 1 ? "try" : "tries"} left.`);
    }
    case "code_expired":
      return t("Ce code n’est plus valable. Demandez-en un nouveau.", "This code is no longer valid. Ask for a new one.");
    case "license_invalid":
      return t("Aucun accès actif n’est associé à cette adresse.", "There is no active access for this address.");
    case "key_invalid":
      return t("Cette clé ne peut pas être utilisée. Vérifiez-la, ou demandez-en une autre à la personne qui vous l’a remise.", "This key cannot be used. Check it, or ask the person who gave it to you for another.");
    case "device_limit":
      return t("Cette licence est déjà utilisée sur autant d’appareils qu’elle le permet. Déconnectez-en un, puis réessayez.", "This license is already in use on as many devices as it allows. Sign one out, then try again.");
    case "closed":
      return t("Ce n’est pas ouvert pour le moment.", "This is not open at the moment.");
    case "too_large":
      return t("C’est trop volumineux.", "This is too large.");
    case "unavailable":
      return t("Ce n’est pas disponible pour le moment.", "This is not available right now.");
    default:
      return t("Une erreur est survenue. Réessayez dans un instant.", "Something went wrong. Try again in a moment.");
  }
}

/* ------------------------------------------------------------------ Dates */

/** An instant of the server ("2026-11-28T15:04:05.123Z"), in this device's time: "Nov 28, 2026, 10:04 AM". */
export const formatInstant = (iso: string | null | undefined): string => (iso ? formatMoment(new Date(iso)) : "");

/** Only the day of an instant: "Nov 28, 2026". */
export const formatDay = (iso: string | null | undefined): string => formatInstant(iso).split(", ").slice(0, -1).join(", ") || formatInstant(iso);

/** Whole days from now to an instant: 0 today, negative in the past. */
export const daysUntil = (iso: string, now = Date.now()): number => Math.ceil((Date.parse(iso) - now) / 86_400_000);

/** "in 5 days", "today", "3 days ago". */
export function fromNow(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const ms = Date.parse(iso) - now;
  const days = Math.round(Math.abs(ms) / 86_400_000);
  if (Math.abs(ms) < 3_600_000) return t("à l’instant", "just now");
  if (Math.abs(ms) < 86_400_000) {
    const hours = Math.round(Math.abs(ms) / 3_600_000);
    return ms > 0 ? t(`dans ${hours} h`, `in ${hours} h`) : t(`il y a ${hours} h`, `${hours} h ago`);
  }
  return ms > 0 ? t(`dans ${days} jour${days > 1 ? "s" : ""}`, `in ${days} day${days === 1 ? "" : "s"}`) : t(`il y a ${days} jour${days > 1 ? "s" : ""}`, `${days} day${days === 1 ? "" : "s"} ago`);
}

/** How long a license lasts, in words: "30 days from the first sign-in", "No end date". */
export function durationText(durationDays: number | null, starts: "issue" | "activation"): string {
  if (!durationDays) return t("Sans date de fin", "No end date");
  const days = t(`${durationDays} jour${durationDays > 1 ? "s" : ""}`, `${durationDays} day${durationDays === 1 ? "" : "s"}`);
  return starts === "activation" ? t(`${days} à compter de la première connexion`, `${days} from the first sign-in`) : t(`${days} à compter de l’émission`, `${days} from the day it is issued`);
}
