import { describe, expect, it } from "vitest";
import type { AccessSettings, License, LicenseType } from "@/access/contract";
import { DAY, MINUTE, OWNER, world, type World } from "./helpers";

const GUEST = "guest@studio.test";

async function settings(w: World, change: (s: AccessSettings) => void): Promise<void> {
  const token = await w.owner();
  const current = (await w.call<AccessSettings>("GET", "/api/admin/settings", undefined, { token })).body;
  change(current);
  const reply = await w.call("PUT", "/api/admin/settings", current, { token });
  if (reply.status !== 200) throw new Error(JSON.stringify(reply.body));
}

const license = async (w: World, id: string) => (await w.call<{ license: License; devices: unknown[]; history: { action: string }[] }>("GET", `/api/admin/licenses/${id}`, undefined, { token: await w.owner() })).body;
const issue = async (w: World, body: Record<string, unknown>) => w.call<{ licenses: License[]; keys: string[] }>("POST", "/api/admin/licenses", body, { token: await w.owner() });

describe("license types", () => {
  it("start as three the owner can change, and the change does not reach licenses already issued", async () => {
    const w = await world();
    const token = await w.owner();
    const types = (await w.call<LicenseType[]>("GET", "/api/admin/license-types", undefined, { token })).body;
    expect(types.map((t) => [t.id, t.name.en, t.level, t.durationDays])).toEqual([["type_guest", "Guest", 1, 14], ["type_business", "Business", 2, 30], ["type_deal", "Deal room", 3, 90]]);
    const id = await w.approved(GUEST);
    const changed = await w.call<LicenseType>("PUT", "/api/admin/license-types/type_guest", { ...types[0], name: { en: "Visitor", fr: "Visiteur" }, durationDays: 3, level: 2 }, { token: await w.owner() });
    expect(changed.body).toMatchObject({ id: "type_guest", name: { en: "Visitor" }, durationDays: 3, level: 2 });
    expect((await license(w, id)).license).toMatchObject({ durationDays: 14, level: 1, typeName: { en: "Guest" } });
  });

  it("can be created with every term the owner wants, and refuse what makes no sense", async () => {
    const w = await world();
    const token = await w.owner();
    const good = { name: { en: "Press preview", fr: "Aperçu presse" }, description: { en: "", fr: "" }, level: 1, folders: ["start", "saga"], protection: "high", allowDownload: true, maxDevices: 1, requireTerms: true, requireNda: false, idleMinutes: 15, durationDays: 2, starts: "issue", activateWithinDays: null, archived: false, sort: 5 };
    const made = await w.call<LicenseType>("POST", "/api/admin/license-types", good, { token });
    // A license that only lets documents be read cannot also let them be downloaded.
    expect(made.body).toMatchObject({ ...good, allowDownload: false, id: expect.stringMatching(/^type_/) });
    const bad = await w.call("POST", "/api/admin/license-types", { ...good, name: { en: "", fr: "" }, level: 4, folders: [], maxDevices: 0, idleMinutes: 2, durationDays: 0, starts: "whenever" }, { token });
    expect(bad.body).toMatchObject({ fields: { name: "required", level: "choice", folders: "required", maxDevices: "range", idleMinutes: "range", durationDays: "range", starts: "choice" } });
    expect((await w.call("PUT", "/api/admin/license-types/nope", good, { token })).status).toBe(404);
  });

  it("are deleted when nobody holds one, and only archived otherwise", async () => {
    const w = await world();
    await w.approved(GUEST, "type_guest");
    const token = await w.owner();
    expect((await w.call("DELETE", "/api/admin/license-types/type_guest", undefined, { token })).body).toEqual({ archived: true });
    expect((await w.call("DELETE", "/api/admin/license-types/type_deal", undefined, { token })).body).toEqual({ archived: false });
    const types = (await w.call<LicenseType[]>("GET", "/api/admin/license-types", undefined, { token })).body;
    expect(types.map((t) => [t.id, t.archived])).toEqual([["type_guest", true], ["type_business", false]]);
    // An owner who deletes every type keeps an empty list: the three defaults do not come back.
    await w.call("DELETE", "/api/admin/license-types/type_business", undefined, { token });
    await w.app.sweep();
    expect((await w.call<LicenseType[]>("GET", "/api/admin/license-types", undefined, { token: await w.owner() })).body).toHaveLength(1);
  });
});

describe("how long a license lasts", () => {
  it("counts from the holder's first sign-in when its type says so", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    expect((await license(w, id)).license).toMatchObject({ status: "issued", activatedAt: null, expiresAt: null, activateBy: new Date(w.now() + 30 * DAY).toISOString() });
    w.advance(5 * DAY);
    const { me } = await w.signIn(GUEST);
    expect(me.license).toMatchObject({ status: "active", expiresAt: new Date(w.now() + 14 * DAY).toISOString() });
    expect((await license(w, id)).license).toMatchObject({ status: "active", activatedAt: new Date(w.now()).toISOString() });
  });

  it("counts from the day it is issued when its type says that instead", async () => {
    const w = await world();
    const issuedAt = w.now();
    const id = await w.approved(GUEST, "type_guest", { starts: "issue", durationDays: 10 });
    w.advance(4 * DAY);
    const { me } = await w.signIn(GUEST);
    expect(me.license).toMatchObject({ expiresAt: new Date(issuedAt + 10 * DAY).toISOString() });
    expect((await license(w, id)).license.status).toBe("active");
  });

  it("opens nothing once its time has run out, even before anything has marked it so", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    const { token } = await w.signIn(GUEST);
    expect((await w.call<{ me: { role: string } }>("GET", "/api/me", undefined, { token })).body.me.role).toBe("guest");
    w.advance(14 * DAY + MINUTE);
    // No sweep has run: the row still says "active".
    expect((await w.db.get("licenses", { id }))?.status).toBe("active");
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token })).body.me).toBeNull();
    expect((await w.call("GET", "/api/portal/room", undefined, { token })).status).toBe(401);
    // Signing in again leads nowhere either, and the address learns nothing from the form.
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: GUEST });
    expect(start.status).toBe(200);
    expect(await w.mailCount(GUEST, "code.signin")).toBe(1);
    expect((await license(w, id)).license.status).toBe("expired");
  });

  it("is marked as ended by the tidy-up, which tells the holder and signs their devices out", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    await w.signIn(GUEST);
    w.advance(14 * DAY + MINUTE);
    await w.app.sweep();
    expect((await w.db.get("licenses", { id }))?.status).toBe("expired");
    expect((await w.lastMail(GUEST, "license.expired"))?.subject).toBe("Your access to NDF Vault has ended");
    expect(await w.db.count("sessions", { license_id: id, revoked_at: null })).toBe(0);
    await w.app.sweep();
    expect(await w.mailCount(GUEST, "license.expired")).toBe(1);
    expect((await license(w, id)).history.map((h) => h.action)).toContain("license.expired");
  });

  it("lapses unused when its holder never comes, without a word to them", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    w.advance(30 * DAY + MINUTE);
    expect((await license(w, id)).license.status).toBe("expired");
    await w.app.sweep();
    expect(await w.mailCount(GUEST, "license.expired")).toBe(0);
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: GUEST });
    expect((await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: "000000" })).body).toMatchObject({ error: "code_wrong" });
  });

  it("reminds the holder before the end, once for each reminder the owner set", async () => {
    const w = await world();
    await w.approved(GUEST, "type_guest");
    await w.signIn(GUEST);
    w.advance(6 * DAY);
    await w.app.sweep();
    expect(await w.mailCount(GUEST, "license.expiring")).toBe(0);
    w.advance(DAY + MINUTE);
    await w.app.sweep();
    await w.app.sweep();
    expect(await w.mailCount(GUEST, "license.expiring")).toBe(1);
    expect((await w.lastMail(GUEST, "license.expiring"))?.subject).toBe("Your access to NDF Vault ends in 7 days");
    w.advance(6 * DAY);
    await w.app.sweep();
    expect(await w.mailCount(GUEST, "license.expiring")).toBe(2);
    expect((await w.lastMail(GUEST, "license.expiring"))?.subject).toBe("Your access to NDF Vault ends in 1 day");
  });

  it("can have no end at all", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest", { durationDays: null, activateWithinDays: null });
    w.advance(400 * DAY);
    const { me } = await w.signIn(GUEST);
    expect(me.license).toMatchObject({ status: "active", expiresAt: null });
    w.advance(400 * DAY);
    expect((await license(w, id)).license.status).toBe("active");
  });
});

describe("changing a license", () => {
  it("more days are added to what remains, and a license that had ended comes back", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    await w.signIn(GUEST);
    const end = w.now() + 14 * DAY;
    const longer = await w.call<License>("POST", `/api/admin/licenses/${id}/extend`, { days: 10 }, { token: await w.owner() });
    expect(longer.body.expiresAt).toBe(new Date(end + 10 * DAY).toISOString());
    expect((await w.lastMail(GUEST, "license.extended"))?.body).toContain("extended until");
    w.advance(30 * DAY);
    await w.app.sweep();
    expect((await license(w, id)).license.status).toBe("expired");
    const revived = await w.call<License>("POST", `/api/admin/licenses/${id}/extend`, { days: 5, notify: false }, { token: await w.owner() });
    expect(revived.body).toMatchObject({ status: "active", expiresAt: new Date(w.now() + 5 * DAY).toISOString() });
    expect((await w.signIn(GUEST)).me.license).toMatchObject({ status: "active" });
  });

  it("an end date can be set, or removed", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    const until = new Date(w.now() + 100 * DAY).toISOString();
    const token = await w.owner();
    // Not yet used: the date holds whenever the first sign-in comes.
    expect((await w.call<License>("POST", `/api/admin/licenses/${id}/extend`, { until }, { token })).body).toMatchObject({ expiresAt: until, status: "issued" });
    w.advance(3 * DAY);
    expect((await w.signIn(GUEST)).me.license).toMatchObject({ expiresAt: until });
    expect((await w.call<License>("POST", `/api/admin/licenses/${id}/extend`, { until: null }, { token: await w.owner() })).body.expiresAt).toBeNull();
    expect((await w.call("POST", `/api/admin/licenses/${id}/extend`, { until: "2020-01-01T00:00:00.000Z" }, { token: await w.owner() })).status).toBe(400);
    expect((await w.call("POST", `/api/admin/licenses/${id}/extend`, { days: 0 }, { token: await w.owner() })).status).toBe(400);
  });

  it("more days for a license nobody has used yet make it last longer once it starts", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    await w.call("POST", `/api/admin/licenses/${id}/extend`, { days: 6 }, { token: await w.owner() });
    expect((await license(w, id)).license).toMatchObject({ status: "issued", durationDays: 20, expiresAt: null, activateBy: null });
    expect((await w.signIn(GUEST)).me.license).toMatchObject({ expiresAt: new Date(w.now() + 20 * DAY).toISOString() });
  });

  it("suspending puts the holder out at once, and resuming lets them back", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    const guest = await w.signIn(GUEST);
    const token = await w.owner();
    const suspended = await w.call<License>("POST", `/api/admin/licenses/${id}/suspend`, { reason: "Under review", notify: true, tellReason: true }, { token });
    expect(suspended.body).toMatchObject({ status: "suspended", reason: "Under review", devices: 0 });
    expect((await w.lastMail(GUEST, "license.suspended"))?.body).toContain("> Under review");
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest.token })).status).toBe(401);
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: GUEST });
    expect((await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: "000000" })).body).toMatchObject({ error: "code_wrong" });
    expect((await w.call("POST", `/api/admin/licenses/${id}/suspend`, {}, { token })).status).toBe(409);

    expect((await w.call<License>("POST", `/api/admin/licenses/${id}/resume`, {}, { token })).body).toMatchObject({ status: "active", reason: "" });
    expect((await w.signIn(GUEST)).me.role).toBe("guest");
    expect((await w.call("POST", `/api/admin/licenses/${id}/resume`, {}, { token })).status).toBe(409);
  });

  it("withdrawing is final, and says nothing to the holder unless the owner chooses to", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    const guest = await w.signIn(GUEST);
    const token = await w.owner();
    expect((await w.call<License>("POST", `/api/admin/licenses/${id}/revoke`, { reason: "Deal closed" }, { token })).body).toMatchObject({ status: "revoked", revokedAt: new Date(w.now()).toISOString() });
    expect(await w.mailCount(GUEST, "license.revoked")).toBe(0);
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token: guest.token })).body.me).toBeNull();
    expect((await w.call("POST", `/api/admin/licenses/${id}/extend`, { days: 5 }, { token })).status).toBe(409);
    expect((await w.call("POST", `/api/admin/licenses/${id}/resume`, {}, { token })).status).toBe(409);
    expect((await w.call("POST", `/api/admin/licenses/${id}/revoke`, {}, { token })).status).toBe(409);
  });

  it("its terms can be changed for one person, with the change on record", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    const token = await w.owner();
    const edited = await w.call<License>("PUT", `/api/admin/licenses/${id}`, { terms: { level: 2, maxDevices: 1 }, note: "Upgraded after the call." }, { token });
    expect(edited.body).toMatchObject({ level: 2, maxDevices: 1, note: "Upgraded after the call.", protection: "view" });
    const entry = (await w.db.find("events", { action: "license.changed" }))[0];
    expect(JSON.parse(entry.detail)).toEqual({ changed: "level,maxDevices" });
    expect((await w.call("PUT", `/api/admin/licenses/${id}`, { terms: { level: 7 } }, { token })).status).toBe(400);
    expect((await w.signIn(GUEST)).me.license).toMatchObject({ level: 2 });
  });

  it("the owner can send a reminder by hand, when there is something to remind about", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    expect((await w.call("POST", `/api/admin/licenses/${id}/remind`, {}, { token: await w.owner() })).status).toBe(409);
    await w.signIn(GUEST);
    expect((await w.call("POST", `/api/admin/licenses/${id}/remind`, {}, { token: await w.owner() })).body).toEqual({ sent: true });
    expect((await w.lastMail(GUEST, "license.expiring"))?.subject).toBe("Your access to NDF Vault ends in 14 days");
  });
});

describe("issuing without a request", () => {
  it("gives a license straight to an address, and tells its holder", async () => {
    const w = await world();
    const reply = await issue(w, { mode: "email", typeId: "type_business", email: "Agent@Agency.TEST", name: "Sam Agent", company: "Agency", message: "As discussed.", lang: "fr" });
    expect(reply.body.keys).toEqual([]);
    expect(reply.body.licenses[0]).toMatchObject({ email: "agent@agency.test", holderName: "Sam Agent", level: 2, status: "issued", byKey: false });
    const mail = await w.lastMail("agent@agency.test", "license.issued");
    expect(mail?.subject).toBe("Un accès au Coffre NFD vous a été accordé");
    expect(mail?.body).toContain("> As discussed.");
    expect(mail?.body).toContain("Licence : Affaires");
    const { me } = await w.signIn("agent@agency.test");
    expect(me).toMatchObject({ role: "guest", stage: "agreements", license: { level: 2 } });
    expect((me.agreements as { kind: string }[]).map((a) => a.kind)).toEqual(["terms", "nda"]);
  });

  it("can stay quiet, and refuses a blocked person", async () => {
    const w = await world();
    await issue(w, { mode: "email", typeId: "type_guest", email: GUEST, notify: false });
    expect(await w.mailCount(GUEST)).toBe(0);
    expect((await issue(w, { mode: "email", typeId: "type_guest", email: "nope" })).body).toMatchObject({ fields: { email: "email" } });
    expect((await issue(w, { mode: "email", typeId: "nope", email: GUEST })).body).toMatchObject({ fields: { typeId: "choice" } });
    await w.signIn(GUEST);
    const token = await w.owner();
    const person = (await w.call<{ id: string; email: string }[]>("GET", "/api/admin/people", undefined, { token })).body.find((p) => p.email === GUEST)!;
    await w.call("PUT", `/api/admin/people/${person.id}`, { blocked: true }, { token });
    expect((await issue(w, { mode: "email", typeId: "type_guest", email: GUEST })).status).toBe(409);
  });

  it("signs a person in under their best license when they hold several", async () => {
    const w = await world();
    await issue(w, { mode: "email", typeId: "type_guest", email: GUEST, notify: false });
    await issue(w, { mode: "email", typeId: "type_deal", email: GUEST, notify: false });
    const { me } = await w.signIn(GUEST);
    expect(me.license).toMatchObject({ level: 3 });
    // Only the license used was started; the other one waits.
    const all = (await w.call<License[]>("GET", "/api/admin/licenses", undefined, { token: await w.owner() })).body;
    expect(all.map((l) => [l.level, l.status]).sort()).toEqual([[1, "issued"], [3, "active"]]);
  });
});

describe("license keys", () => {
  it("are shown once, kept only as a hash, and open the room to whoever redeems them with a proven address", async () => {
    const w = await world();
    const made = await issue(w, { mode: "key", typeId: "type_guest", count: 3, note: "Handed out at the market." });
    expect(made.body.keys).toHaveLength(3);
    expect(new Set(made.body.keys).size).toBe(3);
    expect(made.body.licenses.every((l) => l.byKey && l.email === null && l.keyHint?.length === 5)).toBe(true);
    const key = made.body.keys[0];
    expect(JSON.stringify(await w.db.find("licenses"))).not.toContain(key);
    expect(JSON.stringify((await w.call("GET", "/api/admin/licenses", undefined, { token: await w.owner() })).body)).not.toContain(key);

    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/redeem", { key: key.toLowerCase(), email: "New@Guest.test", name: "New Guest", company: "Indie" });
    expect(start.status).toBe(200);
    expect((await w.lastMail("new@guest.test"))?.kind).toBe("code.redeem");
    const verify = await w.call<{ me: Record<string, unknown> }>("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: await w.code("new@guest.test") });
    expect(verify.body.me).toMatchObject({ role: "guest", person: { email: "new@guest.test", name: "New Guest", company: "Indie" }, license: { status: "active", level: 1 } });
    const mine = (await w.call<License[]>("GET", "/api/admin/licenses", undefined, { token: await w.owner() })).body.find((l) => l.email === "new@guest.test")!;
    expect(mine).toMatchObject({ byKey: false, holderName: "New Guest", status: "active" });
    // From then on the holder signs in like anyone, with a code.
    expect((await w.signIn("new@guest.test")).me.role).toBe("guest");
  });

  it("a key works for one person only", async () => {
    const w = await world();
    const [key] = (await issue(w, { mode: "key", typeId: "type_guest" })).body.keys;
    const a = await w.call<{ challengeId: string }>("POST", "/api/auth/redeem", { key, email: "a@x.test", name: "Person A" });
    const b = await w.call<{ challengeId: string }>("POST", "/api/auth/redeem", { key, email: "b@x.test", name: "Person B" }, { ip: "10.3.0.2" });
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await w.call("POST", "/api/auth/verify", { challengeId: a.body.challengeId, code: await w.code("a@x.test") })).status).toBe(200);
    // The second person typed a good code for their address, but the key is taken.
    expect((await w.call("POST", "/api/auth/verify", { challengeId: b.body.challengeId, code: await w.code("b@x.test") }, { ip: "10.3.0.2" })).body).toMatchObject({ error: "key_invalid" });
    expect((await w.call("POST", "/api/auth/redeem", { key, email: "c@x.test", name: "Person C" })).body).toMatchObject({ error: "key_invalid" });
  });

  it("is not redeemed with a throwaway address, and stays free for a real one", async () => {
    const w = await world();
    const [key] = (await issue(w, { mode: "key", typeId: "type_guest" })).body.keys;
    const throwaway = await w.call("POST", "/api/auth/redeem", { key, email: "a@euploading.com", name: "Person A" });
    expect(throwaway.status).toBe(400);
    expect(throwaway.body).toMatchObject({ error: "invalid", fields: { email: "disposable" } });
    expect(await w.mailCount("a@euploading.com")).toBe(0);
    expect((await w.call("POST", "/api/auth/redeem", { key, email: "a@x.test", name: "Person A" })).status).toBe(200);
  });

  it("refuses a key that does not exist, was withdrawn or is past its deadline, always in the same words", async () => {
    const w = await world();
    const made = (await issue(w, { mode: "key", typeId: "type_guest", count: 2 })).body;
    await w.call("POST", `/api/admin/licenses/${made.licenses[0].id}/revoke`, {}, { token: await w.owner() });
    const tries = [
      { key: "NDF5-AAAAA-BBBBB-CCCCC" },
      { key: "not a key" },
      { key: made.keys[0] },
    ];
    for (const t of tries) expect((await w.call("POST", "/api/auth/redeem", { ...t, email: "a@x.test", name: "Person A" })).body, t.key).toEqual({ error: "key_invalid", message: "key_invalid" });
    w.advance(30 * DAY + MINUTE);
    expect((await w.call("POST", "/api/auth/redeem", { key: made.keys[1], email: "a@x.test", name: "Person A" })).body).toMatchObject({ error: "key_invalid" });
    expect((await w.call("POST", "/api/auth/redeem", { key: made.keys[1], email: OWNER, name: "The owner" })).body).toMatchObject({ error: "key_invalid" });
  });

  it("slows down someone trying keys, and can be turned off altogether", async () => {
    const w = await world();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await w.call("POST", "/api/auth/redeem", { key: `NDF5-AAAAA-BBBBB-CCC${String(i).padStart(2, "0")}`, email: "a@x.test", name: "Person A" })).status);
    expect(statuses.filter((s) => s === 400)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(2);
    await settings(w, (s) => void (s.entrance.keysEnabled = false));
    expect((await w.call("POST", "/api/auth/redeem", { key: "NDF5-AAAAA-BBBBB-CCCCC", email: "a@x.test", name: "Person A" }, { ip: "10.4.0.1" })).body).toMatchObject({ error: "closed" });
  });
});

describe("devices", () => {
  it("one device too many signs the oldest out", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    const first = await w.signIn(GUEST);
    w.advance(MINUTE);
    const second = await w.signIn(GUEST);
    w.advance(MINUTE);
    const third = await w.signIn(GUEST);
    const alive = async (token: string) => (await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token })).body.me !== null;
    expect([await alive(first.token), await alive(second.token), await alive(third.token)]).toEqual([false, true, true]);
    expect((await license(w, id)).license.devices).toBe(2);
  });

  it("or is refused, when the owner prefers that", async () => {
    const w = await world();
    await settings(w, (s) => void (s.licenses.onDeviceLimit = "refuse"));
    await w.approved(GUEST, "type_deal");
    const first = await w.signIn(GUEST);
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: GUEST });
    expect((await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: await w.code(GUEST) })).body).toMatchObject({ error: "device_limit" });
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token: first.token })).body.me).not.toBeNull();
  });

  it("a guest sees their devices and can sign another one out; so can the owner", async () => {
    const w = await world();
    const id = await w.approved(GUEST, "type_guest");
    const first = await w.signIn(GUEST);
    w.advance(MINUTE);
    const second = await w.signIn(GUEST);
    await w.call("POST", "/api/portal/agreements", { versions: { terms: "sample", nda: "sample" } }, { token: second.token });
    const list = (await w.call<{ id: string; current: boolean; label: string }[]>("GET", "/api/portal/devices", undefined, { token: second.token })).body;
    expect(list.map((d) => [d.current, d.label])).toEqual([[true, "Chrome · Windows"], [false, "Chrome · Windows"]]);
    // What names a device to its owner is not what identifies the session to the server.
    const sessionIds = (await w.db.find("sessions")).map((s) => s.id);
    expect(list.every((d) => !sessionIds.includes(d.id))).toBe(true);
    await w.call("POST", "/api/portal/devices/end", { deviceId: list[1].id }, { token: second.token });
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token: first.token })).body.me).toBeNull();
    expect((await w.call("POST", `/api/admin/licenses/${id}/devices/end`, {}, { token: await w.owner() })).body).toEqual({ ended: 1 });
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token: second.token })).body.me).toBeNull();
  });

  it("a guest's session ends after the idle time of their license", async () => {
    const w = await world();
    await w.approved(GUEST, "type_guest", { idleMinutes: 10 });
    const { token } = await w.signIn(GUEST);
    w.advance(9 * MINUTE);
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token })).body.me).not.toBeNull();
    w.advance(11 * MINUTE);
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token })).body.me).toBeNull();
  });
});

describe("agreements", () => {
  it("stand between a guest and the room until they are accepted, in the version in force", async () => {
    const w = await world();
    await w.approved(GUEST, "type_business");
    const { token, me } = await w.signIn(GUEST);
    expect(me.stage).toBe("agreements");
    expect((await w.call("GET", "/api/portal/room", undefined, { token })).status).toBe(403);
    expect((await w.call("POST", "/api/portal/questions", { subject: "Hello", body: "A question." }, { token })).status).toBe(403);
    // Accepting a text other than the one shown accepts nothing.
    expect((await w.call("POST", "/api/portal/agreements", { versions: { terms: "old", nda: "sample" } }, { token })).status).toBe(409);
    const accepted = await w.call<{ me: { stage: string } }>("POST", "/api/portal/agreements", { versions: { terms: "sample", nda: "sample" } }, { token });
    expect(accepted.body.me.stage).toBe("ready");
    expect((await w.call("GET", "/api/portal/room", undefined, { token })).status).toBe(200);
    const log = await w.db.find("events", { action: "agreement.accepted" });
    expect(log.map((e) => [e.target_id, JSON.parse(e.detail).version])).toEqual([["terms", "sample"], ["nda", "sample"]]);
  });

  it("are asked again when the owner publishes a new version", async () => {
    const w = await world();
    await w.approved(GUEST, "type_guest");
    const { token } = await w.signIn(GUEST);
    await w.call("POST", "/api/portal/agreements", { versions: { terms: "sample", nda: "sample" } }, { token });
    expect((await w.call("GET", "/api/portal/room", undefined, { token })).status).toBe(200);
    await settings(w, (s) => {
      s.agreements.terms = { version: "2027-01", title: { en: "Terms of access", fr: "" }, text: { en: "The real terms.", fr: "" } };
    });
    expect((await w.call("GET", "/api/portal/room", undefined, { token })).status).toBe(403);
    const me = (await w.call<{ me: { stage: string; agreements: { version: string; text: { en: string } }[] } }>("GET", "/api/me", undefined, { token })).body.me;
    expect(me).toMatchObject({ stage: "agreements", agreements: [{ version: "2027-01", text: { en: "The real terms." } }] });
  });
});

describe("what a license and a request are called", () => {
  it("a license's number says the day it was issued, with nothing between year, month and day, then one hyphen and four characters drawn at random: never a place in a series", async () => {
    const w = await world();
    // (The owner signs in again when hours have gone by: a session left idle ends.)
    const issue = async (count: number) => (await w.call<{ licenses: { number: string }[] }>("POST", "/api/admin/licenses", { mode: "key", typeId: "type_guest", count }, { token: await w.owner() })).body.licenses.map((l) => l.number);
    // The test's clock reads 2026-11-28, 15:00 in Greenwich: the same day where the owner is.
    const issued = await issue(10);
    for (const number of issued) expect(number).toMatch(/^NDF5-L-20261128-[0-9A-HJKMNP-TV-Z]{4}$/);
    // All different, and nothing after the day counts: the ten are not in the order they were made.
    expect(new Set(issued).size).toBe(10);
    expect(issued).not.toEqual([...issued].sort());
    // The day is the owner's day. At 9 in the evening in Quebec it is already tomorrow in Greenwich: the number says today.
    w.advance(11 * 3_600_000);
    expect(new Date(w.now()).toISOString()).toMatch(/^2026-11-29T02/);
    expect((await issue(1))[0]).toMatch(/^NDF5-L-20261128-/);
    w.advance(4 * 3_600_000);
    expect((await issue(1))[0]).toMatch(/^NDF5-L-20261129-/);
    // One hyphen before the four characters, and none inside the day.
    expect(issued[0].replace(/^NDF5-L-/, "").split("-")).toHaveLength(2);
    // Nothing in the store counts licenses.
    expect((await w.db.find("counters")).filter((c) => c.key.startsWith("seq:"))).toEqual([]);
  });

  it("a request's reference has the same form: the day it was received, one hyphen, four characters drawn at random", async () => {
    const w = await world();
    const first = await w.apply();
    const second = await w.apply();
    for (const reference of [first.reference, second.reference]) expect(reference).toMatch(/^R-20261128-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(first.reference).not.toBe(second.reference);
  });

  it("draws again when chance gives a number already taken that day", async () => {
    const w = await world();
    const token = await w.owner();
    // Every draw gives the same four characters at first: the second license must still get a number of its own.
    const real = crypto.getRandomValues.bind(crypto);
    let rigged = 0;
    crypto.getRandomValues = ((array: Uint8Array) => (array.length === 3 && rigged++ < 3 ? array.fill(7) : real(array))) as typeof crypto.getRandomValues;
    try {
      const a = (await w.call<{ licenses: { number: string }[] }>("POST", "/api/admin/licenses", { mode: "email", typeId: "type_guest", email: "a@studio.test", notify: false }, { token })).body.licenses[0].number;
      const b = (await w.call<{ licenses: { number: string }[] }>("POST", "/api/admin/licenses", { mode: "email", typeId: "type_guest", email: "b@studio.test", notify: false }, { token })).body.licenses[0].number;
      expect(a).not.toBe(b);
      expect(rigged).toBeGreaterThanOrEqual(3);
    } finally {
      crypto.getRandomValues = real;
    }
  });
});
