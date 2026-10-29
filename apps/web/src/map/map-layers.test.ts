import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Map as MapLibreMap } from "maplibre-gl";

const { ensureContours, setMapHybrid } = vi.hoisted(() => ({
  ensureContours: vi.fn(),
  setMapHybrid: vi.fn(),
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
vi.mock("./map-theme", () => ({ setMapHybrid }));

const {
  DEFAULT_MAP_LAYERS,
  MAP_LAYER_IDS,
  getMapLayerState,
  installMapLayers,
  loadMapLayerState,
  setMapLayer,
  subscribeMapLayers,
} = await import("./map-layers");

function fakeMap() {
  const layers = new Set(["hillshade", "landcover-baseline", "building-3d"]);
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
  setMapHybrid.mockReset();
});

afterEach(() => vi.restoreAllMocks());

describe("map layers", () => {
  it("exposes the defaults and merges partial saved state", () => {
    expect(MAP_LAYER_IDS).toEqual([
      "imagery",
      "terrain",
      "landcover",
      "contours",
      "buildings3d",
      "population",
    ]);
    expect(DEFAULT_MAP_LAYERS).toEqual({
      imagery: false,
      terrain: true,
      landcover: true,
      contours: false,
      buildings3d: false,
      population: false,
    });
    localStorage.setItem("gis.mapLayers", JSON.stringify({ terrain: false, contours: true }));
    expect(loadMapLayerState()).toEqual({
      imagery: false,
      terrain: false,
      landcover: true,
      contours: true,
      buildings3d: false,
      population: false,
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

  it("shows the satellite photo and hides the basemap fills that would cover it", () => {
    const fake = fakeMap();
    fake.map.getLayer = ((id: string) => ({ id })) as never;
    installMapLayers(fake.map, () => ({ unit: "m", locale: "en" }));
    fake.setLayoutProperty.mockClear();
    setMapLayer("imagery", true);
    for (const id of ["imagery", "imagery-detail", "drone"])
      expect(fake.setLayoutProperty).toHaveBeenCalledWith(id, "visibility", "visible");
    for (const id of ["water", "building"])
      expect(fake.setLayoutProperty).toHaveBeenCalledWith(id, "visibility", "none");
    expect(setMapHybrid).toHaveBeenLastCalledWith(fake.map, true);
    setMapLayer("imagery", false);
    expect(fake.setLayoutProperty).toHaveBeenLastCalledWith("building", "visibility", "visible");
    expect(setMapHybrid).toHaveBeenLastCalledWith(fake.map, false);
  });

  it("switches the population density layer on its own", () => {
    const fake = fakeMap();
    fake.map.getLayer = ((id: string) => ({ id })) as never;
    installMapLayers(fake.map, () => ({ unit: "m", locale: "en" }));
    fake.setLayoutProperty.mockClear();
    setMapLayer("population", true);
    expect(fake.setLayoutProperty).toHaveBeenCalledTimes(1);
    expect(fake.setLayoutProperty).toHaveBeenCalledWith("population", "visibility", "visible");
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
