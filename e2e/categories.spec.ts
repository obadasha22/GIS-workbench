import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The category manager and the team settings (V4-7) in sample mode. The clients' app runs
// its own sample data, so a new subtype is checked in the back office's listing form.

async function actAs(page: Page, role: RegExp) {
  const select = page.getByTestId("dev-role");
  const option = select.locator("option").filter({ hasText: role }).first();
  await select.selectOption((await option.getAttribute("value"))!);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("locale", "en"));
});

test("a supervisor adds a subtype, the listing form offers it, fixed lists stay fixed", async ({
  page,
}) => {
  await page.goto("/admin");
  await actAs(page, /^Data supervisor$/);
  await page.goto("/admin/categories");
  await expect(page.getByRole("heading", { name: "Categories", level: 1 })).toBeVisible();

  // Pick the list: buttons on wider screens, a select on phones.
  const listSelect = page.getByRole("combobox", { name: "List" });
  if (await listSelect.isVisible()) await listSelect.selectOption("listing_subtype");
  else await page.getByRole("button", { name: "Listing subtypes" }).click();
  await page.getByRole("button", { name: "Add entry" }).click();
  const panel = page.getByTestId("entry-panel");
  await panel.getByRole("textbox", { name: /^Code/ }).fill("cold_store");
  await panel.getByLabel("Arabic label").fill("مستودع تبريد");
  await panel.getByLabel("English label").fill("Cold store");
  await panel.getByLabel("Category").selectOption("industrial");
  await expect(page.getByTestId("preview")).toContainText("Cold store");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Entry added.")).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "cold_store" });
  await expect(row).toContainText("Industrial");

  // Its history holds the first version.
  await row.click();
  await expect(page.getByTestId("entry-history")).toContainText("Version 1");
  await page.getByRole("button", { name: "Close" }).click();

  // A fixed list explains why it has no "add".
  if (await listSelect.isVisible()) await listSelect.selectOption("deal_type");
  else await page.getByRole("button", { name: "Deal types" }).click();
  await expect(page.getByTestId("fixed-note")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add entry" })).toHaveCount(0);

  // Hiding a used category asks first.
  if (await listSelect.isVisible()) await listSelect.selectOption("listing_category");
  else await page.getByRole("button", { name: "Listing categories" }).click();
  const used = page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: /^[1-9]\d*$/ }) })
    .first();
  await used.click();
  await page.getByLabel(/^Hidden/).check();
  await expect(page.getByTestId("hide-warning")).toContainText("records use this code");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Close" }).click();

  // The new subtype shows in the listing form under its category.
  await page.goto("/admin/listings/new");
  await page.getByLabel("Category").selectOption("industrial");
  await expect(page.getByLabel("Type").locator("option", { hasText: "Cold store" })).toHaveCount(1);
});

test("an admin sets the team's phone number", async ({ page }) => {
  await page.goto("/admin");
  await actAs(page, /^System administrator$/);
  await page.goto("/admin/settings");
  const phone = page.getByLabel("Team phone");
  await phone.fill("0112223344");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByRole("alert")).toContainText("International format");
  await phone.fill("+963 11 222 3344");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect(page.getByLabel("Team phone")).toHaveValue("+963112223344");
  await expect(page.getByText(/^Changed /)).toBeVisible();
});
