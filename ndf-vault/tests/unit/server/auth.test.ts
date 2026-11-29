import { describe, expect, it } from "vitest";
import { CSRF_HEADER } from "@/access/contract";
import { normalizeLicenseKey, randomDigits, randomLicenseKey, sameText, seal, totpAt, totpCounter, totpVerify, unseal } from "@/server/crypto";
import { DAY, MINUTE, OWNER, world } from "./helpers";

describe("the building blocks", () => {
  it("computes the authenticator codes of the published test vectors", async () => {
    // RFC 6238, appendix B, SHA-1, the secret "12345678901234567890" in base 32; the last six of its eight digits.
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(await totpAt(secret, Math.floor(59 / 30))).toBe("287082");
    expect(await totpAt(secret, Math.floor(1111111109 / 30))).toBe("081804");
    expect(await totpAt(secret, Math.floor(20000000000 / 30))).toBe("353130");
  });

  it("accepts an authenticator code one step either side, and never one already used", async () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const now = 1_700_000_000_000;
    const counter = totpCounter(now);
    expect(await totpVerify(secret, await totpAt(secret, counter), now, 0)).toBe(counter);
    expect(await totpVerify(secret, await totpAt(secret, counter - 1), now, 0)).toBe(counter - 1);
    expect(await totpVerify(secret, await totpAt(secret, counter + 1), now, 0)).toBe(counter + 1);
    expect(await totpVerify(secret, await totpAt(secret, counter - 2), now, 0)).toBeNull();
    expect(await totpVerify(secret, await totpAt(secret, counter), now, counter)).toBeNull();
    expect(await totpVerify(secret, "12345", now, 0)).toBeNull();
    expect(await totpVerify(secret, "abcdef", now, 0)).toBeNull();
  });

  it("makes codes of digits only, license keys that survive being retyped, and seals only its own secret opens", async () => {
    expect(randomDigits(6)).toMatch(/^\d{6}$/);
    const key = randomLicenseKey();
    expect(key).toMatch(/^NDF5-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(normalizeLicenseKey(key.toLowerCase().replace(/-/g, " "))).toBe(key);
    expect(normalizeLicenseKey(key.replace(/0/g, "O").replace(/1/g, "l"))).toBe(key);
    expect(normalizeLicenseKey("NDF5-ABC")).toBeNull();
    const sealed = await seal("a".repeat(40), "totp", "secret text");
    expect(sealed).not.toContain("secret text");
    expect(await unseal("a".repeat(40), "totp", sealed)).toBe("secret text");
    expect(await unseal("b".repeat(40), "totp", sealed)).toBeNull();
    expect(await unseal("a".repeat(40), "other", sealed)).toBeNull();
    expect(sameText("abc", "abc")).toBe(true);
    expect(sameText("abc", "abd")).toBe(false);
    expect(sameText("abc", "abcd")).toBe(false);
  });
});

describe("the gates every request goes through", () => {
  it("refuses a change that does not carry the header a page on another site cannot set", async () => {
    const w = await world();
    const reply = await w.app.handle(new Request("https://vault.test/api/auth/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: OWNER }) }));
    expect(reply.status).toBe(403);
    expect(await w.mailCount(OWNER)).toBe(0);
  });

  it("refuses a change that says it comes from another site", async () => {
    const w = await world();
    const reply = await w.call("POST", "/api/auth/start", { email: OWNER }, { headers: { origin: "https://evil.test" } });
    expect(reply.status).toBe(403);
    expect((await w.call("POST", "/api/auth/start", { email: OWNER }, { headers: { origin: "https://vault.test" } })).status).toBe(200);
  });

  it("refuses what is not JSON, what is not an object, and what is too large", async () => {
    const w = await world();
    const post = (body: string, type = "application/json") => w.app.handle(new Request("https://vault.test/api/auth/start", { method: "POST", headers: { "content-type": type, [CSRF_HEADER]: "1" }, body }));
    expect((await post("email=a", "application/x-www-form-urlencoded")).status).toBe(415);
    expect((await post("{not json")).status).toBe(400);
    expect((await post("[1,2]")).status).toBe(400);
    expect((await post(JSON.stringify({ email: "a".repeat(300_000) }))).status).toBe(413);
  });

  it("answers an unknown address with 404, a wrong method with 405, and never says what broke inside", async () => {
    const w = await world();
    expect((await w.call("GET", "/api/nope")).status).toBe(404);
    expect((await w.call("GET", "/api/apply")).status).toBe(405);
    expect((await w.call("GET", "/elsewhere")).status).toBe(404);
    const broken = await world({ db: new Proxy({}, { get: () => () => Promise.reject(new Error("SQLITE_CORRUPT: secret detail")) }) as never });
    const original = console.error;
    console.error = () => {};
    const reply = await broken.call("GET", "/api/public");
    console.error = original;
    expect(reply.status).toBe(500);
    expect(JSON.stringify(reply.body)).not.toContain("SQLITE");
  });

  it("marks every answer as not to be kept, and sets a cookie scripts cannot read", async () => {
    const w = await world();
    expect((await w.call("GET", "/api/public")).headers.get("cache-control")).toBe("no-store");
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: OWNER });
    const verify = await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: await w.code(OWNER) });
    const [cookie, known] = verify.headers.getSetCookie();
    expect(cookie).toMatch(/^__Host-ndfv=[a-z0-9]{40,}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
    // A second one tells this browser apart from a stranger's the next time a code is asked for. It opens nothing, and scripts cannot read it either.
    expect(known).toMatch(/^__Host-ndfv-known=[a-f0-9]{24}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
    expect((await w.call("GET", "/api/admin/overview", undefined, { token: null, headers: { cookie: known.split(";")[0] } })).status).toBe(401);
  });

  it("reads the session from the cookie, and from a header only where that is allowed", async () => {
    const w = await world({ config: { allowBearer: false } });
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: OWNER });
    const verify = await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: await w.code(OWNER) });
    const token = (verify.headers.get("set-cookie") ?? "").match(/=([^;]+)/)![1];
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token })).body.me).toBeNull();
    expect((await w.call<{ me: { role: string } }>("GET", "/api/me", undefined, { headers: { cookie: `other=1; __Host-ndfv=${token}` } })).body.me.role).toBe("owner");
  });
});

describe("signing in with a code", () => {
  it("lets the owner in with the code mailed to the owner's address", async () => {
    const w = await world();
    const { token, me } = await w.signIn(OWNER);
    expect(me).toMatchObject({ role: "owner", stage: "ready", person: { email: OWNER } });
    expect((await w.call("GET", "/api/admin/overview", undefined, { token })).status).toBe(200);
    expect(w.sent.at(-1)).toMatchObject({ to: OWNER, fromName: "NDF Vault" });
  });

  it("answers the same way for an address that opens nothing, and mails no code to it", async () => {
    const w = await world();
    const known = await w.call<{ digits: number }>("POST", "/api/auth/start", { email: OWNER });
    const unknown = await w.call<{ challengeId: string; digits: number }>("POST", "/api/auth/start", { email: "nobody@x.test" });
    expect(unknown.status).toBe(200);
    expect(Object.keys(unknown.body).sort()).toEqual(Object.keys(known.body).sort());
    expect(await w.mailCount("nobody@x.test", "code.signin")).toBe(0);
    // Whatever is typed is wrong, with the same answer as a wrong code for a real address.
    const guess = await w.call("POST", "/api/auth/verify", { challengeId: unknown.body.challengeId, code: "000000" });
    expect(guess.status).toBe(400);
    expect(guess.body).toMatchObject({ error: "code_wrong", attemptsLeft: 4 });
  });

  it("tells an address that it has no access at most once a day, and not at all when the owner turned that off", async () => {
    // Off unless the owner asks for it: it is mail to addresses nobody has proven.
    const silent = await world();
    await silent.call("POST", "/api/auth/start", { email: "nobody@x.test" });
    expect(await silent.mailCount("nobody@x.test")).toBe(0);

    const w = await world();
    const on = (await w.call<Record<string, Record<string, unknown>>>("GET", "/api/admin/settings", undefined, { token: await w.owner() })).body;
    on.security.tellUnknown = true;
    expect((await w.call("PUT", "/api/admin/settings", on, { token: await w.owner() })).status).toBe(200);
    for (let i = 0; i < 3; i++) await w.call("POST", "/api/auth/start", { email: "nobody@x.test" }, { ip: `10.0.0.${i}` });
    // Another spelling of the same mailbox is the same mailbox.
    await w.call("POST", "/api/auth/start", { email: "nobody+again@x.test" }, { ip: "10.0.0.9" });
    expect(await w.mailCount("nobody+again@x.test")).toBe(0);
    expect(await w.mailCount("nobody@x.test", "signin.none")).toBe(1);
    expect((await w.lastMail("nobody@x.test"))?.body).toContain("https://vault.test/#apply");
    w.advance(DAY + MINUTE);
    await w.call("POST", "/api/auth/start", { email: "nobody@x.test" });
    expect(await w.mailCount("nobody@x.test", "signin.none")).toBe(2);

    const quiet = await world();
    const token = await quiet.owner();
    const settings = (await quiet.call<Record<string, Record<string, unknown>>>("GET", "/api/admin/settings", undefined, { token })).body;
    settings.security.tellUnknown = false;
    expect((await quiet.call("PUT", "/api/admin/settings", settings, { token })).status).toBe(200);
    await quiet.call("POST", "/api/auth/start", { email: "nobody@x.test" });
    expect(await quiet.mailCount("nobody@x.test")).toBe(0);
  });

  it("a code is only good with the request that asked for it", async () => {
    const w = await world();
    const first = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: OWNER });
    const code = await w.code(OWNER);
    const other = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: "nobody@x.test" });
    expect((await w.call("POST", "/api/auth/verify", { challengeId: other.body.challengeId, code })).body).toMatchObject({ error: "code_wrong" });
    expect((await w.call("POST", "/api/auth/verify", { challengeId: "ch_made_up", code })).body).toMatchObject({ error: "code_wrong" });
    expect((await w.call("POST", "/api/auth/verify", { challengeId: first.body.challengeId, code })).status).toBe(200);
  });

  it("a code works once", async () => {
    const w = await world();
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: OWNER });
    const code = await w.code(OWNER);
    expect((await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code })).status).toBe(200);
    expect((await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code })).body).toMatchObject({ error: "code_expired" });
  });

  it("a code dies after its few tries, the right answer included, and the owner is told", async () => {
    const w = await world();
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: OWNER });
    const code = await w.code(OWNER);
    const wrong = code === "111111" ? "222222" : "111111";
    for (let left = 4; left >= 0; left--) {
      expect((await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: wrong })).body).toMatchObject({ error: "code_wrong", attemptsLeft: left });
    }
    expect((await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code })).body).toMatchObject({ error: "code_expired" });
    const log = await w.db.find("events", { action: "alert.wrong_codes" });
    expect(log).toHaveLength(1);
    expect((await w.lastMail(OWNER, "owner.alert"))?.subject).toContain("Repeated wrong codes");
  });

  it("tries made at the same moment cannot exceed the limit together", async () => {
    const w = await world();
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: OWNER });
    const replies = await Promise.all(Array.from({ length: 12 }, (_, i) => w.call<{ error: string }>("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: String(100000 + i) })));
    expect(replies.filter((r) => r.body.error === "code_wrong")).toHaveLength(5);
    expect(replies.filter((r) => r.body.error === "code_expired")).toHaveLength(7);
  });

  it("a code is no good after its few minutes", async () => {
    const w = await world();
    const start = await w.call<{ challengeId: string }>("POST", "/api/auth/start", { email: OWNER });
    const code = await w.code(OWNER);
    w.advance(10 * MINUTE + 1000);
    expect((await w.call("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code })).body).toMatchObject({ error: "code_expired" });
  });

  it("never stores a code as it is, and masks it in the record of the message on a real server", async () => {
    const w = await world({ config: { exposeMail: false } });
    await w.call("POST", "/api/auth/start", { email: OWNER });
    const code = w.sent.at(-1)!.text.match(/^\d{6,10}$/m)![0];
    expect(code).toHaveLength(8);
    const stored = JSON.stringify([await w.db.find("challenges"), await w.db.find("mail")]);
    expect(stored).not.toContain(code);
    expect((await w.db.find("mail"))[0].body).toContain("••••••••");
  });

  it("slows down someone who asks for codes over and over, by address and by origin", async () => {
    const w = await world();
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) statuses.push((await w.call("POST", "/api/auth/start", { email: OWNER }, { ip: `10.1.0.${i}` })).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 429, 429]);
    const blocked = await w.call<{ retryAfter: number }>("POST", "/api/auth/start", { email: OWNER }, { ip: "10.1.0.99" });
    expect(blocked.body.retryAfter).toBeGreaterThan(0);
    expect(blocked.headers.get("retry-after")).toBe(String(blocked.body.retryAfter));

    const fromOne = await world();
    const many: number[] = [];
    for (let i = 0; i < 14; i++) many.push((await fromOne.call("POST", "/api/auth/start", { email: `a${i}@x.test` }, { ip: "10.2.0.1" })).status);
    expect(many.filter((s) => s === 200)).toHaveLength(12);
    // An hour later the address may ask again.
    w.advance(61 * MINUTE);
    expect((await w.call("POST", "/api/auth/start", { email: OWNER })).status).toBe(200);
  });

  it("sends codes as long as the owner chose, and only so many a day to one address", async () => {
    const w = await world();
    const token = await w.owner();
    const settings = (await w.call<Record<string, Record<string, unknown>>>("GET", "/api/admin/settings", undefined, { token })).body;
    settings.security.codeDigits = 6;
    await w.call("PUT", "/api/admin/settings", settings, { token });
    const start = await w.call<{ digits: number }>("POST", "/api/auth/start", { email: OWNER });
    expect(start.body.digits).toBe(6);
    expect(await w.code(OWNER)).toHaveLength(6);
    settings.security.codeDigits = 4;
    expect((await w.call("PUT", "/api/admin/settings", settings, { token })).body).toMatchObject({ fields: { "security.codeDigits": "range" } });

    // Hour after hour, an address is sent codes until the day's count is reached.
    const day = await world();
    let sent = 0;
    for (let hour = 0; hour < 8; hour++) {
      for (let i = 0; i < 6; i++) if ((await day.call("POST", "/api/auth/start", { email: OWNER }, { ip: `10.6.${hour}.${i}` })).status === 200) sent++;
      day.advance(61 * MINUTE);
    }
    expect(sent).toBe(20);
  });

  it("refuses an address that is not one", async () => {
    const w = await world();
    for (const email of ["", "plain", "a@b", "a b@c.test", "a@@c.test", "<a@c.test>", "a@c..test", `${"a".repeat(70)}@c.test`]) {
      expect((await w.call("POST", "/api/auth/start", { email })).body, email).toMatchObject({ error: "invalid", fields: { email: expect.any(String) } });
    }
  });
});

describe("sessions", () => {
  it("end when the person signs out", async () => {
    const w = await world();
    const { token } = await w.signIn(OWNER);
    const out = await w.call("POST", "/api/auth/signout", {}, { token });
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token })).body.me).toBeNull();
    expect((await w.call("GET", "/api/admin/overview", undefined, { token })).status).toBe(401);
  });

  it("end after the owner's idle time, and are kept alive by use", async () => {
    const w = await world();
    const { token } = await w.signIn(OWNER);
    for (let i = 0; i < 5; i++) {
      w.advance(20 * MINUTE);
      expect((await w.call("GET", "/api/admin/licenses", undefined, { token })).status).toBe(200);
    }
    w.advance(31 * MINUTE);
    expect((await w.call("GET", "/api/admin/licenses", undefined, { token })).status).toBe(401);
  });

  it("end after their longest life, however much they are used", async () => {
    const w = await world();
    const { token } = await w.signIn(OWNER);
    for (let i = 0; i < 36; i++) {
      w.advance(20 * MINUTE);
      if (i < 35) expect((await w.call("GET", "/api/admin/licenses", undefined, { token })).status).toBe(200);
    }
    expect((await w.call("GET", "/api/admin/licenses", undefined, { token })).status).toBe(401);
  });

  it("are stored as a hash: the database holds nothing that signs anyone in", async () => {
    const w = await world();
    const { token } = await w.signIn(OWNER);
    expect(JSON.stringify(await w.db.find("sessions"))).not.toContain(token);
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token: (await w.db.find("sessions"))[0].id })).body.me).toBeNull();
  });

  it("keep a guest out of the owner's console, and an anonymous caller out of everything", async () => {
    const w = await world();
    await w.approved("guest@studio.test");
    const guest = await w.signIn("guest@studio.test");
    for (const path of ["/api/admin/overview", "/api/admin/applications", "/api/admin/licenses", "/api/admin/people", "/api/admin/log", "/api/admin/settings", "/api/admin/mail", "/api/admin/documents", "/api/admin/security"]) {
      expect((await w.call("GET", path, undefined, { token: guest.token })).status, path).toBe(403);
      expect((await w.call("GET", path)).status, path).toBe(401);
    }
    expect((await w.call("PUT", "/api/admin/settings", {}, { token: guest.token })).status).toBe(403);
    expect((await w.call("GET", "/api/portal/room")).status).toBe(401);
    const owner = await w.owner();
    expect((await w.call("GET", "/api/portal/room", undefined, { token: owner })).status).toBe(403);
  });

  it("end for the old owner when the configuration names another", async () => {
    const db = (await world()).db;
    const first = await world({ db });
    const { token } = await first.signIn(OWNER);
    const second = await world({ db, config: { ownerEmail: "new@ndf5.test" } });
    expect((await second.call("GET", "/api/admin/overview", undefined, { token })).status).toBe(401);
  });
});

describe("the owner's second step", () => {
  it("is required before the console opens, when the room is set up that way", async () => {
    const w = await world({ config: { requireOwnerTotp: true } });
    const { token, me } = await w.signIn(OWNER);
    expect(me.stage).toBe("totp-enroll");
    expect((await w.call("GET", "/api/admin/overview", undefined, { token })).status).toBe(403);
    const setup = await w.call<{ secret: string; uri: string }>("POST", "/api/auth/totp/setup", {}, { token });
    expect(setup.body.uri).toContain(`otpauth://totp/NDF%20Vault:${encodeURIComponent(OWNER)}?secret=${setup.body.secret}`);
    expect((await w.call("POST", "/api/auth/totp/enable", { code: "000000" }, { token })).body).toMatchObject({ error: "code_wrong" });
    expect((await w.call("GET", "/api/admin/overview", undefined, { token })).status).toBe(403);
    const enabled = await w.call<{ recoveryCodes: string[]; me: { stage: string } }>("POST", "/api/auth/totp/enable", { code: await totpAt(setup.body.secret, totpCounter(w.now())) }, { token });
    expect(enabled.body.me.stage).toBe("ready");
    expect(enabled.body.recoveryCodes).toHaveLength(8);
    expect((await w.call("GET", "/api/admin/overview", undefined, { token })).status).toBe(200);
    // The secret is sealed in the database, and the recovery codes are only there as hashes.
    const stored = JSON.stringify(await w.db.find("owner_auth"));
    expect(stored).not.toContain(setup.body.secret);
    for (const code of enabled.body.recoveryCodes) expect(stored).not.toContain(code);
  });

  it("is asked at every sign-in afterwards, and a code cannot be used twice", async () => {
    const w = await world({ config: { requireOwnerTotp: true } });
    await w.owner();
    w.advance(5 * MINUTE);
    const { token, me } = await w.signIn(OWNER);
    expect(me.stage).toBe("totp");
    expect((await w.call("GET", "/api/admin/overview", undefined, { token })).status).toBe(403);
    // Setting up a different app is not a way around the step.
    expect((await w.call("POST", "/api/auth/totp/setup", {}, { token })).status).toBe(403);
    const code = await w.totp();
    expect((await w.call<{ me: { stage: string } }>("POST", "/api/auth/totp", { code }, { token })).body.me.stage).toBe("ready");
    expect((await w.call("GET", "/api/admin/overview", undefined, { token })).status).toBe(200);

    const again = await w.signIn(OWNER);
    expect((await w.call("POST", "/api/auth/totp", { code }, { token: again.token })).body).toMatchObject({ error: "code_wrong" });
    w.advance(30_000);
    expect((await w.call("POST", "/api/auth/totp", { code: await w.totp() }, { token: again.token })).status).toBe(200);
  });

  it("closes the half-open session after a few wrong codes, and tells the owner", async () => {
    const w = await world({ config: { requireOwnerTotp: true } });
    await w.owner();
    w.advance(5 * MINUTE);
    const { token } = await w.signIn(OWNER);
    for (let i = 0; i < 5; i++) expect((await w.call("POST", "/api/auth/totp", { code: "000000" }, { token })).body).toMatchObject({ error: "code_wrong" });
    expect((await w.call("POST", "/api/auth/totp", { code: await w.totp() }, { token })).status).toBe(401);
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token })).body.me).toBeNull();
    expect(await w.db.count("events", { action: "alert.totp_wrong" })).toBe(1);
  });

  it("accepts each recovery code once", async () => {
    const w = await world({ config: { requireOwnerTotp: true } });
    const first = await w.signIn(OWNER);
    const setup = await w.call<{ secret: string }>("POST", "/api/auth/totp/setup", {}, { token: first.token });
    const { recoveryCodes } = (await w.call<{ recoveryCodes: string[] }>("POST", "/api/auth/totp/enable", { code: await totpAt(setup.body.secret, totpCounter(w.now())) }, { token: first.token })).body;
    const second = await w.signIn(OWNER);
    expect((await w.call("POST", "/api/auth/totp", { code: recoveryCodes[0].toLowerCase().replace("-", " ") }, { token: second.token })).status).toBe(200);
    expect((await w.call<{ recoveryCodesLeft: number }>("GET", "/api/admin/security", undefined, { token: second.token })).body.recoveryCodesLeft).toBe(7);
    const third = await w.signIn(OWNER);
    expect((await w.call("POST", "/api/auth/totp", { code: recoveryCodes[0] }, { token: third.token })).body).toMatchObject({ error: "code_wrong" });
    expect((await w.call("POST", "/api/auth/totp", { code: recoveryCodes[1] }, { token: third.token })).status).toBe(200);
  });

  it("can only be removed with a current code, and removing it signs the owner's other devices out", async () => {
    const w = await world();
    const token = await w.owner();
    const setup = await w.call<{ secret: string }>("POST", "/api/auth/totp/setup", {}, { token });
    await w.call("POST", "/api/auth/totp/enable", { code: await totpAt(setup.body.secret, totpCounter(w.now())) }, { token });
    const other = await w.signIn(OWNER);
    w.advance(30_000);
    await w.call("POST", "/api/auth/totp", { code: await totpAt(setup.body.secret, totpCounter(w.now())) }, { token: other.token });
    expect((await w.call("POST", "/api/admin/security/totp/disable", { code: "000000" }, { token })).body).toMatchObject({ error: "code_wrong" });
    w.advance(30_000);
    const off = await w.call<{ twoFactor: boolean }>("POST", "/api/admin/security/totp/disable", { code: await totpAt(setup.body.secret, totpCounter(w.now())) }, { token });
    expect(off.body.twoFactor).toBe(false);
    expect((await w.call("GET", "/api/admin/overview", undefined, { token: other.token })).status).toBe(401);
    expect((await w.call("GET", "/api/admin/overview", undefined, { token })).status).toBe(200);
  });
});
