import type { LayerSpecification, Map as MapLibreMap } from "maplibre-gl";
import { getMapLayerState, setMapLayer } from "./map-layers";

export const BASEMAP_GROUP_IDS = [
  "buildings",
  "roads",
  "labels",
  "pois",
  "landuse",
  "water",
  "boundaries",
  "terrain",
  "contours",
  "drone",
] as const;

export type BasemapGroupId = (typeof BASEMAP_GROUP_IDS)[number];
export type BasemapGroupState = Record<BasemapGroupId, boolean>;

export const DEFAULT_BASEMAP_GROUPS: BasemapGroupState = {
  buildings: true,
  roads: true,
  labels: true,
  pois: true,
  landuse: true,
  water: true,
  boundaries: true,
  terrain: true,
  contours: false,
  drone: false,
};

const STORAGE_KEY = "gis.basemapGroups";

const PROTECTED_SOURCES = new Set([
  "shared-map-features",
  "reference-areas",
  "zoning",
  "coord-grid",
  "coord-jump-target",
  "basemap-clear-zones",
  "basemap-overrides-ghost",
  "basemap-picked-highlight",
  "region-mask",
  "region",
]);

const BOUNDARY_LAYER_IDS = new Set([
  "neighbourhood-lines",
  "subdistrict-lines",
  "district-lines",
  "governorate-lines",
  "neighbourhood-labels",
  "subdistrict-labels",
  "district-labels",
  "governorate-labels",
]);

/** Loads saved basemap layer-group switches, synced with map-layers.ts for terrain/contours/drone. */
export function loadBasemapGroupState(): BasemapGroupState {
  const mapLayers = getMapLayerState();
  const state: BasemapGroupState = {
    ...DEFAULT_BASEMAP_GROUPS,
    terrain: mapLayers.terrain,
    contours: mapLayers.contours,
    drone: mapLayers.drone,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return state;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return state;
    const record = parsed as Record<string, unknown>;
    for (const id of BASEMAP_GROUP_IDS) {
      if (id === "terrain" || id === "contours" || id === "drone") continue;
      if (typeof record[id] === "boolean") state[id] = record[id];
    }
  } catch {
    // Private browsing / SSR fallback.
  }
  return state;
}

export function saveBasemapGroupState(state: BasemapGroupState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Classifies a runtime MapLibre style layer into one of the 10 non-destructive basemap groups.
 * Returns `null` for team feature layers, zoning plan layers, reference layers, and drawing tools.
 */
export function classifyBasemapLayer(layer: LayerSpecification): BasemapGroupId | null {
  const id = layer.id;
  if (
    id.startsWith("zoning-") ||
    id.startsWith("search-") ||
    id.startsWith("reference-") ||
    id.startsWith("coord-grid") ||
    id.startsWith("coord-jump") ||
    id.startsWith("basemap-") ||
    id.startsWith("td-") ||
    id === "region-mask" ||
    id === "region-outline" ||
    id === "satellite" ||
    id === "background"
  ) {
    return null;
  }

  const source = "source" in layer ? layer.source : undefined;
  if (typeof source === "string" && PROTECTED_SOURCES.has(source)) {
    return null;
  }

  if (id === "drone") return "drone";
  if (id === "hillshade") return "terrain";
  if (id === "contour-lines" || id === "contour-labels") return "contours";
  if (BOUNDARY_LAYER_IDS.has(id)) return "boundaries";

  const sourceLayer = "source-layer" in layer ? layer["source-layer"] : undefined;

  if (source === "businesses") return "pois";
  if (source === "landcover-baseline") return "landuse";
  if (source === "gazetteer") return "labels";

  if (source === "openmaptiles") {
    if (sourceLayer === "building") return "buildings";
    if (sourceLayer === "poi") return "pois";
    if (sourceLayer === "boundary") return "boundaries";
    if (sourceLayer === "water" || sourceLayer === "waterway" || sourceLayer === "water_name") {
      return layer.type === "symbol" ? "labels" : "water";
    }
    if (sourceLayer === "landuse" || sourceLayer === "landcover" || sourceLayer === "park") {
      return layer.type === "symbol" ? "labels" : "landuse";
    }
    if (sourceLayer === "transportation" || sourceLayer === "aeroway") {
      return layer.type === "symbol" ? "labels" : "roads";
    }
    if (layer.type === "symbol") return "labels";
  }

  return null;
}

/** Applies a single basemap group visibility switch non-destructively at runtime. */
export function applyBasemapGroupVisibility(
  map: MapLibreMap,
  group: BasemapGroupId,
  visible: boolean,
): void {
  if (group === "terrain" || group === "contours" || group === "drone") {
    setMapLayer(group, visible);
    return;
  }

  const mapLayers = getMapLayerState();
  const layers = map.getStyle()?.layers ?? [];
  for (const layer of layers) {
    if (classifyBasemapLayer(layer) !== group) continue;
    // Respect 3D buildings toggle when re-enabling the Buildings group.
    if (group === "buildings" && layer.id === "building-3d") {
      map.setLayoutProperty(
        layer.id,
        "visibility",
        visible && mapLayers.buildings3d ? "visible" : "none",
      );
      continue;
    }
    // Respect Satellite imagery cover hiding when re-enabling buildings/water.
    if (
      visible &&
      mapLayers.satellite &&
      (layer.id === "building" ||
        layer.id === "building-shadow" ||
        layer.id === "water" ||
        layer.id === "aeroway_fill" ||
        layer.id === "road_area_pattern")
    ) {
      continue;
    }
    if (map.getLayer(layer.id)) {
      map.setLayoutProperty(layer.id, "visibility", visible ? "visible" : "none");
    }
  }
}

/** Applies all non-map-layers group toggles on initial map load. */
export function applyAllBasemapGroups(map: MapLibreMap, state: BasemapGroupState): void {
  for (const group of BASEMAP_GROUP_IDS) {
    if (group === "terrain" || group === "contours" || group === "drone") continue;
    if (!state[group]) {
      applyBasemapGroupVisibility(map, group, false);
    }
  }
}
