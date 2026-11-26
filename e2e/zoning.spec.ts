import { test, expect, type Page } from "@playwright/test";
import type { DevMap } from "./fixtures";

declare global {
  interface Window {
    __gisMap?: DevMap;
  }
}

test.skip(Boolean(process.env.E2E_BASE_URL), "The sample roles exist only in sample mode.");

// The zoning plan layer (plan 101, docs/zoning/RULEBOOK.md) on the team map, in sample mode:
// staff see it with its switch, and a click on a building opens its card. Screenshots go to
// the test's output folder for a person to look at.

// The centre of building SA180 (packages/shared/data/zoning-plan-101.json). The map centres it in
// the space beside the tools panel, so a click there lands on SA180 or a neighbour (SA178–SA182).
const SA180 = "33.493438, 36.26965";
// Inside the plan's biggest central-park piece (about 1.5 ha).
const CENTRAL_PARK = "33.492122, 36.265279";

test("FA225 leaves the existing basemap road visible in the zoning view", async ({ page }) => {
  const layerId = "32ed4ac8-b876-4c17-9f77-dac9a3cd2bcb";
  const featureId = "50b580c6-affa-441b-b1ba-395468afaf1b";
  const updatedAt = "2026-11-25T00:00:00Z";
  await page.addInitScript(
    ({ layerId, featureId, updatedAt }) => {
      localStorage.setItem("admin.devUser", "sample-admin-1");
      localStorage.setItem("gis.mapLayers", JSON.stringify({ zoning: true, parks: true }));
      localStorage.setItem(
        "syria-gis-workspace-v1",
        JSON.stringify({
          role: "editor",
          layers: [
            {
              id: layerId,
              name: "Marota plots",
              kind: "general",
              color: "#617758",
              version: 1,
              updatedAt,
            },
          ],
          features: [
            {
              id: featureId,
              layerId,
              version: 1,
              updatedAt,
              geometry: {
                type: "Polygon",
                coordinates: [
                  [
                    [36.263461078, 33.497282994],
                    [36.266623621, 33.497357338],
                    [36.266587822, 33.498426846],
                    [36.263425241, 33.498352499],
                    [36.263461078, 33.497282994],
                  ],
                ],
              },
              properties: {
                name: "FA225",
                "رقم المقسم": "FA225",
                المصدر: "المخطط التنظيمي الكامل (DWG)",
                "حالة المطابقة":
                  "مطابقة تسجيل المخطط التنظيمي 101 (EPSG:22780، غرب 33.5 م، شمال 27.5 م)",
                "مرجع CAD": "2D5CD7",
                النوع: "مقسم مخطط",
              },
            },
          ],
        }),
      );
    },
    { layerId, featureId, updatedAt },
  );
  await page.goto("/admin/map", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 45000,
  });
  await page.evaluate(() => window.__gisMap!.jumpTo({ center: [36.26502, 33.49918], zoom: 16.5 }));

  await expect
    .poll(
      () =>
        page.evaluate((id) => {
          const map = window.__gisMap!;
          const roadPoint = map.project([36.26512, 33.498309]);
          const parcelPoint = map.project([36.26502, 33.4979]);
          const street: [number, number][] = [
            [36.2636, 33.498288],
            [36.26447976, 33.49828183],
            [36.26512, 33.498309],
            [36.26606762, 33.49834893],
            [36.2664, 33.498356],
            [36.26447728, 33.49837724],
            [36.26606607, 33.49841459],
            [36.26446533, 33.498838],
            [36.26444069, 33.499787],
            [36.26605502, 33.49888],
            [36.26603808, 33.499594],
            [36.2660267, 33.500074],
          ];
          return {
            zoning: map.getLayoutProperty("zoning-mask", "visibility"),
            parcel: map
              .queryRenderedFeatures(parcelPoint, { layers: ["marota-areas"] })
              .some((f) => f.properties.id === id),
            corridorClear:
              map
                .queryRenderedFeatures(roadPoint, {
                  layers: ["marota-areas", "marota-lines", "areas", "lines"],
                })
                .filter((f) => f.properties.id === id).length === 0,
            roadOnTop: street.every((coordinate) => {
              const hits = map.queryRenderedFeatures(map.project(coordinate), {
                layers: [
                  "road_minor",
                  "marota-areas",
                  "marota-lines",
                  "areas",
                  "lines",
                  "zoning-park-mask",
                  "zoning-park",
                  "zoning-park-line",
                  "marota-zoning-park-mask",
                  "marota-zoning-park",
                  "marota-zoning-park-line",
                ],
              });
              return hits[0]?.layer.id === "road_minor";
            }),
            cover: map.queryRenderedFeatures(roadPoint, {
              layers: ["zoning-mask", "zoning-park-mask"],
            }).length,
          };
        }, featureId),
      { timeout: 30_000 },
    )
    .toEqual({ zoning: "visible", parcel: true, corridorClear: true, roadOnTop: true, cover: 0 });

  await page.evaluate(() => window.__gisMap!.jumpTo({ center: [36.26502, 33.4978], zoom: 19 }));
  await expect
    .poll(() =>
      page.evaluate(() => {
        const map = window.__gisMap!;
        return {
          labels: map
            .queryRenderedFeatures({ layers: ["area-labels", "point-labels"] })
            .filter((feature) => feature.properties.name === "FA225")
            .map((feature) => feature.layer.id),
          hatch: map
            .queryRenderedFeatures({ layers: ["marota-fa225-linework"] })
            .some((feature) => feature.properties.color === "#2424ec"),
        };
      }),
    )
    .toEqual({ labels: ["area-labels"], hatch: true });
});

async function openAt(page: Page, locale: "en" | "ar", place = SA180) {
  await page.addInitScript((l) => {
    localStorage.setItem("locale", l);
    localStorage.setItem("admin.devUser", "sample-admin-1");
  }, locale);
  await page.goto("/admin/map");
  const search = page.getByRole("combobox").first();
  await search.fill(place);
  // Coordinates come back as the first suggestion; choosing it goes there.
  await page.getByRole("option").first().click();
  // The map flies there and pins the point with a card; let it land, then close the card.
  await page.waitForTimeout(3500);
  await page.locator(".maplibregl-popup-close-button").first().click();
  // Two steps in, where the plot numbers show.
  const zoomIn = page.getByRole("button", { name: locale === "en" ? "Zoom in" : "تكبير" });
  await zoomIn.click();
  await page.waitForTimeout(600);
  await zoomIn.click();
  await page.waitForTimeout(2500);
}

/** Just beside the map's centre: the pin stands on the centre itself. */
async function besideCentre(page: Page) {
  const box = await page.locator("canvas.maplibregl-canvas").boundingBox();
  if (!box) throw new Error("No map canvas");
  return { x: box.x + box.width / 2 + 18, y: box.y + box.height / 2 + 6 };
}

test("staff see the zoning plan and a building's card", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "One desktop run is enough for the screenshots.");
  await openAt(page, "en");

  await page.getByTestId("layers-toggle").click();
  const zoning = page.getByTestId("layer-zoning");
  await expect(zoning).toBeChecked();
  await expect(page.getByTestId("layer-satellite")).not.toBeChecked();
  await page.getByTestId("layers-toggle").click();
  await page.screenshot({ path: testInfo.outputPath("zoning-en.png") });

  // Near the centre: one of the SA178–SA182 buildings.
  const at = await besideCentre(page);
  await page.mouse.click(at.x, at.y);
  const card = page.locator(".gis-identify-popup");
  await expect(card).toContainText(/Building on plot SA1[78]\d/);
  await expect(card).toContainText("16 floors");
  await expect(card).toContainText("Draft: awaiting the architect's review");
  await page.screenshot({ path: testInfo.outputPath("zoning-card-en.png") });

  // The switch takes the whole plan off the map.
  await page.keyboard.press("Escape");
  await page.getByTestId("layers-toggle").click();
  await zoning.uncheck();
  await page.getByTestId("layers-toggle").click();
  await page.mouse.click(at.x, at.y);
  await expect(page.locator(".gis-identify-popup").filter({ hasText: /plot SA\d/ })).toHaveCount(0);
});

test("parks have their own switch and card", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "One desktop run is enough for the screenshots.");
  await openAt(page, "ar", CENTRAL_PARK);
  await page.getByTestId("layers-toggle").click();
  const parks = page.getByTestId("layer-parks");
  await expect(parks).toBeChecked();
  await page.getByTestId("layers-toggle").click();
  await page.screenshot({ path: testInfo.outputPath("parks-ar.png") });

  const at = await besideCentre(page);
  await page.mouse.click(at.x, at.y);
  const card = page.locator(".gis-identify-popup");
  await expect(card).toContainText("الحديقة المركزية");
  await expect(card).toContainText("مسودة: بانتظار مراجعة المهندس");
  await page.screenshot({ path: testInfo.outputPath("parks-card-ar.png") });

  await page.keyboard.press("Escape");
  await page.getByTestId("layers-toggle").click();
  await parks.uncheck();
  await page.getByTestId("layers-toggle").click();
  await page.mouse.click(at.x, at.y);
  await expect(page.locator(".gis-identify-popup").filter({ hasText: "الحديقة" })).toHaveCount(0);
});

test("the zoning card reads in Arabic", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium", "One desktop run is enough for the screenshots.");
  await openAt(page, "ar");
  const at = await besideCentre(page);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator(".gis-identify-popup")).toContainText(/بناء المقسم SA1[78]\d/);
  await page.screenshot({ path: testInfo.outputPath("zoning-card-ar.png") });
});

// Esri imagery comes from the internet, so this one runs only when asked: E2E_SATELLITE=1.
test("the satellite switch shows Esri imagery under the zoning plan", async ({
  page,
}, testInfo) => {
  test.skip(
    !process.env.E2E_SATELLITE || testInfo.project.name !== "chromium",
    "Needs the internet.",
  );
  await openAt(page, "en");
  await page.getByTestId("layers-toggle").click();
  await page.getByTestId("layer-satellite").check();
  await page.getByTestId("layers-toggle").click();
  const tile = page.waitForResponse((r) => r.url().startsWith("https://server.arcgisonline.com/"));
  expect((await tile).status()).toBe(200);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: testInfo.outputPath("zoning-satellite-en.png") });
});

test("the parks sit on the satellite photo", async ({ page }, testInfo) => {
  test.skip(
    !process.env.E2E_SATELLITE || testInfo.project.name !== "chromium",
    "Needs the internet.",
  );
  await openAt(page, "en", CENTRAL_PARK);
  await page.getByTestId("layers-toggle").click();
  await page.getByTestId("layer-satellite").check();
  await page.getByTestId("layers-toggle").click();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: testInfo.outputPath("parks-satellite-en.png") });
  // Two steps out: the whole plan's green spaces.
  const zoomOut = page.getByRole("button", { name: "Zoom out" });
  await zoomOut.click();
  await page.waitForTimeout(600);
  await zoomOut.click();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: testInfo.outputPath("parks-satellite-wide-en.png") });
});
