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

// UX-19 (docs/plans/ux-map-plan.md): places in the search box move the map.
test.describe("place search", () => {
  const placesIndex = /\/data\/places-index\.json$/;

  test("the place index loads only once the box is focused", async ({ page }) => {
    const loads: string[] = [];
    page.on("request", (request) => {
      if (placesIndex.test(request.url())) loads.push(request.url());
    });
    await signIn(page);
    expect(loads).toHaveLength(0);
    await page.getByRole("combobox", { name: "ابحث بكلماتك" }).focus();
    await expect.poll(() => loads.length).toBe(1);
  });

  test("typing جرمانا offers the area, and choosing it sets the area filter", async ({ page }) => {
    await signIn(page);
    const box = page.getByRole("combobox", { name: "ابحث بكلماتك" });
    await box.fill("جرمانا");
    const list = page.getByRole("listbox", { name: "أماكن مقترحة" });
    await expect(list.getByRole("option").first()).toHaveText("ابحث عن فرص: «جرمانا»");
    await list.getByRole("option", { name: /^ناحية جرمانا/ }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get("adminArea")).toBe("SY030103");
    expect(new URL(page.url()).searchParams.get("q")).toBeNull();
    await expect(box).toHaveValue("");
    await expect(list).toHaveCount(0);
  });

  test("a town flies the map there and searches the area in view", async ({ page }) => {
    await signIn(page);
    const box = page.getByRole("combobox", { name: "ابحث بكلماتك" });
    await box.fill("Jaramana");
    // The keyboard: the first arrow reaches the text search, the second the first place.
    // The Arabic interface names the place in Arabic, with the English name beside it.
    await expect(page.getByRole("option", { name: /^جرمانا Jaramana مدينة/ })).toBeVisible();
    await box.press("ArrowDown");
    await box.press("ArrowDown");
    await expect(box).toHaveAttribute("aria-activedescendant", /option-1$/);
    await box.press("Enter");
    await expect
      .poll(() => new URL(page.url()).searchParams.get("bbox"), { timeout: 10_000 })
      .toMatch(/^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){3}$/);
    const [west, south, east, north] = new URL(page.url()).searchParams
      .get("bbox")!
      .split(",")
      .map(Number);
    // Jaramana's centre (about 36.35, 33.49) is in the box.
    expect(west! < 36.35 && east! > 36.35 && south! < 33.49 && north! > 33.49).toBe(true);
    await expect(page.getByRole("button", { name: /منطقة الخريطة/ })).toBeVisible();
  });

  test("Enter with no place chosen keeps the text search, and Escape closes the list", async ({
    page,
  }) => {
    await signIn(page);
    const box = page.getByRole("combobox", { name: "ابحث بكلماتك" });
    await box.fill("المزة");
    const list = page.getByRole("listbox", { name: "أماكن مقترحة" });
    await expect(list).toBeVisible();
    await box.press("Escape");
    await expect(list).toHaveCount(0);
    await expect(box).toHaveValue("المزة");
    await box.press("Enter");
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("المزة");
  });
});

// UX-20: named areas the team drew come first in the search box (sample mode has one made-up
// area around two sample listings).
test.describe("named areas", () => {
  test("a named area is listed before places, and choosing it frames the map on it", async ({
    page,
  }) => {
    await signIn(page);
    const box = page.getByRole("combobox", { name: "ابحث بكلماتك" });
    await box.fill("مسماة");
    const options = page.getByRole("listbox", { name: "أماكن مقترحة" }).getByRole("option");
    await expect(options.nth(1)).toHaveText(/^منطقة مسماة تجريبية Sample named area/);
    // After a pause the text is already searched; choosing must still replace it.
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("مسماة");
    await options.nth(1).click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get("bbox"))
      .toBe("36.244,33.4975,36.25,33.5025");
    expect(new URL(page.url()).searchParams.get("q")).toBeNull();
    await expect(box).toHaveValue("");
    // Nothing undoes the box once the search has settled.
    await page.waitForTimeout(1_000);
    expect(new URL(page.url()).searchParams.get("bbox")).toBe("36.244,33.4975,36.25,33.5025");
    // The map box's chip carries the area's name, and removes it.
    const chip = page.getByRole("button", { name: /منطقة مسماة تجريبية/ });
    await chip.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("bbox")).toBeNull();
  });
});

// UX-22: a desktop pointer resting on a listing shows its card; touch keeps the tap card.
test.describe("hover card", () => {
  test.skip(({ isMobile }) => isMobile, "hover cards are for fine pointers");

  test("resting on a listing on the map shows its card, and leaving hides it", async ({ page }) => {
    await signIn(page, "?ownerKind=waqf");
    const map = page.getByTestId("results-map");
    await expect(map).toHaveAttribute("data-outlines", "1");
    // The map fits the one result, its outline in the middle; under load the fit can land
    // late, so the pointer rests again until the card shows.
    const box = (await map.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const card = page.getByTestId("hover-card");
    await expect(async () => {
      await page.mouse.move(box.x + 12, box.y + 12);
      await page.mouse.move(x - 6, y);
      await page.mouse.move(x, y, { steps: 3 });
      await expect(card).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await expect(card).toContainText("وقف");
    await page.mouse.move(box.x + 12, box.y + box.height - 12, { steps: 3 });
    await expect(card).toHaveCount(0);
    // A click still opens the mini card, and the hover card stays away while it is open.
    await page.mouse.move(x, y, { steps: 3 });
    await page.mouse.click(x, y);
    await expect(page.getByTestId("mini-card")).toBeVisible();
    await expect(card).toHaveCount(0);
  });
});

// UX-23: draw to search.
test.describe("draw to search", () => {
  const polygonParam = (page: import("@playwright/test").Page) =>
    new URL(page.url()).searchParams.get("polygon");

  async function drawSquare(page: import("@playwright/test").Page) {
    const box = (await page.getByTestId("results-map").boundingBox())!;
    // The upper part of the map: on phones the results sheet covers the lower half.
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 4 + 20;
    await page.getByRole("button", { name: "ارسم منطقة" }).click();
    await expect(page.getByRole("status").filter({ hasText: "انقر على الخريطة" })).toBeVisible();
    for (const [dx, dy] of [
      [-50, -30],
      [50, -30],
      [50, 40],
      [-50, 40],
    ] as const)
      await page.mouse.click(x + dx, y + dy);
    await page.getByRole("button", { name: "تم", exact: true }).click();
  }

  test("a drawn area goes into the URL, replaces the map box, and Back removes it", async ({
    page,
  }) => {
    await signIn(page, "?bbox=36.1,33.38,36.55,33.65");
    await drawSquare(page);
    await expect.poll(() => polygonParam(page)).not.toBeNull();
    const ring = polygonParam(page)!.split(";");
    expect(ring).toHaveLength(5);
    expect(ring[0]).toBe(ring[4]);
    expect(new URL(page.url()).searchParams.get("bbox")).toBeNull();
    await expect(page.getByRole("button", { name: /منطقة مرسومة/ })).toBeVisible();
    await page.goBack();
    await expect.poll(() => polygonParam(page)).toBeNull();
    await expect(page.getByRole("button", { name: /منطقة مرسومة/ })).toHaveCount(0);
  });

  test("the drawn area's chip clears it, and Escape stops a drawing", async ({ page }) => {
    await signIn(page);
    await drawSquare(page);
    await expect.poll(() => polygonParam(page)).not.toBeNull();
    await page.getByRole("button", { name: /منطقة مرسومة/ }).click();
    await expect.poll(() => polygonParam(page)).toBeNull();
    await page.getByRole("button", { name: "ارسم منطقة" }).click();
    const hint = page.getByRole("status").filter({ hasText: "انقر على الخريطة" });
    await expect(hint).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hint).toHaveCount(0);
    expect(polygonParam(page)).toBeNull();
  });
});

// UX-24: the full-screen map.
test("full screen covers the header and list, and the button or Escape brings them back", async ({
  page,
}) => {
  await signIn(page);
  const map = page.getByTestId("results-map");
  const enter = page.getByRole("button", { name: "ملء الشاشة", exact: true });
  await enter.click();
  await expect(map).toHaveAttribute("data-full", "true");
  const viewport = page.viewportSize()!;
  await expect
    .poll(async () => {
      const box = (await map.boundingBox())!;
      return [Math.round(box.y), Math.round(box.height)];
    })
    .toEqual([0, viewport.height]);
  // The header is under the map now.
  const header = (await page.getByRole("banner").boundingBox())!;
  const covered = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-testid="results-map"]') !== null,
    { x: header.x + header.width / 2, y: header.y + header.height / 2 },
  );
  expect(covered).toBe(true);
  await page.getByRole("button", { name: "الخروج من ملء الشاشة" }).click();
  await expect(map).toHaveAttribute("data-full", "false");
  await expect.poll(async () => Math.round((await map.boundingBox())!.y)).toBeGreaterThan(0);
  await enter.click();
  await expect(map).toHaveAttribute("data-full", "true");
  await page.keyboard.press("Escape");
  await expect(map).toHaveAttribute("data-full", "false");
});
