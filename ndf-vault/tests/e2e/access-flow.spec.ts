import { expect, test, type Page } from "@playwright/test";
import { mailCode, publishToRoom } from "./access-helpers";
import { go, openVault, textFile } from "./helpers";

/**
 * The whole way, through the screens, as two people would go it: a stranger
 * asks for access, the owner decides in the console, the guest signs in,
 * accepts what the license asks, reads a document, and loses access when the
 * owner withdraws it. In the demonstration, one page plays both parts.
 */
const GUEST = { name: "Avery Chen", email: "avery.chen@northlight.test", company: "Northlight Pictures", title: "SVP, Acquisitions" };

const toConsole = async (page: Page, tab = "") => {
  await page.locator("#demo-to-console").click();
  await expect(page.locator("#vault-main")).toBeVisible();
  await go(page, tab ? `access-${tab}` : "access");
  await expect(page.locator("[data-access-console]")).toBeVisible();
};

test("a stranger asks, the owner approves, the guest reads, the owner withdraws", async ({ page }) => {
  test.setTimeout(120_000);
  await openVault(page, "folder-start", { lang: "en" });
  await publishToRoom(page, [textFile("Project overview.txt", "Overview for partners. FS1 Film Part 1."), textFile("Term sheet.txt", "Terms, for partners only.")], { folder: "start", level: 1 });
  await page.evaluate(async () => {
    // The second document is for the deal room only.
    const { owner } = window.__ndfDemo;
    const doc = (await owner.admin.documents.list()).documents.find((d) => d.name === "Term sheet")!;
    await owner.admin.documents.publish(doc.id, { folderId: doc.folderId, name: doc.name, ext: doc.ext, kind: doc.kind, mime: doc.mime, size: doc.size, sha256: doc.sha256, pages: doc.pages, level: 3, protection: "view" });
  });

  /* ---- The stranger ---- */
  await go(page, "access");
  await page.getByRole("button", { name: "See the visitors’ entrance" }).click();
  await expect(page).toHaveURL(/#enter$/);
  // The demonstration says what it is, on the visitors' side too.
  await expect(page.getByText("Nothing leaves this browser.")).toBeVisible();
  await page.locator("#enter-apply").click();
  await expect(page.getByRole("heading", { name: "Request access" })).toBeVisible();
  // A form sent empty says what is missing instead of going anywhere.
  await page.locator("#apply-next").click();
  await expect(page.locator("#apply-name")).toHaveAttribute("aria-invalid", "true");
  await page.fill("#apply-name", GUEST.name);
  // A throwaway address first: the form takes the person back to it and says why.
  await page.fill("#apply-email", "avery@euploading.com");
  await page.fill("#apply-company", GUEST.company);
  await page.fill("#apply-title", GUEST.title);
  await page.locator("#apply-next").click();
  await expect(page.getByRole("heading", { name: "Your request" })).toBeVisible();
  await page.locator("#apply-category").selectOption("studio");
  await page.fill("#apply-message", "We are assessing the saga for our slate and would like to review the overview and the production plan.");
  // A form filled faster than a person can type is answered as if it were accepted, and dropped: the test takes its time, as a person would.
  await page.waitForTimeout(1700);
  await page.locator("#apply-next").click();
  await expect(page.locator("#apply-email")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Temporary email addresses are not accepted. Please use your work or personal address.")).toBeVisible();
  await page.fill("#apply-email", GUEST.email);
  await page.locator("#apply-next").click();
  await expect(page.getByRole("heading", { name: "Your request" })).toBeVisible();
  await page.locator("#apply-next").click();
  // The address is confirmed with a code. In the demonstration it is read in the mailbox.
  await expect(page.locator("[data-apply-step=code]")).toBeVisible();
  await page.locator("#demo-mailbox").click();
  const mailbox = page.getByRole("dialog");
  await expect(mailbox.locator(`[data-mail-to="${GUEST.email}"]`).first()).toBeVisible();
  await expect(mailbox).toContainText("confirm");
  await page.keyboard.press("Escape");
  await page.fill("#apply-code", await mailCode(page, GUEST.email));
  await page.locator("#apply-code-submit").click();
  // The request is in, and can be followed.
  await expect(page.locator("[data-request-status=pending]")).toBeVisible();
  // The request has a reference to quote. It is drawn at random: it says nothing of how many requests came before.
  await expect(page.getByText(/R-\d{8}-[0-9A-Z]{4}/).first()).toBeVisible();

  /* ---- The owner ---- */
  await toConsole(page, "requests");
  await expect(page.locator("[data-waiting-badge]").first()).toHaveText("1");
  const request = page.locator("[data-request]").filter({ hasText: GUEST.name });
  await expect(request).toHaveAttribute("data-band", "high");
  await expect(request).toContainText("Northlight Pictures");
  // The importance is explained, not just given.
  await expect(request).toContainText("Category");
  await request.getByRole("button", { name: "Approve" }).click();
  const approve = page.getByRole("dialog");
  await approve.locator("#approve-type").selectOption("type_guest");
  await approve.locator("button[type=submit]").click();
  await expect(approve).toBeHidden();
  await expect(page.locator("[data-waiting-badge]")).toHaveCount(0);
  // The owner was told of the request by email, and the guest of the decision.
  const kinds = await page.evaluate(async () => (await window.__ndfDemo.owner.admin.mail.list()).map((m) => m.kind));
  expect(kinds).toEqual(expect.arrayContaining(["owner.application", "apply.approved"]));

  /* ---- The guest ---- */
  await page.getByRole("button", { name: "See the visitors’ entrance" }).click();
  await page.locator("#enter-signin").click();
  await page.fill("#signin-email", GUEST.email);
  await page.locator("#signin-send").click();
  await expect(page.locator("[data-signin-step=code]")).toBeVisible();
  // A wrong code says how many tries are left.
  await page.fill("#signin-code", "00000000");
  await page.locator("#signin-code-submit").click();
  await expect(page.getByText(/That code is not right\. \d tries left\./)).toBeVisible();
  await page.fill("#signin-code", await mailCode(page, GUEST.email));
  await page.locator("#signin-code-submit").click();
  // Before anything: the terms and the confidentiality agreement.
  await expect(page.locator("[data-agreement=terms]")).toBeVisible();
  await expect(page.locator("#agree-continue")).toBeDisabled();
  // Each text the license asks for is accepted on its own: even the first level asks for both.
  await expect(page.locator("[data-agreement=nda]")).toBeVisible();
  await page.locator("#agree-terms").check();
  await expect(page.locator("#agree-continue")).toBeDisabled();
  await page.locator("#agree-nda").check();
  await page.locator("#agree-continue").click();
  // The room: what the license covers, and nothing of the rest.
  await expect(page.getByRole("heading", { name: `Welcome, ${GUEST.name}` })).toBeVisible();
  await page.locator("[data-folder=start]").first().click();
  await expect(page.locator("[data-doc]")).toHaveCount(1);
  await expect(page.locator("#portal-main")).toContainText("Project overview");
  await expect(page.locator("#portal-main")).not.toContainText("Term sheet");
  await page.locator("[data-open]").first().click();
  const viewer = page.getByRole("dialog");
  await expect(viewer).toContainText("Overview for partners.");
  // Reading only: no download is offered, and the opening is on record with the code the reader's copy carries.
  await expect(viewer.getByRole("button", { name: /Download/ })).toHaveCount(0);
  const opened = await page.evaluate(async () => (await window.__ndfDemo.owner.admin.log.list({ group: "documents" })).entries.find((e) => e.action === "document.opened"));
  expect(opened?.detail.code).toMatch(/\S{6,}/);
  expect(opened?.actor).toContain("Avery Chen");
  await page.keyboard.press("Escape");

  /* ---- The owner sees the opening, then withdraws the license ---- */
  await toConsole(page, "log");
  await expect(page.locator("[data-access-console]")).toContainText("Project overview");
  await go(page, "access-licenses");
  await page.locator("[data-license]").filter({ hasText: GUEST.name }).first().click();
  await page.getByRole("button", { name: "Withdraw" }).first().click();
  const withdraw = page.getByRole("dialog");
  await withdraw.locator("button[type=submit]").click();
  await expect(withdraw).toBeHidden();

  /* ---- The guest is out at once ---- */
  await go(page, "portal");
  await expect(page.locator("#signin-email")).toBeVisible();
  const codesSent = () => page.evaluate(async (to) => (await window.__ndfDemo.owner.admin.mail.list()).filter((m) => m.to === to && m.kind === "code.signin").length, GUEST.email);
  const before = await codesSent();
  await page.fill("#signin-email", GUEST.email);
  await page.locator("#signin-send").click();
  // The page answers as it does for anyone, so that it cannot be used to learn who has access: but no code goes out.
  await expect(page.locator("[data-signin-step=code]")).toBeVisible();
  expect(await codesSent()).toBe(before);
});
