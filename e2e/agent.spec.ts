import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// The licensed agent's new listing (V4-6) in sample mode: draw the land, classify and offer,
// attach the authority document, send; then a supervisor sees the outline and the document.

/** Picks a sample user by role from the development role switch. */
async function actAs(page: Page, role: RegExp) {
  const select = page.getByTestId("dev-role");
  const option = select.locator("option").filter({ hasText: role }).first();
  await select.selectOption((await option.getAttribute("value"))!);
}

test("an agent draws land, offers it with authority, and a supervisor reviews it", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("locale", "en"));
  await page.goto("/admin");
  await actAs(page, /^Licensed agent$/);
  await page.goto("/admin/listings/new");
  await expect(page.getByRole("heading", { name: "New listing on land" })).toBeVisible();

  // 1. The land: Next refuses until a parcel is chosen; then draw a new outline.
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Choose or draw the land first.")).toBeVisible();
  const canvas = page.locator(".maplibregl-canvas");
  await expect(canvas).toBeVisible();
  await page.getByRole("button", { name: "Draw a new outline" }).click();
  const box = (await canvas.boundingBox())!;
  const x = box.x + box.width * 0.85;
  const y = box.y + box.height * 0.2;
  await page.mouse.click(x, y);
  await page.mouse.click(x + 30, y);
  await page.mouse.click(x + 30, y + 30);
  await page.waitForTimeout(250);
  await page.mouse.click(x + 30, y + 30);
  await expect(page.getByTestId("chosen-land")).toContainText("Your outline");
  await page.getByRole("button", { name: "Next" }).click();

  // 2. Classify, offer and contact.
  await page.getByLabel("Title").fill("Agent plot by the ring road");
  await page.getByRole("textbox", { name: /^Price/ }).fill("90000");
  await page.getByLabel("Description").fill("Flat land on the ring road, with road access.");
  await page.getByLabel("Phone number").fill("+963944000111");
  await page.getByRole("button", { name: "Next" }).click();

  // 3. Photos and the authority document.
  await page.getByLabel("Attach the document").setInputFiles({
    name: "authority.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
  });
  await expect(page.getByTestId("authority")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();

  // 4. Send to review: the editor opens on the listing, waiting for review.
  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page).toHaveURL(/\/admin\/listings\/[0-9a-f-]{36}/);
  await expect(page.getByText("In review").first()).toBeVisible();

  // The supervisor's queue shows the outline, flagged as the agent's, and the document.
  await actAs(page, /^Data supervisor$/);
  await page.getByRole("link", { name: "Review", exact: true }).first().click();
  await page.getByRole("button", { name: /Agent plot by the ring road/ }).click();
  await expect(page.getByTestId("traced-land")).toBeVisible();
  await expect(page.getByTestId("authority-documents")).toContainText("Authority to offer");
});
