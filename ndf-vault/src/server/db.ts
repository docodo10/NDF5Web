/**
 * Where the access server keeps its data.
 *
 * The server talks to a `Db`: a handful of operations over named tables,
 * with conditions that are always bound values, never text. Two things
 * implement it: SQL (Cloudflare D1 in production, SQLite in the tests) and
 * plain memory (the demonstration inside the page). One suite of tests runs
 * against both, so they cannot drift apart.
 *
 * `SCHEMA` is the single description of the tables. The SQL that creates
 * them is generated from it, and the memory store checks rows against it.
 */

export type Value = string | number | null;
export type Row = Record<string, Value>;

/* ------------------------------------------------------------------ Rows */

export interface PersonRow extends Row {
  id: string;
  email: string;
  name: string;
  company: string;
  title: string;
  role: string;
  lang: string;
  created_at: string;
  last_seen_at: string | null;
  /** The sign-in before the last one: what "new since your last visit" is measured from. */
  seen_before_at: string | null;
  blocked: number;
  note: string;
  terms_version: string;
  terms_at: string | null;
  nda_version: string;
  nda_at: string | null;
}

export interface ApplicationRow extends Row {
  id: string;
  reference: string;
  email: string;
  person_id: string | null;
  name: string;
  company: string;
  title: string;
  category: string;
  message: string;
  referral: string;
  invitation: string;
  answers: string;
  lang: string;
  status: string;
  /** What the queue sorts by, before the points gained by waiting. */
  priority: number;
  /** What the rules alone gave. */
  rules_priority: number;
  priority_source: string;
  score: string;
  flags: string;
  assessment: string | null;
  thread: string;
  created_at: string;
  verified_at: string | null;
  decided_at: string | null;
  /** What was decided, kept so that issuing the license can be finished if it was interrupted. */
  decision: string | null;
  note: string;
  license_id: string | null;
  country: string;
  ip_hash: string;
  device: string;
}

export interface LicenseTypeRow extends Row {
  id: string;
  name: string;
  description: string;
  level: number;
  folders: string;
  protection: string;
  allow_download: number;
  max_devices: number;
  require_terms: number;
  require_nda: number;
  idle_minutes: number;
  duration_days: number | null;
  starts: string;
  activate_within_days: number | null;
  archived: number;
  sort: number;
  created_at: string;
  updated_at: string;
}

export interface LicenseRow extends Row {
  id: string;
  number: string;
  type_id: string | null;
  type_name: string;
  person_id: string | null;
  email: string | null;
  holder_name: string;
  holder_company: string;
  key_hash: string | null;
  key_hint: string | null;
  level: number;
  folders: string;
  protection: string;
  allow_download: number;
  max_devices: number;
  require_terms: number;
  require_nda: number;
  idle_minutes: number;
  status: string;
  starts: string;
  duration_days: number | null;
  issued_at: string;
  activate_by: string | null;
  activated_at: string | null;
  expires_at: string | null;
  suspended_at: string | null;
  revoked_at: string | null;
  reason: string;
  application_id: string | null;
  note: string;
  /** Which reminders have gone out, as the days-before they were for. */
  reminded: string;
  last_seen_at: string | null;
}

export interface ChallengeRow extends Row {
  id: string;
  purpose: string;
  email: string;
  code_hash: string;
  attempts: number;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  payload: string;
  ip_hash: string;
  lang: string;
}

export interface SessionRow extends Row {
  /** Hash of the token. The token itself is only ever in the browser. */
  id: string;
  person_id: string;
  role: string;
  license_id: string | null;
  stage: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  idle_minutes: number;
  revoked_at: string | null;
  ip_hash: string;
  country: string;
  device: string;
}

export interface EventRow extends Row {
  seq: number;
  at: string;
  actor_type: string;
  actor_id: string;
  actor: string;
  action: string;
  target_type: string;
  target_id: string;
  target: string;
  detail: string;
  severity: string;
  country: string;
  device: string;
  ip_hash: string;
  /** The seal of the entry before, and this entry's own: change or remove one and the chain no longer checks. */
  prev: string;
  mac: string;
}

export interface MailRow extends Row {
  id: string;
  at: string;
  to_email: string;
  kind: string;
  lang: string;
  subject: string;
  body: string;
  status: string;
  error: string;
}

export interface FolderRow extends Row {
  id: string;
  parent_id: string | null;
  name: string;
  code: string;
  idx: string;
  sort: number;
}

export interface DocumentRow extends Row {
  id: string;
  folder_id: string;
  name: string;
  ext: string;
  kind: string;
  mime: string;
  size: number;
  sha256: string;
  pages: number;
  level: number;
  protection: string;
  published_at: string;
  updated_at: string;
  /** 1 once the bytes have arrived. */
  stored: number;
  opens: number;
  last_opened_at: string | null;
}

export interface MessageRow extends Row {
  id: string;
  person_id: string;
  kind: string;
  subject: string;
  body: string;
  document_id: string | null;
  created_at: string;
  status: string;
  answer: string;
  answered_at: string | null;
}

export interface OwnerAuthRow extends Row {
  person_id: string;
  /** The authenticator secret, encrypted with a key the database does not hold. */
  secret: string;
  enabled_at: string | null;
  last_counter: number;
  recovery: string;
}

export interface SettingRow extends Row {
  key: string;
  value: string;
  updated_at: string;
}

export interface CounterRow extends Row {
  key: string;
  window: number;
  count: number;
  /** When this count stops mattering, in seconds since 1970. Tidying up removes what is past it. */
  until: number;
}

export interface Tables {
  people: PersonRow;
  applications: ApplicationRow;
  license_types: LicenseTypeRow;
  licenses: LicenseRow;
  challenges: ChallengeRow;
  sessions: SessionRow;
  events: EventRow;
  mail: MailRow;
  folders: FolderRow;
  documents: DocumentRow;
  messages: MessageRow;
  owner_auth: OwnerAuthRow;
  settings: SettingRow;
  counters: CounterRow;
}
export type TableName = keyof Tables;

/* ---------------------------------------------------------------- Schema */

type Col = "text" | "int" | "text?" | "int?";

export interface TableDef<T extends Row> {
  columns: Record<keyof T & string, Col>;
  primary: (keyof T & string)[];
  unique?: (keyof T & string)[][];
  indexes?: (keyof T & string)[][];
}

export const SCHEMA: { [N in TableName]: TableDef<Tables[N]> } = {
  people: {
    columns: { id: "text", email: "text", name: "text", company: "text", title: "text", role: "text", lang: "text", created_at: "text", last_seen_at: "text?", seen_before_at: "text?", blocked: "int", note: "text", terms_version: "text", terms_at: "text?", nda_version: "text", nda_at: "text?" },
    primary: ["id"],
    unique: [["email"]],
  },
  applications: {
    columns: {
      id: "text", reference: "text", email: "text", person_id: "text?", name: "text", company: "text", title: "text", category: "text", message: "text", referral: "text", invitation: "text", answers: "text", lang: "text",
      status: "text", priority: "int", rules_priority: "int", priority_source: "text", score: "text", flags: "text", assessment: "text?", thread: "text", created_at: "text", verified_at: "text?", decided_at: "text?", decision: "text?",
      note: "text", license_id: "text?", country: "text", ip_hash: "text", device: "text",
    },
    primary: ["id"],
    indexes: [["status", "priority"], ["email"]],
  },
  license_types: {
    columns: {
      id: "text", name: "text", description: "text", level: "int", folders: "text", protection: "text", allow_download: "int", max_devices: "int", require_terms: "int", require_nda: "int", idle_minutes: "int",
      duration_days: "int?", starts: "text", activate_within_days: "int?", archived: "int", sort: "int", created_at: "text", updated_at: "text",
    },
    primary: ["id"],
  },
  licenses: {
    columns: {
      id: "text", number: "text", type_id: "text?", type_name: "text", person_id: "text?", email: "text?", holder_name: "text", holder_company: "text", key_hash: "text?", key_hint: "text?",
      level: "int", folders: "text", protection: "text", allow_download: "int", max_devices: "int", require_terms: "int", require_nda: "int", idle_minutes: "int",
      status: "text", starts: "text", duration_days: "int?", issued_at: "text", activate_by: "text?", activated_at: "text?", expires_at: "text?", suspended_at: "text?", revoked_at: "text?", reason: "text",
      application_id: "text?", note: "text", reminded: "text", last_seen_at: "text?",
    },
    primary: ["id"],
    unique: [["number"], ["key_hash"]],
    indexes: [["email"], ["person_id"], ["status", "expires_at"]],
  },
  challenges: {
    columns: { id: "text", purpose: "text", email: "text", code_hash: "text", attempts: "int", created_at: "text", expires_at: "text", used_at: "text?", payload: "text", ip_hash: "text", lang: "text" },
    primary: ["id"],
    indexes: [["expires_at"]],
  },
  sessions: {
    columns: { id: "text", person_id: "text", role: "text", license_id: "text?", stage: "text", created_at: "text", last_seen_at: "text", expires_at: "text", idle_minutes: "int", revoked_at: "text?", ip_hash: "text", country: "text", device: "text" },
    primary: ["id"],
    indexes: [["person_id"], ["license_id"], ["expires_at"]],
  },
  events: {
    columns: {
      seq: "int", at: "text", actor_type: "text", actor_id: "text", actor: "text", action: "text", target_type: "text", target_id: "text", target: "text", detail: "text", severity: "text", country: "text", device: "text", ip_hash: "text", prev: "text", mac: "text",
    },
    primary: ["seq"],
    indexes: [["action", "seq"], ["actor_id", "seq"], ["target_id", "seq"], ["at"]],
  },
  mail: {
    columns: { id: "text", at: "text", to_email: "text", kind: "text", lang: "text", subject: "text", body: "text", status: "text", error: "text" },
    primary: ["id"],
    indexes: [["at"]],
  },
  folders: {
    columns: { id: "text", parent_id: "text?", name: "text", code: "text", idx: "text", sort: "int" },
    primary: ["id"],
  },
  documents: {
    columns: { id: "text", folder_id: "text", name: "text", ext: "text", kind: "text", mime: "text", size: "int", sha256: "text", pages: "int", level: "int", protection: "text", published_at: "text", updated_at: "text", stored: "int", opens: "int", last_opened_at: "text?" },
    primary: ["id"],
    indexes: [["folder_id"]],
  },
  messages: {
    columns: { id: "text", person_id: "text", kind: "text", subject: "text", body: "text", document_id: "text?", created_at: "text", status: "text", answer: "text", answered_at: "text?" },
    primary: ["id"],
    indexes: [["status", "created_at"], ["person_id"]],
  },
  owner_auth: {
    columns: { person_id: "text", secret: "text", enabled_at: "text?", last_counter: "int", recovery: "text" },
    primary: ["person_id"],
  },
  settings: {
    columns: { key: "text", value: "text", updated_at: "text" },
    primary: ["key"],
  },
  counters: {
    columns: { key: "text", window: "int", count: "int", until: "int" },
    primary: ["key", "window"],
    indexes: [["until"]],
  },
};

export const TABLES = Object.keys(SCHEMA) as TableName[];

/** The SQL that creates every table and index. The migration file is this text; a test keeps them equal. */
export function schemaSql(): string {
  const out: string[] = [];
  for (const name of TABLES) {
    const def = SCHEMA[name] as TableDef<Row>;
    const cols = Object.entries(def.columns).map(([col, type]) => `  ${col} ${type.startsWith("int") ? "INTEGER" : "TEXT"}${type.endsWith("?") ? "" : " NOT NULL"}`);
    cols.push(`  PRIMARY KEY (${def.primary.join(", ")})`);
    for (const u of def.unique ?? []) cols.push(`  UNIQUE (${u.join(", ")})`);
    out.push(`CREATE TABLE IF NOT EXISTS ${name} (\n${cols.join(",\n")}\n);`);
    for (const index of def.indexes ?? []) out.push(`CREATE INDEX IF NOT EXISTS ${name}_${index.join("_")} ON ${name} (${index.join(", ")});`);
  }
  return out.join("\n") + "\n";
}

/* --------------------------------------------------------------- Queries */

/** A value to equal (null: "is empty"), or one comparison. */
export type Cond<V> = V | { ne: V } | { lt: NonNullable<V> } | { lte: NonNullable<V> } | { gt: NonNullable<V> } | { gte: NonNullable<V> } | { in: NonNullable<V>[] };
export type Where<T> = { [K in keyof T]?: Cond<T[K]> };
/** New values; `{ add: n }` adds to a number in place, without reading it first. */
export type Patch<T> = { [K in keyof T]?: T[K] | { add: number } };
export interface Options<T> {
  orderBy?: [keyof T & string, "asc" | "desc"][];
  limit?: number;
  offset?: number;
}

export interface Db {
  /** The first row that matches, or null. */
  get<N extends TableName>(table: N, where: Where<Tables[N]>, options?: Options<Tables[N]>): Promise<Tables[N] | null>;
  find<N extends TableName>(table: N, where?: Where<Tables[N]>, options?: Options<Tables[N]>): Promise<Tables[N][]>;
  count<N extends TableName>(table: N, where?: Where<Tables[N]>): Promise<number>;
  /** False when a row with the same key, or the same unique value, is already there. Nothing is written then. */
  insert<N extends TableName>(table: N, row: Tables[N]): Promise<boolean>;
  /** Changes every row that matches, in one step, and says how many there were. This is what makes a check-and-change safe. */
  update<N extends TableName>(table: N, where: Where<Tables[N]>, patch: Patch<Tables[N]>): Promise<number>;
  remove<N extends TableName>(table: N, where: Where<Tables[N]>): Promise<number>;
  /** Counts `by` more (one, unless told) under a key and window, in one step, and says how many that makes. `until` is when the count may be forgotten. */
  bump(key: string, window: number, until?: number, by?: number): Promise<number>;
  /**
   * Writes whole rows, replacing those already there under the same key. Many
   * rows go in few statements: where each statement sent to the database
   * counts against an allowance, writing sixty folders must not cost sixty.
   */
  upsert<N extends TableName>(table: N, rows: Tables[N][]): Promise<void>;
  /**
   * Counts rows by group, in the database: how many per value of a column,
   * and, when asked, how many different values of another column each group
   * holds. `by` is a column, or the day of a column holding an instant
   * ("at:day"). The rows themselves never travel.
   */
  group<N extends TableName>(table: N, by: (keyof Tables[N] & string) | `${keyof Tables[N] & string}:day`, where?: Where<Tables[N]>, options?: { distinct?: keyof Tables[N] & string }): Promise<Group[]>;
}

export interface Group {
  key: string;
  count: number;
  /** How many different values of the `distinct` column the group holds; 0 when none was asked for. */
  distinct: number;
}

/** What a database takes in one statement: Cloudflare D1 stops at 100 bound values. */
export const MAX_BOUND = 90;

/** For a count that is never forgotten: a series of numbers, for instance. */
export const FOREVER = 9_999_999_999;

export type Op = "eq" | "ne" | "lt" | "lte" | "gt" | "gte" | "in";

/** A condition taken apart, after checking that the column exists. Both stores read conditions through this. */
export function conditions(table: TableName, where: Where<Row> | undefined): { column: string; op: Op; value: Value | Value[] }[] {
  const columns = SCHEMA[table].columns as Record<string, Col>;
  const out: { column: string; op: Op; value: Value | Value[] }[] = [];
  for (const [column, cond] of Object.entries(where ?? {})) {
    if (cond === undefined) continue;
    if (!Object.prototype.hasOwnProperty.call(columns, column)) throw new Error(`unknown column ${table}.${column}`);
    if (cond !== null && typeof cond === "object") {
      const [op, value] = Object.entries(cond)[0] as [Op, Value | Value[]];
      if (!["ne", "lt", "lte", "gt", "gte", "in"].includes(op)) throw new Error(`unknown operator ${op}`);
      if (op === "in" && !Array.isArray(value)) throw new Error("in takes a list");
      out.push({ column, op, value });
    } else out.push({ column, op: "eq", value: cond as Value });
  }
  return out;
}

export function checkColumns(table: TableName, names: string[]): void {
  const columns = SCHEMA[table].columns as Record<string, Col>;
  for (const name of names) if (!Object.prototype.hasOwnProperty.call(columns, name)) throw new Error(`unknown column ${table}.${name}`);
}

/** Refuses a row that does not have exactly the columns of its table, with values of the right kind. */
export function checkRow(table: TableName, row: Row): void {
  const columns = SCHEMA[table].columns as Record<string, Col>;
  for (const name of Object.keys(row)) if (!Object.prototype.hasOwnProperty.call(columns, name)) throw new Error(`unknown column ${table}.${name}`);
  for (const [name, type] of Object.entries(columns)) {
    const value = row[name];
    if (value === undefined) throw new Error(`missing column ${table}.${name}`);
    if (value === null) {
      if (!type.endsWith("?")) throw new Error(`${table}.${name} cannot be empty`);
    } else if (type.startsWith("int") ? typeof value !== "number" || !Number.isFinite(value) : typeof value !== "string") throw new Error(`${table}.${name} has the wrong kind of value`);
  }
}
