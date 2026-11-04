import { test, expect } from "./fixtures";

// The clients' app (apps/portal) in sample mode: no API, sample users chosen on the sign-in
// page. Its dev server runs beside the workspace's (playwright.config.ts).
const portal = process.env.E2E_PORTAL_URL ?? "http://127.0.0.1:5174";
test.use({ baseURL: portal });
test.skip(
  Boolean(process.env.E2E_BASE_URL) && !process.env.E2E_PORTAL_URL,
  "a hosted run uses the API, not sample mode; set E2E_PORTAL_URL to a sample build",
);

test("a signed-out visitor sees only the landing page", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("link", { name: "طلب وصول" })).toHaveAttribute(
    "href",
    "/request-access",
  );
  await expect(page.getByRole("link", { name: "تسجيل الدخول" }).first()).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);

  // A listing link needs an account: it goes to sign-in.
  await page.goto("/listings/00000000-0000-4000-8000-000000000501");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("a sample client searches, opens a listing and switches to English", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sample member 1" }).click();
  await expect(page).toHaveURL(`${portal}/`);

  const rent = page.getByRole("tab", { name: /^إيجار/ });
  await rent.click();
  await expect(rent).toHaveAttribute("aria-selected", "true");
  const results = page.locator('a[href^="/listings/"]');
  await expect(results.first()).toBeVisible();
  // The list refreshes after the tab is selected: wait until no other deal type is left.
  await expect(results.filter({ hasNotText: "إيجار" })).toHaveCount(0);

  await results.first().click();
  await expect(page).toHaveURL(/\/listings\/[0-9a-f-]{36}$/);
  await expect(page.locator("h1")).toContainText("للإيجار");
  await expect(page.getByTestId("owner")).toContainText("ملكية خاصة");
  // The first tap on "call" is logged and turns the buttons into the tel: and wa.me links.
  await page.locator("button:visible", { hasText: "اتصل" }).click();
  await expect(page.locator('a[href^="tel:+"]:visible')).toBeVisible();

  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.locator("h1")).toContainText("for rent");

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Request access" })).toBeVisible();
});

test("the client map filters by owner, redraws the outlines and opens a card", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sample member 1" }).click();
  const map = page.getByTestId("results-map");
  // The sample data has two listings on published parcels: one private, one waqf.
  await expect(map).toHaveAttribute("data-outlines", "2");
  const results = page.locator('a[href^="/listings/"]');
  await expect(results).toHaveCount(6);

  const phone = (page.viewportSize()?.width ?? 1280) < 1024;
  if (phone) await page.getByRole("button", { name: /^الفلاتر/ }).click();
  // On desktop the owner filter sits in the chip's popover.
  else
    await page
      .getByRole("group", { name: "الفلاتر" })
      .getByRole("button", { name: "الجهة المالكة" })
      .click();
  // Scoped to the owner section: legal class has its own waqf checkbox (UX-8).
  const waqf = page
    .getByRole("group", { name: "الجهة المالكة" })
    .getByRole("checkbox", { name: /وقف/ });
  await waqf.click();
  await expect(waqf).toBeChecked();
  await expect(map).toHaveAttribute("data-outlines", "1");
  await expect(page).toHaveURL(/ownerKind=waqf/);
  if (phone) {
    await expect(page.getByRole("button", { name: "اعرض 1 نتيجة" })).toBeVisible();
    await page.getByRole("button", { name: "اعرض 1 نتيجة" }).click();
    // The results sheet: half height, then full, then a peek that leaves the map free.
    const handle = page.getByRole("button", { name: "عرض نتائج أكثر أو أقل" });
    await handle.click();
    await expect(handle).toHaveAttribute("aria-expanded", "true");
    await handle.click();
    await expect(handle).toHaveAttribute("aria-expanded", "false");
  }
  await expect(results).toHaveCount(1);
  await expect(results.first()).toContainText("وقف");

  // The map fits the one result, its outline in the middle of the free part of the map (the
  // upper half on phones, above the sheet): a click there opens its card.
  await page.waitForTimeout(1500);
  const box = (await map.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / (phone ? 4 : 2));
  const card = page.getByTestId("mini-card");
  await expect(card).toBeVisible();
  await expect(card).toContainText("وقف");
});

test("an auction page shows its deadline, owner and nearby places, and opens the full map", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sample member 1" }).click();
  await expect(page).toHaveURL(`${portal}/`);
  await page.goto("/listings/00000000-0000-4000-8000-000000000506");
  await expect(page.locator('[data-testid="deadline"]:visible')).toContainText("آخر موعد للتقديم");
  await expect(page.getByTestId("owner")).toContainText("الجهة المالكة");
  await expect(page.getByTestId("nearby")).toContainText("بخط مستقيم");
  // No media address in sample mode: a placeholder, never a broken image.
  await expect(page.locator(".gis-gallery__placeholder")).toBeVisible();
  await expect(page.locator("main img")).toHaveCount(0);

  await page.getByRole("link", { name: "افتح في الخريطة الكاملة" }).click();
  await expect(page).toHaveURL(/\/#map=16\.00\//);
  await expect(page.getByTestId("mini-card")).toBeVisible();
});
