import { afterEach, describe, expect, it } from "vitest";
import { AccessError, createClient, remoteSend } from "@/lib/access/client";
import { publishFile, roomFolders } from "@/lib/access/publish";
import { daysUntil, durationText, errorText, fieldProblem, fromNow, levelLabel, logAction, say } from "@/lib/access/texts";
import { setLangForTests } from "@/lib/i18n";
import type { Folder, VaultFile } from "@/lib/types";

afterEach(() => setLangForTests("fr"));

const file = (over: Partial<VaultFile> = {}): VaultFile => ({
  id: "f-1", name: "Option", ext: "pdf", kind: "pdf", size: 10, folderId: "legal", projectId: null, ownerId: "u1", createdAt: "", modifiedAt: "", status: "Draft", tags: [], notes: "", favorite: false, pinned: false, visibility: "private",
  sharedWithMe: false, archived: false, deleted: false, pages: 2, sample: false, mime: "application/pdf", sha256: "a".repeat(64), ...over,
});

describe("what the screens say", () => {
  it("shows the owner's text in the reader's language, and the other language when that one was left empty", () => {
    setLangForTests("en");
    expect(say({ en: "Guest", fr: "Invité" })).toBe("Guest");
    expect(say({ en: "", fr: "Invité" })).toBe("Invité");
    setLangForTests("fr");
    expect(say({ en: "Guest", fr: "Invité" })).toBe("Invité");
    expect(say({ en: "Guest", fr: "" })).toBe("Guest");
    expect(say(null)).toBe("");
  });

  it("puts every refusal of the server into words, in both languages", () => {
    const codes = ["network", "invalid", "rate_limited", "unauthorized", "forbidden", "not_found", "conflict", "code_wrong", "code_expired", "license_invalid", "key_invalid", "device_limit", "closed", "too_large", "unavailable", "server"] as const;
    for (const lang of ["en", "fr"] as const) {
      setLangForTests(lang);
      const texts = codes.map((code) => errorText(new AccessError(400, code)));
      expect(texts.every((text) => text.length > 10), lang).toBe(true);
      // Each refusal has words of its own, except the two that are honestly the same thing to a person.
      expect(new Set(texts).size).toBeGreaterThanOrEqual(codes.length - 1);
    }
    expect(errorText(null)).toBe("");
    setLangForTests("en");
    expect(errorText(new AccessError(400, "code_wrong", {}, 0, 3))).toBe("That code is not right. 3 tries left.");
    expect(errorText(new AccessError(400, "code_wrong", {}, 0, 1))).toBe("That code is not right. 1 try left.");
    expect(errorText(new AccessError(400, "code_wrong", {}, 0, 0))).toContain("no tries are left");
    expect(errorText(new AccessError(429, "rate_limited", {}, 125))).toBe("Too many attempts. Try again in 3 minutes.");
    setLangForTests("fr");
    expect(errorText(new AccessError(400, "code_wrong", {}, 0, 2))).toBe("Ce code n’est pas le bon. Il reste 2 essais.");
    expect(errorText(new AccessError(429, "rate_limited", {}, 30))).toBe("Trop de tentatives. Réessayez dans 1 minute.");
  });

  it("says what is wrong with a field, and nothing when nothing is", () => {
    setLangForTests("en");
    expect(fieldProblem(undefined)).toBe("");
    expect(fieldProblem("required")).toBe("This field is required.");
    expect(fieldProblem("email")).toBe("This email address is not valid.");
    expect(fieldProblem("something new")).toBe("This value is not accepted.");
    setLangForTests("fr");
    expect(fieldProblem("too_long")).toBe("Ce texte est trop long.");
  });

  it("says when, how long and at what level in plain words", () => {
    const now = Date.parse("2026-11-28T12:00:00.000Z");
    setLangForTests("en");
    expect(fromNow("2026-12-03T12:00:00.000Z", now)).toBe("in 5 days");
    expect(fromNow("2026-11-27T12:00:00.000Z", now)).toBe("1 day ago");
    expect(fromNow("2026-11-28T15:00:00.000Z", now)).toBe("in 3 h");
    expect(fromNow("2026-11-28T12:10:00.000Z", now)).toBe("just now");
    expect(fromNow(null, now)).toBe("");
    expect(daysUntil("2026-12-05T12:00:00.000Z", now)).toBe(7);
    expect(daysUntil("2026-11-27T12:00:00.000Z", now)).toBe(-1);
    expect(durationText(30, "activation")).toBe("30 days from the first sign-in");
    expect(durationText(1, "issue")).toBe("1 day from the day it is issued");
    expect(durationText(null, "issue")).toBe("No end date");
    expect(levelLabel(2)).toBe("Level 2 · Business");
    expect(logAction("document.opened")).toBe("opened");
    expect(logAction("something.new")).toBe("something.new");
    setLangForTests("fr");
    expect(fromNow("2026-12-03T12:00:00.000Z", now)).toBe("dans 5 jours");
    expect(durationText(30, "activation")).toBe("30 jours à compter de la première connexion");
    expect(levelLabel(3)).toBe("Niveau 3 · Salle de négociation");
    expect(logAction("license.revoked")).toBe("a retiré la licence");
  });
});

describe("publishing", () => {
  const folders: Folder[] = [
    { id: "root", name: "NDF Saga", parentId: null },
    { id: "legal", name: "Legal and Chain of Title", parentId: "root", index: "06" },
    { id: "d-1", name: "Deal with Northlight", parentId: "legal", code: "NL" },
  ];

  it("sends the vault's folders under the names they are stored with, so that each guest reads them in their own language", () => {
    expect(roomFolders(folders)).toEqual([
      { id: "root", parentId: null, name: "NDF Saga", code: "", index: "", sort: 0 },
      { id: "legal", parentId: "root", name: "Juridique et chaîne de titres", code: "", index: "06", sort: 1 },
      // A folder the owner named keeps its name.
      { id: "d-1", parentId: "legal", name: "Deal with Northlight", code: "NL", index: "", sort: 2 },
    ]);
  });

  it("sends a document's details, then its bytes only when the server does not have them yet", async () => {
    const calls: string[] = [];
    const api = (needsContent: boolean) =>
      ({ admin: { documents: { publish: async (id: string, input: Record<string, unknown>) => (calls.push(`publish ${id} L${input.level} ${input.protection} ${input.name}.${input.ext}`), { needsContent }), store: async (id: string, blob: Blob) => void calls.push(`store ${id} ${blob.size}`) } } }) as never;
    const read = async () => new Blob(["0123456789"]);
    expect(await publishFile(api(true), file(), read, { level: 2, protection: "view" })).toBe("published");
    expect(await publishFile(api(false), file(), read, { level: 3, protection: "high" })).toBe("published");
    expect(calls).toEqual(["publish f-1 L2 view Option.pdf", "store f-1 10", "publish f-1 L3 high Option.pdf"]);
  });

  it("leaves out a sample entry, and says when the original cannot be read", async () => {
    const api = { admin: { documents: { publish: async () => ({ needsContent: true }), store: async () => undefined } } } as never;
    expect(await publishFile(api, file({ sample: true }), async () => new Blob(["x"]), { level: 1, protection: "view" })).toBe("sample");
    expect(await publishFile(api, file({ sha256: undefined }), async () => new Blob(["x"]), { level: 1, protection: "view" })).toBe("sample");
    expect(await publishFile(api, file(), async () => null, { level: 1, protection: "view" })).toBe("missing");
  });
});

describe("the client", () => {
  it("turns a refusal into an error the screens can read, and a dead line into one too", async () => {
    const refusing = createClient(async () => new Response(JSON.stringify({ error: "invalid", message: "x", fields: { email: "email" }, retryAfter: 9, attemptsLeft: 2 }), { status: 400 }));
    await expect(refusing.pub.info()).rejects.toMatchObject({ status: 400, code: "invalid", fields: { email: "email" }, retryAfter: 9, attemptsLeft: 2 });
    const garbled = createClient(async () => new Response("<html>bad gateway</html>", { status: 502 }));
    await expect(garbled.pub.info()).rejects.toMatchObject({ status: 502, code: "server" });
    const dead = createClient(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(dead.auth.me()).rejects.toMatchObject({ status: 0, code: "network" });
    await expect(dead.portal.content("f-1")).rejects.toBeInstanceOf(AccessError);
  });

  it("asks for many keys a few at a time, and hands over those already issued if a later turn fails", async () => {
    const asked: number[] = [];
    let n = 0;
    const issuing = (failAt = Infinity) =>
      createClient(async (_method, _path, options) => {
        const count = (options?.json as { count: number }).count;
        asked.push(count);
        if (asked.length >= failAt) return new Response(JSON.stringify({ error: "rate_limited", message: "slow down" }), { status: 429 });
        return new Response(JSON.stringify({ licenses: Array.from({ length: count }, () => ({ id: `lic_${++n}` })), keys: Array.from({ length: count }, () => `NDF5-${n}`) }));
      });
    const all = await issuing().admin.licenses.issue({ mode: "key", typeId: "type_guest", count: 25 });
    expect(asked).toEqual([10, 10, 5]);
    expect(all.keys).toHaveLength(25);
    expect(all.licenses).toHaveLength(25);
    // Keys are shown once: the ones issued before a failure must not be lost with it.
    asked.length = 0;
    const part = await issuing(3).admin.licenses.issue({ mode: "key", typeId: "type_guest", count: 25 });
    expect(part.keys).toHaveLength(20);
    // When nothing at all was issued, the refusal is what the screen gets.
    asked.length = 0;
    await expect(issuing(1).admin.licenses.issue({ mode: "key", typeId: "type_guest", count: 25 })).rejects.toMatchObject({ code: "rate_limited" });
    // A small order, or a license sent to an address, is one request as before.
    asked.length = 0;
    await issuing().admin.licenses.issue({ mode: "key", typeId: "type_guest", count: 10 });
    expect(asked).toEqual([10]);
  });

  it("sends the vault header on every request, the session cookie only to its own site, and the size of what it uploads", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => (seen.push({ url, init }), new Response("{}"))) as never;
    try {
      const send = remoteSend("");
      await send("GET", "/api/me");
      await send("POST", "/api/auth/start", { json: { email: "a@x.test" } });
      await send("PUT", "/api/admin/documents/f-1/content", { blob: new Blob(["12345"]) });
    } finally {
      globalThis.fetch = original;
    }
    expect(seen.map((s) => (s.init.headers as Record<string, string>)["x-ndf-vault"])).toEqual(["1", "1", "1"]);
    expect(seen.every((s) => s.init.credentials === "same-origin" && s.init.cache === "no-store")).toBe(true);
    expect((seen[1].init.headers as Record<string, string>)["content-type"]).toBe("application/json");
    expect((seen[2].init.headers as Record<string, string>)["x-ndf-size"]).toBe("5");
  });
});
