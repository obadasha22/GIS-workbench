import { test, expect } from "@playwright/test";

test.skip(Boolean(process.env.E2E_BASE_URL), "The sample roles exist only in sample mode.");

// The team map stays inside the back office: its menu stays beside the map, and the tools
// panel is drawn over the map. packages/ui's own `.gis-sheet` once made the panel static on
// wide screens, so the map covered it and only some of its controls showed through.
test("the team map keeps the back office menu, with its tools panel over the map", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("locale", "en");
    localStorage.setItem("admin.devUser", "sample-admin-1");
  });
  await page.goto("/admin/map");

  const panel = page.getByRole("complementary", { name: "Layers and editing tools" });
  await expect(panel).toBeVisible();
  // Positioned itself: a blur or another effect must not be what lifts it above the map.
  expect(await panel.evaluate((element) => getComputedStyle(element).position)).not.toBe("static");
  const box = await panel.boundingBox();
  if (!box) throw new Error("The tools panel has no box");
  const onTop = await panel.evaluate(
    (element, [x, y]) => element.contains(document.elementFromPoint(x, y)),
    [box.x + box.width / 2, box.y + Math.min(box.height / 2, 40)],
  );
  expect(onTop).toBe(true);

  await page.locator("nav").getByRole("link", { name: "Listings", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/listings$/);
});
