import { test, expect } from "./fixtures";

// The map page's UX plan behaviour (docs/plans/ux-production-plan.md, UX-17) in sample mode.
const portal = process.env.E2E_PORTAL_URL ?? "http://127.0.0.1:5174";
test.use({ baseURL: portal });
test.skip(
  Boolean(process.env.E2E_BASE_URL) && !process.env.E2E_PORTAL_URL,
  "a hosted run uses the API, not sample mode; set E2E_PORTAL_URL to a sample build",
);

async function signIn(page: import("@playwright/test").Page, search = "") {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sample member 1" }).click();
  await expect(page).toHaveURL(`${portal}/`);
  if (search) await page.goto(`/${search}`);
  await expect(page.getByTestId("results-map")).toBeVisible();
}

test("a filter with no match says so and clears in one tap", async ({ page }) => {
  await signIn(page, "?priceMax=1");
  await expect(page.getByText("لا توجد نتائج تطابق الفلاتر المختارة.")).toBeVisible();
  await expect(page.getByText("لا توجد فرص منشورة حالياً.")).toHaveCount(0);
  await page.getByRole("button", { name: "امسح الفلاتر" }).last().click();
  await expect(page.locator('a[href^="/listings/"]').first()).toBeVisible();
  expect(new URL(page.url()).searchParams.get("priceMax")).toBeNull();
});

test("the owner legend opens from its button and closes with Escape", async ({ page }) => {
  await signIn(page);
  // The owner quick-filter chip carries the same words, so look inside the map.
  const legend = page.getByTestId("results-map").getByRole("button", { name: "الجهة المالكة" });
  await expect(legend).toHaveAttribute("aria-expanded", "false");
  await legend.click();
  await expect(legend).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("results-map").getByText("ملكية خاصة")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(legend).toHaveAttribute("aria-expanded", "false");
});

test.describe("desktop", () => {
  test.skip(({ isMobile }) => isMobile, "the drawer, list edge and map drag are desktop layouts");

  test("more filters open in a drawer that Escape closes", async ({ page }) => {
    await signIn(page);
    await page.getByRole("button", { name: /فلاتر أخرى|المزيد من الفلاتر/ }).click();
    const drawer = page.getByRole("dialog", { name: "الفلاتر" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText("الجهة المالكة").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
  });

  test("the result list hides so the map takes the whole width", async ({ page }) => {
    await signIn(page);
    const map = page.getByTestId("results-map");
    const width = page.viewportSize()!.width;
    const before = (await map.boundingBox())!.width;
    expect(before).toBeGreaterThan(width * 0.55);
    await page.getByRole("button", { name: "إخفاء القائمة" }).click();
    await expect.poll(async () => (await map.boundingBox())!.width).toBeGreaterThan(width * 0.95);
    await page.getByRole("button", { name: "إظهار القائمة" }).click();
    await expect.poll(async () => (await map.boundingBox())!.width).toBeLessThan(width * 0.9);
  });

  test("moving the map offers 'search this area', which puts the box in the URL", async ({
    page,
  }) => {
    await signIn(page);
    const map = page.getByTestId("results-map");
    const area = page.getByRole("button", { name: "ابحث في هذه المنطقة" });
    await expect(area).toHaveCount(0);
    const box = (await map.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 120, y + 60, { steps: 8 });
    await page.mouse.up();
    await area.click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get("bbox"))
      .toMatch(/^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){3}$/);
    await expect(area).toHaveCount(0);
    const chip = page.getByRole("button", { name: /منطقة الخريطة/ });
    await chip.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("bbox")).toBeNull();
  });
});
