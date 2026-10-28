import type { Map as MapLibreMap } from "maplibre-gl";
import type { ContourLabels } from "./contours";
import { setMapHybrid } from "./map-theme";

export type MapLayerId =
  "imagery" | "terrain" | "landcover" | "contours" | "buildings3d" | "population";
export type MapLayerState = Record<MapLayerId, boolean>;

export const MAP_LAYER_IDS: readonly MapLayerId[] = [
  "imagery",
  "terrain",
  "landcover",
  "contours",
  "buildings3d",
  "population",
];

export const DEFAULT_MAP_LAYERS: MapLayerState = {
  imagery: false,
  terrain: true,
  landcover: true,
  contours: false,
  buildings3d: false,
  population: false,
};

// Basemap fills drawn above the satellite layer; hidden while it is on so roads, names and
// the user's own layers stay over the photo. Roads and names switch to the hybrid colours.
const IMAGERY_COVERS = [
  "water",
  "aeroway_fill",
  "road_area_pattern",
  "building-shadow",
  "building",
];

const STORAGE_KEY = "gis.mapLayers";
const listeners = new Set<() => void>();

let state: MapLayerState = loadMapLayerState();
let activeMap: MapLibreMap | undefined;
let activeLabels: (() => ContourLabels) | undefined;

/** Reads the saved layer switches while ignoring malformed or unavailable storage. */
export function loadMapLayerState(): MapLayerState {
  const merged: MapLayerState = { ...DEFAULT_MAP_LAYERS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return merged;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return merged;
    const saved = parsed as Record<string, unknown>;
    for (const id of MAP_LAYER_IDS) {
      if (typeof saved[id] === "boolean") merged[id] = saved[id];
    }
  } catch {
    // Storage can be unavailable in private browsing or during server rendering.
  }
  return merged;
}

function saveMapLayerState(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // The map remains usable when storage is unavailable.
  }
}

function notifyMapLayers(): void {
  for (const listener of listeners) listener();
}

function setVisibility(map: MapLibreMap, layerId: string, visible: boolean): void {
  if (!map.getLayer(layerId)) return;
  map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function applyPitch(map: MapLibreMap, visible: boolean, animate: boolean): void {
  if (!animate) return;
  if (visible && (map.getPitch?.() ?? 0) >= 10) return;

  const pitch = visible ? 50 : 0;
  if (prefersReducedMotion()) map.jumpTo({ pitch });
  else map.easeTo({ pitch });
}

function applyMapLayer(
  map: MapLibreMap,
  id: MapLayerId,
  visible: boolean,
  labels: (() => ContourLabels) | undefined,
  animate: boolean,
  previous: boolean,
): void {
  switch (id) {
    case "imagery":
      setVisibility(map, "imagery", visible);
      setVisibility(map, "imagery-detail", visible);
      setVisibility(map, "drone", visible);
      for (const cover of IMAGERY_COVERS) setVisibility(map, cover, !visible);
      setMapHybrid(map, visible);
      break;
    case "terrain":
      setVisibility(map, "hillshade", visible);
      break;
    case "landcover":
      setVisibility(map, "landcover-baseline", visible);
      break;
    case "contours":
      setVisibility(map, "contour-lines", visible);
      setVisibility(map, "contour-labels", visible);
      // The contour module (and its worker) loads on first use; it is off by default.
      if (visible && labels && !map.getLayer("contour-lines"))
        void import("./contours").then(({ ensureContours }) => {
          ensureContours(map, labels());
          setVisibility(map, "contour-lines", state.contours);
          setVisibility(map, "contour-labels", state.contours);
        });
      break;
    case "buildings3d":
      setVisibility(map, "building-3d", visible);
      if (previous !== visible) applyPitch(map, visible, animate);
      break;
    case "population":
      setVisibility(map, "population", visible);
      break;
  }
}

/** Registers a map and applies the saved switches without moving the camera. */
export function installMapLayers(map: MapLibreMap, labels: () => ContourLabels): () => void {
  activeMap = map;
  activeLabels = labels;
  state = loadMapLayerState();

  for (const id of MAP_LAYER_IDS) {
    applyMapLayer(map, id, state[id], labels, false, state[id]);
  }

  return () => {
    if (activeMap === map) {
      activeMap = undefined;
      activeLabels = undefined;
    }
  };
}

/** Updates one switch, persists it, and applies it to the registered map. */
export function setMapLayer(id: MapLayerId, visible: boolean): void {
  const previous = state[id];
  state = { ...state, [id]: visible };
  saveMapLayerState();
  notifyMapLayers();

  if (activeMap) {
    applyMapLayer(activeMap, id, visible, activeLabels, true, previous);
  }
}

/** Re-labels contours in the current language; a no-op until contours were switched on. */
export function updateMapLayerLabels(map: MapLibreMap): void {
  if (!activeLabels || !map.getLayer("contour-labels")) return;
  const labels = activeLabels();
  void import("./contours").then(({ updateContourLabels }) => updateContourLabels(map, labels));
}

export function getMapLayerState(): MapLayerState {
  return state;
}

export function subscribeMapLayers(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
