import { afterEach, describe, expect, it, vi } from "vitest";
import type { Map as MapLibreMap } from "maplibre-gl";
import { installMapTheme, refreshMapTheme, setMapHybrid } from "./map-theme";

class FakeMutationObserver {
  static instances: FakeMutationObserver[] = [];
  callback: MutationCallback;
  disconnected = false;
  constructor(callback: MutationCallback) {
    this.callback = callback;
    FakeMutationObserver.instances.push(this);
  }
  observe() {}
  disconnect() {
    this.disconnected = true;
  }
  trigger() {
    this.callback([], this as unknown as MutationObserver);
  }
}

class FakeClassList {
  values = new Set<string>();
  add(value: string) {
    this.values.add(value);
  }
  remove(value: string) {
    this.values.delete(value);
  }
  contains(value: string) {
    return this.values.has(value);
  }
}

const classList = new FakeClassList();
const fakeDocumentElement = { classList };
const fakeDocument = { documentElement: fakeDocumentElement };

vi.stubGlobal("document", fakeDocument);
vi.stubGlobal("MutationObserver", FakeMutationObserver);

function fakeMap(
  options: {
    metadata?: Record<string, unknown>;
    layers?: Record<string, Record<string, unknown>>;
  } = {},
) {
  const layers = options.layers ?? {
    "landcover-baseline": { "fill-color": "#f0e8d8" },
    "contour-lines": { "line-color": "#a08a6a" },
    "contour-labels": { "text-halo-color": "#f4f0e8" },
  };
  const paint = new Map<string, unknown>();
  for (const [id, properties] of Object.entries(layers)) {
    for (const [property, value] of Object.entries(properties))
      paint.set(`${id}.${property}`, value);
  }
  const map = {
    getStyle: () => ({ metadata: options.metadata }),
    getLayer: (id: string) => (id in layers ? { id } : undefined),
    getPaintProperty: (id: string, property: string) => paint.get(`${id}.${property}`),
    setPaintProperty: vi.fn((id: string, property: string, value: unknown) => {
      paint.set(`${id}.${property}`, value);
    }),
  };
  return { map: map as unknown as MapLibreMap, paint, setPaintProperty: map.setPaintProperty };
}

afterEach(() => {
  classList.remove("dark");
  FakeMutationObserver.instances.length = 0;
  vi.restoreAllMocks();
});

describe("map theme", () => {
  it("applies dark values and restores the remembered light values", async () => {
    classList.add("dark");
    const fake = fakeMap({
      metadata: { "gis:dark": { "landcover-baseline": { "fill-color": "#18212a" } } },
    });
    const cleanup = installMapTheme(fake.map);
    expect(fake.setPaintProperty).toHaveBeenCalledWith(
      "landcover-baseline",
      "fill-color",
      "#18212a",
    );
    classList.remove("dark");
    FakeMutationObserver.instances.at(-1)?.trigger();
    expect(fake.setPaintProperty).toHaveBeenCalledWith(
      "landcover-baseline",
      "fill-color",
      "#f0e8d8",
    );
    cleanup();
  });

  it("skips missing layers and stops reacting after cleanup", async () => {
    const fake = fakeMap({
      layers: {},
      metadata: { "gis:dark": { missing: { "fill-color": "#000" } } },
    });
    const cleanup = installMapTheme(fake.map);
    expect(fake.setPaintProperty).not.toHaveBeenCalled();
    classList.add("dark");
    FakeMutationObserver.instances.at(-1)?.trigger();
    expect(fake.setPaintProperty).not.toHaveBeenCalled();
    cleanup();
  });

  it("refreshes contour colors when layers are added later", () => {
    classList.add("dark");
    const fake = fakeMap();
    installMapTheme(fake.map);
    fake.map.getLayer = ((id: string) =>
      id === "contour-lines" || id === "contour-labels" ? ({ id } as never) : undefined) as never;
    refreshMapTheme(fake.map);
    expect(fake.setPaintProperty).toHaveBeenCalledWith("contour-lines", "line-color", "#6b5c46");
    expect(fake.setPaintProperty).toHaveBeenCalledWith(
      "contour-labels",
      "text-halo-color",
      "#15181b",
    );
  });

  it("puts hybrid values ahead of dark ones and restores both", () => {
    const fake = fakeMap({
      layers: { road: { "line-color": "#fff", "line-opacity": 1 } },
      metadata: {
        "gis:dark": { road: { "line-color": "#333" } },
        "gis:hybrid": { road: { "line-color": "rgba(255,255,255,0.5)", "line-opacity": 0.8 } },
      },
    });
    installMapTheme(fake.map);
    setMapHybrid(fake.map, true);
    expect(fake.paint.get("road.line-color")).toBe("rgba(255,255,255,0.5)");
    expect(fake.paint.get("road.line-opacity")).toBe(0.8);

    classList.add("dark");
    FakeMutationObserver.instances.at(-1)?.trigger();
    expect(fake.paint.get("road.line-color")).toBe("rgba(255,255,255,0.5)");

    setMapHybrid(fake.map, false);
    expect(fake.paint.get("road.line-color")).toBe("#333");
    expect(fake.paint.get("road.line-opacity")).toBe(1);

    classList.remove("dark");
    FakeMutationObserver.instances.at(-1)?.trigger();
    expect(fake.paint.get("road.line-color")).toBe("#fff");
  });

  it("restores contour light colors after the dark class is removed", async () => {
    classList.add("dark");
    const fake = fakeMap();
    installMapTheme(fake.map);
    classList.remove("dark");
    FakeMutationObserver.instances.at(-1)?.trigger();
    expect(fake.setPaintProperty).toHaveBeenCalledWith("contour-lines", "line-color", "#a08a6a");
    expect(fake.setPaintProperty).toHaveBeenCalledWith(
      "contour-labels",
      "text-halo-color",
      "#f4f0e8",
    );
  });
});
