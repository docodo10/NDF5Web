/**
 * The data kept in SQL: Cloudflare D1 in production, SQLite in the tests.
 *
 * Every statement is built from column names checked against the schema and
 * from bound values. No value ever becomes part of the SQL text.
 */
import { checkColumns, checkRow, conditions, FOREVER, MAX_BOUND, schemaSql, SCHEMA, type Db, type Group, type Options, type Patch, type Row, type TableName, type Tables, type Value, type Where } from "./db";

/** The little this needs from a database. D1 and SQLite both fit behind it. */
export interface SqlDriver {
  all(sql: string, params: Value[]): Promise<Row[]>;
  /** Resolves how many rows the statement changed. */
  run(sql: string, params: Value[]): Promise<number>;
  /** Runs statements that take no values, one after the other. */
  exec(sql: string): Promise<void>;
}

const OPERATORS = { eq: "=", ne: "<>", lt: "<", lte: "<=", gt: ">", gte: ">=" } as const;

function whereSql(table: TableName, where: Where<Row> | undefined): { sql: string; params: Value[] } {
  const parts: string[] = [];
  const params: Value[] = [];
  for (const { column, op, value } of conditions(table, where)) {
    if (op === "in") {
      const list = value as Value[];
      if (!list.length) parts.push("0");
      else {
        parts.push(`${column} IN (${list.map(() => "?").join(", ")})`);
        params.push(...list);
      }
    } else if (value === null) {
      if (op === "eq") parts.push(`${column} IS NULL`);
      else if (op === "ne") parts.push(`${column} IS NOT NULL`);
      else parts.push("0");
    } else {
      // "Different from x" includes the rows where the column is empty, as it does in memory.
      parts.push(op === "ne" ? `(${column} <> ? OR ${column} IS NULL)` : `${column} ${OPERATORS[op]} ?`);
      params.push(value as Value);
    }
  }
  return { sql: parts.length ? ` WHERE ${parts.join(" AND ")}` : "", params };
}

function tailSql(table: TableName, options: Options<Row> | undefined): string {
  let sql = "";
  if (options?.orderBy?.length) {
    checkColumns(table, options.orderBy.map(([c]) => c));
    sql += ` ORDER BY ${options.orderBy.map(([c, dir]) => `${c} ${dir === "desc" ? "DESC" : "ASC"}`).join(", ")}`;
  }
  if (options?.limit !== undefined || options?.offset) {
    const limit = options.limit === undefined ? -1 : Math.max(0, Math.floor(options.limit));
    sql += ` LIMIT ${limit}`;
    if (options.offset) sql += ` OFFSET ${Math.max(0, Math.floor(options.offset))}`;
  }
  return sql;
}

/** Cloudflare D1 refuses a statement with more than this many bound values. SQLite would take far more: refusing here keeps the tests honest. */
const D1_BOUND = 100;

function bounded(driver: SqlDriver): SqlDriver {
  const check = (sql: string, params: Value[]) => {
    if (params.length > D1_BOUND) throw new Error(`a statement with ${params.length} values is more than the database takes (${D1_BOUND}): ${sql.slice(0, 60)}…`);
  };
  return { all: (sql, params) => (check(sql, params), driver.all(sql, params)), run: (sql, params) => (check(sql, params), driver.run(sql, params)), exec: (sql) => driver.exec(sql) };
}

export class SqlDb implements Db {
  private driver: SqlDriver;

  constructor(driver: SqlDriver) {
    this.driver = bounded(driver);
  }

  /** Creates the tables that are missing. Safe to run at every start. */
  async migrate(): Promise<void> {
    await this.driver.exec(schemaSql());
  }

  async get<N extends TableName>(table: N, where: Where<Tables[N]>, options?: Options<Tables[N]>): Promise<Tables[N] | null> {
    const rows = await this.find(table, where, { ...options, limit: 1 });
    return rows[0] ?? null;
  }

  async find<N extends TableName>(table: N, where?: Where<Tables[N]>, options?: Options<Tables[N]>): Promise<Tables[N][]> {
    const w = whereSql(table, where as Where<Row>);
    return (await this.driver.all(`SELECT * FROM ${table}${w.sql}${tailSql(table, options as Options<Row>)}`, w.params)) as Tables[N][];
  }

  async count<N extends TableName>(table: N, where?: Where<Tables[N]>): Promise<number> {
    const w = whereSql(table, where as Where<Row>);
    const rows = await this.driver.all(`SELECT COUNT(*) AS n FROM ${table}${w.sql}`, w.params);
    return Number(rows[0]?.n ?? 0);
  }

  async insert<N extends TableName>(table: N, row: Tables[N]): Promise<boolean> {
    checkRow(table, row);
    const columns = Object.keys(SCHEMA[table].columns);
    const changed = await this.driver.run(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")}) ON CONFLICT DO NOTHING`,
      columns.map((c) => row[c]),
    );
    return changed > 0;
  }

  async update<N extends TableName>(table: N, where: Where<Tables[N]>, patch: Patch<Tables[N]>): Promise<number> {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
    if (!entries.length) return 0;
    checkColumns(table, entries.map(([c]) => c));
    const sets: string[] = [];
    const params: Value[] = [];
    for (const [column, value] of entries) {
      if (value !== null && typeof value === "object") {
        sets.push(`${column} = ${column} + ?`);
        params.push((value as { add: number }).add);
      } else {
        sets.push(`${column} = ?`);
        params.push(value as Value);
      }
    }
    const w = whereSql(table, where as Where<Row>);
    return this.driver.run(`UPDATE ${table} SET ${sets.join(", ")}${w.sql}`, [...params, ...w.params]);
  }

  async remove<N extends TableName>(table: N, where: Where<Tables[N]>): Promise<number> {
    const w = whereSql(table, where as Where<Row>);
    return this.driver.run(`DELETE FROM ${table}${w.sql}`, w.params);
  }

  async bump(key: string, window: number, until = FOREVER, by = 1): Promise<number> {
    const rows = await this.driver.all("INSERT INTO counters (key, window, count, until) VALUES (?, ?, ?, ?) ON CONFLICT (key, window) DO UPDATE SET count = count + excluded.count RETURNING count", [key, window, by, until]);
    return Number(rows[0]?.count ?? by);
  }

  async upsert<N extends TableName>(table: N, rows: Tables[N][]): Promise<void> {
    if (!rows.length) return;
    for (const row of rows) checkRow(table, row);
    const columns = Object.keys(SCHEMA[table].columns);
    const primary = SCHEMA[table].primary as string[];
    const others = columns.filter((c) => !primary.includes(c));
    // As many rows per statement as the database takes values for.
    const perStatement = Math.max(1, Math.floor(MAX_BOUND / columns.length));
    const tail = others.length ? `DO UPDATE SET ${others.map((c) => `${c} = excluded.${c}`).join(", ")}` : "DO NOTHING";
    for (let i = 0; i < rows.length; i += perStatement) {
      const chunk = rows.slice(i, i + perStatement);
      await this.driver.run(
        `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${chunk.map(() => `(${columns.map(() => "?").join(", ")})`).join(", ")} ON CONFLICT (${primary.join(", ")}) ${tail}`,
        chunk.flatMap((row) => columns.map((c) => row[c])),
      );
    }
  }

  async group<N extends TableName>(table: N, by: string, where?: Where<Tables[N]>, options?: { distinct?: string }): Promise<Group[]> {
    const [column, unit] = by.split(":");
    checkColumns(table, options?.distinct ? [column, options.distinct] : [column]);
    const key = unit === "day" ? `substr(${column}, 1, 10)` : column;
    const w = whereSql(table, where as Where<Row>);
    const rows = await this.driver.all(`SELECT ${key} AS k, COUNT(*) AS n, ${options?.distinct ? `COUNT(DISTINCT ${options.distinct})` : "0"} AS d FROM ${table}${w.sql} GROUP BY ${key}`, w.params);
    return rows.map((r) => ({ key: String(r.k ?? ""), count: Number(r.n), distinct: Number(r.d) }));
  }
}

/* --------------------------------------------------------------- Drivers */

/** The part of Cloudflare D1 used here, described by shape so that no Cloudflare package is needed to compile. */
export interface D1Like {
  prepare(sql: string): {
    bind(...values: Value[]): {
      all(): Promise<{ results?: unknown[] }>;
      run(): Promise<{ meta?: { changes?: number } }>;
    };
  };
  exec(sql: string): Promise<unknown>;
}

export function d1Driver(d1: D1Like): SqlDriver {
  return {
    all: async (sql, params) => ((await d1.prepare(sql).bind(...params).all()).results ?? []) as Row[],
    run: async (sql, params) => (await d1.prepare(sql).bind(...params).run()).meta?.changes ?? 0,
    // D1's exec reads one statement per line.
    exec: async (sql) => {
      for (const statement of sql.split(/;\s*\n/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean)) await d1.exec(statement);
    },
  };
}
