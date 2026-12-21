/**
 * Security probes: what a guest can learn or leave behind beyond their license.
 * Each test states what should hold, and fails for as long as it does not.
 */
import { describe, expect, it } from "vitest";
import type { PortalRoom } from "@/access/contract";
import { sha256Bytes } from "@/server/crypto";
import { world, type World } from "./helpers";

const GUEST = "guest@studio.test";
const FOLDERS = [
  { id: "root", parentId: null, name: "NDF Saga", code: "", index: "", sort: 0 },
  { id: "start", parentId: "root", name: "Start Here", code: "", index: "00", sort: 1 },
];
const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

async function publish(w: World, id: string, over: Record<string, unknown> = {}): Promise<void> {
  const token = await w.owner();
  const data = bytes(`content of ${id}`);
  const meta = { folderId: "start", name: id, ext: "txt", kind: "txt", mime: "text/plain", size: data.byteLength, sha256: await sha256Bytes(data), pages: 1, level: 1, protection: "standard", ...over };
  const put = await w.call<{ needsContent: boolean }>("PUT", `/api/admin/documents/${id}`, meta, { token });
  if (put.status !== 200) throw new Error(JSON.stringify(put.body));
  if (put.body.needsContent && (await w.call("PUT", `/api/admin/documents/${id}/content`, undefined, { token, raw: data })).status !== 200) throw new Error("content refused");
}

/** A level 1 guest, signed in, agreements accepted. */
async function setUp(): Promise<{ w: World; token: string }> {
  const w = await world({ config: { requireOwnerTotp: true } });
  await w.call("PUT", "/api/admin/folders", { folders: FOLDERS }, { token: await w.owner() });
  await w.approved(GUEST, "type_guest");
  const { token } = await w.signIn(GUEST);
  expect((await w.call("POST", "/api/portal/agreements", { versions: { terms: "sample", nda: "sample" } }, { token })).status).toBe(200);
  return { w, token };
}

describe("probe: a document out of a license's reach", () => {
  it("answers a reported signal exactly as for a document that does not exist, and records nothing about it", async () => {
    const { w, token } = await setUp();
    await publish(w, "secret", { level: 3, name: "Secret deal" });
    const signal = { kind: "capture", code: "AAAA-BBBB" };
    const above = await w.call("POST", "/api/portal/documents/secret/signal", signal, { token });
    const missing = await w.call("POST", "/api/portal/documents/does-not-exist/signal", signal, { token });
    // Today: 200 for the level 3 document, 404 for the missing one. The route tells a guest which ids exist.
    expect([above.status, above.body]).toEqual([missing.status, missing.body]);
    // And a guest who cannot open the document must not be able to put a "capture during a consultation" of it on record, nor alert the owner about it.
    expect(await w.db.count("events", { action: "document.capture_key" })).toBe(0);
    expect(await w.db.count("events", { action: "alert.capture_key" })).toBe(0);
  });

  it("is no longer named in the guest's questions once it has moved out of reach", async () => {
    const { w, token } = await setUp();
    await publish(w, "doc", { name: "Teaser" });
    expect((await w.call("POST", "/api/portal/questions", { subject: "About it", body: "A question.", documentId: "doc" }, { token })).status).toBe(200);
    // The owner reclassifies the document above the guest's level, and renames it.
    await publish(w, "doc", { level: 3, name: "Term sheet - Acquirer Y" });
    const room = (await w.call<PortalRoom>("GET", "/api/portal/room", undefined, { token })).body;
    expect(room.documents).toEqual([]);
    // Today the question still carries the document's current name.
    expect(JSON.stringify(room)).not.toContain("Term sheet");
  });
});

describe("probe: what a guest says about themselves", () => {
  it("is on record when it changes, and cannot dress a log entry up as someone else's address", async () => {
    const { w, token } = await setUp();
    const before = await w.db.count("events");
    const renamed = await w.call("POST", "/api/portal/profile", { name: "Jane Rival <jane@rival-studio.com>", company: "Rival Studio", lang: "en" }, { token });
    if (renamed.status === 200) {
      // Accepted today, silently: the log labels this person "Jane Rival <jane@rival-studio.com> <guest@studio.test>" from now on, and nothing says when or that the name changed.
      expect(await w.db.count("events")).toBeGreaterThan(before);
      expect((await w.db.get("people", { email: GUEST }))!.name).not.toMatch(/[<>]/);
    } else expect(renamed.status).toBe(400);
  });
});
