import type { Map as MapLibreMap } from "maplibre-gl";
import type { ContourLabels } from "./contours";
import { setParksVisible, setZoningSatellite, setZoningVisible } from "./zoning";
export type MapLayerId =
  "satellite" | "drone" | "terrain" | "landcover" | "contours" | "buildings3d" | "zoning" | "parks";
export type MapLayerState = Record<MapLayerId, boolean>;

export const MAP_LAYER_IDS: readonly MapLayerId[] = [
  "satellite",
  "drone",
  "terrain",
  "landcover",
  "contours",
  "buildings3d",
  "zoning",
  "parks",
];

export const DEFAULT_MAP_LAYERS: MapLayerState = {
  satellite: false,
  drone: false,
  terrain: true,
  landcover: true,
  contours: false,
  buildings3d: false,
  zoning: true,
  parks: true,
};

// Esri World Imagery, loaded from Esri while the switch is on (never stored), with its credit on
// the map. The basemap's own fills above it hide so the photo shows; roads and names stay.
export const SATELLITE_TILES =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const SATELLITE_ATTRIBUTION =
  "Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community";
const SATELLITE_COVERS = [
  "water",
  "aeroway_fill",
  "road_area_pattern",
  "building-shadow",
  "building",
];

function ensureSatellite(map: MapLibreMap): void {
  if (map.getLayer("satellite")) return;
  if (!map.getSource("satellite"))
    map.addSource("satellite", {
      type: "raster",
      tiles: [SATELLITE_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: SATELLITE_ATTRIBUTION,
    });
  // Over the land cover and terrain shading, under the drone imagery and everything drawn.
  const before = map.getLayer("drone")
    ? "drone"
    : map.getStyle().layers.find((layer) => layer.type === "symbol")?.id;
  map.addLayer(
    { id: "satellite", type: "raster", source: "satellite", paint: { "raster-fade-duration": 0 } },
    before,
  );
}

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
    case "satellite":
      // Added on first use, so the map makes no request to Esri until someone asks for it.
      if (visible) ensureSatellite(map);
      setVisibility(map, "satellite", visible);
      for (const cover of SATELLITE_COVERS) setVisibility(map, cover, !visible);
      setZoningSatellite(map, visible);
      break;
    case "zoning":
      setZoningVisible(map, visible);
      break;
    case "parks":
      setParksVisible(map, visible);
      break;
    case "drone":
      setVisibility(map, "drone", visible);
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
      // The team's buildings (MapCanvas) rise with the basemap's.
      setVisibility(map, "buildings", visible);
      if (previous !== visible) applyPitch(map, visible, animate);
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
