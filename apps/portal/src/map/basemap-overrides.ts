import type { PublishedBasemapOverride } from "@damascus/shared";
import type { FeatureCollection } from "geojson";
import type {
  FilterSpecification,
  GeoJSONSource,
  LayerSpecification,
  Map as MapLibreMap,
  StyleSpecification,
} from "maplibre-gl";

/** Source ID holding published `clear_zone` demolition mask polygons. */
export const CLEAR_ZONE_SOURCE_ID = "basemap-clear-zones";
/** Layer ID for the opaque land-colored mask drawn directly above basemap buildings. */
export const CLEAR_ZONE_LAYER_ID = "basemap-clear-zone-mask";
export const DEFAULT_LIGHT_LAND_COLOR = "#f2efe9";
export const DEFAULT_DARK_LAND_COLOR = "#1f2937";

/** True when a style layer draws `openmaptiles` `source-layer: "building"` footprints/3D/shadows. */
export function isOpenMapTilesBuildingLayer(layer: LayerSpecification): boolean {
  return (
    "source" in layer &&
    layer.source === "openmaptiles" &&
    "source-layer" in layer &&
    layer["source-layer"] === "building"
  );
}

/**
 * Snapshots original filters on all `openmaptiles` `source-layer: "building"` layers
 * (`building-shadow`, `building`, `building-3d`, etc.) before any overrides are applied.
 */
export function snapshotBaseBuildingFilters(
  layers: readonly LayerSpecification[],
  getFilter?: (layerId: string) => FilterSpecification | undefined,
): Map<string, FilterSpecification | undefined> {
  const snapshot = new Map<string, FilterSpecification | undefined>();
  for (const layer of layers) {
    if (!isOpenMapTilesBuildingLayer(layer)) continue;
    const raw =
      getFilter !== undefined
        ? getFilter(layer.id)
        : "filter" in layer
          ? (layer.filter as FilterSpecification | undefined)
          : undefined;
    snapshot.set(layer.id, raw ? structuredClone(raw) : undefined);
  }
  return snapshot;
}

/** Collects unique non-empty `sourceId` values from published `hide_building` overrides. */
export function hiddenBuildingSourceIds(overrides: readonly PublishedBasemapOverride[]): string[] {
  return [
    ...new Set(
      overrides
        .filter(
          (o) =>
            o.kind === "hide_building" && typeof o.sourceId === "string" && o.sourceId.trim() !== "",
        )
        .map((o) => o.sourceId!.trim()),
    ),
  ];
}

/**
 * Composes a non-destructive MapLibre expression filter that excludes hidden `source_id`
 * buildings while preserving any original base filter intact. Returns `baseFilter` untouched
 * when `hiddenSourceIds` is empty.
 */
export function composeHideBuildingsFilter(
  baseFilter: FilterSpecification | undefined,
  hiddenSourceIds: readonly string[],
): FilterSpecification | undefined {
  const clean = [...new Set(hiddenSourceIds.map((id) => id.trim()).filter(Boolean))];
  if (clean.length === 0) return baseFilter;
  const exclude: FilterSpecification = [
    "!",
    ["in", ["coalesce", ["to-string", ["get", "source_id"]], ""], ["literal", clean]],
  ];
  if (!baseFilter) return exclude;
  return ["all", baseFilter, exclude] as FilterSpecification;
}

/**
 * Builds the GeoJSON FeatureCollection for published `clear_zone` demolition masks.
 * Intentionally emits only `{ id }` in properties — never exposes internal `reason`.
 */
export function clearZonesCollection(
  overrides: readonly PublishedBasemapOverride[],
): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: overrides
      .filter(
        (o) =>
          o.kind === "clear_zone" &&
          (o.geometry.type === "Polygon" || o.geometry.type === "MultiPolygon"),
      )
      .map((o) => ({
        type: "Feature" as const,
        id: o.id,
        geometry: o.geometry,
        properties: { id: o.id },
      })),
  };
}

/**
 * Finds the layer ID directly above the last basemap building layer (`building-shadow`,
 * `building`, `building-3d`) so clear-zone masks cover basemap buildings while remaining
 * below roads, labels, named areas, team layers, and listings.
 */
export function findClearZoneBeforeLayerId(
  layers: readonly LayerSpecification[],
): string | undefined {
  let lastBuildingIdx = -1;
  layers.forEach((layer, idx) => {
    if (
      isOpenMapTilesBuildingLayer(layer) ||
      (layer.id.startsWith("building") && !layer.id.startsWith("buildings"))
    ) {
      lastBuildingIdx = idx;
    }
  });
  if (lastBuildingIdx >= 0 && layers[lastBuildingIdx + 1]) {
    return layers[lastBuildingIdx + 1]!.id;
  }
  return layers.find((layer) => layer.type === "symbol")?.id;
}

/** Resolves the basemap land background color, adapting to light/dark themes when present. */
export function resolveBasemapLandColor(
  styleOrMap:
    | StyleSpecification
    | Pick<MapLibreMap, "getLayer" | "getPaintProperty">,
  isDarkTheme = false,
): string {
  const fallback = isDarkTheme ? DEFAULT_DARK_LAND_COLOR : DEFAULT_LIGHT_LAND_COLOR;
  if ("getLayer" in styleOrMap) {
    if (styleOrMap.getLayer("background")) {
      const bg = styleOrMap.getPaintProperty("background", "background-color");
      if (typeof bg === "string" && bg.trim()) return bg;
    }
    return fallback;
  }
  const bgLayer = styleOrMap.layers.find((layer) => layer.id === "background");
  const paint =
    bgLayer && "paint" in bgLayer ? (bgLayer.paint as Record<string, unknown>) : undefined;
  const color = paint?.["background-color"];
  return typeof color === "string" && color.trim() ? color : fallback;
}

/** Minimal map interface needed to apply published basemap overrides (also mockable in tests). */
export type BasemapOverrideMapLike = {
  getLayer(id: string): unknown;
  setFilter(layerId: string, filter?: FilterSpecification | null): unknown;
  getSource(id: string): unknown;
};

/**
 * Applies published `hide_building` filters (composed non-destructively against the snapshotted
 * base filters) and updates the `clear_zone` demolition mask source.
 */
export function applyPublishedBasemapOverrides(
  map: BasemapOverrideMapLike,
  baseBuildingFilters: ReadonlyMap<string, FilterSpecification | undefined>,
  overrides: readonly PublishedBasemapOverride[],
): void {
  const hiddenIds = hiddenBuildingSourceIds(overrides);
  for (const [layerId, baseFilter] of baseBuildingFilters.entries()) {
    if (!map.getLayer(layerId)) continue;
    const nextFilter = composeHideBuildingsFilter(baseFilter, hiddenIds);
    map.setFilter(layerId, nextFilter ?? null);
  }
  const clearSource = map.getSource(CLEAR_ZONE_SOURCE_ID);
  if (
    clearSource &&
    typeof clearSource === "object" &&
    "setData" in clearSource &&
    typeof (clearSource as Pick<GeoJSONSource, "setData">).setData === "function"
  ) {
    (clearSource as Pick<GeoJSONSource, "setData">).setData(clearZonesCollection(overrides));
  }
}
