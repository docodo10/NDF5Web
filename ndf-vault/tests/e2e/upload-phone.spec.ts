import { devices, expect, test } from "@playwright/test";
import { dialog, main, openVault } from "./helpers";

// A phone: a touch screen, nothing to drag from, and a folder picker that greys out every file.
test.use({ ...devices["Pixel 7"] });

test("on a phone, the upload window offers files only, never the folder picker", async ({ page }) => {
  await openVault(page, "home", { lang: "en" });
  await main(page).getByRole("button", { name: "Upload" }).first().click();
  const d = dialog(page);
  await expect(d.locator("#upload-browse")).toHaveText("Choose files", { useInnerText: true });
  await expect(d.locator("#upload-choose-folder")).toBeHidden();
  await expect(d.locator("[data-upload-touch]")).toBeVisible();
  await expect(d.getByText("Drag your files or a folder here")).toBeHidden();
  // The button opens the file picker, with no type filter for the phone to misread.
  const chooser = page.waitForEvent("filechooser");
  await d.locator("#upload-browse").click();
  const picker = await chooser;
  expect(picker.isMultiple()).toBe(true);
  expect(await picker.element().getAttribute("accept")).toBeNull();
  expect(await picker.element().getAttribute("webkitdirectory")).toBeNull();
});

