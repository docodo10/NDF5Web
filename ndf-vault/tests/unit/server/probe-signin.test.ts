/**
 * Security probes: signing in, the owner's second step, devices, and access that should stay ended.
 * Each test states what should hold, and fails for as long as it does not.
 */
import { describe, expect, it } from "vitest";
import type { AccessSettings } from "@/access/contract";
import { totpAt, totpCounter } from "@/server/crypto";
import type { Db } from "@/server/db";
import { MemoryDb } from "@/server/db-memory";
import { MINUTE, OWNER, world, type World } from "./helpers";

const GUEST = "guest@studio.test";
const room = (db?: Db) => world({ db, config: { requireOwnerTotp: true } });

async function settings(w: World, change: (s: AccessSettings) => void): Promise<void> {
  const token = await w.owner();
  const current = (await w.call<AccessSettings>("GET", "/api/admin/settings", undefined, { token })).body;
  change(current);
  const reply = await w.call("PUT", "/api/admin/settings", current, { token });
  if (reply.status !== 200) throw new Error(JSON.stringify(reply.body));
}

describe("probe: asking for a code", () => {
  it("strangers asking for codes in the owner's name do not keep the owner from getting one", async () => {
    const w = await room();
    const session = await w.owner();
    // Anyone, from anywhere, without knowing anything but the address: six requests fill the hour's count, twenty the day's.
    for (let i = 0; i < 6; i++) await w.call("POST", "/api/auth/start", { email: OWNER }, { ip: `192.0.2.${i}` });
    // The owner, from the same place and the same browser as before.
    const mine = await w.call("POST", "/api/auth/start", { email: OWNER }, { headers: { cookie: `__Host-ndfv=${session}` } });
    // Today: 429 "too many attempts: signin-email", for the rest of the hour, and for the rest of the day after twenty.
    expect(mine.status).toBe(200);
  });

  it("refuses an address with characters nobody sees, before it reaches the log, the outbox or a message to the owner", async () => {
    const w = await room();
    // A right-to-left override, a NUL, the separator the log's seal is built with, a zero-width space, a C1 "next line".
    for (const [i, email] of ["a‮b@x.test", "a\u0000b@x.test", "a\u001fb@x.test", "a​b@x.test", "a\u0085b@x.test"].entries()) {
      const reply = await w.call("POST", "/api/auth/start", { email }, { ip: `192.0.2.${i}` });
      expect(reply.status, JSON.stringify(email)).toBe(400);
    }
  });
});

describe("probe: the owner's second step", () => {
  it("cannot be replaced by someone who holds an open session but not the current authenticator", async () => {
    const w = await room();
    const token = await w.owner();
    const before = (await w.db.find("owner_auth"))[0].secret;
    // Nothing here proves the current app: a new secret is asked for, and confirmed with its own code.
    const setup = await w.call<{ secret?: string }>("POST", "/api/auth/totp/setup", {}, { token });
    const enable = setup.body.secret ? await w.call("POST", "/api/auth/totp/enable", { code: await totpAt(setup.body.secret, totpCounter(w.now())) }, { token }) : setup;
    // Today both answer 200: the owner's app and recovery codes stop working, and the session's holder has the new ones.
    expect(enable.status).not.toBe(200);
    expect((await w.db.find("owner_auth"))[0].secret).toBe(before);
  });

  it("does not allow wrong codes session after session without the owner being alerted", async () => {
    const w = await room();
    await w.owner();
    let accepted = 0;
    // Someone who reads the owner's mailbox: a new emailed code buys five more guesses, and stopping at five never trips the alert.
    for (let s = 0; s < 4; s++) {
      const { token } = await w.signIn(OWNER, { ip: `192.0.2.${s}` });
      for (let i = 0; i < 5; i++) if ((await w.call<{ error?: string }>("POST", "/api/auth/totp", { code: "000000" }, { token, ip: `192.0.2.${s}` })).body.error === "code_wrong") accepted++;
    }
    // Today: twenty wrong codes taken (a hundred a day at this pace), no alert in the log, no message.
    expect(await w.db.count("events", { action: "alert.totp_wrong" })).toBeGreaterThan(0);
    expect(accepted).toBeLessThan(20);
  });
});

describe("probe: devices", () => {
  it("sign-ins confirmed at the same moment cannot exceed the license's device limit", async () => {
    const w = await room();
    await w.approved(GUEST, "type_deal"); // one device
    const asked: { challengeId: string; code: string }[] = [];
    for (let i = 0; i < 4; i++) {
      const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: GUEST }, { ip: `10.0.0.${i}` });
      asked.push({ challengeId: start.body.challengeId, code: await w.code(GUEST) });
    }
    const replies = await Promise.all(asked.map((a, i) => w.call("POST", "/api/auth/verify", a, { ip: `10.0.0.${i}` })));
    const tokens = replies.map((r) => (r.headers.get("set-cookie") ?? "").match(/=([^;]+)/)?.[1] ?? "");
    let alive = 0;
    for (const token of tokens) if (token && (await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token })).body.me !== null) alive++;
    // Today: four live sessions on a license that allows one.
    expect(alive).toBe(1);
  });
});

describe("probe: access that was ended stays ended", () => {
  const invitation = { id: "i1", code: "CANNES-2027", label: "Cannes 2027", points: 30, autoApproveTypeId: "type_guest", active: true };

  it.each(["revoke", "suspend"])("an invitation code does not open the door again to someone whose license the owner chose to %s", async (action) => {
    const w = await room();
    await settings(w, (s) => void (s.priority.invitations = [invitation]));
    await w.apply({ email: GUEST, invitationCode: "cannes 2027" });
    await w.signIn(GUEST);
    const [license] = await w.db.find("licenses");
    expect((await w.call("POST", `/api/admin/licenses/${license.id}/${action}`, { reason: "leaked a document" }, { token: await w.owner() })).status).toBe(200);
    w.advance(MINUTE);
    // The same person, the same address, the same code: no owner involved.
    const again = await w.apply({ email: GUEST, invitationCode: "cannes 2027" });
    const status = (await w.call<{ status: string }>("POST", "/api/apply/status", { token: again.token })).body.status;
    // Today: "approved" at once, a second license, and the person is back in the room.
    expect(status).toBe("pending");
    await expect(w.signIn(GUEST)).rejects.toThrow();
  });

  it("an extension that was being written when the license was withdrawn does not bring it back", async () => {
    // A store that lets a test hold one write back: here, the extension's, until the withdrawal has gone through.
    const inner = new MemoryDb();
    let hold: Promise<void> | null = null;
    let reached: () => void = () => {};
    const atWrite = new Promise<void>((r) => (reached = r));
    const db = new Proxy(inner, {
      get(target, prop: string) {
        const value = (target as unknown as Record<string, unknown>)[prop];
        if (typeof value !== "function") return value;
        return async (...args: unknown[]) => {
          const patch = args[2] as Record<string, unknown> | undefined;
          if (prop === "update" && args[0] === "licenses" && hold && patch && "activate_by" in patch && !("revoked_at" in patch)) {
            reached();
            await hold;
          }
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    }) as Db;
    const w = await room(db);
    const id = await w.approved(GUEST);
    await w.signIn(GUEST);
    const token = await w.owner();
    let release: () => void = () => {};
    hold = new Promise<void>((r) => (release = r));
    const extending = w.call("POST", `/api/admin/licenses/${id}/extend`, { days: 30, notify: false }, { token });
    await atWrite;
    expect((await w.call("POST", `/api/admin/licenses/${id}/revoke`, { reason: "x" }, { token })).status).toBe(200);
    release();
    await extending;
    hold = null;
    // Today: "active" again. The extension read the license before the withdrawal and wrote its status back without a condition.
    expect((await w.db.get("licenses", { id }))!.status).toBe("revoked");
  });
});
