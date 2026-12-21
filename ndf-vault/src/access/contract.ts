/**
 * The contract between the access server and everything that talks to it.
 *
 * The access server decides who may enter the data room: it takes requests
 * for access, keeps them in a queue ordered by importance, tells the owner,
 * issues licenses that last as long as the owner decides, signs people in
 * with a code sent by email, and records who opened what.
 *
 * The same server code runs in three places: on Cloudflare (the real thing),
 * in Node for the tests, and inside the page itself as a demonstration when
 * no server is connected. This file holds only types and a few constants, so
 * that both sides can import it.
 */

export type Lang = "en" | "fr";

/** Text the owner writes for guests, in both languages. An empty French falls back to the English. */
export interface Bi {
  en: string;
  fr: string;
}

/** An instant, as UTC ISO 8601: "2026-11-28T15:04:05.123Z". */
export type Iso = string;

/* --------------------------------------------------------------- Licenses */

/** How much a license opens: 1 guest, 2 business (an NDA applies), 3 deal room. */
export type Level = 1 | 2 | 3;
export const LEVELS: Level[] = [1, 2, 3];

/** Same three levels as a document's protection in the vault. */
export type Protection = "standard" | "view" | "high";

/** What a license allows. Copied from its type when issued, then editable license by license. */
export interface LicenseTerms {
  level: Level;
  /** Folder ids the license opens, subfolders included; ["*"] opens every folder. */
  folders: string[];
  /** The least protection applied to every document this license opens. */
  protection: Protection;
  allowDownload: boolean;
  /** How many devices may be signed in at once. */
  maxDevices: number;
  /** The holder must accept the terms of access before seeing anything. */
  requireTerms: boolean;
  /** The holder must accept the confidentiality agreement as well. */
  requireNda: boolean;
  /** Signed out after this many minutes without activity. */
  idleMinutes: number;
}

/** How long a license lasts. */
export interface LicenseTiming {
  /** Days of access; null for no end date. */
  durationDays: number | null;
  /** Whether the days count from the day the license is issued, or from the holder's first sign-in. */
  starts: "issue" | "activation";
  /** A license never used within this many days lapses; null to wait indefinitely. */
  activateWithinDays: number | null;
}

export interface LicenseType extends LicenseTerms, LicenseTiming {
  id: string;
  name: Bi;
  description: Bi;
  archived: boolean;
  sort: number;
}

export type LicenseStatus = "issued" | "active" | "suspended" | "revoked" | "expired";

export interface License extends LicenseTerms {
  id: string;
  /** The reference people quote: "NDF5-L-20261219-7K3M": the day it was issued, one hyphen, then four characters drawn at random. Never a place in a series: it says nothing of how many licenses exist. */
  number: string;
  typeId: string | null;
  typeName: Bi;
  personId: string | null;
  email: string | null;
  holderName: string;
  holderCompany: string;
  /** True for a license handed out as a key that nobody has redeemed yet. */
  byKey: boolean;
  /** The last characters of the key, to tell keys apart. The key itself is shown once, when created. */
  keyHint: string | null;
  status: LicenseStatus;
  starts: "issue" | "activation";
  durationDays: number | null;
  issuedAt: Iso;
  activateBy: Iso | null;
  activatedAt: Iso | null;
  expiresAt: Iso | null;
  suspendedAt: Iso | null;
  revokedAt: Iso | null;
  /** Why it was suspended or revoked, in the owner's words. */
  reason: string;
  applicationId: string | null;
  /** The owner's private note. */
  note: string;
  lastSeenAt: Iso | null;
  /** Devices signed in right now. */
  devices: number;
}

/** What a guest sees of their own license. */
export interface LicenseView {
  number: string;
  typeName: Bi;
  level: Level;
  protection: Protection;
  allowDownload: boolean;
  status: LicenseStatus;
  activatedAt: Iso | null;
  expiresAt: Iso | null;
  maxDevices: number;
}

/* ------------------------------------------------------------ Applications */

export type ApplicationStatus = "unverified" | "pending" | "info_requested" | "approved" | "declined" | "withdrawn";

/** "high", "normal" or "low": where a score falls between the owner's two thresholds. */
export type Band = "high" | "normal" | "low";

/** One reason a request scored what it did. */
export interface ScorePart {
  /** A stable name for the rule: "category", "vipDomain", "businessEmail"… */
  rule: string;
  points: number;
  /** What the rule saw: the category, the domain, the days waited. */
  note: string;
}

/** What the AI made of a request. Advice for the owner, never a decision. */
export interface Assessment {
  at: Iso;
  /** Which model wrote it. */
  model: string;
  summary: string;
  /** The category it would have picked, when it differs from the applicant's own. */
  category: string | null;
  /** Its own 0 to 100 reading of the request's importance. */
  priority: number;
  confidence: "low" | "medium" | "high";
  /** Things worth a second look, in a few words each. */
  flags: string[];
  reasons: string[];
  /** The license type it would suggest. */
  suggestedTypeId: string | null;
}

export interface ThreadMessage {
  at: Iso;
  from: "owner" | "applicant";
  text: string;
}

export interface Application {
  id: string;
  /** "R-20261219-7K3M": the day it was received, one hyphen, then four characters drawn at random. Never a place in a series. */
  reference: string;
  email: string;
  name: string;
  company: string;
  title: string;
  category: string;
  message: string;
  referral: string;
  /** Label of the invitation code that was given, if one matched. */
  invitation: string;
  /** Answers to the owner's own questions, by question id. */
  answers: Record<string, string>;
  lang: Lang;
  status: ApplicationStatus;
  /** 0 to 100. What the queue is ordered by. */
  priority: number;
  band: Band;
  /** Where the priority comes from: the rules alone, the rules and the AI, or the owner's hand. */
  prioritySource: "rules" | "ai" | "owner";
  score: ScorePart[];
  flags: string[];
  assessment: Assessment | null;
  thread: ThreadMessage[];
  createdAt: Iso;
  verifiedAt: Iso | null;
  decidedAt: Iso | null;
  /** The owner's private note. */
  note: string;
  licenseId: string | null;
  /** Country the request came from, as two letters, when the host knows it. */
  country: string;
  /** How many requests this address made before this one. */
  previous: number;
}

/** What an applicant sees of their own request. */
export interface ApplicationStatusView {
  reference: string;
  status: ApplicationStatus;
  createdAt: Iso;
  decidedAt: Iso | null;
  /** Their place in the queue, when the owner chose to show it. */
  position: number | null;
  thread: ThreadMessage[];
  /** For an approved request: the address to sign in with. */
  email: string;
}

/* -------------------------------------------------------------------- Form */

/** The fields every request has. "hidden" takes one off the form. */
export type FieldRule = "required" | "optional" | "hidden";
export type BuiltinField = "company" | "title" | "category" | "message" | "referral";

export interface Category {
  id: string;
  label: Bi;
  /** Points this category adds to a request's priority. May be negative. */
  points: number;
}

export interface Question {
  id: string;
  label: Bi;
  kind: "text" | "long" | "choice";
  /** For "choice". */
  options: Bi[];
  required: boolean;
}

export interface ApplyForm {
  fields: Record<BuiltinField, FieldRule>;
  categories: Category[];
  questions: Question[];
  /** True when at least one invitation code exists, so the form offers a place to type one. */
  invitation: boolean;
}

/** What the public form sends. */
export interface ApplyInput {
  email: string;
  name: string;
  company: string;
  title: string;
  category: string;
  message: string;
  referral: string;
  invitationCode: string;
  answers: Record<string, string>;
  lang: Lang;
  /** A field people never see. Anything in it marks a bot. */
  website: string;
  /** Milliseconds between showing the form and sending it. */
  elapsedMs: number;
}

/* ---------------------------------------------------------------- Settings */

export interface InvitationCode {
  id: string;
  /** What the applicant types. Compared without regard to case or spacing. */
  code: string;
  /** What it is, for the owner: "Cannes 2027", "Sent to agencies". */
  label: string;
  points: number;
  /** Approve at once with this license type, without waiting for the owner. Empty: no. */
  autoApproveTypeId: string;
  active: boolean;
}

export interface PriorityRules {
  /** Where every request starts. */
  base: number;
  /** Company domains that matter most: "studio.com". */
  vipDomains: string[];
  vipPoints: number;
  /** Domains whose requests are flagged and held at the bottom. */
  blockedDomains: string[];
  businessEmailPoints: number;
  freeEmailPoints: number;
  disposableEmailPoints: number;
  referralPoints: number;
  /** For a request that fills in company, title and a real message. */
  completePoints: number;
  /** Points a waiting request gains each day, so that none is forgotten. */
  agingPerDay: number;
  agingMax: number;
  /** At or above: high. */
  highFrom: number;
  /** Below: low. */
  lowBelow: number;
  invitations: InvitationCode[];
}

export type MailKind =
  | "code.signin"
  | "code.apply"
  | "code.redeem"
  | "apply.received"
  | "apply.approved"
  | "apply.declined"
  | "apply.info"
  | "license.issued"
  | "license.expiring"
  | "license.expired"
  | "license.suspended"
  | "license.revoked"
  | "license.extended"
  | "question.answered"
  | "signin.none"
  | "signin.new_device"
  | "owner.application"
  | "owner.reply"
  | "owner.question"
  | "owner.alert"
  | "owner.digest";

export interface AccessSettings {
  entrance: {
    title: Bi;
    intro: Bi;
    /** Whether the public form takes requests. */
    applyOpen: boolean;
    /** Whether license keys can be redeemed. */
    keysEnabled: boolean;
    /** Whether applicants see their place in the queue. */
    showPosition: boolean;
    /** Shown when requests are closed. */
    closedNote: Bi;
  };
  form: {
    fields: Record<BuiltinField, FieldRule>;
    categories: Category[];
    questions: Question[];
  };
  priority: PriorityRules;
  licenses: {
    /** The type proposed first when approving. */
    defaultTypeId: string;
    /** Start of every license number: "NDF5". */
    numberPrefix: string;
    /** Remind the holder this many days before the end. */
    remindDays: number[];
    /** When someone signs in on one device too many: sign out the oldest, or refuse the new one. */
    onDeviceLimit: "oldest-out" | "refuse";
  };
  agreements: {
    terms: { version: string; title: Bi; text: Bi };
    nda: { version: string; title: Bi; text: Bi };
  };
  mail: {
    fromName: string;
    /** Where guests' replies go. */
    replyTo: string;
    signature: Bi;
    /** The owner's own subject and opening lines for a message, in place of the built-in ones. */
    custom: Partial<Record<MailKind, { subject: Bi; intro: Bi }>>;
    /** Which requests the owner is told about by email. */
    notifyApplications: "all" | "high" | "none";
    notifyQuestions: boolean;
    notifyAlerts: boolean;
    digest: "daily" | "weekly" | "off";
    /** The language the owner reads. */
    ownerLang: Lang;
  };
  security: {
    /** How many digits a code sent by email has: 6 to 10. More digits are harder to guess and longer to type. */
    codeDigits: number;
    codeMinutes: number;
    codeAttempts: number;
    guestSessionDays: number;
    ownerSessionHours: number;
    ownerIdleMinutes: number;
    /** Tell someone who tries to sign in without a license that they have none, at most once a day. */
    tellUnknown: boolean;
    /** Documents one license may open in an hour before the owner is alerted. */
    alertOpensPerHour: number;
    /** Wrong codes for one address in an hour before the owner is alerted. */
    alertWrongCodes: number;
    /** How many days the log keeps its entries; 0 keeps them all. */
    keepLogDays: number;
    /**
     * The room is closed, at once: no guest gets in or stays in, no request and
     * no key is taken. The owner still signs in. Guests' licenses are left as
     * they are: opening the room again lets them back.
     */
    lockdown: boolean;
    /** Tell a person by email when their access is used from a browser that has not signed in with it before. */
    notifyNewDevice: boolean;
    /** A session only works from the kind of browser it was opened in: used from another, it is ended and the owner is alerted. */
    bindSession: boolean;
    /** Where guests may come from: anywhere, only the countries listed, or anywhere but the countries listed. The owner is never held to this. */
    countryMode: "any" | "allow" | "block";
    /** Two-letter country codes, "CA", "US"… */
    countries: string[];
    /** Refuse guests who come through the Tor network. */
    blockTor: boolean;
    /** Documents one license may open in a day; 0 for no limit. Past it, nothing more opens until the next day, and the owner is alerted. */
    maxOpensPerDay: number;
  };
  ai: {
    /** Let the AI read each new request and advise. */
    assess: boolean;
    /** How much its reading moves the priority: 0 none, 50 as much as the rules. */
    weight: number;
  };
}

/* ---------------------------------------------------------------- Sessions */

export type Role = "owner" | "guest";

/**
 * What stands between a signed-in person and the content:
 * "totp" the owner must give the code of their authenticator app,
 * "totp-enroll" the owner must set one up first,
 * "agreements" a guest must accept what their license requires.
 */
export type Stage = "ready" | "totp" | "totp-enroll" | "agreements";

export interface Me {
  role: Role;
  stage: Stage;
  person: { id: string; email: string; name: string; company: string; lang: Lang };
  /** The guest's license. */
  license: LicenseView | null;
  /** For the "agreements" stage: what remains to accept. */
  agreements: Agreement[];
  sessionExpiresAt: Iso;
}

export interface Agreement {
  kind: "terms" | "nda";
  version: string;
  title: Bi;
  text: Bi;
}

export interface Device {
  id: string;
  current: boolean;
  createdAt: Iso;
  lastSeenAt: Iso;
  country: string;
  /** "Chrome on Windows" */
  label: string;
}

/* --------------------------------------------------------------- Documents */

export type DocKind = "pdf" | "docx" | "xlsx" | "pptx" | "txt" | "csv" | "image";

export interface RoomFolder {
  id: string;
  parentId: string | null;
  name: string;
  code: string;
  /** "00" to "10" for the numbered index. */
  index: string;
  sort: number;
}

/** A document published to the data room. */
export interface RoomDocument {
  id: string;
  folderId: string;
  name: string;
  ext: string;
  kind: DocKind;
  mime: string;
  size: number;
  sha256: string;
  pages: number;
  /** The least license level that opens it. */
  level: Level;
  protection: Protection;
  publishedAt: Iso;
  updatedAt: Iso;
}

/** One copy a guest downloaded, as the log keeps it. */
export interface DownloadedCopy {
  /** The copy number printed on it, and hidden in its pages. */
  code: string;
  at: Iso;
  documentId: string;
  /** The document's name as it was then. */
  document: string;
  personId: string;
  name: string;
  email: string;
  company: string;
}

export interface AdminDocument extends RoomDocument {
  opens: number;
  lastOpenedAt: Iso | null;
  /** How many different people opened it. */
  readers: number;
  /** False while the content has not arrived: the document is announced, and no guest sees it until it has. */
  stored: boolean;
  /** For a Word document: the PDF the owner saved from it, which guests receive when they download it. Null when the page sets one itself. */
  pdfVersion?: { size: number; at: Iso } | null;
  /** Guests' copies keep searchable text, instead of being burned into pictures with a hidden mark. */
  searchableCopies?: boolean;
}

export interface PublishInput {
  folderId: string;
  name: string;
  ext: string;
  kind: DocKind;
  mime: string;
  size: number;
  sha256: string;
  pages: number;
  level: Level;
  protection: Protection;
}

/** What a guest finds when they come in. */
export interface PortalRoom {
  license: LicenseView;
  /** The folders this license opens, with the folders that lead to them. */
  folders: RoomFolder[];
  documents: RoomDocument[];
  /** Ids of the documents published or changed since the guest's last visit. */
  fresh: string[];
  questions: RoomQuestion[];
}

/* ---------------------------------------------------------------- Messages */

export interface RoomQuestion {
  id: string;
  personId: string;
  personName: string;
  personEmail: string;
  /** "question" or a request for more time on a license. */
  kind: "question" | "extension";
  subject: string;
  body: string;
  documentId: string | null;
  documentName: string;
  createdAt: Iso;
  status: "open" | "answered" | "closed";
  answer: string;
  answeredAt: Iso | null;
}

/* --------------------------------------------------------------------- Log */

export type Severity = "info" | "notice" | "warning" | "alert";

export interface LogEntry {
  seq: number;
  at: Iso;
  actorType: "owner" | "guest" | "applicant" | "system" | "anonymous";
  actorId: string;
  /** Who, as a person reads it: "Jane Doe <jane@studio.com>". */
  actor: string;
  /** "license.issued", "document.opened", "auth.signin_failed"… */
  action: string;
  targetType: string;
  targetId: string;
  target: string;
  detail: Record<string, string | number | boolean | null>;
  severity: Severity;
  country: string;
  device: string;
}

/* ----------------------------------------------------------------- Insights */

/** Something that deserves the owner's attention, found by looking at everything. */
export interface Insight {
  id: string;
  severity: "info" | "attention" | "urgent";
  /** "queue.waiting", "license.expiring", "security.wrong_codes"… */
  kind: string;
  /** How many things it is about. */
  count: number;
  /** What it says, in both languages. */
  title: Bi;
  detail: Bi;
  /** Where to go to deal with it. */
  tab: AccessTab;
  /** The request, license or person it points at, if one. */
  refId: string;
}

export type AccessTab = "overview" | "requests" | "licenses" | "people" | "documents" | "questions" | "log" | "mail" | "settings";

export interface Readiness {
  /** False while the page is its own server: nothing leaves this browser. */
  server: boolean;
  /** Whether emails are really sent. */
  mail: boolean;
  ownerTwoFactor: boolean;
  /** False while the terms are still the sample text. */
  termsWritten: boolean;
  ndaWritten: boolean;
  licenseTypes: number;
  documents: number;
  /** Which AI reads the requests; empty when none is connected. */
  ai: string;
  /**
   * Whether the scheduled run has come by lately: it is what ends licenses
   * in the records, sends reminders and forgets what is too old. Always true
   * where there is no schedule to wait for (the demonstration tidies up when
   * the owner looks).
   */
  schedule: boolean;
}

export interface Overview {
  counts: {
    pending: number;
    highPending: number;
    infoRequested: number;
    activeLicenses: number;
    issuedLicenses: number;
    expiringSoon: number;
    openQuestions: number;
    people: number;
    documents: number;
    opens7d: number;
    alerts7d: number;
  };
  insights: Insight[];
  readiness: Readiness;
  /** Opens per day over the last 14 days, oldest first. */
  activity: { day: string; opens: number; signins: number }[];
  /** Who reads the most: an interest signal. */
  engagement: { personId: string; name: string; company: string; opens: number; documents: number; lastSeenAt: Iso | null }[];
}

/** What the AI wrote after reading the whole situation. */
export interface Digest {
  at: Iso;
  model: string;
  text: string;
  /** What it would do first, most pressing first. */
  actions: string[];
}

/* ------------------------------------------------------------------- People */

export interface Person {
  id: string;
  email: string;
  name: string;
  company: string;
  title: string;
  lang: Lang;
  role: Role;
  createdAt: Iso;
  lastSeenAt: Iso | null;
  blocked: boolean;
  note: string;
  termsAcceptedAt: Iso | null;
  ndaAcceptedAt: Iso | null;
  /** Their current license, if any. */
  license: { id: string; number: string; status: LicenseStatus; level: Level; expiresAt: Iso | null } | null;
  opens: number;
  applications: number;
}

/** One person's time in the room, worked out from the log. */
export interface PersonActivity {
  /** Their visits, newest first (the last 20): from a sign-in to its sign-out, or to the last thing they did. */
  visits: { start: Iso; end: Iso; seconds: number; ended: "signout" | "idle" | "ongoing"; documents: number }[];
  /** Every visit added up, in seconds. */
  roomSeconds: number;
  /** Time with a document in front of them, all documents together, in seconds. */
  readSeconds: number;
  /** Each document they opened, the most read first. `seconds` counts only what their page reported. */
  documents: { id: string; name: string; opens: number; downloads: number; seconds: number; lastAt: Iso }[];
}

/* --------------------------------------------------------------------- Mail */

export interface MailItem {
  id: string;
  at: Iso;
  to: string;
  kind: MailKind;
  lang: Lang;
  subject: string;
  /** Plain text. In a demonstration, the whole message; on a real server, codes are masked. */
  text: string;
  /** "demo": shown instead of sent, because no mail service is connected. "queued": on its way. */
  status: "queued" | "sent" | "failed" | "demo";
  error: string;
}

/* ------------------------------------------------------------------- Public */

export interface PublicInfo {
  service: "ndf-vault";
  /** True when the page is its own server. */
  demo: boolean;
  title: Bi;
  intro: Bi;
  applyOpen: boolean;
  closedNote: Bi;
  keysEnabled: boolean;
  form: ApplyForm;
  /** True while the owner has closed the room: nobody but the owner gets in for now. */
  locked: boolean;
}

export interface Challenge {
  /** Sent back with the code. A code is only good in the browser that asked for it. */
  challengeId: string;
  expiresAt: Iso;
  /** How many digits to type. */
  digits: number;
}

/** What giving the right code leads to: being signed in, or a request entering the queue. */
export type VerifyResult = { kind: "session"; me: Me } | { kind: "application"; token: string; status: ApplicationStatusView };

export interface OwnerSecurity {
  twoFactor: boolean;
  enabledAt: Iso | null;
  recoveryCodesLeft: number;
  devices: Device[];
}

/* -------------------------------------------------------------------- Errors */

/**
 * Every refusal carries one of these codes. The interface writes the words.
 * "invalid": a field is wrong (see `fields`). "rate_limited": too many tries, wait `retryAfter` seconds.
 * "code_wrong" / "code_expired": about a one-time code. "license_invalid": no license, or one that no longer opens anything.
 * "closed": requests are not being taken. "conflict": someone else changed it first.
 * "device_limit": the license is already in use on as many devices as it allows.
 */
export type ErrorCode =
  | "invalid"
  | "rate_limited"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "code_wrong"
  | "code_expired"
  | "license_invalid"
  | "key_invalid"
  | "device_limit"
  | "closed"
  | "too_large"
  | "unavailable"
  | "server";

export interface ErrorBody {
  error: ErrorCode;
  /** For developers. Never shown as is. */
  message: string;
  /** For "invalid": which fields, and what is wrong with each ("required", "too_long", "email", "disposable", "choice"). */
  fields?: Record<string, string>;
  retryAfter?: number;
  attemptsLeft?: number;
}

/** The header every request that changes something must carry. A page on another site cannot set it. */
export const CSRF_HEADER = "x-ndf-vault";

/** With a document's bytes: how many there are. A page cannot set the standard header for that itself. */
export const SIZE_HEADER = "x-ndf-size";

/** Sizes the server refuses beyond. */
export const LIMITS = {
  name: 120,
  company: 160,
  title: 120,
  message: 2000,
  referral: 200,
  answer: 1000,
  note: 2000,
  subject: 200,
  body: 4000,
  email: 254,
  /** Bytes of one published document. Cloudflare's free plan takes 100 MB per request. */
  document: 95 * 1024 * 1024,
  /** Bytes of any JSON request. */
  json: 256 * 1024,
  /** License keys issued by one request. The page asks again for more, up to `keys` in one go. */
  keysPerRequest: 10,
  keys: 50,
} as const;
