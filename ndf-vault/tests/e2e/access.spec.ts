import { expect, test } from "@playwright/test";
import { APPLICANTS, seedConsole, seedRequest } from "./access-helpers";
import { go, main, openVault, sidebar } from "./helpers";

test.describe("the access console", () => {
  test("is in the menu, and shows how many requests are waiting", async ({ page }) => {
    await openVault(page, "home", { lang: "en" });
    const entry = page.getByRole("navigation").first().getByRole("button", { name: /^Access/ });
    await expect(entry).toBeVisible();
    await expect(page.locator("[data-waiting-badge]")).toHaveCount(0);
    await seedRequest(page, APPLICANTS.studio);
    await seedRequest(page, APPLICANTS.press);
    await entry.click();
    await expect(page).toHaveURL(/#access$/);
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Access");
    await expect(page.locator("[data-waiting-badge]").first()).toHaveText("2");
    // Without a server, the console says so before anything else.
    await expect(page.locator("[data-demo-notice]")).toContainText("Demonstration: no server is connected");
  });

  test("keeps what happened in it across a reload, with the vault", async ({ page }) => {
    await openVault(page, "access", { lang: "en" });
    await seedConsole(page);
    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.locator("#vault-main")).toBeVisible();
    const counts = await page.evaluate(async () => (await window.__ndfDemo.owner.admin.overview()).counts);
    expect(counts).toMatchObject({ pending: 4, infoRequested: 1, activeLicenses: 1, openQuestions: 1 });
    expect(counts.issuedLicenses).toBe(4);
    await expect(page.locator("[data-waiting-badge]").first()).toHaveText("4");
  });

  test("speaks French when the vault does", async ({ page }) => {
    await openVault(page, "access");
    await expect(sidebar(page).getByRole("button", { name: /^Accès/ })).toBeVisible();
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Accès");
    await go(page, "access-requests");
    await expect(main(page).getByRole("tab", { name: "Demandes" })).toHaveAttribute("aria-selected", "true");
  });
});
