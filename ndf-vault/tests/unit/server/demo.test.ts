import { describe, expect, it } from "vitest";
import { AccessError } from "@/lib/access/client";
import { createDemoBackend, DEMO_ORIGIN } from "@/lib/access/demo";
import { sha256Bytes } from "@/server/crypto";
import type { Snapshot } from "@/server/db-memory";

const FORM = { email: "jane@studio.test", name: "Jane Doe", company: "Studio", title: "VP", category: "studio", message: "We would like to review the saga overview.", referral: "", invitationCode: "", answers: {}, lang: "en" as const, website: "", elapsedMs: 8000 };

async function demo(snapshot: Snapshot | null = null, documents: Record<string, string> = {}) {
  let saved: Snapshot | null = snapshot;
  const backend = await createDemoBackend({
    snapshot,
    onChange: (next) => void (saved = next),
    ownerEmail: "",
    readDocument: async (id) => (id in documents ? new Blob([documents[id]]) : null),
  });
  const code = async (to: string) => {
    const mail = (await backend.owner.admin.mail.list()).find((m) => m.to === to && m.kind.startsWith("code."));
    return mail!.text.match(/^\d{6,10}$/m)![0];
  };
  // Changes are saved a moment after they are made.
  const settle = () => new Promise((r) => setTimeout(r, 200));
  return { backend, code, settle, saved: () => saved };
}

describe("the demonstration inside the page", () => {
  it("lets the person at the screen act as the owner without signing in", async () => {
    const { backend } = await demo();
    const overview = await backend.owner.admin.overview();
    expect(overview.readiness).toMatchObject({ server: false, mail: false, ai: "" });
    expect((await backend.owner.admin.types.list()).map((t) => t.id)).toEqual(["type_guest", "type_business", "type_deal"]);
    expect((await backend.owner.pub.info()).demo).toBe(true);
  });

  it("keeps the visitor apart from the owner: a visitor is nobody until they sign in", async () => {
    const { backend } = await demo();
    expect(await backend.visitor.auth.me()).toBeNull();
    await expect(backend.visitor.admin.overview()).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    await expect(backend.visitor.portal.room()).rejects.toBeInstanceOf(AccessError);
  });

  it("runs a whole request from the visitor's side to the owner's and back, with emails shown instead of sent", async () => {
    const { backend, code } = await demo();
    const challenge = await backend.visitor.pub.apply(FORM);
    const confirmed = await backend.visitor.auth.verify(challenge.challengeId, await code(FORM.email));
    expect(confirmed.kind).toBe("application");
    const { queue } = await backend.owner.admin.applications.list();
    expect(queue).toHaveLength(1);
    await backend.owner.admin.applications.approve(queue[0].id, { typeId: "type_guest" });
    const mail = await backend.owner.admin.mail.list();
    expect(mail.every((m) => m.status === "demo")).toBe(true);
    expect(mail.find((m) => m.kind === "apply.approved")?.text).toContain(`${DEMO_ORIGIN}/#signin`);

    const start = await backend.visitor.auth.start(FORM.email, "en");
    const signedIn = await backend.visitor.auth.verify(start.challengeId, await code(FORM.email));
    expect(signedIn).toMatchObject({ kind: "session", me: { role: "guest", stage: "agreements" } });
    // The visitor's session is remembered between calls, and is not the owner's.
    expect((await backend.visitor.auth.me())?.person.email).toBe(FORM.email);
    await expect(backend.visitor.admin.licenses.list()).rejects.toMatchObject({ status: 403 });
    await backend.visitor.auth.signOut();
    expect(await backend.visitor.auth.me()).toBeNull();
    expect((await backend.owner.admin.overview()).counts.activeLicenses).toBe(1);
  });

  it("says in words the screens can use what the server refused", async () => {
    const { backend } = await demo();
    await expect(backend.visitor.pub.apply({ ...FORM, email: "nope", name: "" })).rejects.toMatchObject({ code: "invalid", fields: { email: "email", name: "required" } });
    const start = await backend.visitor.auth.start("nobody@x.test", "en");
    await expect(backend.visitor.auth.verify(start.challengeId, "000000")).rejects.toMatchObject({ code: "code_wrong", attemptsLeft: 4 });
  });

  it("gives back everything after a reload, the secret that seals it included", async () => {
    const first = await demo();
    const [key] = (await first.backend.owner.admin.licenses.issue({ mode: "key", typeId: "type_guest" })).keys;
    await first.settle();
    const second = await demo(JSON.parse(JSON.stringify(first.saved())));
    expect(await second.backend.owner.admin.licenses.list()).toHaveLength(1);
    // The key still checks, and the log's chain still holds: both depend on the same secret as before.
    const challenge = await second.backend.visitor.auth.redeem({ key, email: "new@guest.test", name: "New Guest", company: "", lang: "en" });
    expect(challenge.digits).toBe(8);
    expect((await second.backend.owner.admin.log.verify()).ok).toBe(true);
  });

  it("reads a published document from the vault instead of keeping a copy", async () => {
    const content = "the option agreement";
    const bytes = new TextEncoder().encode(content).buffer as ArrayBuffer;
    const { backend, code, saved, settle } = await demo(null, { "f-1": content });
    await backend.owner.admin.documents.syncFolders([{ id: "legal", parentId: null, name: "Legal", code: "", index: "06", sort: 0 }]);
    const published = await backend.owner.admin.documents.publish("f-1", { folderId: "legal", name: "Option", ext: "txt", kind: "txt", mime: "text/plain", size: bytes.byteLength, sha256: await sha256Bytes(bytes), pages: 1, level: 1, protection: "view" });
    expect(published.needsContent).toBe(true);
    await backend.owner.admin.documents.store("f-1", new Blob([bytes]));
    await expect(backend.owner.admin.documents.store("f-1", new Blob(["the option agreemenT"]))).rejects.toMatchObject({ code: "invalid" });

    await backend.owner.admin.licenses.issue({ mode: "email", typeId: "type_guest", email: FORM.email, notify: false });
    const start = await backend.visitor.auth.start(FORM.email, "en");
    await backend.visitor.auth.verify(start.challengeId, await code(FORM.email));
    await backend.visitor.portal.accept({ terms: "sample", nda: "sample" });
    const room = await backend.visitor.portal.room();
    expect(room.documents.map((d) => [d.name, d.protection])).toEqual([["Option", "view"]]);
    const opened = await backend.visitor.portal.content("f-1");
    expect(await opened.blob.text()).toBe(content);
    expect(opened.code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    await settle();
    // What is saved holds the document's details, never its content.
    expect(JSON.stringify(saved())).not.toContain(content);
  });

  it("uses the AI only once one is connected, and says so when there is none", async () => {
    const { backend, code } = await demo();
    const challenge = await backend.visitor.pub.apply(FORM);
    await backend.visitor.auth.verify(challenge.challengeId, await code(FORM.email));
    const [request] = (await backend.owner.admin.applications.list()).queue;
    await expect(backend.owner.admin.applications.assess(request.id)).rejects.toMatchObject({ code: "unavailable" });
    backend.setLlm({ name: "Claude", interactive: true, json: async () => ({ summary: "A studio executive.", priority: 95, confidence: "high", flags: [], reasons: [], category: null, suggestedTypeId: null }) });
    const read = await backend.owner.admin.applications.assess(request.id);
    expect(read.assessment).toMatchObject({ model: "Claude", summary: "A studio executive." });
    expect((await backend.owner.admin.overview()).readiness.ai).toBe("Claude");
  });
});
