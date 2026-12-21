/**
 * Everything the owner can change about how access works: the entrance, the
 * form, the rules of importance, the license defaults, the agreements, the
 * emails, the security thresholds. One object, stored whole; what is missing
 * from a stored copy takes its default, so a new setting never breaks an old
 * save.
 */
import type { AccessSettings, BuiltinField, Category, FieldRule, InvitationCode, LicenseType, MailKind, Question } from "../access/contract";
import { Check, isRecord } from "./check";
import { bi } from "./lang";

/** The version name of the agreements nobody has written yet. */
export const SAMPLE_VERSION = "sample";

export const MAIL_KINDS: MailKind[] = [
  "code.signin", "code.apply", "code.redeem", "apply.received", "apply.approved", "apply.declined", "apply.info", "license.issued", "license.expiring", "license.expired", "license.suspended", "license.revoked", "license.extended",
  "question.answered", "signin.none", "signin.new_device", "owner.application", "owner.reply", "owner.question", "owner.alert", "owner.digest",
];

/** The messages whose subject and opening the owner may rewrite: the ones guests receive. */
export const CUSTOM_MAIL: MailKind[] = ["apply.received", "apply.approved", "apply.declined", "apply.info", "license.issued", "license.expiring", "license.expired", "license.extended"];

const FIELDS: BuiltinField[] = ["company", "title", "category", "message", "referral"];
const RULES: FieldRule[] = ["required", "optional", "hidden"];

export function defaultSettings(): AccessSettings {
  return {
    entrance: {
      title: bi("Coffre NFD", "NDF Vault"),
      intro: bi("L’espace documentaire confidentiel de NDF5 Productions. L’accès est accordé sur demande, pour une durée déterminée.", "The confidential document room of NDF5 Productions. Access is granted on request, for a set period."),
      applyOpen: true,
      keysEnabled: true,
      showPosition: false,
      closedNote: bi("Les demandes d’accès sont fermées pour le moment.", "Requests for access are closed for the moment."),
    },
    form: {
      fields: { company: "required", title: "optional", category: "required", message: "required", referral: "optional" },
      categories: [
        { id: "studio", label: bi("Studio ou diffuseur", "Studio or streamer"), points: 30 },
        { id: "financier", label: bi("Financement ou investissement", "Financing or investment"), points: 30 },
        { id: "producer", label: bi("Production", "Production"), points: 20 },
        { id: "representation", label: bi("Représentation de talents", "Talent representation"), points: 20 },
        { id: "talent", label: bi("Talent", "Talent"), points: 15 },
        { id: "distributor", label: bi("Distribution ou ventes", "Distribution or sales"), points: 15 },
        { id: "press", label: bi("Presse ou médias", "Press or media"), points: 0 },
        { id: "other", label: bi("Autre", "Other"), points: -5 },
      ],
      questions: [],
    },
    priority: {
      base: 35,
      vipDomains: [],
      vipPoints: 25,
      blockedDomains: [],
      businessEmailPoints: 10,
      freeEmailPoints: -10,
      disposableEmailPoints: -40,
      referralPoints: 10,
      completePoints: 5,
      agingPerDay: 2,
      agingMax: 20,
      highFrom: 70,
      lowBelow: 35,
      invitations: [],
    },
    licenses: { defaultTypeId: "type_guest", numberPrefix: "NDF5", remindDays: [7, 1], onDeviceLimit: "oldest-out" },
    agreements: {
      terms: {
        version: SAMPLE_VERSION,
        title: bi("Conditions d’accès", "Terms of access"),
        text: bi(
          "Texte d’exemple. Le propriétaire de cet espace n’a pas encore rédigé les conditions d’accès. Ce texte doit être remplacé avant d’inviter qui que ce soit.",
          "Sample text. The owner of this room has not written the terms of access yet. This text must be replaced before anyone is invited.",
        ),
      },
      nda: {
        version: SAMPLE_VERSION,
        title: bi("Entente de confidentialité", "Confidentiality agreement"),
        text: bi(
          "Texte d’exemple. Le propriétaire de cet espace n’a pas encore rédigé l’entente de confidentialité. Ce texte doit être remplacé avant d’inviter qui que ce soit.",
          "Sample text. The owner of this room has not written the confidentiality agreement yet. This text must be replaced before anyone is invited.",
        ),
      },
    },
    mail: {
      fromName: "NDF Vault",
      replyTo: "",
      signature: bi("NDF5 Productions", "NDF5 Productions"),
      custom: {},
      notifyApplications: "all",
      notifyQuestions: true,
      notifyAlerts: true,
      digest: "weekly",
      ownerLang: "en",
    },
    security: { codeDigits: 8, codeMinutes: 10, codeAttempts: 5, guestSessionDays: 7, ownerSessionHours: 12, ownerIdleMinutes: 30, tellUnknown: false, alertOpensPerHour: 40, alertWrongCodes: 5, keepLogDays: 0, lockdown: false, notifyNewDevice: true, bindSession: true, countryMode: "any", countries: [], blockTor: false, maxOpensPerDay: 0 },
    ai: { assess: true, weight: 30 },
  };
}

/** The three license types a new room starts with. The owner renames, changes or replaces them. */
export function defaultLicenseTypes(): LicenseType[] {
  const common = { folders: ["*"], allowDownload: false, maxDevices: 2, requireTerms: true, idleMinutes: 60, starts: "activation" as const, activateWithinDays: 30, archived: false };
  return [
    { ...common, id: "type_guest", name: bi("Invité", "Guest"), description: bi("Présentation générale, sous entente de confidentialité. Consultation seule, 14 jours.", "General presentation, under a confidentiality agreement. View only, 14 days."), level: 1, protection: "view", requireNda: true, durationDays: 14, sort: 1 },
    { ...common, id: "type_business", name: bi("Affaires", "Business"), description: bi("Documents d’affaires, sous entente de confidentialité. 30 jours.", "Business documents, under a confidentiality agreement. 30 days."), level: 2, protection: "view", requireNda: true, durationDays: 30, sort: 2 },
    { ...common, id: "type_deal", name: bi("Salle de négociation", "Deal room"), description: bi("Tout ce qui est publié, en haute protection. 90 jours.", "Everything published, under high protection. 90 days."), level: 3, protection: "high", requireNda: true, maxDevices: 1, durationDays: 90, sort: 3 },
  ];
}

/** A stored copy with every missing part filled from the defaults. */
export function mergeSettings(stored: unknown): AccessSettings {
  // The defaults go through the same reading as everything else, so that what comes out always has the same shape.
  const base = readSettings(defaultSettings()).settings;
  if (!isRecord(stored)) return base;
  const merged: Record<string, unknown> = {};
  for (const [section, defaults] of Object.entries(base)) {
    const have = stored[section];
    merged[section] = isRecord(have) ? { ...defaults, ...have } : defaults;
  }
  // A room saved before it had a French name kept the English one on both sides: it takes the French name.
  const entrance = merged.entrance as { title?: unknown };
  if (isRecord(entrance.title) && entrance.title.fr === "NDF Vault") entrance.title = { ...entrance.title, fr: base.entrance.title.fr };
  // Read it back through the same checks as a save, so that a damaged copy cannot bring in a value of the wrong kind.
  const { settings, check } = readSettings(merged);
  return check.ok ? settings : base;
}

const domain = (raw: unknown) => (typeof raw === "string" ? raw.trim().toLowerCase().replace(/^@/, "") : "");
const isDomain = (d: string) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d) && d.length <= 120;
const slug = (raw: unknown, fallback: string) => (typeof raw === "string" && /^[a-z0-9_-]{1,40}$/i.test(raw) ? raw : fallback);

/** Checks a whole settings object sent by the owner. */
export function readSettings(input: unknown): { settings: AccessSettings; check: Check } {
  const check = new Check();
  const d = defaultSettings();

  const entrance = check.inside(input, "entrance", (s, c) => ({
    title: c.bi(s, "title", { max: 80, required: true }),
    intro: c.bi(s, "intro", { max: 600, lines: true }),
    applyOpen: c.bool(s, "applyOpen", d.entrance.applyOpen),
    keysEnabled: c.bool(s, "keysEnabled", d.entrance.keysEnabled),
    showPosition: c.bool(s, "showPosition", d.entrance.showPosition),
    closedNote: c.bi(s, "closedNote", { max: 300, lines: true }),
  }));

  const form = check.inside(input, "form", (s, c) => {
    const fields = c.inside(s, "fields", (f, fc) => Object.fromEntries(FIELDS.map((name) => [name, fc.oneOf(f, name, RULES, d.form.fields[name])])) as Record<BuiltinField, FieldRule>);
    const seen = new Set<string>();
    const categories = c.list<Category>(s, "categories", 30, (item, i) => {
      const ic = new Check();
      const id = slug(isRecord(item) ? item.id : "", `category_${i + 1}`);
      const out = { id, label: ic.bi(item, "label", { max: 80, required: true }), points: ic.int(item, "points", { min: -100, max: 100, fallback: 0 }) };
      if (seen.has(id)) c.fail(`categories.${i}.id`, "duplicate");
      seen.add(id);
      for (const [name, problem] of Object.entries(ic.fields)) c.fail(`categories.${i}.${name}`, problem);
      return out;
    });
    if (fields.category !== "hidden" && categories.length === 0) c.fail("categories", "required");
    const seenQ = new Set<string>();
    const questions = c.list<Question>(s, "questions", 12, (item, i) => {
      const ic = new Check();
      const id = slug(isRecord(item) ? item.id : "", `question_${i + 1}`);
      const kind = ic.oneOf(item, "kind", ["text", "long", "choice"] as const, "text");
      const options = ic.list(item, "options", 20, (o, j) => {
        const oc = new Check();
        const label = oc.bi({ o }, "o", { max: 80, required: true });
        if (!oc.ok) ic.fail(`options.${j}`, "required");
        return label;
      });
      if (kind === "choice" && options.length < 2) ic.fail("options", "required");
      const out: Question = { id, label: ic.bi(item, "label", { max: 200, required: true }), kind, options: kind === "choice" ? options : [], required: ic.bool(item, "required", false) };
      if (seenQ.has(id)) c.fail(`questions.${i}.id`, "duplicate");
      seenQ.add(id);
      for (const [name, problem] of Object.entries(ic.fields)) c.fail(`questions.${i}.${name}`, problem);
      return out;
    });
    return { fields, categories, questions };
  });

  const priority = check.inside(input, "priority", (s, c) => {
    const domains = (field: "vipDomains" | "blockedDomains") => {
      const list = c.list(s, field, 200, (item) => domain(item)).filter(Boolean);
      list.forEach((item, i) => !isDomain(item) && c.fail(`${field}.${i}`, "domain"));
      return [...new Set(list)];
    };
    const points = (field: keyof AccessSettings["priority"]) => c.int(s, field, { min: -100, max: 100, fallback: d.priority[field] as number });
    const seen = new Set<string>();
    const invitations = c.list<InvitationCode>(s, "invitations", 50, (item, i) => {
      const ic = new Check();
      const code = ic.text(item, "code", { max: 40, min: 4, required: true });
      const out: InvitationCode = {
        id: slug(isRecord(item) ? item.id : "", `invitation_${i + 1}`),
        code,
        label: ic.text(item, "label", { max: 80 }),
        points: ic.int(item, "points", { min: 0, max: 100, fallback: 30 }),
        autoApproveTypeId: ic.text(item, "autoApproveTypeId", { max: 60 }),
        active: ic.bool(item, "active", true),
      };
      const key = normalizeInvitation(code);
      if (key && seen.has(key)) ic.fail("code", "duplicate");
      seen.add(key);
      for (const [name, problem] of Object.entries(ic.fields)) c.fail(`invitations.${i}.${name}`, problem);
      return out;
    });
    const out = {
      base: c.int(s, "base", { min: 0, max: 100, fallback: d.priority.base }),
      vipDomains: domains("vipDomains"),
      vipPoints: points("vipPoints"),
      blockedDomains: domains("blockedDomains"),
      businessEmailPoints: points("businessEmailPoints"),
      freeEmailPoints: points("freeEmailPoints"),
      disposableEmailPoints: points("disposableEmailPoints"),
      referralPoints: points("referralPoints"),
      completePoints: points("completePoints"),
      agingPerDay: c.int(s, "agingPerDay", { min: 0, max: 20, fallback: d.priority.agingPerDay }),
      agingMax: c.int(s, "agingMax", { min: 0, max: 100, fallback: d.priority.agingMax }),
      highFrom: c.int(s, "highFrom", { min: 1, max: 100, fallback: d.priority.highFrom }),
      lowBelow: c.int(s, "lowBelow", { min: 0, max: 99, fallback: d.priority.lowBelow }),
      invitations,
    };
    if (out.lowBelow > out.highFrom) c.fail("lowBelow", "range");
    return out;
  });

  const licenses = check.inside(input, "licenses", (s, c) => ({
    defaultTypeId: c.text(s, "defaultTypeId", { max: 60 }),
    numberPrefix: c.text(s, "numberPrefix", { max: 12, required: true }).toUpperCase().replace(/[^A-Z0-9]/g, "") || d.licenses.numberPrefix,
    remindDays: [...new Set(c.list(s, "remindDays", 5, (item) => (typeof item === "number" && Number.isInteger(item) && item >= 1 && item <= 60 ? item : 0)).filter(Boolean))].sort((a, b) => b - a),
    onDeviceLimit: c.oneOf(s, "onDeviceLimit", ["oldest-out", "refuse"] as const, d.licenses.onDeviceLimit),
  }));

  const agreements = check.inside(input, "agreements", (s, c) => {
    const one = (name: "terms" | "nda") =>
      c.inside(s, name, (a, ac) => ({ version: ac.text(a, "version", { max: 40, required: true }), title: ac.bi(a, "title", { max: 120, required: true }), text: ac.bi(a, "text", { max: 20_000, required: true, lines: true }) }));
    return { terms: one("terms"), nda: one("nda") };
  });

  const mail = check.inside(input, "mail", (s, c) => {
    const custom: AccessSettings["mail"]["custom"] = {};
    const raw = isRecord(s) && isRecord(s.custom) ? s.custom : {};
    for (const kind of CUSTOM_MAIL) {
      if (!isRecord(raw[kind])) continue;
      const kc = new Check();
      const entry = { subject: kc.bi(raw[kind], "subject", { max: 160 }), intro: kc.bi(raw[kind], "intro", { max: 1500, lines: true }) };
      for (const [name, problem] of Object.entries(kc.fields)) c.fail(`custom.${kind}.${name}`, problem);
      if (entry.subject.en || entry.subject.fr || entry.intro.en || entry.intro.fr) custom[kind] = entry;
    }
    return {
      fromName: c.text(s, "fromName", { max: 60, required: true }),
      replyTo: c.email(s, "replyTo", false),
      signature: c.bi(s, "signature", { max: 300, lines: true }),
      custom,
      notifyApplications: c.oneOf(s, "notifyApplications", ["all", "high", "none"] as const, d.mail.notifyApplications),
      notifyQuestions: c.bool(s, "notifyQuestions", d.mail.notifyQuestions),
      notifyAlerts: c.bool(s, "notifyAlerts", d.mail.notifyAlerts),
      digest: c.oneOf(s, "digest", ["daily", "weekly", "off"] as const, d.mail.digest),
      ownerLang: c.oneOf(s, "ownerLang", ["en", "fr"] as const, d.mail.ownerLang),
    };
  });

  const security = check.inside(input, "security", (s, c) => ({
    codeDigits: c.int(s, "codeDigits", { min: 6, max: 10, fallback: d.security.codeDigits }),
    codeMinutes: c.int(s, "codeMinutes", { min: 3, max: 30, fallback: d.security.codeMinutes }),
    codeAttempts: c.int(s, "codeAttempts", { min: 3, max: 10, fallback: d.security.codeAttempts }),
    guestSessionDays: c.int(s, "guestSessionDays", { min: 1, max: 30, fallback: d.security.guestSessionDays }),
    ownerSessionHours: c.int(s, "ownerSessionHours", { min: 1, max: 72, fallback: d.security.ownerSessionHours }),
    ownerIdleMinutes: c.int(s, "ownerIdleMinutes", { min: 5, max: 240, fallback: d.security.ownerIdleMinutes }),
    tellUnknown: c.bool(s, "tellUnknown", d.security.tellUnknown),
    alertOpensPerHour: c.int(s, "alertOpensPerHour", { min: 5, max: 1000, fallback: d.security.alertOpensPerHour }),
    alertWrongCodes: c.int(s, "alertWrongCodes", { min: 3, max: 50, fallback: d.security.alertWrongCodes }),
    keepLogDays: c.int(s, "keepLogDays", { min: 0, max: 3650, fallback: d.security.keepLogDays }),
    lockdown: c.bool(s, "lockdown", d.security.lockdown),
    notifyNewDevice: c.bool(s, "notifyNewDevice", d.security.notifyNewDevice),
    bindSession: c.bool(s, "bindSession", d.security.bindSession),
    countryMode: c.oneOf(s, "countryMode", ["any", "allow", "block"] as const, d.security.countryMode),
    // Two letters each, as the network names countries; anything else is dropped rather than kept to match nothing.
    countries: [...new Set((isRecord(s) && Array.isArray(s.countries) ? s.countries : []).filter((x): x is string => typeof x === "string").map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z]{2}$/.test(x)))].slice(0, 250),
    blockTor: c.bool(s, "blockTor", d.security.blockTor),
    maxOpensPerDay: c.int(s, "maxOpensPerDay", { min: 0, max: 100_000, fallback: d.security.maxOpensPerDay }),
  }));

  const ai = check.inside(input, "ai", (s, c) => ({ assess: c.bool(s, "assess", d.ai.assess), weight: c.int(s, "weight", { min: 0, max: 50, fallback: d.ai.weight }) }));

  return { settings: { entrance, form, priority, licenses, agreements, mail, security, ai }, check };
}

/** An invitation code as it is compared: no case, no spaces, no dashes. */
export const normalizeInvitation = (code: string) => code.toUpperCase().replace(/[\s\-_.]/g, "");
