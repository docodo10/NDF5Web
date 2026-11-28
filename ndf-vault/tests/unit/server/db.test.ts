import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { schemaSql, type Db, type PersonRow } from "@/server/db";
import { MemoryDb } from "@/server/db-memory";
import { sqlDb } from "./helpers";

const person = (id: string, over: Partial<PersonRow> = {}): PersonRow => ({
  id, email: `${id}@x.test`, name: id, company: "", title: "", role: "guest", lang: "en", created_at: "2026-01-01T00:00:00.000Z", last_seen_at: null, seen_before_at: null, blocked: 0, note: "", terms_version: "", terms_at: null, nda_version: "", nda_at: null, ...over,
});

// The same expectations for both stores: what runs in the page as a demonstration behaves as what runs on the server.
const STORES: [string, () => Promise<Db>][] = [
  ["in memory", async () => new MemoryDb()],
  ["in SQL", sqlDb],
];

describe.each(STORES)("the store, %s", (_, make) => {
  it("inserts, reads back, and refuses a second row with the same key or the same unique value", async () => {
    const db = await make();
    expect(await db.insert("people", person("a"))).toBe(true);
    expect(await db.insert("people", person("a", { email: "other@x.test" }))).toBe(false);
    expect(await db.insert("people", person("b", { email: "a@x.test" }))).toBe(false);
    expect(await db.count("people")).toBe(1);
    expect(await db.get("people", { id: "a" })).toEqual(person("a"));
    expect(await db.get("people", { id: "missing" })).toBeNull();
  });

  it("several empty values do not clash on a unique column", async () => {
    const db = await make();
    const license = (id: string) => ({
      id, number: `N-${id}`, type_id: null, type_name: "{}", person_id: null, email: null, holder_name: "", holder_company: "", key_hash: null, key_hint: null, level: 1, folders: "[]", protection: "view", allow_download: 0, max_devices: 1,
      require_terms: 0, require_nda: 0, idle_minutes: 30, status: "issued", starts: "issue", duration_days: null, issued_at: "2026-01-01", activate_by: null, activated_at: null, expires_at: null, suspended_at: null, revoked_at: null,
      reason: "", application_id: null, note: "", reminded: "[]", last_seen_at: null,
    });
    expect(await db.insert("licenses", license("1"))).toBe(true);
    expect(await db.insert("licenses", license("2"))).toBe(true);
    expect(await db.insert("licenses", { ...license("3"), key_hash: "k" })).toBe(true);
    expect(await db.insert("licenses", { ...license("4"), key_hash: "k" })).toBe(false);
  });

  it("filters by equality, emptiness, comparison and list, and treats empty values as SQL does", async () => {
    const db = await make();
    await db.insert("people", person("a", { blocked: 0, last_seen_at: "2026-02-01" }));
    await db.insert("people", person("b", { blocked: 1, last_seen_at: null }));
    await db.insert("people", person("c", { blocked: 0, last_seen_at: "2026-03-01" }));
    const ids = async (where: Parameters<Db["find"]>[1]) => (await db.find("people", where as never, { orderBy: [["id", "asc"]] })).map((p) => p.id);
    expect(await ids({ blocked: 0 })).toEqual(["a", "c"]);
    expect(await ids({ last_seen_at: null })).toEqual(["b"]);
    expect(await ids({ last_seen_at: { ne: null } })).toEqual(["a", "c"]);
    expect(await ids({ last_seen_at: { gt: "2026-02-15" } })).toEqual(["c"]);
    // A comparison never matches a row where the value is empty.
    expect(await ids({ last_seen_at: { lt: "2027-01-01" } })).toEqual(["a", "c"]);
    // "Different from" does.
    expect(await ids({ last_seen_at: { ne: "2026-02-01" } })).toEqual(["b", "c"]);
    expect(await ids({ id: { in: ["a", "c", "z"] } })).toEqual(["a", "c"]);
    expect(await ids({ id: { in: [] } })).toEqual([]);
    expect(await ids({ blocked: 0, last_seen_at: { gte: "2026-03-01" } })).toEqual(["c"]);
    expect(await db.count("people", { blocked: 0 })).toBe(2);
  });

  it("orders, with empty values first, and pages", async () => {
    const db = await make();
    await db.insert("people", person("a", { last_seen_at: "2026-02-01", name: "z" }));
    await db.insert("people", person("b", { last_seen_at: null, name: "y" }));
    await db.insert("people", person("c", { last_seen_at: "2026-03-01", name: "x" }));
    const ids = async (options: Parameters<Db["find"]>[2]) => (await db.find("people", {}, options as never)).map((p) => p.id);
    expect(await ids({ orderBy: [["last_seen_at", "asc"]] })).toEqual(["b", "a", "c"]);
    expect(await ids({ orderBy: [["last_seen_at", "desc"]] })).toEqual(["c", "a", "b"]);
    expect(await ids({ orderBy: [["name", "asc"]], limit: 2 })).toEqual(["c", "b"]);
    expect(await ids({ orderBy: [["name", "asc"]], limit: 2, offset: 2 })).toEqual(["a"]);
    expect((await db.get("people", {}, { orderBy: [["name", "desc"]] }))?.id).toBe("a");
  });

  it("changes only the rows that match, in one step, and says how many", async () => {
    const db = await make();
    await db.insert("people", person("a"));
    await db.insert("people", person("b"));
    expect(await db.update("people", { id: "a", blocked: 0 }, { blocked: 1, note: "seen" })).toBe(1);
    // The same guarded change a second time finds nothing left to change: this is what makes "only once" hold.
    expect(await db.update("people", { id: "a", blocked: 0 }, { blocked: 1 })).toBe(0);
    expect((await db.get("people", { id: "a" }))?.note).toBe("seen");
    expect((await db.get("people", { id: "b" }))?.blocked).toBe(0);
    expect(await db.update("people", {}, { title: "t" })).toBe(2);
  });

  it("adds to a number in place", async () => {
    const db = await make();
    await db.insert("people", person("a"));
    await Promise.all(Array.from({ length: 20 }, () => db.update("people", { id: "a" }, { blocked: { add: 1 } })));
    expect((await db.get("people", { id: "a" }))?.blocked).toBe(20);
    expect(await db.update("people", { id: "a", blocked: { lt: 20 } }, { blocked: { add: 1 } })).toBe(0);
  });

  it("removes what matches and says how many", async () => {
    const db = await make();
    await db.insert("people", person("a"));
    await db.insert("people", person("b", { blocked: 1 }));
    expect(await db.remove("people", { blocked: 1 })).toBe(1);
    expect(await db.remove("people", { blocked: 1 })).toBe(0);
    expect(await db.count("people")).toBe(1);
  });

  it("counts in one step: attempts made together are all counted", async () => {
    const db = await make();
    const counts = await Promise.all(Array.from({ length: 25 }, () => db.bump("k", 7)));
    expect([...counts].sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    expect(await db.bump("k", 8)).toBe(1);
    expect(await db.bump("other", 7)).toBe(1);
  });

  it("forgets counts that are past their time and keeps the others", async () => {
    const db = await make();
    await db.bump("old", 1, 100);
    await db.bump("kept", 1);
    await db.remove("counters", { until: { lt: 1000 } });
    expect(await db.bump("old", 1, 2000)).toBe(1);
    expect(await db.bump("kept", 1)).toBe(2);
  });

  it("refuses a column that does not exist, in a condition, a change, an order or a row", async () => {
    const db = await make();
    await db.insert("people", person("a"));
    await expect(db.find("people", { "name; DROP TABLE people": "x" } as never)).rejects.toThrow(/unknown column/);
    await expect(db.update("people", { id: "a" }, { nope: 1 } as never)).rejects.toThrow(/unknown column/);
    await expect(db.find("people", {}, { orderBy: [["id; --" as never, "asc"]] })).rejects.toThrow(/unknown column/);
    await expect(db.insert("people", { ...person("b"), extra: "x" } as never)).rejects.toThrow(/unknown column/);
    await expect(db.insert("people", { ...person("b"), blocked: "yes" } as never)).rejects.toThrow(/wrong kind/);
    await expect(db.find("people", { id: { like: "%" } } as never)).rejects.toThrow(/unknown operator/);
    expect(await db.count("people")).toBe(1);
  });

  it("keeps a value that looks like SQL as plain text", async () => {
    const db = await make();
    const name = `Robert'); DROP TABLE people;-- "x"`;
    await db.insert("people", person("a", { name }));
    expect((await db.get("people", { name }))?.id).toBe("a");
    expect(await db.count("people")).toBe(1);
  });
});

describe("the memory store's snapshot", () => {
  it("gives back everything it was given", async () => {
    const db = new MemoryDb();
    await db.insert("people", person("a"));
    await db.bump("k", 1);
    const copy = MemoryDb.from(JSON.parse(JSON.stringify(db.snapshot())));
    expect(await copy.get("people", { id: "a" })).toEqual(person("a"));
    expect(await copy.bump("k", 1)).toBe(2);
  });

  it("tells when something changed, and survives a damaged or foreign snapshot", async () => {
    const db = new MemoryDb();
    let changes = 0;
    db.onChange = () => changes++;
    await db.insert("people", person("a"));
    await db.update("people", { id: "a" }, { note: "x" });
    await db.update("people", { id: "missing" }, { note: "x" });
    expect(changes).toBe(2);
    expect(await MemoryDb.from(null).count("people")).toBe(0);
    expect(await MemoryDb.from({ version: 9 } as never).count("people")).toBe(0);
    const partial = MemoryDb.from({ version: 1, tables: { people: [{ id: "old", email: "old@x.test" }, { id: 5 }, null] } } as never);
    // A row from an earlier version has its missing columns filled in; a row that makes no sense is left out.
    expect((await partial.find("people")).map((p) => p.id)).toEqual(["old"]);
    expect((await partial.get("people", { id: "old" }))?.blocked).toBe(0);
  });
});

describe("the schema", () => {
  it("is what the migration file creates", () => {
    expect(readFileSync(new URL("../../../worker/migrations/0001_init.sql", import.meta.url), "utf8")).toBe(schemaSql());
  });
});
