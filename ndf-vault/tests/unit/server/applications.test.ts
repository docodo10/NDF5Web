import { describe, expect, it } from "vitest";
import type { AccessSettings, Application } from "@/access/contract";
import { aged, bandOf, blend, emailKind, scoreApplication } from "@/server/priority";
import { defaultSettings } from "@/server/settings";
import { DAY, MINUTE, OWNER, world, type World } from "./helpers";

const FORM = { email: "jane@studio.test", name: "Jane Doe", company: "Studio", title: "VP", category: "studio", message: "We would like to review the saga overview.", referral: "", invitationCode: "", answers: {}, lang: "en", website: "", elapsedMs: 8000 };

async function settings(w: World, change: (s: AccessSettings) => void): Promise<void> {
  const token = await w.owner();
  const current = (await w.call<AccessSettings>("GET", "/api/admin/settings", undefined, { token })).body;
  change(current);
  const reply = await w.call("PUT", "/api/admin/settings", current, { token });
  if (reply.status !== 200) throw new Error(JSON.stringify(reply.body));
}

const queue = async (w: World) => (await w.call<{ queue: Application[]; decided: Application[]; unverified: number }>("GET", "/api/admin/applications", undefined, { token: await w.owner() })).body;

/** What a request and a license are called: the day, one hyphen, four letters and digits drawn at random. Never a place in a series. */
const REF = /^R-20261128-[0-9A-HJKMNP-TV-Z]{4}$/;
const LICENSE = /^NDF5-L-20261128-[0-9A-HJKMNP-TV-Z]{4}$/;

describe("how important a request is", () => {
  const s = defaultSettings();
  const base = { email: "a@studio.test", category: "other", company: "", title: "", message: "", referral: "", invitationCode: "", previous: 0, declinedBefore: 0 };

  it("adds up the owner's rules, and accounts for every point", () => {
    const score = scoreApplication({ ...base, category: "studio", company: "Studio", title: "VP", message: "x".repeat(90), referral: "Sam Lee" }, s);
    expect(score.parts).toEqual([
      { rule: "base", points: 35, note: "" },
      { rule: "category", points: 30, note: "studio" },
      { rule: "businessEmail", points: 10, note: "studio.test" },
      { rule: "referral", points: 10, note: "" },
      { rule: "complete", points: 5, note: "" },
    ]);
    expect(score.priority).toBe(90);
    expect(score.parts.reduce((sum, p) => sum + p.points, 0)).toBe(score.priority);
  });

  it("tells a company address from a free one and from a throwaway one", () => {
    expect(emailKind("a@studio.test")).toBe("business");
    expect(emailKind("a@gmail.com")).toBe("free");
    expect(emailKind("a@mailinator.com")).toBe("disposable");
    expect(scoreApplication({ ...base, email: "a@gmail.com" }, s).priority).toBe(35 - 5 - 10);
    const throwaway = scoreApplication({ ...base, email: "a@mailinator.com" }, s);
    expect(throwaway.priority).toBe(0);
    expect(throwaway.flags).toContain("disposable_email");
  });

  it("puts a domain the owner values at the top, subdomains included, and holds a shut-out domain at zero", () => {
    const vip = { ...s, priority: { ...s.priority, vipDomains: ["bigstudio.com"], blockedDomains: ["spam.test"] } };
    expect(scoreApplication({ ...base, email: "a@bigstudio.com" }, vip).parts).toContainEqual({ rule: "vipDomain", points: 25, note: "bigstudio.com" });
    expect(scoreApplication({ ...base, email: "a@uk.bigstudio.com" }, vip).parts.some((p) => p.rule === "vipDomain")).toBe(true);
    expect(scoreApplication({ ...base, email: "a@notbigstudio.com" }, vip).parts.some((p) => p.rule === "vipDomain")).toBe(false);
    const blocked = scoreApplication({ ...base, email: "a@spam.test", category: "studio", referral: "Someone" }, vip);
    expect(blocked.priority).toBe(0);
    expect(blocked.flags).toContain("blocked_domain");
    expect(blocked.parts.reduce((sum, p) => sum + p.points, 0)).toBe(0);
  });

  it("counts an invitation code however it is typed, and flags one that does not exist", () => {
    const withCode = { ...s, priority: { ...s.priority, invitations: [{ id: "i1", code: "CANNES-2027", label: "Cannes", points: 30, autoApproveTypeId: "", active: true }, { id: "i2", code: "OLD", label: "", points: 30, autoApproveTypeId: "", active: false }] } };
    expect(scoreApplication({ ...base, invitationCode: " cannes 2027 " }, withCode).invitation?.id).toBe("i1");
    expect(scoreApplication({ ...base, invitationCode: "OLD" }, withCode).invitation).toBeNull();
    expect(scoreApplication({ ...base, invitationCode: "nope" }, withCode).flags).toContain("unknown_invitation");
  });

  it("remembers a refusal, and stays between 0 and 100", () => {
    expect(scoreApplication({ ...base, previous: 1, declinedBefore: 1 }, s).flags).toContain("declined_before");
    const generous = { ...s, priority: { ...s.priority, base: 100, vipDomains: ["studio.test"] } };
    expect(scoreApplication({ ...base, category: "studio" }, generous).priority).toBe(100);
  });

  it("lets a request gain a little each day it waits, up to a ceiling, and leaves the owner's own figure alone", () => {
    const rules = s.priority;
    const since = "2026-11-01T00:00:00.000Z";
    const at = (days: number) => Date.parse(since) + days * DAY;
    expect(aged(50, "rules", since, at(0), rules)).toBe(50);
    expect(aged(50, "rules", since, at(3), rules)).toBe(56);
    expect(aged(50, "rules", since, at(60), rules)).toBe(70);
    expect(aged(95, "ai", since, at(60), rules)).toBe(100);
    expect(aged(50, "owner", since, at(60), rules)).toBe(50);
    expect(aged(0, "rules", since, at(60), rules)).toBe(0);
    expect(bandOf(70, rules)).toBe("high");
    expect(bandOf(69, rules)).toBe("normal");
    expect(bandOf(34, rules)).toBe("low");
  });

  it("lets the AI move a score only as far as the owner allows", () => {
    expect(blend(40, 100, 30, [])).toBe(58);
    expect(blend(40, 100, 0, [])).toBe(40);
    expect(blend(40, 100, 90, [])).toBe(70);
    expect(blend(40, null, 30, [])).toBe(40);
    expect(blend(0, 100, 50, ["blocked_domain"])).toBe(0);
  });
});

describe("asking for access", () => {
  it("tells the public page what to show, and nothing about how requests are ranked", async () => {
    const w = await world();
    const info = (await w.call<{ form: { categories: { points: number }[]; invitation: boolean }; applyOpen: boolean; demo: boolean }>("GET", "/api/public")).body;
    expect(info).toMatchObject({ service: "ndf-vault", demo: false, applyOpen: true, keysEnabled: true });
    expect(info.form.categories.length).toBeGreaterThan(3);
    expect(info.form.categories.every((c) => c.points === 0)).toBe(true);
    expect(JSON.stringify(info)).not.toMatch(/vipDomains|blockedDomains|highFrom/);
  });

  it("says what is wrong with each field", async () => {
    const w = await world();
    const reply = await w.call("POST", "/api/apply", { ...FORM, email: "not an address", name: "", company: "", category: "astronaut", message: "too short" });
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ error: "invalid", fields: { email: "email", name: "required", company: "required", category: "choice", message: "too_short" } });
    expect((await w.call("POST", "/api/apply", { ...FORM, name: "x".repeat(121) })).body).toMatchObject({ fields: { name: "too_long" } });
    expect(await w.db.count("applications")).toBe(0);
  });

  it("refuses a throwaway address openly, subdomains included, and sends it nothing", async () => {
    const w = await world();
    for (const email of ["ronald@euploading.com", "a@mailinator.com", "a@inbox.euploading.com", "A@EUPLOADING.COM"]) {
      const reply = await w.call("POST", "/api/apply", { ...FORM, email });
      expect(reply.status, email).toBe(400);
      expect(reply.body, email).toMatchObject({ error: "invalid", fields: { email: "disposable" } });
      expect(await w.mailCount(email.toLowerCase()), email).toBe(0);
    }
    expect(await w.db.count("applications")).toBe(0);
    // A real service whose name merely contains a listed one is not caught.
    expect((await w.call("POST", "/api/apply", { ...FORM, email: "jane@noteuploading.com" })).status).toBe(200);
  });

  it("follows the form the owner set: hidden fields are ignored, required ones required, own questions checked", async () => {
    const w = await world();
    await settings(w, (s) => {
      s.form.fields = { company: "hidden", title: "hidden", category: "optional", message: "optional", referral: "required" };
      s.form.questions = [
        { id: "budget", label: { en: "Budget range", fr: "" }, kind: "choice", options: [{ en: "Under 5M", fr: "Moins de 5 M" }, { en: "Over 5M", fr: "Plus de 5 M" }], required: true },
        { id: "notes", label: { en: "Anything else?", fr: "" }, kind: "long", options: [], required: false },
      ];
    });
    const bad = await w.call("POST", "/api/apply", { ...FORM, company: "ignored", category: "", message: "", referral: "", answers: { budget: "A lot" } });
    expect(bad.body).toMatchObject({ fields: { referral: "required", "answers.budget": "choice" } });
    expect((await w.call("POST", "/api/apply", { ...FORM, referral: "Sam", answers: {} })).body).toMatchObject({ fields: { "answers.budget": "required" } });
    const good = await w.call<{ challengeId: string }>("POST", "/api/apply", { ...FORM, company: "ignored", category: "", message: "", referral: "Sam", answers: { budget: "Moins de 5 M", notes: "line one\nline two", unknown: "dropped" } });
    expect(good.status).toBe(200);
    await w.call("POST", "/api/auth/verify", { challengeId: good.body.challengeId, code: await w.code(FORM.email) });
    const [request] = (await queue(w)).queue;
    expect(request).toMatchObject({ company: "", category: "", answers: { budget: "Moins de 5 M", notes: "line one\nline two" } });
  });

  it("enters the queue only once the address is proven", async () => {
    const w = await world();
    const start = await w.call<{ challengeId: string }>("POST", "/api/apply", FORM);
    expect(start.status).toBe(200);
    expect(await queue(w)).toMatchObject({ queue: [], unverified: 1 });
    expect(await w.mailCount(OWNER, "owner.application")).toBe(0);
    expect((await w.lastMail(FORM.email))?.kind).toBe("code.apply");

    const verify = await w.call<{ kind: string; token: string; status: { reference: string; status: string; position: number | null } }>("POST", "/api/auth/verify", { challengeId: start.body.challengeId, code: await w.code(FORM.email) });
    expect(verify.body).toMatchObject({ kind: "application", status: { reference: expect.stringMatching(REF), status: "pending", position: null } });
    // Confirming an address signs nobody in.
    expect(verify.headers.get("set-cookie")).toBeNull();
    const q = await queue(w);
    expect(q.queue).toHaveLength(1);
    expect(q.queue[0]).toMatchObject({ reference: expect.stringMatching(REF), name: "Jane Doe", status: "pending", priority: 75, band: "high", prioritySource: "rules", previous: 0 });
  });

  it("tells the owner by email, with what they need to decide, and the applicant how to follow the request", async () => {
    const w = await world();
    const { token, reference } = await w.apply({ ...FORM });
    const toOwner = await w.lastMail(OWNER, "owner.application");
    expect(toOwner?.subject).toBe("[High] New request for access: Jane Doe, Studio");
    expect(toOwner?.body).toContain(`Reference: ${reference}`);
    expect(toOwner?.body).toContain("Category: Studio or streamer");
    expect(toOwner?.body).toContain("Importance: 75 out of 100");
    expect(toOwner?.body).toContain("https://vault.test/#access-requests");
    const toApplicant = await w.lastMail(FORM.email, "apply.received");
    expect(toApplicant?.subject).toBe(`We received your request (${reference})`);
    expect(toApplicant?.body).toContain(`https://vault.test/#status-${token}`);
  });

  it("writes to each person in their language", async () => {
    const w = await world();
    await settings(w, (s) => void (s.mail.ownerLang = "fr"));
    await w.apply({ ...FORM, lang: "fr" });
    expect((await w.lastMail(FORM.email, "code.apply"))?.subject).toBe("Confirmez votre adresse courriel");
    expect((await w.lastMail(FORM.email, "apply.received"))?.body).toContain("Bonjour Jane Doe,");
    expect((await w.lastMail(OWNER, "owner.application"))?.subject).toBe("[Prioritaire] Nouvelle demande d’accès : Jane Doe, Studio");
  });

  it("tells the owner only about the requests they asked to hear about", async () => {
    const w = await world();
    await settings(w, (s) => void (s.mail.notifyApplications = "high"));
    await w.apply({ ...FORM, email: "low@gmail.com", category: "other" });
    expect(await w.mailCount(OWNER, "owner.application")).toBe(0);
    await w.apply({ ...FORM });
    expect(await w.mailCount(OWNER, "owner.application")).toBe(1);
    await settings(w, (s) => void (s.mail.notifyApplications = "none"));
    await w.apply({ ...FORM, email: "other@studio.test" });
    expect(await w.mailCount(OWNER, "owner.application")).toBe(1);
  });

  it("answers a robot as it answers anyone, and keeps nothing of it", async () => {
    const w = await world();
    const filled = await w.call<{ challengeId: string }>("POST", "/api/apply", { ...FORM, website: "http://spam.test" });
    const tooFast = await w.call<{ challengeId: string }>("POST", "/api/apply", { ...FORM, email: "b@studio.test", elapsedMs: 300 });
    expect(filled.status).toBe(200);
    expect(tooFast.body.challengeId).toMatch(/^ch_/);
    expect(await w.db.count("applications")).toBe(0);
    expect(await w.db.count("mail")).toBe(0);
    expect((await w.call("POST", "/api/auth/verify", { challengeId: filled.body.challengeId, code: "123456" })).body).toMatchObject({ error: "code_wrong" });
  });

  it("slows down a flood of requests, by origin and by address", async () => {
    const w = await world();
    const fromOne: number[] = [];
    for (let i = 0; i < 8; i++) fromOne.push((await w.call("POST", "/api/apply", { ...FORM, email: `p${i}@studio.test` }, { ip: "10.9.9.9" })).status);
    expect(fromOne.filter((s) => s === 200)).toHaveLength(6);
    const sameAddress: number[] = [];
    for (let i = 0; i < 6; i++) sameAddress.push((await w.call("POST", "/api/apply", FORM, { ip: `10.8.0.${i}` })).status);
    expect(sameAddress.filter((s) => s === 200)).toHaveLength(4);
    // Each new attempt replaces the unconfirmed one before it.
    expect(await w.db.count("applications", { email: FORM.email })).toBe(1);
  });

  it("refuses requests when the owner has closed them", async () => {
    const w = await world();
    await settings(w, (s) => void (s.entrance.applyOpen = false));
    expect((await w.call("POST", "/api/apply", FORM)).body).toMatchObject({ error: "closed" });
    expect((await w.call<{ applyOpen: boolean }>("GET", "/api/public")).body.applyOpen).toBe(false);
  });

  it("forgets a request that was never confirmed after a day", async () => {
    const w = await world();
    await w.call("POST", "/api/apply", FORM);
    w.advance(DAY + MINUTE);
    await w.app.sweep();
    expect(await w.db.count("applications")).toBe(0);
  });
});

describe("following a request", () => {
  it("shows its state to whoever holds its link, and nothing to anyone else", async () => {
    const w = await world();
    const { token, id } = await w.apply();
    expect((await w.call("POST", "/api/apply/status", { token })).body).toMatchObject({ reference: expect.stringMatching(REF), status: "pending", thread: [] });
    for (const bad of ["", "nope", `${id}.${"0".repeat(40)}`, `${id}`, `app_other.${token.split(".")[1]}`]) {
      expect((await w.call("POST", "/api/apply/status", { token: bad })).status, bad).toBe(404);
    }
  });

  it("shows the place in the queue only when the owner chose to", async () => {
    const w = await world();
    const low = await w.apply({ category: "other", email: "low@gmail.com" });
    const high = await w.apply({ category: "studio" });
    expect((await w.call<{ position: number | null }>("POST", "/api/apply/status", { token: low.token })).body.position).toBeNull();
    await settings(w, (s) => void (s.entrance.showPosition = true));
    expect((await w.call<{ position: number }>("POST", "/api/apply/status", { token: low.token })).body.position).toBe(2);
    expect((await w.call<{ position: number }>("POST", "/api/apply/status", { token: high.token })).body.position).toBe(1);
  });

  it("lets the applicant withdraw, once", async () => {
    const w = await world();
    const { token } = await w.apply();
    expect((await w.call("POST", "/api/apply/withdraw", { token })).body).toMatchObject({ status: "withdrawn" });
    expect((await w.call("POST", "/api/apply/withdraw", { token })).status).toBe(409);
    expect((await queue(w)).queue).toHaveLength(0);
  });
});

describe("the queue", () => {
  it("puts the most important request first, and among equals the one that has waited longest", async () => {
    const w = await world();
    await w.apply({ email: "press@paper.test", category: "press", name: "Press" });
    w.advance(MINUTE);
    await w.apply({ email: "first@studio.test", category: "studio", name: "Studio first" });
    w.advance(MINUTE);
    await w.apply({ email: "second@otherstudio.test", category: "studio", name: "Studio second" });
    w.advance(MINUTE);
    await w.apply({ email: "fan@gmail.com", category: "other", name: "Fan" });
    expect((await queue(w)).queue.map((a) => [a.name, a.priority, a.band])).toEqual([
      ["Studio first", 75, "high"],
      ["Studio second", 75, "high"],
      ["Press", 45, "normal"],
      ["Fan", 20, "low"],
    ]);
  });

  it("lets a request that waits rise, and shows the points it gained", async () => {
    const w = await world();
    await w.apply({ email: "press@paper.test", category: "press", name: "Press" });
    w.advance(10 * DAY);
    await w.apply({ email: "talent@agency.test", category: "talent", name: "Talent" });
    const q = (await queue(w)).queue;
    expect(q.map((a) => [a.name, a.priority])).toEqual([["Press", 65], ["Talent", 60]]);
    expect(q[0].score.at(-1)).toEqual({ rule: "waiting", points: 20, note: "10" });
    expect(q[0].score.reduce((sum, p) => sum + p.points, 0)).toBe(q[0].priority);
  });

  it("lets the owner set a request's importance by hand, and give it back to the rules", async () => {
    const w = await world();
    const { id } = await w.apply({ category: "other", email: "x@gmail.com" });
    const token = await w.owner();
    const pinned = (await w.call<Application>("POST", `/api/admin/applications/${id}/priority`, { priority: 99 }, { token })).body;
    expect(pinned).toMatchObject({ priority: 99, band: "high", prioritySource: "owner" });
    expect(pinned.score.at(-1)).toEqual({ rule: "owner", points: 79, note: "" });
    w.advance(30 * DAY);
    expect((await w.call<Application>("GET", `/api/admin/applications/${id}`, undefined, { token: await w.owner() })).body.priority).toBe(99);
    expect((await w.call("POST", `/api/admin/applications/${id}/priority`, { priority: 101 }, { token: await w.owner() })).status).toBe(400);
    const back = (await w.call<Application>("POST", `/api/admin/applications/${id}/priority`, { priority: null }, { token: await w.owner() })).body;
    expect(back).toMatchObject({ priority: 40, prioritySource: "rules" });
  });

  it("treats a second request from someone still waiting as a change to the first", async () => {
    const w = await world();
    const first = await w.apply({ ...FORM });
    w.advance(2 * DAY);
    const second = await w.apply({ ...FORM, message: "An updated message, with more detail about what we need to see.", company: "Studio Two" });
    expect(second.reference).toBe(first.reference);
    const q = await queue(w);
    expect(q.queue).toHaveLength(1);
    expect(q.queue[0]).toMatchObject({ company: "Studio Two", message: "An updated message, with more detail about what we need to see." });
    // It kept its place in time: the wait was not reset.
    expect(q.queue[0].score.some((p) => p.rule === "waiting" && p.points === 4)).toBe(true);
    expect(await w.db.count("applications")).toBe(1);
  });

  it("counts earlier requests from the same address, and weighs a past refusal", async () => {
    const w = await world();
    const first = await w.apply({ ...FORM });
    await w.call("POST", `/api/admin/applications/${first.id}/decline`, { tell: false }, { token: await w.owner() });
    await w.apply({ ...FORM });
    const [again] = (await queue(w)).queue;
    expect(again).toMatchObject({ previous: 1, priority: 60 });
    expect(again.flags).toContain("declined_before");
  });
});

describe("deciding", () => {
  it("approving issues a license, tells the applicant, and can only happen once", async () => {
    const w = await world();
    const { id, token: status } = await w.apply({ ...FORM });
    const token = await w.owner();
    const approved = await w.call<Application>("POST", `/api/admin/applications/${id}/approve`, { typeId: "type_business", message: "Welcome aboard." }, { token });
    expect(approved.body).toMatchObject({ status: "approved", licenseId: expect.stringMatching(/^lic_/) });
    const license = (await w.call<{ license: Record<string, unknown> }>("GET", `/api/admin/licenses/${approved.body.licenseId}`, undefined, { token })).body.license;
    expect(license).toMatchObject({ number: expect.stringMatching(LICENSE), email: FORM.email, holderName: "Jane Doe", level: 2, status: "issued", requireNda: true, durationDays: 30, starts: "activation", applicationId: id });
    const mail = await w.lastMail(FORM.email, "apply.approved");
    expect(mail?.body).toContain("> Welcome aboard.");
    expect(mail?.body).toContain(`License: Business (${license.number})`);
    expect(mail?.body).toContain("Access for 30 days from your first sign-in.");
    expect(mail?.body).toContain("https://vault.test/#signin");
    expect((await w.call("POST", "/api/apply/status", { token: status })).body).toMatchObject({ status: "approved", email: FORM.email });

    expect((await w.call("POST", `/api/admin/applications/${id}/approve`, { typeId: "type_guest" }, { token })).status).toBe(409);
    expect((await w.call("POST", `/api/admin/applications/${id}/decline`, {}, { token })).status).toBe(409);
    expect(await w.db.count("licenses")).toBe(1);
  });

  it("two approvals at the same moment issue one license", async () => {
    const w = await world();
    const { id } = await w.apply();
    const token = await w.owner();
    const replies = await Promise.all([1, 2, 3].map(() => w.call("POST", `/api/admin/applications/${id}/approve`, { typeId: "type_guest" }, { token })));
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await w.db.count("licenses")).toBe(1);
  });

  it("lets the owner adjust the terms for one person when approving", async () => {
    const w = await world();
    const { id } = await w.apply();
    const token = await w.owner();
    const approved = await w.call<Application>("POST", `/api/admin/applications/${id}/approve`, { typeId: "type_guest", terms: { level: 3, durationDays: 5, starts: "issue", maxDevices: 1, folders: ["legal"] } }, { token });
    const { license } = (await w.call<{ license: Record<string, unknown> }>("GET", `/api/admin/licenses/${approved.body.licenseId}`, undefined, { token })).body;
    expect(license).toMatchObject({ level: 3, durationDays: 5, starts: "issue", maxDevices: 1, folders: ["legal"], expiresAt: new Date(w.now() + 5 * DAY).toISOString() });
    // The type itself is untouched.
    const types = (await w.call<{ id: string; level: number }[]>("GET", "/api/admin/license-types", undefined, { token })).body;
    expect(types.find((t) => t.id === "type_guest")?.level).toBe(1);
    const other = await w.apply();
    expect((await w.call("POST", `/api/admin/applications/${other.id}/approve`, { typeId: "type_guest", terms: { level: 9 } }, { token })).body).toMatchObject({ fields: { level: "choice" } });
    expect((await w.call("POST", `/api/admin/applications/${other.id}/approve`, { typeId: "nope" }, { token })).body).toMatchObject({ fields: { typeId: "choice" } });
  });

  it("finishes issuing a license that an interruption left undone", async () => {
    const w = await world();
    const { id } = await w.apply();
    const approved = await w.call<Application>("POST", `/api/admin/applications/${id}/approve`, { typeId: "type_guest" }, { token: await w.owner() });
    // As if the server had stopped between writing the decision and writing the license.
    await w.db.remove("licenses", { id: approved.body.licenseId! });
    await w.app.sweep();
    expect((await w.db.get("licenses", { id: approved.body.licenseId! }))?.email).toBe("guest1@studio.test");
    await w.app.sweep();
    expect(await w.db.count("licenses")).toBe(1);
  });

  it("declining tells the applicant only when the owner wants it to", async () => {
    const w = await world();
    const told = await w.apply({ email: "a@studio.test" });
    const silent = await w.apply({ email: "b@studio.test" });
    const token = await w.owner();
    await w.call("POST", `/api/admin/applications/${told.id}/decline`, { message: "Not at this stage.", tell: true }, { token });
    await w.call("POST", `/api/admin/applications/${silent.id}/decline`, { tell: false }, { token });
    expect((await w.lastMail("a@studio.test", "apply.declined"))?.body).toContain("> Not at this stage.");
    expect(await w.mailCount("b@studio.test", "apply.declined")).toBe(0);
    expect((await queue(w)).decided.map((a) => a.status)).toEqual(["declined", "declined"]);
  });

  it("lets the owner ask a question first, and the applicant answer from the page where they follow the request", async () => {
    const w = await world();
    const { id, token: status } = await w.apply({ ...FORM });
    const token = await w.owner();
    const asked = await w.call<Application>("POST", `/api/admin/applications/${id}/ask`, { message: "Which project are you financing?" }, { token });
    expect(asked.body).toMatchObject({ status: "info_requested", thread: [{ from: "owner", text: "Which project are you financing?" }] });
    const mail = await w.lastMail(FORM.email, "apply.info");
    expect(mail?.body).toContain("> Which project are you financing?");
    expect(mail?.body).toContain(`https://vault.test/#status-${status}`);
    expect((await w.call("POST", "/api/apply/reply", { token: status, text: "" })).status).toBe(400);
    const replied = await w.call<{ status: string; thread: unknown[] }>("POST", "/api/apply/reply", { token: status, text: "The first feature film." });
    expect(replied.body).toMatchObject({ status: "pending" });
    expect(replied.body.thread).toHaveLength(2);
    expect((await w.lastMail(OWNER, "owner.reply"))?.body).toContain("> The first feature film.");
    // There is nothing left to answer.
    expect((await w.call("POST", "/api/apply/reply", { token: status, text: "And another thing" })).status).toBe(409);
    expect((await queue(w)).queue[0].thread.map((m) => m.from)).toEqual(["owner", "applicant"]);
  });

  it("keeps the owner's private note, and erases a decided request on demand", async () => {
    const w = await world();
    const { id, token: status } = await w.apply();
    const token = await w.owner();
    expect((await w.call<Application>("POST", `/api/admin/applications/${id}/note`, { note: "Met at the festival." }, { token })).body.note).toBe("Met at the festival.");
    expect(JSON.stringify((await w.call("POST", "/api/apply/status", { token: status })).body)).not.toContain("festival");
    expect((await w.call("DELETE", `/api/admin/applications/${id}`, undefined, { token })).status).toBe(409);
    await w.call("POST", `/api/admin/applications/${id}/decline`, { tell: false }, { token });
    expect((await w.call("DELETE", `/api/admin/applications/${id}`, undefined, { token })).status).toBe(200);
    expect(await w.db.count("applications")).toBe(0);
  });

  it("opens the door at once to someone holding an invitation code set up for that", async () => {
    const w = await world();
    await settings(w, (s) => void (s.priority.invitations = [{ id: "i1", code: "CANNES-2027", label: "Cannes 2027", points: 30, autoApproveTypeId: "type_guest", active: true }]));
    expect((await w.call<{ form: { invitation: boolean } }>("GET", "/api/public")).body.form.invitation).toBe(true);
    const { token: status } = await w.apply({ ...FORM, invitationCode: "cannes 2027" });
    expect((await w.call("POST", "/api/apply/status", { token: status })).body).toMatchObject({ status: "approved" });
    expect(await w.mailCount(FORM.email, "apply.approved")).toBe(1);
    expect(await w.mailCount(FORM.email, "apply.received")).toBe(0);
    const { me } = await w.signIn(FORM.email);
    expect(me).toMatchObject({ role: "guest", license: { level: 1, status: "active" } });
    // The log says it was the code, not the owner, that approved.
    const entry = (await w.db.find("events", { action: "application.approved" }))[0];
    expect(entry).toMatchObject({ actor_type: "system", actor: "Cannes 2027" });
  });

  it("a blocked person can neither apply nor sign in, and is not told so", async () => {
    const w = await world();
    await w.approved("gone@studio.test");
    const token = await w.owner();
    const person = (await w.call<{ id: string; email: string }[]>("GET", "/api/admin/people", undefined, { token })).body.find((p) => p.email === "gone@studio.test")!;
    const guest = await w.signIn("gone@studio.test");
    expect((await w.call("PUT", `/api/admin/people/${person.id}`, { blocked: true }, { token })).status).toBe(200);
    expect((await w.call<{ me: unknown }>("GET", "/api/me", undefined, { token: guest.token })).body.me).toBeNull();
    const before = await w.db.count("mail");
    expect((await w.call("POST", "/api/auth/start", { email: "gone@studio.test" })).status).toBe(200);
    expect((await w.call("POST", "/api/apply", { ...FORM, email: "gone@studio.test" })).status).toBe(200);
    expect(await w.db.count("mail")).toBe(before);
    expect(await w.db.count("applications", { status: "unverified" })).toBe(0);
  });
});
