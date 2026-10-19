import { test as base, expect } from "@playwright/test";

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

/** Minimal view of the development-only MapLibre handle (window.__gisMap). */
export type DevMap = {
  getStyle(): { layers: { id: string; type: string; layout?: Record<string, unknown> }[] };
  getLayoutProperty(layer: string, name: string): unknown;
  getSource(id: string): unknown;
  queryRenderedFeatures(options?: { layers?: string[] }): {
    source: string;
    layer: { id: string; type: string };
    properties: Record<string, unknown>;
  }[];
  jumpTo(options: { center: [number, number]; zoom: number }): void;
  once(event: "idle", listener: () => void): void;
  getZoom(): number;
  getMinZoom(): number;
  getBounds(): { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number };
  getMaxBounds(): { toArray(): [[number, number], [number, number]] } | null;
};
