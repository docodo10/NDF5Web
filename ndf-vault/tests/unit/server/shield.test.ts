import { describe, expect, it } from "vitest";
import type { AccessSettings, PortalRoom, PublicInfo } from "@/access/contract";
import { sha256Bytes } from "@/server/crypto";
import { OWNER, world, type World } from "./helpers";

/**
 * The protections the owner can turn on beyond the ordinary ones: closing
 * the room at once, saying where guests may come from, tying a session to
 * the browser that opened it, a ceiling on documents per day, and a word to
 * the person whose access is used from a browser never seen.
 */
const GUEST = "guest@studio.test";

async function secure(w: World, change: (s: AccessSettings["security"]) => void): Promise<void> {
  const token = await w.owner();
  const current = (await w.call<AccessSettings>("GET", "/api/admin/settings", undefined, { token })).body;
  change(current.security);
  const reply = await w.call("PUT", "/api/admin/settings", current, { token });
  if (reply.status !== 200) throw new Error(JSON.stringify(reply.body));
}

async function guestIn(w: World, options: { country?: string } = {}): Promise<string> {
  await w.approved(GUEST);
  const { token } = await w.signIn(GUEST, options);
  await w.call("POST", "/api/portal/agreements", { versions: { terms: "sample", nda: "sample" } }, { token, ...options });
  return token;
}

const FORM = { email: "new@studio.test", name: "New Person", company: "Studio", title: "VP", category: "studio", message: "We would like to review the saga overview.", referral: "", invitationCode: "", answers: {}, lang: "en", website: "", elapsedMs: 8000 };

describe("closing the room at once", () => {
  it("puts every guest out, takes no request and no key, and lets the owner keep working", async () => {
    const w = await world();
    const guest = await guestIn(w);
    const key = (await w.call<{ keys: string[] }>("POST", "/api/admin/licenses", { mode: "key", typeId: "type_guest" }, { token: await w.owner() })).body.keys[0];
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest })).status).toBe(200);

    await secure(w, (s) => void (s.lockdown = true));
    expect((await w.call<PublicInfo>("GET", "/api/public", undefined, { token: null })).body.locked).toBe(true);
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest })).status).toBe(401);
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token: guest })).body.me).toBeNull();
    expect((await w.call("POST", "/api/apply", FORM, { token: null })).body).toMatchObject({ error: "closed" });
    expect((await w.call("POST", "/api/auth/redeem", { key, email: "k@studio.test", name: "Key Holder" }, { token: null })).body).toMatchObject({ error: "closed" });
    // Asking for a code answers as it always does, so that it says nothing about who has access; but no code goes out.
    const before = await w.mailCount(GUEST, "code.signin");
    expect((await w.call("POST", "/api/auth/start", { email: GUEST }, { token: null })).status).toBe(200);
    expect(await w.mailCount(GUEST, "code.signin")).toBe(before);
    // The owner is not shut out of their own room.
    expect((await w.call("GET", "/api/admin/overview", undefined, { token: await w.owner() })).status).toBe(200);

    // Opening again lets the same guests back, with the same session: nothing was taken from them.
    await secure(w, (s) => void (s.lockdown = false));
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest })).status).toBe(200);
  });
});

describe("where guests may come from", () => {
  it("lets in only the countries listed, or all but those listed, and never holds the owner to it", async () => {
    const w = await world();
    const guest = await guestIn(w, { country: "CA" });
    await secure(w, (s) => {
      s.countryMode = "allow";
      s.countries = ["ca", "US", "not a country", "CA"];
    });
    const kept = (await w.call<AccessSettings>("GET", "/api/admin/settings", undefined, { token: await w.owner() })).body.security.countries;
    expect(kept).toEqual(["CA", "US"]);
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest, country: "CA" })).status).toBe(200);
    // The same session, carried somewhere else, opens nothing there.
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest, country: "FR" })).status).toBe(401);
    // Nor when the place is not known: a list of places allowed means these and no other.
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest })).status).toBe(401);
    expect((await w.call("POST", "/api/apply", FORM, { token: null, country: "FR" })).body).toMatchObject({ error: "closed" });
    expect((await w.call("POST", "/api/apply", FORM, { token: null, country: "US" })).status).toBe(200);
    expect((await w.call("GET", "/api/admin/overview", undefined, { token: await w.owner(), country: "FR" })).status).toBe(200);

    await secure(w, (s) => {
      s.countryMode = "block";
      s.countries = ["FR"];
    });
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest, country: "FR" })).status).toBe(401);
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest, country: "DE" })).status).toBe(200);
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest })).status).toBe(200);
  });

  it("can refuse guests who come through the Tor network", async () => {
    const w = await world();
    const guest = await guestIn(w);
    const tor = { token: guest, headers: { "cf-ipcountry": "T1" } };
    expect((await w.call("GET", "/api/portal/room", undefined, tor)).status).toBe(200);
    await secure(w, (s) => void (s.blockTor = true));
    expect((await w.call("GET", "/api/portal/room", undefined, tor)).status).toBe(401);
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest })).status).toBe(200);
  });
});

describe("a session and the browser that opened it", () => {
  it("ends when it is used from another kind of browser, and the owner is alerted", async () => {
    const w = await world();
    const guest = await guestIn(w);
    const elsewhere = { token: guest, headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15" } };
    expect((await w.call("GET", "/api/portal/room", undefined, elsewhere)).status).toBe(401);
    expect(await w.db.count("events", { action: "alert.session_moved" })).toBe(1);
    // It is ended for good: the copy and the original both stop working.
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest })).status).toBe(401);
    expect((await w.lastMail(OWNER, "owner.alert"))?.subject).toContain("Session used from a browser other than the one that opened it");
  });

  it("is left alone when the owner turned that off", async () => {
    const w = await world();
    await secure(w, (s) => void (s.bindSession = false));
    const guest = await guestIn(w);
    expect((await w.call("GET", "/api/portal/room", undefined, { token: guest, headers: { "user-agent": "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0" } })).status).toBe(200);
  });
});

describe("a ceiling on documents in a day", () => {
  it("stops a license at the number the owner set, tells the owner once, and starts again the next day", async () => {
    const w = await world();
    const token = await w.owner();
    await w.call("PUT", "/api/admin/folders", { folders: [{ id: "root", parentId: null, name: "Room", code: "", index: "", sort: 0 }] }, { token });
    const data = new TextEncoder().encode("content").buffer as ArrayBuffer;
    await w.call("PUT", "/api/admin/documents/d1", { folderId: "root", name: "Doc", ext: "txt", kind: "txt", mime: "text/plain", size: data.byteLength, sha256: await sha256Bytes(data), pages: 1, level: 1, protection: "view" }, { token });
    await w.call("PUT", "/api/admin/documents/d1/content", undefined, { token, raw: data });
    await secure(w, (s) => void (s.maxOpensPerDay = 3));
    const guest = await guestIn(w);
    expect((await w.call<PortalRoom>("GET", "/api/portal/room", undefined, { token: guest })).body.documents).toHaveLength(1);
    const open = () => w.call("GET", "/api/portal/documents/d1/content", undefined, { token: guest });
    for (let i = 0; i < 3; i++) expect((await open()).status).toBe(200);
    expect((await open()).status).toBe(429);
    expect((await open()).status).toBe(429);
    expect(await w.db.count("events", { action: "alert.open_cap" })).toBe(1);
    w.advance(24 * 3_600_000);
    const again = await w.signIn(GUEST);
    expect((await w.call("GET", "/api/portal/documents/d1/content", undefined, { token: again.token })).status).toBe(200);
  });
});

describe("a sign-in from a browser never seen", () => {
  // As on the real server: sessions travel in cookies, which is what tells one browser from another.
  const real = () => world({ config: { allowBearer: false } });
  const cookies = (reply: { headers: Headers }) => reply.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  async function signIn(w: World, email: string, jar = ""): Promise<string> {
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email }, { token: null, headers: jar ? { cookie: jar } : {} });
    const verify = await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: await w.code(email) }, { token: null, headers: jar ? { cookie: jar } : {} });
    expect(verify.status).toBe(200);
    return cookies(verify);
  }

  it("is told to the person by email, but not for their first sign-in nor from a browser they used before", async () => {
    const w = await real();
    // The owner signs in for the first time, and approves a guest. (No second step in this room: the point here is the browser.)
    const ownerJar = await signIn(w, OWNER);
    expect(await w.mailCount(OWNER, "signin.new_device")).toBe(0);
    await w.call("POST", "/api/admin/licenses", { mode: "email", typeId: "type_guest", email: GUEST, name: "Guest" }, { token: null, headers: { cookie: ownerJar } });

    const first = await signIn(w, GUEST);
    expect(await w.mailCount(GUEST, "signin.new_device")).toBe(0);
    // The same browser again: it carries the mark of having signed in before.
    await signIn(w, GUEST, first);
    expect(await w.mailCount(GUEST, "signin.new_device")).toBe(0);
    // Another browser, with nothing: the person is told, and it is on record.
    await signIn(w, GUEST);
    expect(await w.mailCount(GUEST, "signin.new_device")).toBe(1);
    expect((await w.lastMail(GUEST, "signin.new_device"))?.body).toContain("reply to this message right away");
    expect(await w.db.count("events", { action: "auth.new_browser" })).toBe(1);
    // The owner too, when theirs is used from elsewhere.
    await signIn(w, OWNER);
    expect(await w.mailCount(OWNER, "signin.new_device")).toBe(1);
  });

  it("says nothing when the owner turned the notice off", async () => {
    const w = await real();
    const ownerJar = await signIn(w, OWNER);
    const settings = (await w.call<AccessSettings>("GET", "/api/admin/settings", undefined, { token: null, headers: { cookie: ownerJar } })).body;
    settings.security.notifyNewDevice = false;
    expect((await w.call("PUT", "/api/admin/settings", settings, { token: null, headers: { cookie: ownerJar } })).status).toBe(200);
    await signIn(w, OWNER);
    expect(await w.mailCount(OWNER, "signin.new_device")).toBe(0);
  });
});
