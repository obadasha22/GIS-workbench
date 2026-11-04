import { test, expect, type Page } from "@playwright/test";

const portal = process.env.E2E_PORTAL_URL ?? "http://127.0.0.1:5174";
test.skip(Boolean(process.env.E2E_BASE_URL), "Catalog editing here uses isolated sample data.");

async function actAs(page: Page, role: string) {
  const select = page.getByTestId("dev-role");
  const option = select.getByRole("option", { name: role, exact: true });
  const value = await option.getAttribute("value");
  if (!value) throw new Error(`Missing sample role: ${role}`);
  await select.selectOption(value);
}
async function list(page: Page, code: string, name: string) {
  const select = page.locator("#catalog-list");
  if (await select.isVisible()) await select.selectOption(code);
  else
    await page
      .getByRole("navigation", { name: "Code list" })
      .getByRole("button", { name, exact: true })
      .click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("locale", "en"));
});

test("a saved entry remains successful when the follow-up catalog refresh fails", async ({
  page,
}) => {
  await page.goto("/admin/categories");
  await page.getByRole("button", { name: "Add entry", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Add entry" });
  await panel.getByLabel("Arabic label").fill("تصنيف تجريبي");
  await panel.getByLabel("English label").fill("Refresh test");
  await panel.getByLabel("Code", { exact: true }).fill("refresh_test");
  await page.evaluate(async () => {
    const modulePath = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => new URL(name).pathname.endsWith("/src/admin/data/store.ts"))
      .slice(-1)[0];
    if (!modulePath) throw new Error("Sample data module was not loaded");
    const { SampleBackOffice } = await import(modulePath);
    SampleBackOffice.prototype.catalog = async () => {
      throw new Error("Simulated read failure");
    };
  });
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel).not.toBeVisible();
  await expect(page.getByRole("status")).toContainText(
    "Saved. The latest catalog could not be loaded.",
  );
  await expect(page.getByRole("button", { name: "Refresh test", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Refresh test", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Saved version 1");
});

test("a supervisor adds a subtype, sees its history and makes it available to clients", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/admin/categories");
  await actAs(page, "Data supervisor");
  await list(page, "listing_subtype", "Property subtypes");
  await page.getByRole("button", { name: "Add entry", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Add entry" });
  await panel.getByLabel("Arabic label").fill("مستودع مبرد تجريبي");
  await panel.getByLabel("English label").fill("Cold store test");
  await panel.getByLabel("Code", { exact: true }).fill("cold_store_test");
  await panel.getByLabel("Parent category").selectOption("industrial");
  await panel.getByLabel("Colour (hex)").fill("#176B50");
  await expect(panel.getByLabel("Chip and legend preview")).toContainText("Cold store test");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel).not.toBeVisible();
  await page.getByRole("button", { name: "Cold store test", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Saved version 1");
  await page.getByRole("button", { name: "Close", exact: true }).click();

  // Vite serves the two apps on different origins. Transfer the saved sample catalog to
  // the portal's origin; the unified Worker uses one origin and needs no transfer.
  const saved = await page.evaluate(() => localStorage.getItem("gis.sampleCatalog.v1"));
  expect(saved).toBeTruthy();
  const client = await context.newPage();
  await client.addInitScript(
    ({ value }) => {
      if (value) localStorage.setItem("gis.sampleCatalog.v1", value);
      localStorage.setItem("locale", "en");
    },
    { value: saved },
  );
  await client.goto(`${portal}/sign-in`);
  await client.getByRole("button", { name: "Sample member 1", exact: true }).click();
  await expect(client).toHaveURL(`${portal}/`);
  await expect(client.getByTestId("results-map")).toBeVisible();
  // On phones the filters open in the sheet; on desktop the subtype sits in the drawer.
  const more = client.getByRole("button", { name: /^More filters/ });
  if (await more.isVisible()) await more.click();
  else await client.getByRole("button", { name: /^Filters/ }).click();
  // A new subtype has no listings yet, so it sits behind "Show all" in its section.
  await client
    .getByRole("group", { name: "Property subtype" })
    .getByRole("button", { name: /^Show all/ })
    .click();
  const option = client.getByRole("checkbox", { name: /^Cold store test/ });
  await expect(option).toBeVisible();
  await option.click();
  await expect(client).toHaveURL(/subtype=cold_store_test/);
  await client.close();
  expect(errors).toEqual([]);
});

test("fixed lists, hiding a used entry, ordering and read-only roles", async ({ page }) => {
  await page.goto("/admin/categories");
  await list(page, "deal_type", "Offer types");
  await expect(page.getByText(/These codes drive platform behaviour/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add entry", exact: true })).toHaveCount(0);
  await list(page, "listing_category", "Property categories");
  const first = page.locator("tbody tr").first();
  const name = await first.locator("td").first().innerText();
  await first.getByRole("button", { name: `Move ${name} down`, exact: true }).click();
  await expect(page.locator("tbody tr").nth(1).locator("td").first()).toHaveText(name);
  const moved = page.locator("tbody tr").nth(1);
  await moved.getByRole("button", { name: `Move ${name} up`, exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("tbody tr").first().locator("td").first()).toHaveText(name);
  // Mobile uses the buttons; desktop also checks native drag.
  if (test.info().project.name === "chromium") {
    await page
      .locator("tbody tr")
      .first()
      .locator('[draggable="true"]')
      .dragTo(page.locator("tbody tr").nth(1).locator('[draggable="true"]'));
    await expect(page.locator("tbody tr").nth(1).locator("td").first()).toHaveText(name);
  }
  const used = page
    .locator("tbody tr")
    .filter({ has: page.getByRole("button", { name: "Residential", exact: true }) });
  await used.getByRole("button", { name: "Residential", exact: true }).click();
  await page.getByLabel("Hide entry", { exact: true }).check();
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("record(s)");
    await dialog.dismiss();
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(used).toContainText("Hidden");
  await actAs(page, "Observer");
  await expect(page.getByText(/Read-only access/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add entry", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Move .+ down$/ })).toHaveCount(0);
});

test("only an admin changes team numbers and the saved notice survives", async ({ page }) => {
  await page.goto("/admin/settings");
  await page.getByLabel("Team phone", { exact: true }).fill("0944000111");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("alert")).toContainText("Some fields are missing or invalid");
  await page.getByLabel("Team phone", { exact: true }).fill("+963944000111");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await expect(page.getByLabel("Team phone", { exact: true })).toHaveValue("+963944000111");
  await actAs(page, "Data supervisor");
  await expect(page.getByText("Your role cannot open this page.")).toBeVisible();
});
