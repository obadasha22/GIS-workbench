import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { parseCoordInput, scaleRatioAt, zoomForScaleRatio } from "@damascus/shared";
import CoordStatusBar, {
  DISPLAY_CRS_OPTIONS,
  SCALE_LOCK_PRESETS,
  formatScaleDenominator,
  loadDisplayCrs,
  saveDisplayCrs,
  scaleLockZoom,
} from "./CoordStatusBar";

const storage = new Map<string, string>();

beforeAll(async () => {
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
    clear: () => storage.clear(),
  });
  storage.set("locale", "en");
  await import("../i18n");
});

describe("CoordStatusBar helpers", () => {
  it("exposes all 5 survey display CRS options and persists selection", () => {
    expect(DISPLAY_CRS_OPTIONS).toEqual([
      "EPSG:4326",
      "WGS84_DMS",
      "EPSG:32637",
      "EPSG:22780",
      "EPSG:22770",
    ]);
    storage.clear();
    expect(loadDisplayCrs()).toBe("EPSG:4326");
    saveDisplayCrs("EPSG:22780");
    expect(loadDisplayCrs()).toBe("EPSG:22780");
    storage.set("gis.displayCrs", "INVALID");
    expect(loadDisplayCrs()).toBe("EPSG:4326");
  });

  it("computes accurate MapLibre zoom levels for every Scale Lock preset at Damascus latitude", () => {
    const damascusLat = 33.5138;
    expect(SCALE_LOCK_PRESETS).toEqual([250, 500, 1000, 2500, 5000, 10000, 25000, 50000]);
    for (const denom of SCALE_LOCK_PRESETS) {
      const z = scaleLockZoom(damascusLat, denom);
      expect(z).not.toBeNull();
      expect(z!).toBeGreaterThan(8);
      expect(z!).toBeLessThanOrEqual(22);
      expect(scaleRatioAt(damascusLat, z!)).toBeCloseTo(denom, -1);
    }
    const z1000 = zoomForScaleRatio(damascusLat, 1000);
    expect(formatScaleDenominator(damascusLat, z1000)).toBe(1000);
  });

  it("supports Jump-to-Coord parsing across DD, DMS, UTM 37N, and Syria Stereographic", () => {
    const dd = parseCoordInput("33.5138, 36.2765", "EPSG:4326");
    expect(dd?.point[0]).toBeCloseTo(36.2765, 4);
    expect(dd?.point[1]).toBeCloseTo(33.5138, 4);

    const marota = parseCoordInput("-268157.33, -74178.12", "EPSG:22780");
    expect(marota?.detectedCrs).toBe("EPSG:22780");
    expect(marota?.point[1]).toBeCloseTo(33.5, 1);

    const utm = parseCoordInput("37N 247228 3711750", "EPSG:32637");
    expect(utm?.detectedCrs).toBe("EPSG:32637");
  });
});

describe("CoordStatusBar rendering", () => {
  it("renders formatted Damascus coordinates, CRS options, scale lock presets, and grid toggle", () => {
    const html = renderToString(
      <CoordStatusBar
        coord={[36.2601, 33.4995]}
        centerLat={33.4995}
        zoom={17}
        crs="EPSG:22780"
        onChangeCrs={() => {}}
        lockedScale={1000}
        onSelectScale={() => {}}
        gridEnabled={true}
        onToggleGrid={() => {}}
        onJumpToCoord={() => {}}
      />,
    );
    expect(html).toContain('data-testid="coord-status-bar"');
    expect(html).toContain('data-testid="crs-select"');
    expect(html).toContain('data-testid="scale-lock-select"');
    expect(html).toContain('data-testid="coord-grid-toggle"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Syria Stereographic / Marota (EPSG:22780)");
    expect(html).toContain("WGS84 (DD)");
    expect(html).toContain("X -268");
    expect(html).toContain("1:1,000");
    expect(html).toContain("1:250");
    expect(html).toContain("1:50,000");
  });
});
