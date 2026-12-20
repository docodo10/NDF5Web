/**
 * Security probes: what someone holding the database (and not the server's secret) can read, use or rewrite,
 * and how the log behaves when many things happen at once.
 * Each test states what should hold, and fails for as long as it does not.
 */
import { describe, expect, it } from "vitest";
import type { AccessSettings } from "@/access/contract";
import { TABLES } from "@/server/db";
import { world, type World } from "./helpers";

const GUEST = "guest@studio.test";
const FORM = { email: "jane@studio.test", name: "Jane Doe", company: "Studio", title: "VP", category: "studio", message: "We would like to review the saga overview.", referral: "", invitationCode: "", answers: {}, lang: "en", website: "", elapsedMs: 8000 };

const verify = async (w: World) => (await w.call<{ ok: boolean; checked: number; brokenAt: number | null }>("POST", "/api/admin/log/verify", { after: 0 }, { token: await w.owner() })).body;
const dump = async (w: World) => JSON.stringify(await Promise.all(TABLES.map((t) => w.db.find(t))));

/** A room with some history: a request, an approval, a guest's sign-in from abroad. */
async function history(): Promise<World> {
  const w = await world({ config: { requireOwnerTotp: true } });
  await w.approved(GUEST);
  await w.approved("other@studio.test");
  await w.signIn(GUEST, { country: "RU" });
  await w.owner();
  expect(await w.db.count("events")).toBeGreaterThan(8);
  return w;
}

describe("probe: rewriting the log without the secret", () => {
  it("shows a change to where an entry says it came from", async () => {
    const w = await history();
    const signin = (await w.db.find("events", { action: "auth.signin", actor_type: "guest" }))[0];
    expect(signin.country).toBe("RU");
    // The seal covers who, what and when, but not these three columns, which the console shows beside each entry.
    await w.db.update("events", { seq: signin.seq }, { country: "CA", device: "Safari · macOS", ip_hash: "0".repeat(24) });
    expect((await verify(w)).ok).toBe(false);
  });

  it("shows that its latest entries were removed", async () => {
    const w = await history();
    const last = (await w.db.find("events", {}, { orderBy: [["seq", "desc"]], limit: 1 }))[0];
    expect(await w.db.remove("events", { seq: { gt: last.seq - 3 } })).toBe(3);
    // Today: "ok". Nothing sealed says how far the chain had got, so a chain cut short is a valid chain.
    expect((await verify(w)).ok).toBe(false);
  });

  it("shows that it was emptied", async () => {
    const w = await history();
    await w.db.remove("events", {});
    expect((await verify(w)).ok).toBe(false);
  });

  it("shows that its oldest entries were removed, even when the note of where it starts was rewritten to match", async () => {
    const w = await history();
    const all = await w.db.find("events", {}, { orderBy: [["seq", "asc"]] });
    const cut = all[4];
    await w.db.remove("events", { seq: { lte: cut.seq } });
    // What a real trim leaves behind, written by hand: the note is plain data, and the seal it quotes is in the database.
    await w.db.remove("settings", { key: "log_anchor" });
    await w.db.insert("settings", { key: "log_anchor", value: JSON.stringify({ seq: cut.seq, mac: cut.mac }), updated_at: new Date(w.now()).toISOString() });
    expect((await verify(w)).ok).toBe(false);
  });
});

describe("probe: what a copy of the database gives", () => {
  it("holds no link that lets its reader act as an applicant", async () => {
    // As on the real server: codes are masked in the record of each message.
    const w = await world({ config: { exposeMail: false } });
    const start = await w.call<{ challengeId: string }>("POST", "/api/apply", FORM);
    const code = w.sent.find((m) => m.to === FORM.email)!.text.match(/^\d{6,10}$/m)![0];
    const confirmed = await w.call<{ token: string }>("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code });
    expect(confirmed.status).toBe(200);
    const secret = confirmed.body.token.split(".")[1];
    // Today the "Follow my request" link is kept whole in the outbox: whoever reads the mail table can answer the owner or withdraw the request in the applicant's name.
    expect(await dump(w)).not.toContain(secret);
  });

  it("holds nothing that can be typed into the public form to be let in at once", async () => {
    const w = await world({ config: { requireOwnerTotp: true } });
    const token = await w.owner();
    const s = (await w.call<AccessSettings>("GET", "/api/admin/settings", undefined, { token })).body;
    s.priority.invitations = [{ id: "i1", code: "CANNES-2027", label: "Cannes 2027", points: 30, autoApproveTypeId: "type_guest", active: true }];
    expect((await w.call("PUT", "/api/admin/settings", s, { token })).status).toBe(200);
    await w.apply({ email: GUEST, invitationCode: "cannes-2027" });
    // Today: in the settings row, and again in the payload of each confirmation that used it. License keys, by contrast, are kept only as keyed hashes.
    expect((await dump(w)).toUpperCase()).not.toContain("CANNES-2027");
  });
});

describe("probe: the log under load", () => {
  it("does not fail requests because several things are being recorded at the same moment", async () => {
    const w = await world({ config: { requireOwnerTotp: true } });
    const asked: string[] = [];
    for (let i = 0; i < 10; i++) asked.push((await w.call<{ challengeId: string }>("POST", "/api/apply", { ...FORM, email: `p${i}@x.test` }, { ip: `192.0.2.${i}` })).body.challengeId);
    // Ten people mistype their code in the same instant. Each wrong code is one log entry, and every entry needs the next number of one chain.
    const replies = await Promise.all(asked.map((challengeId, i) => w.call("POST", "/api/auth/verify", { challengeId, code: "00000000" }, { ip: `192.0.2.${i}` })));
    // Today: after six tries at the next number a request gives up with 503 "the log is busy". From the seventh at once, some fail;
    // a sign-in caught in it has already used its code, and anyone can cause it from outside.
    expect(replies.map((r) => r.status)).toEqual(Array(10).fill(400));
  });
});
