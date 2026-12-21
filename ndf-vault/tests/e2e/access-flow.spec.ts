import { expect, test, type Page } from "@playwright/test";
import { APPLICANTS, enterAsGuest, mailCode, publishToRoom, seedApproved } from "./access-helpers";
import { para } from "../fixtures/office";
import { docxFile, downloaded, go, openVault, pdfFile, pdfWords, textFile } from "./helpers";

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

test("a guest's copy carries their name, and the owner sees how long they read", async ({ page }) => {
  test.setTimeout(120_000);
  await openVault(page, "folder-start", { lang: "en" });
  await publishToRoom(page, [docxFile("Pitch letter.docx", para("Dear partners.")), await pdfFile("Budget summary.pdf", 2, "Budget")], { folder: "start", level: 1, protection: "standard" });
  const applicant = APPLICANTS.financier;
  const licenseId = await seedApproved(page, applicant, "type_business");
  await page.evaluate(async (id) => void (await window.__ndfDemo.owner.admin.licenses.edit(id, { terms: { allowDownload: true, protection: "standard" } })), licenseId);
  await enterAsGuest(page, applicant.email);
  await go(page, "portal");
  await page.locator("[data-folder=start]").first().click();

  // The Word copy leaves as a PDF. By default a copy stays text, marked the way studios mark scripts: the name alone across the page, the company under it, and the line that traces it at the foot.
  const word = page.locator("[data-doc]").filter({ hasText: "Pitch letter" });
  await expect(word.locator("[data-download]")).toHaveAttribute("aria-label", "Download Pitch letter.docx as PDF");
  const [fromWord] = await Promise.all([page.waitForEvent("download"), word.locator("[data-download]").click()]);
  expect(fromWord.suggestedFilename()).toBe("Pitch letter.pdf");
  const [wordWords] = await pdfWords(await downloaded(fromWord));
  expect(wordWords).toContain("Dear partners.");
  expect(wordWords).toContain("SADE OKAFOR");

  const pdf = page.locator("[data-doc]").filter({ hasText: "Budget summary" });
  const [pdfDownload] = await Promise.all([page.waitForEvent("download"), pdf.locator("[data-download]").click()]);
  const textCopy = await downloaded(pdfDownload);
  const words = await pdfWords(textCopy);
  expect(words).toHaveLength(2);
  expect(words[0]).toContain("Budget - page 1");
  expect(words[0]).toContain("SADE OKAFOR");
  expect(words[0]).toContain("HARBOUR CAPITAL");
  expect(words[0]).toContain("Prepared for Sade Okafor · Harbour Capital · s.okafor@harbourcap.test");
  // The downloads are on record, each with the number of its copy, printed at the foot of the pages.
  const downloadsOf = () => page.evaluate(async () => (await window.__ndfDemo.owner.admin.log.list({ group: "documents" })).entries.filter((e) => e.action === "document.downloaded").map((e) => e.detail));
  const downloads = await downloadsOf();
  expect(downloads).toHaveLength(2);
  // Newest first: the Word copy was the first download.
  expect(downloads.at(-1)?.as).toBe("pdf");
  expect(words[1]).toContain(String(downloads[0]?.code));
  expect(downloads[0]?.burned).toBeUndefined();

  // Where the owner asks for it, the copy is burned into its pages: each page is a picture where the name is part of the page, with nothing to select and delete.
  await page.evaluate(async () => {
    const { owner } = window.__ndfDemo;
    const doc = (await owner.admin.documents.list()).documents.find((d) => d.name === "Pitch letter")!;
    await owner.admin.documents.setCopies(doc.id, true);
  });
  const [burnedDownload] = await Promise.all([page.waitForEvent("download"), word.locator("[data-download]").click()]);
  const wordCopy = await downloaded(burnedDownload);
  expect(await pdfWords(wordCopy)).toEqual([""]);
  const newest = (await downloadsOf())[0];
  expect(newest?.burned).toBe(true);
  const wordCode = String(newest?.code);

  // Reading: the seconds the document stays on screen are reported when it closes.
  await word.locator("[data-open]").click();
  await expect(page.getByRole("dialog")).toContainText("Dear partners.");
  await page.waitForTimeout(3200);
  await page.keyboard.press("Escape");
  await expect
    .poll(async () => page.evaluate(async () => (await window.__ndfDemo.owner.admin.log.list({ group: "documents" })).entries.find((e) => e.action === "document.read")?.detail.seconds))
    .toBeGreaterThanOrEqual(2);

  // The owner reads it in the log, and on the person's card.
  await page.locator("#demo-to-console").click();
  await go(page, "access-log");
  await expect(page.locator("[data-access-console]")).toContainText(/read.*Pitch letter/);
  await go(page, "access-people");
  await page.locator(`[data-person][data-email="${applicant.email}"]`).click();
  const card = page.locator("[data-person-dialog]");
  await expect(card.locator("[data-time-spent]")).toContainText("In the Vault");
  await expect(card.locator("[data-read-time]")).toHaveText(/^\d+ s$/);
  await expect(card.locator("[data-read-documents]")).toContainText("Pitch letter.docx");
  await expect(card.locator("[data-read-documents]")).toContainText("downloaded 2×");
  await page.keyboard.press("Escape");
  // The same, on their license.
  await go(page, "access-licenses");
  await page.locator("[data-license]").filter({ hasText: applicant.name }).first().click();
  const onLicense = page.locator("[data-license-time-spent]");
  await expect(onLicense.locator("[data-time-spent]")).toContainText("In the Vault");
  await expect(onLicense.locator("[data-read-time]")).toHaveText(/^\d+ s$/);
  await expect(onLicense.locator("[data-read-documents]")).toContainText("Pitch letter.docx");

  // A copy found outside the room: its hidden mark says whose it was. The text copy has none.
  await go(page, "access-documents");
  await page.locator("[data-trace-copy]").click();
  const trace = page.locator("[data-trace-dialog]");
  await trace.locator("[data-trace-input]").setInputFiles({ name: "found.pdf", mimeType: "application/pdf", buffer: wordCopy });
  await expect(trace).toHaveAttribute("data-trace", "found", { timeout: 20_000 });
  await expect(trace.locator("[data-trace-result]")).toContainText("This is Sade Okafor’s copy");
  await expect(trace.locator("[data-trace-result]")).toContainText(`Copy no. ${wordCode}`);
  await expect(trace.locator("[data-trace-result]")).toContainText("Pitch letter.docx");
  await trace.locator("[data-trace-input]").setInputFiles({ name: "found.pdf", mimeType: "application/pdf", buffer: textCopy });
  await expect(trace).toHaveAttribute("data-trace", "none", { timeout: 20_000 });
  await page.keyboard.press("Escape");

  // The owner gives the PDF they saved from Word: guests now receive that one, with their name on it.
  const row = page.locator("[data-document]").filter({ hasText: "Pitch letter" });
  const line = row.locator("[data-copies-line]");
  await expect(line).toHaveAttribute("data-pdf-version", "none");
  await expect(line).toHaveText("Guests’ copies: burned into the page · PDF prepared by the Vault");
  await expect(page.locator("[data-document]").filter({ hasText: "Budget summary" }).locator("[data-copies-line]")).toHaveText("Guests’ copies: text");
  // The owner chooses in the window too.
  const budgetLine = page.locator("[data-document]").filter({ hasText: "Budget summary" }).locator("[data-copies-line]");
  await budgetLine.click();
  const budgetDialog = page.locator("[data-copies-dialog]");
  await expect(budgetDialog.locator("[data-copies=text]")).toBeChecked();
  await budgetDialog.locator("[data-copies=burned]").click();
  await expect(budgetDialog).toHaveAttribute("data-burned", "yes");
  await page.keyboard.press("Escape");
  await expect(budgetLine).toHaveText("Guests’ copies: burned into the page");
  await line.click();
  const dialog = page.locator("[data-copies-dialog]");
  await expect(dialog).toHaveAttribute("data-pdf-version", "none");
  await expect(dialog.locator("[data-copies=burned]")).toBeChecked();
  // Something that is not a PDF is turned away.
  await dialog.locator("[data-pdf-input]").setInputFiles({ name: "Pitch letter.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(page.getByText("This file is not a PDF.")).toBeVisible();
  await dialog.locator("[data-pdf-input]").setInputFiles(await pdfFile("Pitch letter.pdf", 3, "Saved from Word"));
  await expect(dialog).toBeHidden();
  await expect(line).toHaveAttribute("data-pdf-version", "attached");

  await go(page, "portal");
  await page.locator("[data-folder=start]").first().click();
  const [fromOwner] = await Promise.all([page.waitForEvent("download"), page.locator("[data-doc]").filter({ hasText: "Pitch letter" }).locator("[data-download]").click()]);
  expect(fromOwner.suggestedFilename()).toBe("Pitch letter.pdf");
  const fromOwnerCopy = await downloaded(fromOwner);
  expect(await pdfWords(fromOwnerCopy)).toEqual(["", "", ""]);
  expect((await downloadsOf())[0]?.as).toBe("owner_pdf");

  // Taken away again, the Vault prepares the PDF once more.
  await page.evaluate(async () => {
    const { owner } = window.__ndfDemo;
    const doc = (await owner.admin.documents.list()).documents.find((d) => d.name === "Pitch letter")!;
    await owner.admin.documents.removePdf(doc.id);
  });
  const [again] = await Promise.all([page.waitForEvent("download"), page.locator("[data-doc]").filter({ hasText: "Pitch letter" }).locator("[data-download]").click()]);
  expect(await pdfWords(await downloaded(again))).toEqual([""]);
});
