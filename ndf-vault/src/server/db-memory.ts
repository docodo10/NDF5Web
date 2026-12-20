/**
 * The data kept in memory: what the demonstration inside the page runs on,
 * and what most tests use. `snapshot()` gives the whole content as plain
 * data, to be stored and given back to `MemoryDb.from()`.
 */
import { checkColumns, checkRow, conditions, FOREVER, SCHEMA, TABLES, type Db, type Group, type Op, type Options, type Patch, type Row, type TableName, type Tables, type Value, type Where } from "./db";

export interface Snapshot {
  version: 1;
  tables: Partial<Record<TableName, Row[]>>;
}

function compare(a: Value, b: Value): number {
  if (a === b) return 0;
  // Empty values sort first, as in SQL.
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

function matches(row: Row, conds: { column: string; op: Op; value: Value | Value[] }[]): boolean {
  for (const { column, op, value } of conds) {
    const have = row[column];
    if (op === "in") {
      if (!(value as Value[]).includes(have)) return false;
      continue;
    }
    const want = value as Value;
    if (op === "eq") {
      if (have !== want) return false;
    } else if (op === "ne") {
      if (have === want) return false;
    } else {
      // As in SQL: a comparison with an empty value is never true.
      if (have === null || want === null) return false;
      const c = compare(have, want);
      if (op === "lt" ? c >= 0 : op === "lte" ? c > 0 : op === "gt" ? c <= 0 : c < 0) return false;
    }
  }
  return true;
}

export class MemoryDb implements Db {
  private tables: Record<TableName, Row[]>;
  /** Called after every change, so that the content can be saved. */
  onChange: (() => void) | null = null;

  constructor() {
    this.tables = Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Record<TableName, Row[]>;
  }

  static from(snapshot: Snapshot | null | undefined): MemoryDb {
    const db = new MemoryDb();
    if (!snapshot || snapshot.version !== 1 || typeof snapshot.tables !== "object") return db;
    for (const table of TABLES) {
      const rows = snapshot.tables[table];
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        try {
          // A snapshot from an earlier version may lack columns added since: fill them in, and skip what cannot be read.
          if (!row || typeof row !== "object" || (SCHEMA[table].primary as string[]).some((key) => row[key] === undefined)) continue;
          const filled: Row = {};
          for (const [name, type] of Object.entries(SCHEMA[table].columns as Record<string, string>)) filled[name] = row?.[name] ?? (type.endsWith("?") ? null : type.startsWith("int") ? 0 : "");
          checkRow(table, filled);
          db.tables[table].push(filled);
        } catch {
          /* an unreadable row is left out */
        }
      }
    }
    return db;
  }

  snapshot(): Snapshot {
    return { version: 1, tables: Object.fromEntries(TABLES.map((t) => [t, this.tables[t].map((r) => ({ ...r }))])) as Record<TableName, Row[]> };
  }

  private changed(): void {
    this.onChange?.();
  }

  private select<N extends TableName>(table: N, where?: Where<Tables[N]>, options?: Options<Tables[N]>): Row[] {
    const conds = conditions(table, where as Where<Row>);
    let rows = this.tables[table].filter((r) => matches(r, conds));
    if (options?.orderBy?.length) {
      checkColumns(table, options.orderBy.map(([c]) => c));
      rows = [...rows].sort((a, b) => {
        for (const [column, dir] of options.orderBy!) {
          const c = compare(a[column], b[column]);
          if (c !== 0) return dir === "asc" ? c : -c;
        }
        return 0;
      });
    }
    const offset = options?.offset ?? 0;
    return options?.limit !== undefined ? rows.slice(offset, offset + options.limit) : offset ? rows.slice(offset) : rows;
  }

  async get<N extends TableName>(table: N, where: Where<Tables[N]>, options?: Options<Tables[N]>): Promise<Tables[N] | null> {
    const row = this.select(table, where, { ...options, limit: 1 })[0];
    return row ? ({ ...row } as Tables[N]) : null;
  }

  async find<N extends TableName>(table: N, where?: Where<Tables[N]>, options?: Options<Tables[N]>): Promise<Tables[N][]> {
    return this.select(table, where, options).map((r) => ({ ...r })) as Tables[N][];
  }

  async count<N extends TableName>(table: N, where?: Where<Tables[N]>): Promise<number> {
    return this.select(table, where).length;
  }

  private clashes(table: TableName, row: Row, except?: Row): boolean {
    const def = SCHEMA[table];
    const keys = [def.primary as string[], ...((def.unique ?? []) as string[][])];
    return this.tables[table].some((other) => other !== except && keys.some((key) => key.every((c) => other[c] === row[c]) && key.every((c) => row[c] !== null)));
  }

  async insert<N extends TableName>(table: N, row: Tables[N]): Promise<boolean> {
    checkRow(table, row);
    if (this.clashes(table, row)) return false;
    this.tables[table].push({ ...row });
    this.changed();
    return true;
  }

  async update<N extends TableName>(table: N, where: Where<Tables[N]>, patch: Patch<Tables[N]>): Promise<number> {
    checkColumns(table, Object.keys(patch));
    const rows = this.select(table, where);
    let changed = 0;
    for (const row of rows) {
      const next: Row = { ...row };
      for (const [column, value] of Object.entries(patch)) {
        if (value === undefined) continue;
        if (value !== null && typeof value === "object") next[column] = ((row[column] as number) ?? 0) + (value as { add: number }).add;
        else next[column] = value as Value;
      }
      checkRow(table, next);
      if (this.clashes(table, next, row)) throw new Error(`update of ${table} breaks a unique rule`);
      Object.assign(row, next);
      changed++;
    }
    if (changed) this.changed();
    return changed;
  }

  async remove<N extends TableName>(table: N, where: Where<Tables[N]>): Promise<number> {
    const doomed = new Set(this.select(table, where));
    if (!doomed.size) return 0;
    this.tables[table] = this.tables[table].filter((r) => !doomed.has(r));
    this.changed();
    return doomed.size;
  }

  async bump(key: string, window: number, until = FOREVER, by = 1): Promise<number> {
    const row = this.tables.counters.find((r) => r.key === key && r.window === window);
    if (row) {
      row.count = (row.count as number) + by;
      this.changed();
      return row.count as number;
    }
    this.tables.counters.push({ key, window, count: by, until });
    this.changed();
    return by;
  }

  async upsert<N extends TableName>(table: N, rows: Tables[N][]): Promise<void> {
    if (!rows.length) return;
    const primary = SCHEMA[table].primary as string[];
    for (const row of rows) {
      checkRow(table, row);
      const at = this.tables[table].findIndex((other) => primary.every((c) => other[c] === row[c]));
      if (at >= 0) this.tables[table][at] = { ...row };
      else this.tables[table].push({ ...row });
    }
    this.changed();
  }

  async group<N extends TableName>(table: N, by: string, where?: Where<Tables[N]>, options?: { distinct?: string }): Promise<Group[]> {
    const [column, unit] = by.split(":");
    checkColumns(table, options?.distinct ? [column, options.distinct] : [column]);
    const groups = new Map<string, { count: number; seen: Set<Value> }>();
    for (const row of this.select(table, where)) {
      const key = unit === "day" ? String(row[column] ?? "").slice(0, 10) : String(row[column] ?? "");
      const group = groups.get(key) ?? { count: 0, seen: new Set<Value>() };
      group.count++;
      if (options?.distinct && row[options.distinct] !== null) group.seen.add(row[options.distinct]);
      groups.set(key, group);
    }
    return [...groups.entries()].map(([key, g]) => ({ key, count: g.count, distinct: g.seen.size }));
  }
}
