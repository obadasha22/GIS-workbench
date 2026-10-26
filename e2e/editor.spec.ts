import { test, expect, goToCoordinates, type DevMap } from "./fixtures";
import type { Page } from "@playwright/test";

declare global {
  interface Window {
    __gisMap?: DevMap;
  }
}

// window.__gisMap only exists on the development server; hosted runs skip that check.
const hosted = Boolean(process.env.E2E_BASE_URL);

async function open(page: Page, english = true) {
  await page.goto("/");
  if (english) await page.getByTestId("lang-toggle").click();
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 45000,
  });
}

/** The middle of the map on screen, clear of the toolbar above it. */
async function mapCentre(page: Page) {
  const canvas = page.locator(".maplibregl-canvas");
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Map canvas missing");
  return { x: box.x + box.width / 2, y: box.y + Math.max(box.height / 2, 170) };
}

/** Clicks the last vertex again, which ends a line or an area. */
async function finishAt(page: Page, x: number, y: number) {
  await page.mouse.click(x, y);
  await page.waitForTimeout(250);
  await page.mouse.click(x, y);
}

/** The feature inspector on screen: floating on wider screens, in the panel on phones. */
function inspector(page: Page) {
  return page.getByRole("complementary", { name: "Selected feature" }).filter({ visible: true });
}

test("measuring shows length and area without a name, and can be kept as a feature", async ({
  page,
}) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await open(page);
  // The layer the app created in Arabic on first start is named in English now.
  await expect(page.getByRole("button", { name: "Working layer", exact: true })).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 768)
    await expect(page.locator(".gis-dock > div")).toHaveAttribute("data-overflow-end", "true");
  await goToCoordinates(page);
  const { x, y } = await mapCentre(page);

  await page.getByRole("button", { name: "Measure distance", exact: true }).click();
  const panel = page.getByTestId("measure-panel");
  await expect(panel).toContainText("double-click to finish");
  await page.mouse.click(x - 60, y);
  await page.mouse.move(x + 60, y + 20, { steps: 4 });
  // The length shows over the map while drawing.
  await expect(page.getByTestId("measure-readout")).toContainText(/Distance\s*[\d,.]+ (m|km)/);
  await finishAt(page, x + 60, y + 20);
  await expect(panel.locator(".gis-measurements")).toContainText(/Distance\s*[\d,.]+ (m|km)/);
  await expect(page.getByTestId("feature-name")).toHaveCount(0);
  // A measurement closes without asking.
  await panel.getByRole("button", { name: "Cancel", exact: true }).last().click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId("measure-readout")).toHaveCount(0);

  await page.getByRole("button", { name: "Measure area", exact: true }).click();
  await page.mouse.click(x - 50, y - 40);
  await page.mouse.click(x + 50, y - 40);
  await finishAt(page, x + 50, y + 40);
  const summary = panel.locator(".gis-measurements");
  await expect(summary).toContainText(/Area\s*[\d,.]+ m²/);
  await expect(summary).toContainText("hectares");
  await expect(summary).toContainText("dunum");
  // Kept as a feature, it gets the usual form and a name.
  await page.getByTestId("keep-measurement").click();
  await expect(panel).toHaveCount(0);
  await page.getByTestId("feature-name").fill("Measured area");
  await page.getByTestId("feature-save").click();
  await expect(page.getByRole("heading", { name: "Features (1)", exact: true })).toBeVisible();
  expect(dialogs).toEqual([]);
});

test("the Arabic drawing panel is all Arabic, with a hint for the tool", async ({ page }) => {
  await open(page, false);
  await goToCoordinates(page);
  const { x, y } = await mapCentre(page);
  await page.getByTestId("draw-Rectangle").click();
  const hint = page.getByTestId("draw-hint");
  await expect(hint).toHaveText("انقر لتحديد البداية، ثم انقر مرة أخرى لتحديد الحجم.");
  await page.mouse.click(x - 40, y - 30);
  await page.mouse.move(x + 40, y + 30, { steps: 5 });
  await page.mouse.click(x + 40, y + 30);
  const box = page.locator("form .gis-measurements");
  await expect(box).toContainText("المساحة");
  await expect(box).toContainText("المحيط");
  await expect(box).toContainText("دونم");
  await expect(box).not.toContainText(/[A-Za-z]/);
  await expect(page.getByTestId("measure-readout")).toContainText("المساحة");
  await expect(hint).toHaveText("اسحب الشكل أو نقاطه ثم احفظ التعديل.");
});

test("copies and buffers are named after the feature, and buffers use the chosen radius", async ({
  page,
}) => {
  await open(page);
  await goToCoordinates(page);
  const { x, y } = await mapCentre(page);
  await page.getByTestId("draw-Point").click();
  await page.mouse.click(x, y);
  await page.getByTestId("feature-name").fill("QA point");
  await page.getByTestId("feature-save").click();
  await expect(inspector(page)).toContainText("QA point");
  // The map labels your own features with their names.
  if (!hosted)
    await expect
      .poll(() =>
        page.evaluate(() =>
          window
            .__gisMap!.queryRenderedFeatures({ layers: ["point-labels"] })
            .map((label) => label.properties.name),
        ),
      )
      .toContain("QA point");

  // On wider screens the inspector sits below the toolbar and clear of the map controls.
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    const card = await inspector(page).boundingBox();
    const dock = await page.locator(".gis-dock").boundingBox();
    const controls = await page.getByRole("group", { name: "Map controls" }).boundingBox();
    if (!card || !dock || !controls) throw new Error("Layout missing");
    expect(card.y).toBeGreaterThanOrEqual(dock.y + dock.height);
    const apart = (a: typeof card, b: typeof card) =>
      a.x + a.width <= b.x ||
      b.x + b.width <= a.x ||
      a.y + a.height <= b.y ||
      b.y + b.height <= a.y;
    expect(apart(card, controls)).toBe(true);
  }

  await page.getByTestId("buffer-radius").fill("250");
  await expect(page.getByText("Buffer radius (metres) (250 m)")).toBeVisible();
  await inspector(page).getByRole("button", { name: "Create a 250 m buffer", exact: true }).click();
  await expect(
    page.getByTestId("feature-item").filter({ hasText: "QA point · buffer 250 m" }),
  ).toBeVisible();
  // The new buffer is selected; its area is close to π × 250².
  await expect(inspector(page)).toContainText("QA point · buffer 250 m");
  await expect(inspector(page)).toContainText(/Area\s*19\d,\d{3} m²/);

  await page
    .getByTestId("feature-item")
    .filter({ hasText: /^QA point$/ })
    .click();
  await inspector(page).getByRole("button", { name: "Duplicate", exact: true }).click();
  await expect(
    page.getByTestId("feature-item").filter({ hasText: "QA point (copy)" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Features (3)", exact: true })).toBeVisible();
});

test("clicking the basemap names what is there and its source", async ({ page }) => {
  test.skip(hosted, "finds a point of interest through the development-only map handle");
  await open(page);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const map = window.__gisMap!;
        map.jumpTo({ center: [36.3066, 33.5115], zoom: 17 });
        map.once("idle", () => resolve());
      }),
  );
  // A named point of interest in the part of the map no panel or control covers.
  const target = await page.evaluate(() => {
    const map = window.__gisMap!;
    const { width, height } = map.getContainer().getBoundingClientRect();
    const { left, right } = map.getPadding();
    for (const feature of map.queryRenderedFeatures()) {
      if (feature.sourceLayer !== "poi" || feature.geometry.type !== "Point") continue;
      if (typeof feature.properties.name !== "string") continue;
      const { x, y } = map.project(feature.geometry.coordinates as [number, number]);
      if (x > left + 40 && x < width - right - 90 && y > 140 && y < height - 100) return { x, y };
    }
    return null;
  });
  if (!target) throw new Error("No point of interest in view");
  const box = await page.locator(".maplibregl-canvas").boundingBox();
  if (!box) throw new Error("Map canvas missing");
  await page.mouse.click(box.x + target.x, box.y + target.y);
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-identified", /./);
  const card = page.locator(".gis-identify-popup");
  await expect(card).toBeVisible();
  await expect(card).toContainText("Source:");
  // The card closes from its button.
  await card.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(page.getByTestId("map-canvas")).not.toHaveAttribute("data-identified", /./);
});

test("Print lays out a page with the map, its legend, scale and credits", async ({ page }) => {
  await open(page);
  await goToCoordinates(page);
  const { x, y } = await mapCentre(page);
  await page.getByTestId("draw-Point").click();
  await page.mouse.click(x, y);
  await page.getByTestId("feature-name").fill("Printed point");
  await page.getByTestId("feature-save").click();
  await expect(page.getByRole("heading", { name: "Features (1)", exact: true })).toBeVisible();

  await page.evaluate(() => {
    Object.assign(window, { printed: 0, print: () => Object.assign(window, { printed: 1 }) });
  });
  await page.getByTestId("print-map").click();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

  // What the browser does when printing: the event, then the print styles.
  const view = () =>
    page.evaluate(() => {
      const map = window.__gisMap;
      return map && { zoom: map.getZoom(), centre: map.unproject([0, 0]) };
    });
  const onScreen = hosted ? undefined : await view();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  const panel = page.getByRole("complementary", { name: "Layers and editing tools" });
  await expect(panel).toBeHidden();
  await expect(page.getByTestId("lang-toggle")).toBeHidden();
  await expect(page.getByRole("toolbar", { name: "GIS tools" })).toBeHidden();
  await expect(page.locator(".maplibregl-ctrl-attrib")).toBeHidden();
  const header = page.getByTestId("print-header");
  await expect(header).toBeVisible();
  await expect(header).toContainText("Damascus & Rif Dimashq GIS");
  await expect(header).toContainText(/Printed \d{1,2} \w+ \d{4}/);
  await expect(header).toContainText("Working layer");
  await expect(header).toContainText("humanitarian, not legal");
  const footer = page.getByTestId("print-footer");
  await expect(footer).toBeVisible();
  await expect(footer).toContainText(/\d+ (m|km)/);
  await expect(footer).toContainText("OpenStreetMap contributors");
  // The printed map fits 180 × 150 mm.
  const map = await page.locator(".gis-map-inner").boundingBox();
  if (!map) throw new Error("Printed map missing");
  expect(map.width).toBeLessThanOrEqual((180 * 96) / 25.4 + 1);
  expect(map.height).toBeLessThanOrEqual((150 * 96) / 25.4 + 1);
  await page.screenshot({ path: test.info().outputPath("printed-page.png"), fullPage: true });
  // Hiding the panel for paper must not move the map: the scale bar was set for this view.
  if (onScreen) expect(await view()).toEqual(onScreen);

  await page.emulateMedia({ media: "screen" });
  await expect(panel).toBeVisible();
  await expect(header).toBeHidden();
});
