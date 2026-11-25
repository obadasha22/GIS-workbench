import type { Map as MapLibreMap } from "maplibre-gl";
import { updateZoningMaskColour } from "./zoning";

type PaintValues = Record<string, unknown>;
type DarkMetadata = Record<string, PaintValues>;

type ThemeState = {
  darkValues: DarkMetadata;
  lightValues: Map<string, PaintValues>;
  // Whether dark values are on the map; the style itself starts light.
  dark: boolean;
};

const themeStates = new WeakMap<MapLibreMap, ThemeState>();

// Dark values for the overlays MapCanvas adds to the style (region mask, boundaries and
// their labels); the generated style only knows the basemap layers.
const OVERLAY_DARK: DarkMetadata = {
  "region-mask": { "fill-color": "#0E1828" },
  "neighbourhood-lines": { "line-color": "#64738D" },
  "subdistrict-lines": { "line-color": "#38AEB7" },
  "district-lines": { "line-color": "#6A93C7" },
  "governorate-lines": { "line-color": "#6A93C7" },
  "region-outline": { "line-color": "#5CC3CB" },
  "neighbourhood-labels": { "text-color": "#A9B6C9", "text-halo-color": "#172338" },
  "subdistrict-labels": { "text-color": "#5CC3CB", "text-halo-color": "#172338" },
  "district-labels": { "text-color": "#8BACD6", "text-halo-color": "#172338" },
  "governorate-labels": { "text-color": "#E8EEF6", "text-halo-color": "#172338" },
};

function styleMetadata(map: MapLibreMap, key: string, overlay: DarkMetadata): DarkMetadata {
  const metadata = map.getStyle().metadata as Record<string, unknown> | undefined;
  const values = metadata?.[key];
  if (!values || typeof values !== "object" || Array.isArray(values)) return { ...overlay };
  return { ...(values as DarkMetadata), ...overlay };
}

function rememberLightValues(map: MapLibreMap, state: ThemeState): void {
  for (const [layerId, properties] of Object.entries(state.darkValues)) {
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
      setPaintProperty(map, "contour-lines", "line-color", "#64738D");
    }
    if (map.getLayer("contour-labels")) {
      setPaintProperty(map, "contour-labels", "text-halo-color", "#172338");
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

function applyTheme(map: MapLibreMap, state: ThemeState): void {
  const dark = document.documentElement.classList.contains("dark");
  if (!dark && !state.dark) return;
  state.dark = dark;

  for (const [layerId, darkValues] of Object.entries(state.darkValues)) {
    if (!map.getLayer(layerId)) continue;
    for (const property of Object.keys(darkValues)) {
      if (dark) {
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

  updateZoningMaskColour(map);
  applyContourTheme(map, state, dark);
}

function themeState(map: MapLibreMap): ThemeState {
  let state = themeStates.get(map);
  if (!state) {
    state = {
      darkValues: {},
      lightValues: new Map(),
      dark: false,
    };
    themeStates.set(map, state);
  }
  state.darkValues = styleMetadata(map, "gis:dark", OVERLAY_DARK);
  rememberLightValues(map, state);
  return state;
}

/** Applies theme overrides to contour layers that were added after installation. */
export function refreshMapTheme(map: MapLibreMap): void {
  applyTheme(map, themeState(map));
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
