import { expect, test, type Page } from "@playwright/test";
import { APPLICANTS, enterAsGuest, mailCode, seedApproved, seedRequest } from "./access-helpers";
import { go, openVault } from "./helpers";

/**
 * Each screen of the access system, used as a person would use it: what a
 * button says it does is what the test checks happened.
 */
const consoleAt = async (page: Page, tab = "") => {
  await go(page, tab ? `access-${tab}` : "access");
  await expect(page.locator(`[data-access-tab=${tab || "overview"}]`)).toBeVisible();
};

test.describe("license keys", () => {
  test("are made in the console, shown once, and each lets one person in", async ({ page }) => {
    await openVault(page, "access-licenses", { lang: "en" });
    await page.getByRole("button", { name: "Issue a license" }).click();
    const issue = page.getByRole("dialog");
    await issue.getByText("As keys").click();
    await issue.locator("#issue-count").fill("3");
    await issue.locator("[data-action=issue-submit]").click();
    // The keys, this once. The dialog does not close until the owner says they are kept.
    await expect(issue.locator("[data-key]")).toHaveCount(3);
    const key = (await issue.locator("[data-key]").first().textContent())!.trim();
    expect(key).toMatch(/^NDF5(-[0-9A-Z]{5}){3}$/);
    await expect(issue.locator("[data-action=keys-done]")).toBeDisabled();
    await issue.locator("#keys-saved").check();
    await issue.locator("[data-action=keys-done]").click();
    await expect(issue).toBeHidden();
    await expect(page.locator("[data-license][data-status=issued]")).toHaveCount(3);
    // Nowhere in the console is a key readable again.
    await expect(page.locator("[data-access-console]")).not.toContainText(key);

    // Someone who was handed one.
    await go(page, "key");
    await page.fill("#redeem-key", key.toLowerCase());
    await page.fill("#redeem-name", "Robin Vale");
    await page.fill("#redeem-email", "robin.vale@orchardmedia.test");
    await page.locator("#redeem-send").click();
    await expect(page.locator("[data-redeem-step=code]")).toBeVisible();
    await page.fill("#redeem-code", await mailCode(page, "robin.vale@orchardmedia.test"));
    await page.locator("#redeem-code-submit").click();
    await page.locator("#agree-terms").check();
    await page.locator("#agree-nda").check();
    await page.locator("#agree-continue").click();
    await expect(page.getByRole("heading", { name: "Welcome, Robin Vale" })).toBeVisible();
    // From inside the room there is a way back to the site: the mark, and a line of the account menu. Both open it beside the room.
    await expect(page.locator("[data-portal-bar] [data-site-home]")).toHaveAttribute("href", "https://www.ndf5.com/");
    await expect(page.locator("[data-portal-bar] [data-site-home]")).toHaveAttribute("target", "_blank");

    // The same key, in other hands, opens nothing: it belongs to the first person now.
    await page.locator("[data-account-menu]").click();
    await expect(page.getByRole("menuitem", { name: "Back to ndf5.com" })).toBeVisible();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page.locator("#enter-key")).toBeVisible();
    await page.locator("#enter-key").click();
    await page.fill("#redeem-key", key);
    await page.fill("#redeem-name", "Someone Else");
    await page.fill("#redeem-email", "someone.else@elsewhere.test");
    await page.locator("#redeem-send").click();
    await expect(page.locator("[data-redeem-refused]")).toBeVisible();
    await consoleAt(page, "licenses");
    await expect(page.locator("[data-license][data-status=active]")).toHaveCount(1);
    await expect(page.locator("[data-license][data-status=issued]")).toHaveCount(2);
  });
});

test.describe("a request", () => {
  test("can be answered with a question; the applicant replies where they follow it, and a refusal reaches them", async ({ page }) => {
    await openVault(page, "access", { lang: "en" });
    const { token } = await seedRequest(page, APPLICANTS.financier);
    await consoleAt(page, "requests");
    await page.locator("[data-request]").first().locator("[data-cell=who]").click();
    const detail = page.locator("[data-request-detail]");
    await expect(detail).toContainText("Harbour Capital");
    await detail.locator("[data-action=ask]").click();
    await page.fill("#ask-message", "Which of the films is your fund considering?");
    await page.getByRole("dialog").locator("button[type=submit]").click();
    await expect(detail).toHaveAttribute("data-status", "info_requested");

    // The applicant, on the page their email led to.
    await go(page, `status-${token}`);
    await expect(page.locator("[data-request-status=info_requested]")).toBeVisible();
    await expect(page.getByText("Which of the films is your fund considering?")).toBeVisible();
    await page.fill("#status-reply", "The first one, for our spring fund.");
    await page.locator("#status-reply-send").click();
    await expect(page.locator("[data-from=applicant]").last()).toContainText("The first one, for our spring fund.");

    // The owner reads the answer, and decides.
    await consoleAt(page, "requests");
    await page.locator("[data-request]").first().locator("[data-cell=who]").click();
    await expect(detail.locator("[data-from=applicant]").last()).toContainText("The first one");
    await detail.locator("[data-action=decline]").click();
    await page.fill("#decline-message", "We are not raising at this stage.");
    await page.getByRole("dialog").locator("button[type=submit]").click();
    await expect(detail).toHaveAttribute("data-status", "declined");
    await go(page, `status-${token}`);
    await expect(page.locator("[data-request-status=declined]")).toContainText("This request was not granted.");
    // The owner's words went to the applicant by email, as the dialog said they would.
    const told = await page.evaluate(async (to) => (await window.__ndfDemo.owner.admin.mail.list()).find((m) => m.to === to && m.kind === "apply.declined")?.text, APPLICANTS.financier.email);
    expect(told).toContain("> We are not raising at this stage.");
  });
});

test.describe("a guest's question", () => {
  test("reaches the owner, whose answer the guest then reads", async ({ page }) => {
    await openVault(page, "access", { lang: "en" });
    await seedApproved(page, APPLICANTS.talent, "type_business");
    await enterAsGuest(page, APPLICANTS.talent.email);
    await go(page, "portal-questions");
    await page.fill("#question-subject", "Shooting dates");
    await page.fill("#question-body", "Are the dates in the overview firm?");
    await page.locator("form").filter({ has: page.locator("#question-subject") }).locator("button[type=submit]").click();
    await expect(page.locator("[data-question][data-question-status=open]")).toContainText("Shooting dates");

    await consoleAt(page, "questions");
    const question = page.locator("[data-question][data-status=open]");
    await expect(question).toContainText("Are the dates in the overview firm?");
    await question.getByRole("button", { name: "Answer", exact: true }).click();
    await question.locator("textarea").fill("Firm for the first block, open for the second.");
    await question.locator("button[type=submit]").click();
    await expect(page.locator("[data-question][data-status=answered]")).toHaveCount(1);

    await go(page, "portal-questions");
    await expect(page.locator("[data-question][data-question-status=answered]")).toContainText("Firm for the first block");
  });
});

test.describe("the records", () => {
  test("the log can be checked, a message read, and a person blocked: who is then out at once", async ({ page }) => {
    await openVault(page, "access", { lang: "en" });
    await seedApproved(page, APPLICANTS.talent, "type_business");
    await enterAsGuest(page, APPLICANTS.talent.email);

    await consoleAt(page, "log");
    await page.getByRole("button", { name: "Check that the log is intact" }).click();
    await expect(page.locator("[data-check-result=intact]")).toBeVisible();

    await consoleAt(page, "mail");
    await page.locator(`[data-mail][data-to="${APPLICANTS.talent.email}"]`).first().click();
    await expect(page.getByRole("dialog")).toContainText(APPLICANTS.talent.email);
    await page.keyboard.press("Escape");

    await consoleAt(page, "people");
    await page.locator(`[data-person][data-email="${APPLICANTS.talent.email}"]`).click();
    const person = page.locator("[data-person-dialog]");
    await person.getByRole("button", { name: /^Block/ }).click();
    await page.getByRole("dialog").last().locator("button[type=submit]").click();
    await expect(page.locator(`[data-person][data-email="${APPLICANTS.talent.email}"]`)).toHaveAttribute("data-blocked", "true");
    await go(page, "portal");
    await expect(page.locator("#signin-email")).toBeVisible();
  });
});

test.describe("the settings", () => {
  test("take effect when saved, and stay across a reload", async ({ page }) => {
    await openVault(page, "access-settings", { lang: "en" });
    await page.locator("[data-jump=security]").click();
    const digits = page.locator('[data-field="security.codeDigits"] input');
    await expect(digits).toHaveValue("8");
    await digits.fill("6");
    await page.locator("#settings-save").click();
    // Once saved there is nothing left to save: the bar that offered it goes away.
    await expect(page.locator("#settings-save")).toHaveCount(0);
    await page.waitForTimeout(700);
    await page.reload();
    await expect(page.locator("#vault-main")).toBeVisible();
    await page.locator("[data-jump=security]").click();
    await expect(page.locator('[data-field="security.codeDigits"] input')).toHaveValue("6");
    // The next code asked for has the new length.
    await go(page, "signin");
    await page.fill("#signin-email", "anyone@elsewhere.test");
    await page.locator("#signin-send").click();
    await expect(page.locator("#signin-code")).toHaveAttribute("maxlength", "6");
  });
});
