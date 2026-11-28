import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LIMITS } from "@/access/contract";
import { sha256Bytes } from "@/server/crypto";
import { SqlDb, type SqlDriver } from "@/server/db-sql";
import { DAY, fakeLlm, OWNER, sqliteDriver, world, type World } from "./helpers";

/**
 * Cloudflare's free plan gives one request 50 calls to other services: every
 * statement sent to the database is one, like every read or write of a
 * document and every message handed to the mail service. Past that, the
 * request fails. These tests count them, on a room as full as this one is
 * meant to get, so that no screen of the console and no visit can come near.
 */
const FREE_PLAN = 50;
/** What a request may use here: room is left for what the count does not see. */
const BUDGET = 40;

interface Metered extends World {
  /** Runs one thing and resolves how many outside calls it made. */
  cost: <T>(work: () => Promise<T>) => Promise<{ calls: number; result: T }>;
}

async function meteredWorld(options: Parameters<typeof world>[0] = {}): Promise<Metered> {
  let calls = 0;
  const driver = sqliteDriver();
  const counting: SqlDriver = { all: (sql, params) => (calls++, driver.all(sql, params)), run: (sql, params) => (calls++, driver.run(sql, params)), exec: (sql) => driver.exec(sql) };
  const db = new SqlDb(counting);
  await db.migrate();
  const w = await world({ ...options, db });
  for (const name of ["put", "get", "remove"] as const) {
    const original = w.blobs[name].bind(w.blobs) as (...args: unknown[]) => Promise<unknown>;
    (w.blobs as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => (calls++, original(...args));
  }
  const cost: Metered["cost"] = async (work) => {
    const before = calls;
    const mailBefore = w.sent.length;
    const result = await work();
    return { calls: calls - before + (w.sent.length - mailBefore), result };
  };
  return { ...w, cost };
}

const FOLDERS = Array.from({ length: 60 }, (_, i) => ({ id: i === 0 ? "root" : `f${i}`, parentId: i === 0 ? null : i < 12 ? "root" : `f${(i % 11) + 1}`, name: `Folder ${i}`, code: "", index: i < 12 ? String(i).padStart(2, "0") : "", sort: i }));
const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

/** A room about as full as it is meant to get: 60 folders, 40 documents, 150 people with a license, 30 requests waiting. */
async function fullRoom(w: Metered): Promise<{ token: string; guest: string; guestEmail: string; documentId: string }> {
  const token = await w.owner();
  await w.call("PUT", "/api/admin/folders", { folders: FOLDERS }, { token });
  for (let i = 0; i < 40; i++) {
    const data = bytes(`document ${i}`);
    const id = `doc-${i}`;
    await w.call("PUT", `/api/admin/documents/${id}`, { folderId: `f${(i % 59) + 1}`, name: `Document ${i}`, ext: "txt", kind: "txt", mime: "text/plain", size: data.byteLength, sha256: await sha256Bytes(data), pages: 1, level: ((i % 3) + 1) as 1 | 2 | 3, protection: "view" }, { token });
    await w.call("PUT", `/api/admin/documents/${id}/content`, undefined, { token, raw: data });
  }
  for (let i = 0; i < 150; i++) {
    const reply = await w.call("POST", "/api/admin/licenses", { mode: "email", typeId: ["type_guest", "type_business", "type_deal"][i % 3], email: `holder${i}@studio${i % 20}.test`, name: `Holder ${i}`, company: `Studio ${i % 20}`, notify: false }, { token });
    if (reply.status !== 200) throw new Error(JSON.stringify(reply.body));
  }
  for (let i = 0; i < 30; i++) await w.apply({ email: `applicant${i}@company${i}.test`, name: `Applicant ${i}`, company: `Company ${i}` });
  const guestEmail = "holder0@studio0.test";
  const { token: guest } = await w.signIn(guestEmail);
  await w.call("POST", "/api/portal/agreements", { versions: { terms: "sample", nda: "sample" } }, { token: guest });
  return { token, guest, guestEmail, documentId: "doc-0" };
}

describe("what one request costs, on a full room", () => {
  it("stays well inside the free plan's allowance, for every screen and every visit", async () => {
    const w = await meteredWorld({ llm: fakeLlm({ summary: "A studio.", category: null, priority: 70, confidence: "high", flags: [], reasons: ["Named studio."], suggestedTypeId: null, text: "All quiet.", actions: [] }) });
    const { token, guest, guestEmail, documentId } = await fullRoom(w);
    const owner = { token };
    const queue = (await w.call<{ queue: { id: string }[] }>("GET", "/api/admin/applications", undefined, owner)).body.queue;
    const licenses = (await w.call<{ id: string; email: string }[]>("GET", "/api/admin/licenses", undefined, owner)).body as unknown as { id: string; email: string }[];
    const people = (await w.call<{ id: string; email: string }[]>("GET", "/api/admin/people", undefined, owner)).body as unknown as { id: string; email: string }[];
    const settings = (await w.call<{ settings: Record<string, unknown> }>("GET", "/api/admin/settings", undefined, owner)).body;
    // A reminder goes to someone whose access is running: the guest who signed in.
    const reminded = licenses.find((l) => l.email === guestEmail)!.id;
    const anonymous = { token: null, ip: "198.51.100.200" };
    let n = 0;
    const fresh = () => `someone${++n}@elsewhere.test`;

    const requests: [string, () => Promise<{ status: number }>][] = [
      // Anyone.
      ["GET /api/public", () => w.call("GET", "/api/public", undefined, anonymous)],
      ["GET /api/me (nobody)", () => w.call("GET", "/api/me", undefined, anonymous)],
      ["POST /api/apply", () => w.call("POST", "/api/apply", { email: fresh(), name: "Someone", company: "Elsewhere", title: "Producer", category: "producer", message: "We would like to read the overview of the saga.", referral: "", invitationCode: "", answers: {}, lang: "en", website: "", elapsedMs: 9000 }, { token: null, ip: `198.51.100.${200 + (n % 40)}` })],
      ["POST /api/auth/start (no access)", () => w.call("POST", "/api/auth/start", { email: fresh() }, { token: null, ip: `198.51.100.${200 + (n % 40)}` })],
      ["POST /api/auth/start (a guest)", () => w.call("POST", "/api/auth/start", { email: "holder1@studio1.test" }, { token: null, ip: "198.51.100.199" })],
      // A guest.
      ["GET /api/me (guest)", () => w.call("GET", "/api/me", undefined, { token: guest })],
      ["GET /api/portal/room", () => w.call("GET", "/api/portal/room", undefined, { token: guest })],
      ["GET document content", () => w.call("GET", `/api/portal/documents/${documentId}/content`, undefined, { token: guest })],
      ["POST /api/portal/documents/:id/signal", () => w.call("POST", `/api/portal/documents/${documentId}/signal`, { kind: "print" }, { token: guest })],
      ["POST /api/portal/questions", () => w.call("POST", "/api/portal/questions", { kind: "question", subject: "Dates", body: "Are the dates firm?" }, { token: guest })],
      ["GET /api/portal/devices", () => w.call("GET", "/api/portal/devices", undefined, { token: guest })],
      ["POST /api/portal/profile", () => w.call("POST", "/api/portal/profile", { name: "Holder Zero", company: "Studio 0", lang: "fr" }, { token: guest })],
      // The owner's console.
      ["GET /api/admin/overview", () => w.call("GET", "/api/admin/overview", undefined, owner)],
      ["POST /api/admin/digest", () => w.call("POST", "/api/admin/digest", {}, owner)],
      ["GET /api/admin/applications", () => w.call("GET", "/api/admin/applications", undefined, owner)],
      ["GET /api/admin/applications/:id", () => w.call("GET", `/api/admin/applications/${queue[0].id}`, undefined, owner)],
      ["POST …/assess", () => w.call("POST", `/api/admin/applications/${queue[0].id}/assess`, {}, owner)],
      ["POST …/ask", () => w.call("POST", `/api/admin/applications/${queue[1].id}/ask`, { message: "Which titles are you considering?" }, owner)],
      ["POST …/priority", () => w.call("POST", `/api/admin/applications/${queue[2].id}/priority`, { priority: 90 }, owner)],
      ["POST …/note", () => w.call("POST", `/api/admin/applications/${queue[2].id}/note`, { note: "Met at the market." }, owner)],
      ["POST …/approve", () => w.call("POST", `/api/admin/applications/${queue[3].id}/approve`, { typeId: "type_business", message: "Welcome." }, owner)],
      ["POST …/decline", () => w.call("POST", `/api/admin/applications/${queue[4].id}/decline`, { message: "Not at this stage.", tell: true }, owner)],
      ["DELETE /api/admin/applications/:id", () => w.call("DELETE", `/api/admin/applications/${queue[4].id}`, undefined, owner)],
      ["GET /api/admin/license-types", () => w.call("GET", "/api/admin/license-types", undefined, owner)],
      ["GET /api/admin/licenses", () => w.call("GET", "/api/admin/licenses", undefined, owner)],
      ["GET /api/admin/licenses/:id", () => w.call("GET", `/api/admin/licenses/${licenses[0].id}`, undefined, owner)],
      ["POST /api/admin/licenses (one, by email)", () => w.call("POST", "/api/admin/licenses", { mode: "email", typeId: "type_guest", email: fresh(), name: "New Holder", company: "Elsewhere" }, owner)],
      ["POST /api/admin/licenses (keys, as many as one request issues)", () => w.call("POST", "/api/admin/licenses", { mode: "key", typeId: "type_guest", count: LIMITS.keysPerRequest, note: "Market" }, owner)],
      ["POST …/extend", () => w.call("POST", `/api/admin/licenses/${licenses[1].id}/extend`, { days: 30, notify: true }, owner)],
      ["POST …/suspend", () => w.call("POST", `/api/admin/licenses/${licenses[2].id}/suspend`, { reason: "Paused.", tell: true }, owner)],
      ["POST …/resume", () => w.call("POST", `/api/admin/licenses/${licenses[2].id}/resume`, {}, owner)],
      ["POST …/revoke", () => w.call("POST", `/api/admin/licenses/${licenses[3].id}/revoke`, { reason: "Ended.", tell: true }, owner)],
      ["POST …/remind", () => w.call("POST", `/api/admin/licenses/${reminded}/remind`, {}, owner)],
      ["GET /api/admin/people", () => w.call("GET", "/api/admin/people", undefined, owner)],
      ["DELETE /api/admin/people/:id", () => w.call("DELETE", `/api/admin/people/${people.find((p) => p.email !== OWNER && p.email !== guestEmail)!.id}`, undefined, owner)],
      ["GET /api/admin/documents", () => w.call("GET", "/api/admin/documents", undefined, owner)],
      ["PUT /api/admin/folders (60 folders)", () => w.call("PUT", "/api/admin/folders", { folders: FOLDERS.map((f) => ({ ...f, name: `${f.name} renamed` })) }, owner)],
      ["DELETE /api/admin/documents/:id", () => w.call("DELETE", "/api/admin/documents/doc-39", undefined, owner)],
      ["GET /api/admin/questions", () => w.call("GET", "/api/admin/questions", undefined, owner)],
      ["GET /api/admin/log", () => w.call("GET", "/api/admin/log", undefined, owner)],
      ["POST /api/admin/log/verify", () => w.call("POST", "/api/admin/log/verify", {}, owner)],
      ["GET /api/admin/mail", () => w.call("GET", "/api/admin/mail", undefined, owner)],
      ["GET /api/admin/settings", () => w.call("GET", "/api/admin/settings", undefined, owner)],
      ["PUT /api/admin/settings", () => w.call("PUT", "/api/admin/settings", settings.settings ?? settings, owner)],
      ["GET /api/admin/security", () => w.call("GET", "/api/admin/security", undefined, owner)],
      ["POST /api/auth/signout (guest)", () => w.call("POST", "/api/auth/signout", {}, { token: guest })],
    ];

    const table: [string, number, number][] = [];
    for (const [label, send] of requests) {
      const { calls, result } = await w.cost(send);
      table.push([label, calls, result.status]);
    }
    // A sign-in from start to finish, each step being a request of its own.
    const start = await w.cost(() => w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: guestEmail }, { token: null, ip: "198.51.100.198" }));
    table.push(["POST /api/auth/start (the guest again)", start.calls, start.result.status]);
    const code = await w.code(guestEmail);
    const verify = await w.cost(() => w.call("POST", "/api/auth/verify", { challengeId: start.result.body.challengeId, code }, { token: null, ip: "198.51.100.198" }));
    table.push(["POST /api/auth/verify (sign-in)", verify.calls, verify.result.status]);

    // What the schedule does on its own, when a great many things come due at once: each run does a little, and the runs get through it all.
    const runs = async (label: string) => {
      let worst = 0;
      let count = 0;
      for (let more = true; more && count < 500; count++) {
        const run = await w.cost(() => w.app.tick());
        worst = Math.max(worst, run.calls);
        more = run.result.more;
      }
      table.push([`${label}: the costliest of ${count} runs`, worst, count < 500 ? 200 : 500]);
    };
    await runs("the schedule, a day's housekeeping");
    // The guests come back, so that there is someone to remind and someone to tell.
    for (let i = 20; i < 32; i++) await w.signIn(`holder${i}@studio${i % 20}.test`, { ip: `198.51.100.${i}` });
    w.advance(27 * DAY);
    await runs("the schedule, 50 licenses about to end");
    w.advance(5 * DAY);
    await runs("the schedule, 50 licenses just ended");
    const ended = (await w.db.find("licenses", { status: "expired" })).length;
    expect(ended).toBeGreaterThanOrEqual(45);

    const report = table.map(([label, calls, status]) => `${String(calls).padStart(4)}  ${status}  ${label}`).join("\n");
    // BUDGET_REPORT=<file> writes the whole table, to see where each request stands.
    if (process.env.BUDGET_REPORT) writeFileSync(process.env.BUDGET_REPORT, `${report}\n`);
    const refused = table.filter(([, , status]) => status >= 400);
    expect(refused, `these requests were refused, so their cost was not measured:\n${report}`).toEqual([]);
    const over = table.filter(([, calls]) => calls > BUDGET);
    expect(over, `over ${BUDGET} outside calls (the free plan stops a request at ${FREE_PLAN}):\n${report}`).toEqual([]);
  }, 120_000);
});
