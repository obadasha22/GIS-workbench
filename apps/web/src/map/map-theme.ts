import type { Map as MapLibreMap } from "maplibre-gl";

type PaintValues = Record<string, unknown>;
type DarkMetadata = Record<string, PaintValues>;

type ThemeState = {
  darkValues: DarkMetadata;
  hybridValues: DarkMetadata;
  lightValues: Map<string, PaintValues>;
  // Whether dark values are on the map; the style itself starts light.
  dark: boolean;
  // Whether the hybrid values (satellite switch on) are on the map; they win over dark.
  hybrid: boolean;
};

const themeStates = new WeakMap<MapLibreMap, ThemeState>();

// Dark values for the overlays MapCanvas adds to the style (region mask, boundaries and
// their labels); the generated style only knows the basemap layers.
const OVERLAY_DARK: DarkMetadata = {
  "region-mask": { "fill-color": "#1c2024" },
  "neighbourhood-lines": { "line-color": "#7d746b" },
  "subdistrict-lines": { "line-color": "#5d8a81" },
  "district-lines": { "line-color": "#6fa89d" },
  "governorate-lines": { "line-color": "#6fa89d" },
  "region-outline": { "line-color": "#5fb3a3" },
  "neighbourhood-labels": { "text-color": "#b5aa9f", "text-halo-color": "#15181b" },
  "subdistrict-labels": { "text-color": "#8fc0b5", "text-halo-color": "#15181b" },
  "district-labels": { "text-color": "#9fd0c5", "text-halo-color": "#15181b" },
  "governorate-labels": { "text-color": "#a9e0d4", "text-halo-color": "#15181b" },
};

// Boundary labels over the satellite photo, matching the hybrid basemap names.
const OVERLAY_HYBRID: DarkMetadata = Object.fromEntries(
  ["neighbourhood-labels", "subdistrict-labels", "district-labels", "governorate-labels"].map(
    (id) => [id, { "text-color": "#ffffff", "text-halo-color": "rgba(0,0,0,0.75)" }],
  ),
);

function styleMetadata(map: MapLibreMap, key: string, overlay: DarkMetadata): DarkMetadata {
  const metadata = map.getStyle().metadata as Record<string, unknown> | undefined;
  const values = metadata?.[key];
  if (!values || typeof values !== "object" || Array.isArray(values)) return { ...overlay };
  return { ...(values as DarkMetadata), ...overlay };
}

function rememberLightValues(map: MapLibreMap, state: ThemeState): void {
  for (const [layerId, properties] of [
    ...Object.entries(state.darkValues),
    ...Object.entries(state.hybridValues),
  ]) {
    if (!map.getLayer(layerId)) continue;
    const values = state.lightValues.get(layerId) ?? {};
    for (const property of Object.keys(properties)) {
      if (!(property in values))
        values[property] = map.getPaintProperty(layerId, property as never);
    }
    state.lightValues.set(layerId, values);
  }
}

function setPaintProperty(
  map: MapLibreMap,
  layerId: string,
  property: string,
  value: unknown,
): void {
  map.setPaintProperty(layerId, property as never, value as never);
}

function applyContourTheme(map: MapLibreMap, state: ThemeState, dark: boolean): void {
  const contourProperties: Array<[string, string]> = [
    ["contour-lines", "line-color"],
    ["contour-labels", "text-halo-color"],
  ];

  for (const [layerId, property] of contourProperties) {
    if (!map.getLayer(layerId)) continue;
    const values = state.lightValues.get(layerId) ?? {};
    if (!(property in values)) values[property] = map.getPaintProperty(layerId, property as never);
    state.lightValues.set(layerId, values);
  }

  if (dark) {
    if (map.getLayer("contour-lines")) {
      setPaintProperty(map, "contour-lines", "line-color", "#6b5c46");
    }
    if (map.getLayer("contour-labels")) {
      setPaintProperty(map, "contour-labels", "text-halo-color", "#15181b");
    }
  } else {
    const lineValues = state.lightValues.get("contour-lines");
    if (lineValues && "line-color" in lineValues) {
      setPaintProperty(map, "contour-lines", "line-color", lineValues["line-color"]);
    }
    const labelValues = state.lightValues.get("contour-labels");
    if (labelValues && "text-halo-color" in labelValues) {
      setPaintProperty(map, "contour-labels", "text-halo-color", labelValues["text-halo-color"]);
    }
  }
}

function applyTheme(map: MapLibreMap, state: ThemeState, hybrid = state.hybrid): void {
  const dark = document.documentElement.classList.contains("dark");
  if (!dark && !state.dark && !hybrid && !state.hybrid) return;
  state.dark = dark;
  state.hybrid = hybrid;

  const layerIds = new Set([...Object.keys(state.darkValues), ...Object.keys(state.hybridValues)]);
  for (const layerId of layerIds) {
    if (!map.getLayer(layerId)) continue;
    const darkValues = state.darkValues[layerId] ?? {};
    const hybridValues = state.hybridValues[layerId] ?? {};
    const properties = new Set([...Object.keys(darkValues), ...Object.keys(hybridValues)]);
    for (const property of properties) {
      if (hybrid && property in hybridValues) {
        setPaintProperty(map, layerId, property, hybridValues[property]);
      } else if (dark && property in darkValues) {
        setPaintProperty(map, layerId, property, darkValues[property]);
      } else {
        // An undefined light value means the style relied on the default; setting undefined
        // restores that default instead of leaving the override in place.
        const values = state.lightValues.get(layerId);
        if (values && property in values)
          setPaintProperty(map, layerId, property, values[property]);
      }
    }
  }

  applyContourTheme(map, state, dark);
}

function themeState(map: MapLibreMap): ThemeState {
  let state = themeStates.get(map);
  if (!state) {
    state = {
      darkValues: {},
      hybridValues: {},
      lightValues: new Map(),
      dark: false,
      hybrid: false,
    };
    themeStates.set(map, state);
  }
  state.darkValues = styleMetadata(map, "gis:dark", OVERLAY_DARK);
  state.hybridValues = styleMetadata(map, "gis:hybrid", OVERLAY_HYBRID);
  rememberLightValues(map, state);
  return state;
}

/** Applies theme overrides to contour layers that were added after installation. */
export function refreshMapTheme(map: MapLibreMap): void {
  applyTheme(map, themeState(map));
}

/** Switches the hybrid road and label colours used over the satellite photo. */
export function setMapHybrid(map: MapLibreMap, hybrid: boolean): void {
  applyTheme(map, themeState(map), hybrid);
}

/** Keeps MapLibre paint properties in sync with the document's dark class. */
export function installMapTheme(map: MapLibreMap): () => void {
  refreshMapTheme(map);
  const state = themeStates.get(map);
  if (!state) throw new Error("map_theme_state_missing");

  const observer = new MutationObserver(() => applyTheme(map, state));
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  return () => {
    observer.disconnect();
    themeStates.delete(map);
  };
}
