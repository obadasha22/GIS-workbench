import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Map as MapLibreMap } from "maplibre-gl";
import { zoningPlanSchema } from "@damascus/shared";
import plan101 from "@damascus/shared/data/zoning-plan-101.json";
import ar from "../i18n/locales/ar.json";
import en from "../i18n/locales/en.json";
import {
  PARK_LAYERS,
  ZONING_CLICKABLE,
  ZONING_LAYERS,
  hasZoningPlans,
  installZoning,
  setMarotaClearZones,
  setParksVisible,
  setZoningPlans,
  setZoningSatellite,
  setZoningVisible,
  zoningCard,
  zoningCollection,
  zoningRecord,
} from "./zoning";

const plan = zoningPlanSchema.parse(plan101);

/** A tiny i18next stand-in over the real locale files, so a missing key shows up as the key. */
function translator(messages: unknown) {
  return (key: string, options: Record<string, unknown> = {}) => {
    let value: unknown = messages;
    for (const part of key.split("."))
      value = (value as Record<string, unknown> | undefined)?.[part];
    if (typeof value !== "string") return key;
    return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options[name]));
  };
}

function fakeMap() {
  const layers: { id: string }[] = [{ id: "water" }, { id: "place-labels" }];
  const types: Record<string, string> = { water: "fill", "place-labels": "symbol" };
  let data: unknown;
  const map = {
    getSource: vi.fn((id: string) =>
      id === "zoning" && data ? { setData: (d: unknown) => (data = d) } : undefined,
    ),
    addSource: vi.fn((_id: string, spec: { data: unknown }) => (data = spec.data)),
    addLayer: vi.fn((spec: { id: string; type: string }, before?: string) => {
      const at = before ? layers.findIndex((l) => l.id === before) : layers.length;
      layers.splice(at, 0, { id: spec.id });
      types[spec.id] = spec.type;
    }),
    getLayer: (id: string) => layers.find((l) => l.id === id),
    getStyle: () => ({ layers: layers.map((l) => ({ ...l, type: types[l.id] })) }),
    setLayoutProperty: vi.fn(),
  };
  return { map: map as unknown as MapLibreMap, layers, raw: map, data: () => data };
}

describe("zoning layer", () => {
  it("draws its fills under the basemap names and its plot numbers on top, hidden until plans arrive", () => {
    const fake = fakeMap();
    setZoningPlans([]);
    installZoning(fake.map);
    const ids = fake.layers.map((l) => l.id);
    expect(ids.indexOf("zoning-building")).toBeLessThan(ids.indexOf("place-labels"));
    expect(ids.at(-1)).toBe("zoning-labels");
    expect(fake.raw.setLayoutProperty).toHaveBeenCalledWith("zoning-island", "visibility", "none");
    expect(hasZoningPlans()).toBe(false);

    setZoningPlans([plan]);
    expect(hasZoningPlans()).toBe(true);
    expect(fake.raw.setLayoutProperty).toHaveBeenCalledWith(
      "zoning-island",
      "visibility",
      "visible",
    );
    setZoningVisible(fake.map, false);
    for (const id of ZONING_LAYERS)
      expect(fake.raw.setLayoutProperty).toHaveBeenCalledWith(id, "visibility", "none");
    setZoningVisible(fake.map, true);
    setZoningPlans([]);
  });

  it("keeps only what the map needs on each feature, and finds the full record by key", () => {
    const collection = zoningCollection([plan]);
    const pavements = plan.features.filter((f) => f.properties.level === "pavement").length;
    const parks = plan.features.filter((f) => f.properties.level === "park").length;
    // Every feature, plus one clear zone (the outline, not clickable) per pavement and per park.
    expect(collection.features).toHaveLength(plan.features.length + pavements + parks);
    expect(collection.features.filter((f) => f.properties?.level === "park-mask")).toHaveLength(
      parks,
    );
    const masks = collection.features.filter((f) => f.properties?.level === "mask");
    expect(masks).toHaveLength(pavements);
    for (const mask of masks) {
      expect(mask.properties?.key).toBe(-1);
      expect(zoningRecord(mask.properties?.key)).toBeUndefined();
      expect(mask.geometry.type === "Polygon" && mask.geometry.coordinates).toHaveLength(1);
    }
    const building = collection.features.find((f) => f.properties?.label === "SA183");
    expect(building?.properties).toEqual({
      key: expect.any(Number),
      level: "building",
      derived: false,
      kind: "",
      label: "SA183",
    });
    expect(zoningRecord(building?.properties?.key)?.feature.properties).toMatchObject({
      level: "building",
      plot: "SA183",
    });
    expect(zoningRecord("1")).toBeUndefined();
    const y197 = collection.features.find(
      (f) =>
        f.properties?.level === "plot" &&
        zoningRecord(f.properties.key)?.feature.properties.level === "plot" &&
        (zoningRecord(f.properties.key)!.feature.properties as { plot: string }).plot === "Y197",
    );
    expect(y197?.properties?.derived).toBe(true);
  });
});

describe("parks", () => {
  it("have their own switch, and the zoning switch leaves them alone", () => {
    const fake = fakeMap();
    setZoningPlans([plan]);
    installZoning(fake.map);
    const ids = fake.layers.map((l) => l.id);
    // Both clear zones under everything; private gardens over their plots, under the buildings.
    expect(ids.indexOf("zoning-park-mask")).toBeLessThan(ids.indexOf("zoning-pavement"));
    expect(ids.indexOf("zoning-park")).toBeGreaterThan(ids.indexOf("zoning-plot-fill"));
    expect(ids.indexOf("zoning-park")).toBeLessThan(ids.indexOf("zoning-building"));

    fake.raw.setLayoutProperty.mockClear();
    setZoningVisible(fake.map, false);
    for (const id of PARK_LAYERS)
      expect(fake.raw.setLayoutProperty).toHaveBeenCalledWith(id, "visibility", "visible");
    setZoningVisible(fake.map, true);

    fake.raw.setLayoutProperty.mockClear();
    setParksVisible(fake.map, false);
    for (const id of PARK_LAYERS)
      expect(fake.raw.setLayoutProperty).toHaveBeenCalledWith(id, "visibility", "none");
    expect(fake.raw.setLayoutProperty).toHaveBeenCalledWith(
      "zoning-plot-fill",
      "visibility",
      "visible",
    );
    setParksVisible(fake.map, true);

    setZoningSatellite(fake.map, true);
    expect(fake.raw.setLayoutProperty).toHaveBeenCalledWith(
      "zoning-park-mask",
      "visibility",
      "none",
    );
    setZoningSatellite(fake.map, false);
    setZoningPlans([]);
  });

  it("are clicked after a plot, so a plot's private garden does not hide the plot's card", () => {
    expect(ZONING_CLICKABLE.indexOf("zoning-plot-fill")).toBeLessThan(
      ZONING_CLICKABLE.indexOf("zoning-park"),
    );
  });
});

describe("zoning over the basemap", () => {
  it("masks visible Marota CAD parcels while preserving plan holes and unrelated features", () => {
    const fake = fakeMap();
    setZoningPlans([]);
    installZoning(fake.map);
    const geometry = {
      type: "Polygon" as const,
      coordinates: [
        [
          [36.26, 33.49],
          [36.27, 33.49],
          [36.27, 33.5],
          [36.26, 33.49],
        ],
        [
          [36.265, 33.491],
          [36.266, 33.492],
          [36.266, 33.491],
          [36.265, 33.491],
        ],
      ] as [number, number][][],
    };
    const properties = {
      المصدر: "المخطط التنظيمي الكامل (DWG)",
      "حالة المطابقة": "مطابقة تسجيل المخطط التنظيمي 101 (EPSG:22780، غرب 33.5 م، شمال 27.5 م)",
      "مرجع CAD": "2D5CD7",
      النوع: "مقسم مخطط",
    };
    const feature = {
      id: "fa225",
      layerId: "plots",
      version: 1,
      updatedAt: "2026-11-25T00:00:00Z",
      geometry,
      properties,
    };
    setMarotaClearZones(fake.map, [
      feature,
      { ...feature, properties: { النوع: "مقسم مخطط" } },
      { ...feature, properties: { ...properties, النوع: "مسقط مخطط" } },
    ]);
    expect(fake.data()).toEqual(zoningCollection([]));
    setZoningPlans([plan]);
    const baseline = zoningCollection([plan]);
    expect(fake.data()).toEqual({
      ...baseline,
      features: [
        ...baseline.features,
        { type: "Feature", geometry, properties: { key: -1, level: "mask" } },
      ],
    });
    setMarotaClearZones(fake.map, []);
    expect(fake.data()).toEqual(baseline);
    setZoningPlans([]);
  });

  it("draws above the basemap's buildings and under its names, with the clear zone first", () => {
    const fake = fakeMap();
    fake.layers.splice(1, 0, { id: "building" }, { id: "building-3d" }, { id: "boundary_3" });
    setZoningPlans([plan]);
    installZoning(fake.map);
    const ids = fake.layers.map((l) => l.id);
    expect(ids.indexOf("zoning-mask")).toBeGreaterThan(ids.indexOf("building-3d"));
    expect(ids.indexOf("zoning-mask")).toBeLessThan(ids.indexOf("zoning-pavement"));
    expect(ids.indexOf("zoning-island")).toBeLessThan(ids.indexOf("boundary_3"));
    setZoningPlans([]);
  });

  it("lets the satellite photo show through: the clear zone hides while it is on", () => {
    const fake = fakeMap();
    setZoningPlans([plan]);
    installZoning(fake.map);
    fake.raw.setLayoutProperty.mockClear();
    setZoningSatellite(fake.map, true);
    expect(fake.raw.setLayoutProperty).toHaveBeenCalledWith("zoning-mask", "visibility", "none");
    expect(fake.raw.setLayoutProperty).toHaveBeenCalledWith(
      "zoning-building",
      "visibility",
      "visible",
    );
    setZoningSatellite(fake.map, false);
    expect(fake.raw.setLayoutProperty).toHaveBeenLastCalledWith(
      "zoning-labels",
      "visibility",
      "visible",
    );
    expect(fake.raw.setLayoutProperty).toHaveBeenCalledWith("zoning-mask", "visibility", "visible");
    setZoningPlans([]);
  });
});

describe("zoning cards", () => {
  beforeEach(() => void zoningCollection([plan]));
  const find = (level: string, plot: string) =>
    zoningRecord(
      plan.features.findIndex(
        (f) => f.properties.level === level && "plot" in f.properties && f.properties.plot === plot,
      ),
    )!;

  it("describes a plot with its zone, size, setbacks and draft status, in Arabic", () => {
    const card = zoningCard(find("plot", "SA183"), translator(ar), "ar");
    expect(card.title).toBe("المقسم SA183");
    expect(card.details[0]).toBe("SA · سكن عالي");
    expect(card.details.some((d) => d.startsWith("الوجيبة الجنوبية (على الشارع)"))).toBe(true);
    expect(card.details.at(-1)).toBe("مسودة: بانتظار مراجعة المهندس");
    expect(card.details.join(" ")).not.toMatch(/map\.zoning/);
  });

  it("says a derived plot still needs confirming, in English", () => {
    const card = zoningCard(find("plot", "Y197"), translator(en), "en");
    expect(card.title).toBe("Plot Y197");
    expect(card.details).toContain(
      "Its boundary is not drawn in the CAD file; it is the rest of the island, to be confirmed",
    );
  });

  it("names a park's kind and gives its size", () => {
    const biggest = plan.features
      .map((f, i) => [f, i] as const)
      .filter(([f]) => f.properties.level === "park" && f.properties.kind === "linear")
      .sort(([a], [b]) => b.properties.area - a.properties.area)[0]!;
    const card = zoningCard(zoningRecord(biggest[1])!, translator(ar), "ar");
    expect(card.title).toBe("حديقة خطية (على طول الأوتوستراد)");
    expect(card.details[0]).toMatch(/هكتار$/);
    expect(card.details.at(-1)).toBe("مسودة: بانتظار مراجعة المهندس");
    expect(zoningCard(zoningRecord(biggest[1])!, translator(en), "en").title).toBe(
      "Linear park (along the highway)",
    );
  });

  it("gives a building its floors and its zone's height limit", () => {
    const card = zoningCard(find("building", "SA186"), translator(en), "en");
    expect(card.title).toBe("Building on plot SA186");
    expect(card.details).toContain("16 floors");
    expect(card.details).toContain("Height limit 55.65 m");
    // H has no floor labels in the plan: the zone's rule gives 12.
    expect(zoningCard(find("building", "H30"), translator(en), "en").details).toContain(
      "12 floors",
    );
  });
});
