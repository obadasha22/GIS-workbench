import { test, expect, type DevMap } from "./fixtures";

declare global {
  interface Window {
    __gisMap?: DevMap;
  }
}

// Union bounding box of the Damascus + Rif Dimashq governorates (docs/BOUNDARIES.md).
const REGION = {
  west: 35.81552861000006,
  south: 32.66404023200005,
  east: 39.12533184800003,
  north: 34.241510392000066,
};
// window.__gisMap only exists on the development server; hosted runs skip these checks.
const hosted = Boolean(process.env.E2E_BASE_URL);

test("self-hosted basemap stays inside Damascus and Rif Dimashq", async ({ page }) => {
  test.skip(hosted, "inspects the development-only map handle");
  const tiles: { url: string; type: string; status: number }[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/basemap/tiles/") && response.url().endsWith(".pbf"))
      tiles.push({
        url: response.url(),
        type: response.headers()["content-type"] ?? "",
        status: response.status(),
      });
  });
  await page.goto("/");
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 45000,
  });
  const attribution = page.locator(".maplibregl-ctrl-attrib");
  await expect(attribution).toBeVisible();
  for (const credit of [
    "OpenMapTiles",
    "OpenStreetMap contributors",
    "ESA WorldCover",
    "CC BY 4.0",
    "OCHA COD-AB",
    "CC BY-IGO 3.0",
    "Liberty",
  ])
    await expect(attribution).toContainText(credit);
  const view = await page.evaluate(async () => {
    const map = window.__gisMap!;
    // Try to leave the region and zoom out beyond it; the camera limits must hold.
    map.jumpTo({ center: [45, 40], zoom: 0 });
    await new Promise<void>((resolve) => map.once("idle", resolve));
    // The part of the map beside the side panel (its padding); under the panel, on wider
    // screens, the map may run past the camera bounds.
    const { top, right, bottom, left } = map.getPadding();
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const southWest = map.unproject([left, height - bottom]);
    const northEast = map.unproject([width - right, top]);
    return {
      zoom: map.getZoom(),
      minZoom: map.getMinZoom(),
      view: [southWest.lng, southWest.lat, northEast.lng, northEast.lat],
      max: map.getMaxBounds()!.toArray().flat(),
      governorates: map
        .queryRenderedFeatures({ layers: ["governorate-labels"] })
        .map((feature) => feature.properties["name:en"]),
    };
  });
  expect(view.zoom).toBeCloseTo(view.minZoom, 3);
  const [west, south, east, north] = view.view as [number, number, number, number];
  const [minLon, minLat, maxLon, maxLat] = view.max as [number, number, number, number];
  // The lowest zoom shows the whole region...
  expect(west).toBeLessThan(REGION.west);
  expect(south).toBeLessThan(REGION.south);
  expect(east).toBeGreaterThan(REGION.east);
  expect(north).toBeGreaterThan(REGION.north);
  // ...and the view never leaves the camera bounds.
  expect(west).toBeGreaterThanOrEqual(minLon - 1e-6);
  expect(south).toBeGreaterThanOrEqual(minLat - 1e-6);
  expect(east).toBeLessThanOrEqual(maxLon + 1e-6);
  expect(north).toBeLessThanOrEqual(maxLat + 1e-6);
  expect(view.governorates.sort()).toEqual(["Damascus", "Rural Damascus"]);
  // Only indexed tiles are requested, so the SPA fallback page is never parsed as a tile.
  expect(tiles.length).toBeGreaterThan(0);
  expect(tiles.filter((tile) => tile.status !== 200 || tile.type.includes("html"))).toEqual([]);
  await page
    .getByTestId("map-canvas")
    .screenshot({ path: test.info().outputPath("region-overview.png") });
});

test("renders the land-cover and terrain rasters in Eastern Ghouta and Zabadani", async ({
  page,
}) => {
  test.skip(hosted, "inspects the development-only map handle");
  await page.goto("/");
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 45000,
  });
  for (const [name, center] of [
    ["ghouta", [36.462, 33.503]],
    ["zabadani", [36.1, 33.725]],
  ] as const) {
    const state = await page.evaluate(async (center) => {
      const map = window.__gisMap!;
      map.jumpTo({ center, zoom: 12 });
      await new Promise<void>((resolve) => map.once("idle", resolve));
      // Raster layers have no features to query; the tiles they fetched prove they drew.
      const fetched = (kind: string) =>
        performance
          .getEntriesByType("resource")
          .filter((entry) => entry.name.includes(`/basemap/${kind}/`)).length;
      return {
        landcover: map.isSourceLoaded("landcover-raster"),
        terrain: map.isSourceLoaded("terrain-dem"),
        landcoverVisible: map.getLayoutProperty("landcover-baseline", "visibility") !== "none",
        landcoverTiles: fetched("landcover"),
        terrainTiles: fetched("terrain"),
      };
    }, center);
    expect(state.landcover && state.terrain, `${name} rasters did not load`).toBe(true);
    expect(state.landcoverVisible).toBe(true);
    expect(state.landcoverTiles, `${name} fetched no land-cover tiles`).toBeGreaterThan(0);
    expect(state.terrainTiles, `${name} fetched no terrain tiles`).toBeGreaterThan(0);
    await page
      .getByTestId("map-canvas")
      .screenshot({ path: test.info().outputPath(`${name}-landcover.png`) });
  }
});

test("map labels follow the interface language", async ({ page }) => {
  test.skip(hosted, "inspects the development-only map handle");
  await page.goto("/");
  const canvas = page.getByTestId("map-canvas");
  await expect(canvas).toHaveAttribute("data-ready", "true", { timeout: 45000 });
  const labels = () =>
    page.evaluate(async () => {
      const map = window.__gisMap!;
      // Central Damascus, where OpenStreetMap has both Arabic and English names.
      map.jumpTo({ center: [36.296, 33.512], zoom: 14 });
      await new Promise<void>((resolve) => map.once("idle", resolve));
      const fields = map
        .getStyle()
        .layers.filter(
          (layer) =>
            layer.type === "symbol" &&
            JSON.stringify(layer.layout?.["text-field"] ?? "").includes("name"),
        )
        .map((layer) => JSON.stringify(map.getLayoutProperty(layer.id, "text-field")));
      const named = map
        .queryRenderedFeatures()
        .filter(
          (feature) =>
            feature.source === "openmaptiles" &&
            feature.layer.type === "symbol" &&
            feature.properties["name:ar"] &&
            feature.properties["name:en"],
        );
      return { fields: [...new Set(fields)], named: named.length };
    });
  await expect(canvas).toHaveAttribute("data-labels", "ar");
  const arabic = await labels();
  expect(arabic.fields).toEqual([
    JSON.stringify(["coalesce", ["get", "name:ar"], ["get", "name"]]),
  ]);
  expect(arabic.named).toBeGreaterThan(0);
  await canvas.screenshot({ path: test.info().outputPath("labels-ar.png") });
  await page.getByTestId("lang-toggle").click();
  await expect(canvas).toHaveAttribute("data-labels", "en");
  const english = await labels();
  expect(english.fields).toEqual([
    JSON.stringify(["coalesce", ["get", "name:en"], ["get", "name"]]),
  ]);
  expect(english.named).toBeGreaterThan(0);
  await canvas.screenshot({ path: test.info().outputPath("labels-en.png") });
});

test("a failed basemap load shows an error with a working retry", async ({ page }) => {
  let fail = true;
  await page.route("**/basemap/style.json", (route) => (fail ? route.abort() : route.fallback()));
  await page.goto("/");
  await page.getByTestId("lang-toggle").click();
  const alert = page.getByRole("alert").filter({ hasText: "basemap" });
  await expect(alert).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-ready", "false");
  fail = false;
  await alert.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-ready", "true", {
    timeout: 45000,
  });
  await expect(alert).toHaveCount(0);
});
