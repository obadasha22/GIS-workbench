import { test, expect, placeSearch, type DevMap } from "./fixtures";

declare global {
  interface Window {
    __gisMap?: DevMap;
  }
}

// window.__gisMap only exists on the development server; hosted runs skip that check.
const hosted = Boolean(process.env.E2E_BASE_URL);

test("place search finds Arabic and English names, outlines areas and reads coordinates", async ({
  page,
}) => {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(message.text());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const canvas = page.getByTestId("map-canvas");
  await expect(canvas).toHaveAttribute("data-ready", "true", { timeout: 45000 });
  const options = page.getByRole("option");
  const card = page.locator(".gis-place-card");
  const pin = page.locator(".maplibregl-marker");

  // In Arabic, the town of Darayya comes before the district and the places named after it,
  // and gets a pin and a card with its English name.
  let field = await placeSearch(page);
  await field.fill("داريا");
  await expect(options.first()).toContainText("داريا");
  await expect(options.first()).toContainText("مدينة");
  await options.first().click();
  await expect(canvas).toHaveAttribute("data-place", "داريا");
  await expect(card).toContainText("Darayya");
  await expect(pin).toHaveCount(1);

  // An OCHA neighbourhood is outlined instead of pinned.
  field = await placeSearch(page);
  await field.fill("باب توما");
  await expect(options.first()).toContainText("حي");
  await field.press("Enter");
  await expect(canvas).toHaveAttribute("data-place", "باب توما");
  await expect(pin).toHaveCount(0);
  if (!hosted)
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.__gisMap!.queryRenderedFeatures({ layers: ["search-neighbourhood-line"] })
              .length,
        ),
      )
      .toBeGreaterThan(0);

  // The card and the field follow a language switch.
  await page.getByTestId("lang-toggle").click();
  await expect(card).toContainText("Bab Touma");
  await expect(card).toContainText("Neighbourhood");
  await expect(
    page.getByRole("combobox", { name: "Search places", includeHidden: true }),
  ).toHaveValue("Bab Touma");

  // English, misspelt.
  field = await placeSearch(page);
  await field.fill("umayyad mosk");
  await expect(options.first()).toContainText("Omayyad Mosque");

  // Coordinates outside the region are refused, and the map keeps its result.
  await field.fill("48.8566, 2.3522");
  await expect(options.first()).toContainText("Go to 48.85660, 2.35220");
  await field.press("Enter");
  await expect(
    page.getByText(
      "Choose a location or geometry inside the Damascus or Rif Dimashq governorates.",
    ),
  ).toBeVisible();
  await expect(canvas).toHaveAttribute("data-place", "Bab Touma");

  // A business only Overture Maps lists is found, pinned and credited to its source.
  field = await placeSearch(page);
  await field.fill("Casa De Lena");
  await expect(options.first()).toContainText("Restaurant");
  await field.press("Enter");
  await expect(canvas).toHaveAttribute("data-place", "Casa De Lena");
  await expect(card).toContainText("Overture Maps");
  await expect(pin).toHaveCount(1);

  // Clearing the search removes the result from the map.
  await placeSearch(page);
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(canvas).not.toHaveAttribute("data-place", /./);
  await expect(card).toHaveCount(0);
  expect(failures).toEqual([]);
});
