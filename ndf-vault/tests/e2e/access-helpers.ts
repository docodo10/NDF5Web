import type { Page } from "@playwright/test";
import type { DemoHandle } from "../../src/lib/access/provider";
import type { Upload } from "./helpers";

/**
 * Helpers for the access screens. They reach the demonstration through the
 * handle it leaves on the page (`window.__ndfDemo`), to set a scene quickly:
 * the screens themselves are then exercised by the tests, as a person would.
 */
declare global {
  interface Window {
    __ndfDemo: DemoHandle;
  }
}

export interface Applicant {
  email: string;
  name: string;
  company: string;
  title: string;
  category: string;
  message: string;
  referral?: string;
  lang?: "en" | "fr";
}

/** People who ask for access in the tests. Invented, like their companies. */
export const APPLICANTS: Record<string, Applicant> = {
  studio: { email: "avery.chen@northlight.test", name: "Avery Chen", company: "Northlight Pictures", title: "SVP, Acquisitions", category: "studio", message: "We are assessing the saga for our 2029 slate and would like to review the overview, the screenplays and the production plan.", referral: "Introduced by Morgan Ellis" },
  financier: { email: "s.okafor@harbourcap.test", name: "Sade Okafor", company: "Harbour Capital", title: "Partner", category: "financier", message: "Following our call, please open the business and finance documents so that our team can begin its review." },
  agent: { email: "lucas.martin@agencemartin.test", name: "Lucas Martin", company: "Agence Martin", title: "Agent artistique", category: "representation", message: "Je représente deux comédiens pressentis pour la saga et j’aimerais consulter les scénarios avant notre rencontre.", lang: "fr" },
  producer: { email: "p.novak@lanternfilms.test", name: "Petra Novak", company: "Lantern Films", title: "Producer", category: "producer", message: "Interested in co-producing the first film. Could we see the production overview and the schedule?" },
  press: { email: "jo.reyes@screenweekly.test", name: "Jo Reyes", company: "Screen Weekly", title: "Staff writer", category: "press", message: "Writing a piece on independent sagas in development and hoping to read the public overview." },
  fan: { email: "demo.fan.ndfvault@gmail.com", name: "Sam Rivers", company: "Independent", title: "", category: "other", message: "Big fan of the project, would love to read anything you can share with me." },
  talent: { email: "noor.haddad@haddad.test", name: "Noor Haddad", company: "Haddad Studio", title: "Director of photography", category: "talent", message: "I was approached about the first film and would like to read the screenplay and the visual references." },
};

/** The code in the last message the demonstration "sent" to an address. */
export async function mailCode(page: Page, to: string): Promise<string> {
  return page.evaluate(async (address) => {
    const mail = await window.__ndfDemo.owner.admin.mail.list();
    const code = mail.find((m) => m.to === address && m.kind.startsWith("code."))?.text.match(/^\d{6,10}$/m)?.[0];
    if (!code) throw new Error(`no code was sent to ${address}`);
    return code;
  }, to);
}

/** Sends and confirms a request for access, as a visitor would, without going through the screens. */
export async function seedRequest(page: Page, applicant: Applicant): Promise<{ id: string; token: string; reference: string }> {
  return page.evaluate(async (a) => {
    const { owner, visitor } = window.__ndfDemo;
    const challenge = await visitor.pub.apply({ email: a.email, name: a.name, company: a.company, title: a.title, category: a.category, message: a.message, referral: a.referral ?? "", invitationCode: "", answers: {}, lang: a.lang ?? "en", website: "", elapsedMs: 9000 });
    const code = (await owner.admin.mail.list()).find((m) => m.to === a.email && m.kind === "code.apply")!.text.match(/^\d{6,10}$/m)![0];
    const result = await visitor.auth.verify(challenge.challengeId, code);
    if (result.kind !== "application") throw new Error("the request was not confirmed");
    return { id: result.token.split(".")[0], token: result.token, reference: result.status.reference };
  }, applicant);
}

/** A request, approved with a license type. Resolves the license's id. */
export async function seedApproved(page: Page, applicant: Applicant, typeId = "type_guest"): Promise<string> {
  const { id } = await seedRequest(page, applicant);
  return page.evaluate(async ([applicationId, type]) => (await window.__ndfDemo.owner.admin.applications.approve(applicationId, { typeId: type })).licenseId!, [id, typeId] as const);
}

/**
 * Signs the demonstration's visitor in as someone who holds a license, and
 * accepts what the license requires unless told not to. Afterwards, going to
 * "#portal" shows their room.
 */
export async function enterAsGuest(page: Page, email: string, options: { accept?: boolean } = {}): Promise<void> {
  await page.evaluate(
    async ([address, accept]) => {
      const { owner, visitor } = window.__ndfDemo;
      const challenge = await visitor.auth.start(address, "en");
      const code = (await owner.admin.mail.list()).find((m) => m.to === address && m.kind === "code.signin")!.text.match(/^\d{6,10}$/m)![0];
      const result = await visitor.auth.verify(challenge.challengeId, code);
      if (result.kind !== "session") throw new Error("not signed in");
      if (accept && result.me.agreements.length) await visitor.portal.accept(Object.fromEntries(result.me.agreements.map((a) => [a.kind, a.version])));
    },
    [email, options.accept !== false] as const,
  );
}

/**
 * Uploads files to the vault through its interface, then publishes them to
 * the room. `folder` is a folder id of the vault ("legal", "start"…).
 */
export async function publishToRoom(page: Page, files: Upload[], options: { folder?: string; level?: 1 | 2 | 3; protection?: "standard" | "view" | "high" } = {}): Promise<void> {
  await page.locator("#vault-main").getByRole("button", { name: /^(Téléverser|Upload)$/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#upload-input").setInputFiles(files);
  await dialog.locator("#upload-folder").selectOption(options.folder ?? "start");
  await dialog.locator("button[type=submit]").click();
  await dialog.waitFor({ state: "hidden" });
  await page.evaluate(
    async ([names, level, protection]) => {
      const { owner, vault } = window.__ndfDemo;
      await owner.admin.documents.syncFolders(vault.folders().map((f, i) => ({ id: f.id, parentId: f.parentId, name: f.name, code: f.code ?? "", index: f.index ?? "", sort: i })));
      for (const name of names) {
        const file = vault.files().find((f) => `${f.name}.${f.ext}` === name && !f.sample && !f.deleted);
        if (!file?.sha256) throw new Error(`${name} is not in the vault`);
        const result = await owner.admin.documents.publish(file.id, { folderId: file.folderId, name: file.name, ext: file.ext, kind: file.kind, mime: file.mime ?? "", size: file.size, sha256: file.sha256, pages: file.pages, level, protection });
        if (result.needsContent) await owner.admin.documents.store(file.id, (await vault.read(file.id))!);
      }
    },
    [files.map((f) => f.name), options.level ?? 1, options.protection ?? "view"] as const,
  );
}

/**
 * A console with something of everything in it: requests waiting at each
 * level of importance, one with a question asked, one declined, licenses in
 * several states, keys handed out, a guest's question, and an alert.
 */
export async function seedConsole(page: Page): Promise<void> {
  const A = APPLICANTS;
  await seedRequest(page, A.studio);
  await seedRequest(page, A.financier);
  await seedRequest(page, A.press);
  await seedRequest(page, A.fan);
  const agent = await seedRequest(page, A.agent);
  const producer = await seedRequest(page, A.producer);
  await seedApproved(page, A.talent, "type_business");
  await page.evaluate(
    async ([agentId, producerId, talentEmail]) => {
      const { owner, visitor } = window.__ndfDemo;
      const code = async (to: string, kind: string) => (await owner.admin.mail.list()).find((m) => m.to === to && m.kind === kind)!.text.match(/^\d{6,10}$/m)![0];
      await owner.admin.applications.ask(agentId, "Quels comédiens représentez-vous pour ce projet ?");
      await owner.admin.applications.decline(producerId, { message: "We are not looking for co-producers at this stage.", tell: true });
      await owner.admin.licenses.issue({ mode: "email", typeId: "type_guest", email: "robin.vale@orchardmedia.test", name: "Robin Vale", company: "Orchard Media", message: "As discussed at the market." });
      await owner.admin.licenses.issue({ mode: "key", typeId: "type_guest", count: 3, note: "Handed out at the market." });
      const suspended = (await owner.admin.licenses.issue({ mode: "email", typeId: "type_deal", email: "kai.lund@fjordpictures.test", name: "Kai Lund", company: "Fjord Pictures", notify: false })).licenses[0];
      await owner.admin.licenses.suspend(suspended.id, { reason: "Paused while the term sheet is revised." });
      // The talent signs in, accepts the agreements and asks a question.
      const challenge = await visitor.auth.start(talentEmail, "en");
      const session = await visitor.auth.verify(challenge.challengeId, await code(talentEmail, "code.signin"));
      if (session.kind === "session") await visitor.portal.accept(Object.fromEntries(session.me.agreements.map((a) => [a.kind, a.version])));
      await visitor.portal.ask({ kind: "question", subject: "Shooting dates", body: "Are the dates in the production overview firm, or still open to change?" });
      await visitor.auth.signOut();
      // Someone guesses codes for an address that has access: the owner is alerted.
      for (let i = 0; i < 5; i++) {
        const guess = await visitor.auth.start(talentEmail, "en");
        await visitor.auth.verify(guess.challengeId, "000000").catch(() => undefined);
      }
    },
    [agent.id, producer.id, A.talent.email] as const,
  );
}
