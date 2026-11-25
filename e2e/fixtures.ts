import { test as base, expect, type Page } from "@playwright/test";

// The basemap, glyphs, sprites and boundaries are self-hosted: any request to another
// server (from the page or its workers) is blocked and fails the test.
export const test = base.extend<{ external: string[] }>({
  external: [
    async ({ page, baseURL }, use) => {
      const origin = new URL(baseURL ?? "http://127.0.0.1:5173").origin;
      const external: string[] = [];
      await page.context().route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin || url.protocol === "data:" || url.protocol === "blob:")
          return route.fallback();
        external.push(url.href);
        return route.abort("blockedbyclient");
      });
      await use(external);
      expect(external, "requests to external servers").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** The place search field in the top bar; on phones a button opens it first. */
export async function placeSearch(page: Page) {
  const name = /^(Search places|البحث عن مكان)$/;
  const field = page.getByRole("combobox", { name });
  if (!(await field.isVisible())) await page.getByRole("button", { name }).click();
  await expect(field).toBeVisible();
  return field;
}

/**
 * Shows typed coordinates (central Damascus by default) through the place search, without
 * the camera animation, and waits until the map has its pin there.
 */
export async function goToCoordinates(
  page: Page,
  [lon, lat]: [number, number] = [36.298, 33.5138],
) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const field = await placeSearch(page);
  const clear = page.getByRole("button", { name: /^(Clear search|مسح البحث)$/ });
  if (await clear.isVisible()) await clear.click();
  await expect(page.getByTestId("map-canvas")).not.toHaveAttribute("data-place", /./);
  await field.fill(`${lat}, ${lon}`);
  await field.press("Enter");
  const shown = new RegExp(`^${lat.toFixed(5)}[,،] ${lon.toFixed(5)}$`.replace(/\./g, "\\."));
  await expect(page.getByTestId("map-canvas")).toHaveAttribute("data-place", shown);
}

/** Minimal view of the development-only MapLibre handle (window.__gisMap). */
export type DevMap = {
  getStyle(): { layers: { id: string; type: string; layout?: Record<string, unknown> }[] };
  getLayoutProperty(layer: string, name: string): unknown;
  getPaintProperty(layer: string, name: string): unknown;
  getSource(id: string): unknown;
  isSourceLoaded(id: string): boolean;
  queryRenderedFeatures(
    ...args:
      | [options?: { layers?: string[] }]
      | [point: { x: number; y: number }, options: { layers: string[] }]
  ): {
    source: string;
    sourceLayer?: string;
    layer: { id: string; type: string };
    properties: Record<string, unknown>;
    geometry: { type: string; coordinates: unknown };
  }[];
  project(lngLat: [number, number]): { x: number; y: number };
  jumpTo(options: { center: [number, number]; zoom: number }): void;
  once(event: "idle", listener: () => void): void;
  getZoom(): number;
  getMinZoom(): number;
  getPadding(): { top: number; right: number; bottom: number; left: number };
  getContainer(): HTMLElement;
  unproject(point: [number, number]): { lng: number; lat: number };
  getMaxBounds(): { toArray(): [[number, number], [number, number]] } | null;
};
