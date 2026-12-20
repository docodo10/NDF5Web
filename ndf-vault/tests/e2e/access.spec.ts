import { expect, test } from "@playwright/test";
import { APPLICANTS, enterAsGuest, seedApproved, seedConsole, seedRequest } from "./access-helpers";
import { dialog, go, main, openVault, pdfFile, row, sidebar, textFile, toast, upload } from "./helpers";

test.describe("the access console", () => {
  test("is in the menu, and shows how many requests are waiting", async ({ page }) => {
    await openVault(page, "home", { lang: "en" });
    const entry = page.getByRole("navigation").first().getByRole("button", { name: /^Access/ });
    await expect(entry).toBeVisible();
    await expect(page.locator("[data-waiting-badge]")).toHaveCount(0);
    await seedRequest(page, APPLICANTS.studio);
    await seedRequest(page, APPLICANTS.press);
    // The vault's home page puts what is waiting on the owner first, one click from the queue.
    await go(page, "files");
    await go(page, "home");
    await expect(page.locator("[data-home-waiting]")).toContainText("Requests for access waiting for your decision");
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

test.describe("publishing to the room", () => {
  const published = (page: import("@playwright/test").Page) => page.evaluate(async () => (await window.__ndfDemo.owner.admin.documents.list()).documents.map((d) => ({ name: d.name, ext: d.ext, level: d.level, protection: d.protection, folderId: d.folderId })));

  test("a document of the vault goes to the room from its menu, at the level and protection chosen", async ({ page }) => {
    await openVault(page, "folder-legal", { lang: "en" });
    await page.locator("#vault-main").getByRole("button", { name: "Upload" }).first().click();
    await dialog(page).locator("#upload-input").setInputFiles([await pdfFile("Option agreement.pdf", 2)]);
    await dialog(page).locator("#upload-folder").selectOption("legal");
    await dialog(page).locator("button[type=submit]").click();
    await expect(row(page, "Option agreement")).toBeVisible();
    // Nothing is in the room until the owner says so.
    expect(await published(page)).toEqual([]);

    await page.getByRole("button", { name: "Actions for Option agreement.pdf" }).click();
    await page.getByRole("menuitem", { name: "Publish to the room" }).click();
    const d = page.getByRole("dialog", { name: "Publish to the room" });
    await expect(d).toContainText("The Vault is your own working space");
    await expect(d).toContainText("Demonstration: nothing leaves this browser.");
    await d.locator("#publish-level").selectOption("2");
    await d.locator("#publish-protection").selectOption("high");
    await d.locator("button[type=submit]").click();
    await expect(toast(page)).toContainText("1 document published to the room");
    expect(await published(page)).toEqual([{ name: "Option agreement", ext: "pdf", level: 2, protection: "high", folderId: "legal" }]);

    // The file's information says where it stands, and leads back to the dialog.
    await page.getByRole("button", { name: "Actions for Option agreement.pdf" }).click();
    await page.getByRole("menuitem", { name: "Information" }).click();
    const status = page.locator("[data-info-panel] [data-room-status]");
    await expect(status).toHaveText("Published · Level 2 · Business");
    await expect(status).toHaveAttribute("data-room-status", "published");
    await status.click();
    await expect(d).toContainText("Already in the room: Level 2 · Business, High protection.");
    await expect(d.locator("#publish-level")).toHaveValue("2");
    await expect(d.locator("button[type=submit]")).toHaveText("Update");
    await d.getByRole("button", { name: "Take out of the room" }).click();
    await expect(toast(page)).toContainText("1 document taken out of the room");
    expect(await published(page)).toEqual([]);
    await expect(status).toHaveText("Not published");
  });

  test("the room's folders carry the names the vault stores, whatever language the owner publishes in", async ({ page }) => {
    await openVault(page, "folder-legal", { lang: "en" });
    await page.locator("#vault-main").getByRole("button", { name: "Upload" }).first().click();
    await dialog(page).locator("#upload-input").setInputFiles([textFile("Notes.txt", "Some notes.")]);
    await dialog(page).locator("#upload-folder").selectOption("legal");
    await dialog(page).locator("button[type=submit]").click();
    await page.getByRole("button", { name: "Actions for Notes.txt" }).click();
    await page.getByRole("menuitem", { name: "Publish to the room" }).click();
    await page.getByRole("dialog", { name: "Publish to the room" }).locator("button[type=submit]").click();
    await expect(toast(page)).toContainText("published to the room");
    const folders = await page.evaluate(async () => (await window.__ndfDemo.owner.admin.documents.list()).folders);
    // Published from the English interface, stored under the name each guest's own language is worked out from.
    expect(folders.find((f) => f.id === "legal")).toMatchObject({ name: "Juridique et chaîne de titres", index: "06" });
  });

  test("a sample entry cannot be published: there is no document behind it", async ({ page }) => {
    await openVault(page, "folder-start");
    await upload(page, [textFile("Mandat.txt", "Texte du mandat.")], "start");
    // Sample files do not offer it at all.
    await row(page, "Mot de bienvenue").getByRole("button", { name: /^Actions pour/ }).click();
    await expect(page.getByRole("menuitem", { name: "Publier dans la salle" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    // From the share dialog of a real file, the way to the room is offered, in the vault's language.
    await row(page, "Mandat").getByRole("button", { name: /^Actions pour/ }).click();
    await page.getByRole("menuitem", { name: "Partager" }).click();
    await expect(dialog(page)).toContainText("publiez-le dans la salle");
    await dialog(page).getByRole("button", { name: "Publier dans la salle…" }).click();
    await expect(page.getByRole("dialog", { name: "Publier dans la salle" })).toContainText("Mandat.txt");
    await page.getByRole("dialog", { name: "Publier dans la salle" }).locator("button[type=submit]").click();
    await expect(toast(page)).toContainText("1 document publié dans la salle");
  });
});

test.describe("closing the room", () => {
  test("from the console, puts guests out at once, shows it at the entrance, and opening again gives access back", async ({ page }) => {
    await openVault(page, "access", { lang: "en" });
    await seedApproved(page, APPLICANTS.talent, "type_business");
    await enterAsGuest(page, APPLICANTS.talent.email);
    await go(page, "portal");
    await expect(page.getByRole("heading", { name: /^Welcome, Noor Haddad/ })).toBeVisible();

    await go(page, "access");
    await page.locator("#room-close").click();
    await page.getByRole("dialog", { name: "Close the room now?" }).locator("button[type=submit]").click();
    await expect(page.locator("[data-access-console] [data-room-locked]")).toContainText("The room is closed");
    await expect(page.locator("#room-close")).toHaveCount(0);

    // The guest who was in is out, and the entrance says why without offering what is closed.
    await go(page, "portal");
    await expect(page.locator("#signin-email")).toBeVisible();
    await go(page, "enter");
    await expect(page.locator("[data-room-locked]")).toContainText("The room is closed for the moment");
    await expect(page.locator("#enter-apply")).toHaveCount(0);
    await expect(page.locator("#enter-signin")).toBeVisible();

    // Open again: the same guest, without signing in again.
    await go(page, "access");
    await page.locator("#room-open").click();
    await expect(page.locator("[data-access-console] [data-room-locked]")).toHaveCount(0);
    await go(page, "portal");
    await expect(page.getByRole("heading", { name: /^Welcome, Noor Haddad/ })).toBeVisible();
  });
});
