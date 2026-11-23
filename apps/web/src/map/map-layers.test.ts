import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Map as MapLibreMap } from "maplibre-gl";

const { ensureContours } = vi.hoisted(() => ({
  ensureContours: vi.fn(),
}));

// Vitest runs in Node here; the store reads localStorage when it is imported.
const storage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, String(value)),
  removeItem: (key: string) => void storage.delete(key),
  clear: () => storage.clear(),
});
vi.mock("./contours", () => ({ ensureContours }));

const {
  DEFAULT_MAP_LAYERS,
  MAP_LAYER_IDS,
  getMapLayerState,
  installMapLayers,
  loadMapLayerState,
  setMapLayer,
  subscribeMapLayers,
  SATELLITE_TILES,
} = await import("./map-layers");

function fakeMap() {
  const layers = new Set(["hillshade", "landcover-baseline", "building-3d", "drone", "water"]);
  const map = {
    getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
    setLayoutProperty: vi.fn(),
    getPitch: vi.fn(() => 0),
    easeTo: vi.fn(),
    jumpTo: vi.fn(),
  };
  return { map: map as unknown as MapLibreMap, setLayoutProperty: map.setLayoutProperty };
}

beforeEach(() => {
  localStorage.clear();
  ensureContours.mockReset();
});

afterEach(() => vi.restoreAllMocks());

describe("map layers", () => {
  it("exposes the defaults and merges partial saved state", () => {
    expect(MAP_LAYER_IDS).toEqual([
      "satellite",
      "drone",
      "terrain",
      "landcover",
      "contours",
      "buildings3d",
      "zoning",
      "parks",
    ]);
    expect(DEFAULT_MAP_LAYERS).toEqual({
      satellite: false,
      drone: false,
      terrain: true,
      landcover: true,
      contours: false,
      buildings3d: false,
      zoning: true,
      parks: true,
    });
    localStorage.setItem("gis.mapLayers", JSON.stringify({ terrain: false, contours: true }));
    expect(loadMapLayerState()).toEqual({
      satellite: false,
      drone: false,
      terrain: false,
      landcover: true,
      contours: true,
      buildings3d: false,
      zoning: true,
      parks: true,
    });
    localStorage.setItem("gis.mapLayers", "not json");
    expect(loadMapLayerState()).toEqual(DEFAULT_MAP_LAYERS);
  });

  it("persists, notifies, and applies layer visibility", () => {
    const fake = fakeMap();
    installMapLayers(fake.map, () => ({ unit: "m", locale: "en" }));
    const listener = vi.fn();
    const unsubscribe = subscribeMapLayers(listener);
    setMapLayer("terrain", false);
    expect(getMapLayerState().terrain).toBe(false);
    expect(JSON.parse(localStorage.getItem("gis.mapLayers") ?? "{}").terrain).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(fake.setLayoutProperty).toHaveBeenCalledWith("hillshade", "visibility", "none");
    unsubscribe();
  });

  it("switches the drone imagery overlay", () => {
    const fake = fakeMap();
    installMapLayers(fake.map, () => ({ unit: "m", locale: "en" }));
    fake.setLayoutProperty.mockClear();
    setMapLayer("drone", true);
    expect(fake.setLayoutProperty).toHaveBeenCalledWith("drone", "visibility", "visible");
    setMapLayer("drone", false);
    expect(fake.setLayoutProperty).toHaveBeenCalledWith("drone", "visibility", "none");
  });

  it("adds the Esri satellite only when first switched on, under the drone imagery", () => {
    const fake = fakeMap();
    const added: { source?: [string, unknown]; layer?: [unknown, unknown] } = {};
    Object.assign(fake.map, {
      getSource: () => undefined,
      addSource: (id: string, spec: unknown) => (added.source = [id, spec]),
      addLayer: (spec: unknown, before: unknown) => (added.layer = [spec, before]),
      getStyle: () => ({ layers: [] }),
    });
    installMapLayers(fake.map, () => ({ unit: "m", locale: "en" }));
    expect(added.source).toBeUndefined();
    setMapLayer("satellite", true);
    expect(added.source?.[0]).toBe("satellite");
    expect(added.source?.[1]).toMatchObject({ type: "raster", tiles: [SATELLITE_TILES] });
    expect(added.layer).toEqual([
      expect.objectContaining({ id: "satellite", type: "raster" }),
      "drone",
    ]);
    // The basemap's own fills step aside for the photo, and come back when it is off.
    expect(fake.setLayoutProperty).toHaveBeenCalledWith("water", "visibility", "none");
    setMapLayer("satellite", false);
    expect(fake.setLayoutProperty).toHaveBeenCalledWith("water", "visibility", "visible");
  });

  it("skips visibility changes for missing layers", () => {
    const fake = fakeMap();
    fake.map.getLayer = (() => undefined) as never;
    installMapLayers(fake.map, () => ({ unit: "m", locale: "en" }));
    expect(fake.setLayoutProperty).not.toHaveBeenCalled();
  });

  it("loads and ensures contours when they are first shown", async () => {
    const fake = fakeMap();
    installMapLayers(fake.map, () => ({ unit: "m", locale: "en" }));
    setMapLayer("contours", true);
    await vi.dynamicImportSettled();
    expect(ensureContours).toHaveBeenCalledWith(fake.map, { unit: "m", locale: "en" });
  });

  it("eases pitch only when 3D is switched on from a flat view", () => {
    const fake = fakeMap();
    installMapLayers(fake.map, () => ({ unit: "m", locale: "en" }));
    setMapLayer("buildings3d", true);
    expect(fake.map.easeTo).toHaveBeenCalledWith({ pitch: 50 });
    fake.map.getPitch = vi.fn(() => 20) as never;
    setMapLayer("buildings3d", false);
    expect(fake.map.easeTo).toHaveBeenCalledWith({ pitch: 0 });
  });

  it("does not animate when the saved state is installed", () => {
    localStorage.setItem("gis.mapLayers", JSON.stringify({ buildings3d: true }));
    const fake = fakeMap();
    installMapLayers(fake.map, () => ({ unit: "m", locale: "en" }));
    expect(fake.map.easeTo).not.toHaveBeenCalled();
  });
});
