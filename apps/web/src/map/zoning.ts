import type { FeatureCollection } from "geojson";
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { setbackShortfalls, type ZoningFeature, type ZoningPlan } from "@damascus/shared";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { addRoadAwareLayer } from "./road-layer-order";

// The zoning plan layer (مخطط تنظيمي) on the team map: islands, plots and buildings extracted
// from the council's CAD file, read-only, with a card per plot or building. Staff only: the plans
// come from GET /manage/zoning on the team map page. Drawn above the basemap's roads and buildings
// and under its names, over a "clear zone" (each island out to its kerb, in the map's land colour)
// that hides what the basemap still shows there (old roads and buildings of a redeveloped area).
// With the satellite on, the clear zone steps aside so the photo shows. The plan's parks and
// gardens have their own switch ("parks"), with their own clear zone.

export const ZONING_SOURCE = "zoning";
export const ZONING_MASK_LAYERS: readonly string[] = [
  "zoning-mask",
  "zoning-park-mask",
  "marota-zoning-park-mask",
];
/** Every layer the switch shows and hides, bottom to top. */
export const ZONING_LAYERS = [
  "zoning-mask",
  "zoning-pavement",
  "zoning-kerb",
  "zoning-plot-fill",
  "zoning-plot-line",
  "zoning-plot-derived",
  "zoning-building",
  "zoning-building-line",
  "zoning-island",
  "zoning-labels",
] as const;
/** The parks switch's layers. */
export const PARK_LAYERS = [
  "zoning-park-mask",
  "zoning-park",
  "zoning-park-line",
  "marota-zoning-park-mask",
  "marota-zoning-park",
  "marota-zoning-park-line",
] as const;
/** Every layer, bottom to top. */
const DRAW_ORDER = [
  "marota-zoning-park-mask",
  "marota-zoning-park",
  "marota-zoning-park-line",
  "zoning-park-mask",
  "zoning-mask",
  "zoning-pavement",
  "zoning-kerb",
  "zoning-plot-fill",
  "zoning-park",
  "zoning-park-line",
  "zoning-plot-line",
  "zoning-plot-derived",
  "zoning-building",
  "zoning-building-line",
  "zoning-island",
  "zoning-labels",
] as const;
/**
 * What a click picks, in this order: a building before its plot, a plot before the private
 * garden inside it, a park before the pavement.
 */
export const ZONING_CLICKABLE = [
  "zoning-building",
  "zoning-plot-fill",
  "zoning-park",
  "marota-zoning-park",
  "zoning-pavement",
] as const;

const COLORS = {
  pavement: "#9e9e9e",
  kerb: "#5f6368",
  plot: "#cfe8cf",
  plotLine: "#2e7d32",
  derived: "#fde7c4",
  derivedLine: "#a15c00",
  building: "#f4a3a3",
  buildingLine: "#b3261e",
  island: "#d98c00",
  label: "#5c0f0a",
  park: "#2e8b3a",
  privateGarden: "#a5d6a7",
  parkLine: "#1b5e20",
} as const;

let plans: ZoningPlan[] = [];
let visible = true;
let parksVisible = true;
let satellite = false;
let activeMap: MapLibreMap | undefined;
const listeners = new Set<() => void>();

/** The plans' features, numbered so a click finds the full record (MapLibre flattens properties). */
let indexed: { plan: ZoningPlan; feature: ZoningFeature }[] = [];

// Plan 101's park records have no CAD IDs. Interior points identify the five pieces crossed
// by the mapped access streets north of FA225 (Esri/Vantor, 2025-05-31).
const fa225ParkInteriors = [
  [36.2643836, 33.49884185],
  [36.26435172, 33.4997866],
  [36.26600685, 33.49888005],
  [36.2659826, 33.4995946],
  [36.26596687, 33.5000741],
];

export function zoningCollection(list: ZoningPlan[]): FeatureCollection {
  indexed = list.flatMap((plan) => plan.features.map((feature) => ({ plan, feature })));
  const collection: FeatureCollection = {
    type: "FeatureCollection",
    features: indexed.map(({ plan, feature }, key) => {
      const p = feature.properties;
      return {
        type: "Feature",
        geometry: feature.geometry,
        properties: {
          key,
          level: p.level,
          ...(plan.id === "plan-101" &&
          p.level === "park" &&
          p.kind === "central" &&
          fa225ParkInteriors.some((point) => booleanPointInPolygon(point, feature.geometry))
            ? { belowBasemapRoads: true }
            : {}),
          derived: p.level === "plot" && p.derived,
          kind: p.level === "park" ? p.kind : "",
          label: p.level === "building" ? p.plot : "",
        },
      };
    }),
  };
  // Only the plan's reviewed pavement and park outlines provide clear zones. Imported parcel
  // boundaries can cover existing roads and are not evidence for removing basemap features.
  for (const [key, { feature }] of indexed.entries()) {
    const level = feature.properties.level;
    if (level === "pavement" || level === "park")
      collection.features.push({
        type: "Feature",
        geometry: { type: "Polygon", coordinates: [feature.geometry.coordinates[0]!] },
        properties: {
          key: -1,
          level: level === "park" ? "park-mask" : "mask",
          ...(collection.features[key]?.properties?.belowBasemapRoads
            ? { belowBasemapRoads: true }
            : {}),
          derived: false,
          kind: "",
          label: "",
        },
      });
  }
  return collection;
}

/** Just above the basemap's buildings (and the roads under them), else under its first names. */
function insertionPoint(map: MapLibreMap): string | undefined {
  const layers = map.getStyle().layers;
  let lastBuilding = -1;
  layers.forEach((layer, index) => {
    if (layer.id.startsWith("building")) lastBuilding = index;
  });
  if (lastBuilding >= 0) return layers[lastBuilding + 1]?.id;
  return layers.find((layer) => layer.type === "symbol")?.id;
}

function landColour(map: MapLibreMap): string {
  const colour = map.getLayer("background")
    ? map.getPaintProperty("background", "background-color")
    : undefined;
  return typeof colour === "string" ? colour : "#f2efe9";
}

export function updateZoningMaskColour(map: MapLibreMap): void {
  const colour = landColour(map);
  for (const id of ZONING_MASK_LAYERS) {
    if (map.getLayer(id)) map.setPaintProperty(id, "fill-color", colour);
  }
}

function addLayers(map: MapLibreMap): void {
  if (map.getSource(ZONING_SOURCE)) return;
  map.addSource(ZONING_SOURCE, { type: "geojson", data: zoningCollection(plans) });
  const under = insertionPoint(map);
  const level = (name: string): ExpressionSpecification => ["==", ["get", "level"], name];
  addRoadAwareLayer(
    map,
    {
      id: "zoning-park-mask",
      type: "fill",
      source: ZONING_SOURCE,
      filter: level("park-mask"),
      paint: { "fill-color": landColour(map), "fill-opacity": 1 },
    },
    under,
  );
  map.addLayer(
    {
      id: "zoning-mask",
      type: "fill",
      source: ZONING_SOURCE,
      filter: level("mask"),
      paint: { "fill-color": landColour(map), "fill-opacity": 1 },
    },
    under,
  );
  map.addLayer(
    {
      id: "zoning-pavement",
      type: "fill",
      source: ZONING_SOURCE,
      filter: level("pavement"),
      paint: { "fill-color": COLORS.pavement, "fill-opacity": 0.4 },
    },
    under,
  );
  map.addLayer(
    {
      id: "zoning-kerb",
      type: "line",
      source: ZONING_SOURCE,
      filter: level("pavement"),
      paint: { "line-color": COLORS.kerb, "line-width": 1.2, "line-dasharray": [3, 2] },
    },
    under,
  );
  map.addLayer(
    {
      id: "zoning-plot-fill",
      type: "fill",
      source: ZONING_SOURCE,
      filter: level("plot"),
      paint: {
        "fill-color": ["case", ["get", "derived"], COLORS.derived, COLORS.plot],
        "fill-opacity": 0.55,
      },
    },
    under,
  );
  addRoadAwareLayer(
    map,
    {
      id: "zoning-park",
      type: "fill",
      source: ZONING_SOURCE,
      filter: level("park"),
      paint: {
        // One green for every public park (the card names its kind), so neighbouring pieces of
        // different kinds do not read as a patchwork; private gardens lighter, inside their plots.
        "fill-color": [
          "case",
          ["==", ["get", "kind"], "private"],
          COLORS.privateGarden,
          COLORS.park,
        ],
        "fill-opacity": 0.55,
      },
    },
    under,
  );
  addRoadAwareLayer(
    map,
    {
      id: "zoning-park-line",
      type: "line",
      source: ZONING_SOURCE,
      filter: level("park"),
      paint: { "line-color": COLORS.parkLine, "line-width": 1, "line-opacity": 0.9 },
    },
    under,
  );
  map.addLayer(
    {
      id: "zoning-plot-line",
      type: "line",
      source: ZONING_SOURCE,
      filter: ["all", level("plot"), ["!", ["get", "derived"]]],
      paint: { "line-color": COLORS.plotLine, "line-width": 1.5 },
    },
    under,
  );
  // A plot whose boundary the CAD file does not draw: dashed, until the architect confirms it.
  map.addLayer(
    {
      id: "zoning-plot-derived",
      type: "line",
      source: ZONING_SOURCE,
      filter: ["all", level("plot"), ["get", "derived"]],
      paint: { "line-color": COLORS.derivedLine, "line-width": 1.8, "line-dasharray": [3, 2] },
    },
    under,
  );
  map.addLayer(
    {
      id: "zoning-building",
      type: "fill",
      source: ZONING_SOURCE,
      filter: level("building"),
      paint: { "fill-color": COLORS.building, "fill-opacity": 0.85 },
    },
    under,
  );
  map.addLayer(
    {
      id: "zoning-building-line",
      type: "line",
      source: ZONING_SOURCE,
      filter: level("building"),
      paint: { "line-color": COLORS.buildingLine, "line-width": 1.5 },
    },
    under,
  );
  map.addLayer(
    {
      id: "zoning-island",
      type: "line",
      source: ZONING_SOURCE,
      filter: level("island"),
      paint: { "line-color": COLORS.island, "line-width": 2.5 },
    },
    under,
  );
  map.addLayer({
    id: "zoning-labels",
    type: "symbol",
    source: ZONING_SOURCE,
    filter: level("building"),
    minzoom: 16,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
      "text-allow-overlap": false,
    },
    paint: { "text-color": COLORS.label, "text-halo-color": "#ffffff", "text-halo-width": 1.5 },
  });
}

function applyVisibility(map: MapLibreMap): void {
  const loaded = plans.length > 0;
  for (const id of DRAW_ORDER) {
    const parks = (PARK_LAYERS as readonly string[]).includes(id);
    const mask = ZONING_MASK_LAYERS.includes(id);
    const on = loaded && (parks ? parksVisible : visible) && !(mask && satellite);
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  }
}

/** Registers a loaded map: adds the zoning layers (empty until plans arrive). */
export function installZoning(map: MapLibreMap): () => void {
  activeMap = map;
  addLayers(map);
  applyVisibility(map);
  return () => {
    if (activeMap === map) activeMap = undefined;
  };
}

/** The plans to draw; `[]` takes them off the map (leaving the team map page). */
export function setZoningPlans(list: ZoningPlan[]): void {
  plans = list;
  if (activeMap) {
    activeMap.getSource<GeoJSONSource>(ZONING_SOURCE)?.setData(zoningCollection(plans));
    applyVisibility(activeMap);
  }
  for (const listener of listeners) listener();
}

/** The layer switch (map-layers.ts). */
export function setZoningVisible(map: MapLibreMap, show: boolean): void {
  visible = show;
  applyVisibility(map);
}

/** The parks switch (map-layers.ts). */
export function setParksVisible(map: MapLibreMap, show: boolean): void {
  parksVisible = show;
  applyVisibility(map);
}

/** The satellite switch (map-layers.ts): the clear zone would hide the photo. */
export function setZoningSatellite(map: MapLibreMap, on: boolean): void {
  satellite = on;
  applyVisibility(map);
}

export function hasZoningPlans(): boolean {
  return plans.length > 0;
}

export function getZoningPlans(): readonly ZoningPlan[] {
  return plans;
}

export function subscribeZoning(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The record behind a clicked map feature, from its `key`. */
export function zoningRecord(
  key: unknown,
): { plan: ZoningPlan; feature: ZoningFeature } | undefined {
  return typeof key === "number" ? indexed[key] : undefined;
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The card for a plot, building or pavement: what it is, its sizes, its zone's rules, its status. */
export function zoningCard(
  record: { plan: ZoningPlan; feature: ZoningFeature },
  t: Translate,
  language: string,
): { title: string; details: string[] } {
  const en = language.startsWith("en");
  const n = (value: number, digits = 1) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: digits }).format(value);
  const m2 = (value: number) => `${n(value, 0)} ${t("tools.squareMeters")}`;
  const metres = t("map.zoning.metres");
  const p = record.feature.properties;
  const status = t(`map.zoning.status.${record.plan.status}`);
  const plan = en ? record.plan.name.en : record.plan.name.ar;

  if (p.level === "park")
    return {
      title: t(`map.zoning.parks.${p.kind}`),
      details: [
        p.area >= 10000
          ? `${m2(p.area)} · ${t("map.zoning.hectares", { value: n(p.area / 10000, 2) })}`
          : m2(p.area),
        plan,
        status,
      ],
    };

  if (p.level === "pavement" || p.level === "island")
    return {
      title: t(`map.zoning.${p.level}`),
      details: [m2(p.area), plan, status],
    };

  const rule = record.plan.rules[p.zone];
  const zone = rule ? `${p.zone} · ${en ? rule.name.en : rule.name.ar}` : p.zone;
  const sides = `${n(p.sides[0])} × ${n(p.sides[1])} ${metres}`;

  if (p.level === "building") {
    const floors = p.floors ?? rule?.floors;
    return {
      title: t("map.zoning.buildingOf", { plot: p.plot }),
      details: [
        zone,
        `${m2(p.area)} · ${sides}`,
        t("map.zoning.coverage", { value: n(p.coverage) }),
        ...(floors ? [t("map.zoning.floors", { value: n(floors, 0) })] : []),
        ...(rule?.height ? [t("map.zoning.height", { value: n(rule.height, 2) })] : []),
        status,
      ],
    };
  }

  const setbacks = Object.entries(p.setbacks).map(([key, value]) => {
    const [side, kind] = key.split("|");
    return t("map.zoning.setback", {
      side: t(`map.zoning.sides.${side}`),
      kind: t(`map.zoning.kinds.${kind}`),
      value: n(value),
    });
  });
  const short = setbackShortfalls(p.setbacks, rule);
  return {
    title: t("map.zoning.plot", { plot: p.plot }),
    details: [
      zone,
      `${m2(p.area)} · ${sides}`,
      ...setbacks,
      ...short.map((s) =>
        t("map.zoning.short", {
          side: t(`map.zoning.sides.${s.side.split("|")[0]}`),
          required: n(s.required),
        }),
      ),
      ...(p.derived ? [t("map.zoning.derived")] : []),
      status,
    ],
  };
}
