import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { flushSync } from "react-dom";
import { isMarotaImport } from "../lib/marota-registration";
import { getFa225Plan } from "./marota-fa225";
import { addRoadAwareLayer } from "./road-layer-order";
import {
  Map,
  Marker,
  Popup,
  ScaleControl,
  LngLatBounds,
  setWorkerUrl,
  type FilterSpecification,
  type GeoJSONSource,
  type LayerSpecification,
  type SymbolLayerSpecification,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import {
  TerraDraw,
  TerraDrawPointMode,
  TerraDrawLineStringMode,
  TerraDrawPolygonMode,
  TerraDrawSelectMode,
  TerraDrawRectangleMode,
  TerraDrawCircleMode,
  TerraDrawFreehandMode,
  type SnapToCustom,
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import {
  geometryPositions,
  geometrySchema,
  zoomForScaleRatio,
  type BasemapOverride,
  type CoordPair,
  type DisplayCrs,
  type Geometry,
  type MapFeature,
  type Layer,
  type LayerGroup,
  type NamedAreaStyle,
} from "@damascus/shared";
import { gisNumberLocale } from "@damascus/ui";
import { useTranslation } from "react-i18next";
import type { i18n as I18n } from "i18next";
import type {
  Geometry as GeoJSONGeometry,
  LineString,
  MultiLineString,
  MultiPolygon,
  Polygon,
} from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import MeasurementSummary from "../components/MeasurementSummary";
import { identify, type Identified } from "./identify";
import {
  REGION_BBOX,
  START_BBOX,
  governorateLabels,
  governorates,
  measurement,
  metresPerPixel,
  normalizeDrawing,
  outsideMask,
  printScale,
  regionBoundary,
  regionCamera,
  requireRegion,
  vertices,
  type Padding,
} from "./spatial";
import {
  backgroundColor,
  deferGeoJsonSources,
  labelField,
  loadBasemapStyle,
  nameLayers,
  registerBasemapProtocol,
} from "./basemap";
import { buildCoordGrid } from "./coord-grid";
import {
  clearZonesCollection,
  composeHideBuildingsFilter,
  estimateBuildingFloors,
  extractBasemapSourceId,
  ghostOverridesCollection,
  hiddenBuildingSourceIds,
  stitchBuildingFootprint,
  type PickedBasemapBuilding,
} from "./basemap-overrides";
import {
  applyAllBasemapGroups,
  applyBasemapGroupVisibility,
  type BasemapGroupId,
  type BasemapGroupState,
} from "./basemap-groups";
import { runWhenVisible } from "./load-watchdog";
import {
  getMapLayerState,
  installMapLayers,
  subscribeMapLayers,
  updateMapLayerLabels,
} from "./map-layers";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  installZoning,
  ZONING_CLICKABLE,
  ZONING_MASK_LAYERS,
  zoningCard,
  zoningRecord,
} from "./zoning";
import { installMapTheme } from "./map-theme";
import {
  clearHatchPatterns,
  hatchCssPreview,
  syncHatchPatterns,
  type HatchPatternSpec,
} from "./hatch-patterns";
import {
  buildLayersColorExpression,
  buildLayersFillOpacityExpression,
  buildThematicLegend,
  resolveFeatureSymbology,
} from "./thematic-style";
import { layerName } from "../lib/names";
import {
  applyOrthoConstraint,
  buildLiveEdgeLabels,
  DEFAULT_ORTHO_CONFIG,
  DEFAULT_SNAP_CONFIG,
  extractActiveDraftAnchor,
  findBestSnap,
  type OrthoConfig,
  type SnapCandidate,
  type SnapConfig,
  type SnapTargetKind,
} from "./snapping";
import { buildStreetCorridor, type RoadInputFeature } from "./road-router";
import type {
  PickedBasemapRoad,
  RoutePickerMode,
  RoutePreviewData,
} from "../components/RoutePickerPanel";

setWorkerUrl(workerUrl);
// Margins kept when framing the whole region; the camera limits are derived from them.
const regionPadding = { top: 16, right: 16, bottom: 44, left: 56 };
const noInset: Padding = { top: 0, right: 0, bottom: 0, left: 0 };
// Outlines of a searched area, by level: its source and the property holding the pcode.
const searchAreas = {
  governorate: ["governorates", "adm1_pcode"],
  district: ["districts", "pcode"],
  subdistrict: ["subdistricts", "pcode"],
  neighbourhood: ["neighbourhoods", "pcode"],
} as const;
export type AreaLevel = keyof typeof searchAreas;
const matchNothing: FilterSpecification = ["==", ["get", "pcode"], ""];
const searchColor = "#ea580c";
// Every COD-AB boundary layer follows the boundaries toggle.
const boundaryLayers = [
  "neighbourhood-lines",
  "subdistrict-lines",
  "district-lines",
  "governorate-lines",
  "neighbourhood-labels",
  "subdistrict-labels",
  "district-labels",
  "governorate-labels",
];
// Optional context: a missing file must not turn a working OSM basemap into a failure screen.
const optionalSources = new Set([
  "gazetteer",
  "districts",
  "subdistricts",
  "neighbourhoods",
  "admin-labels",
]);
// Context that only draws when zoomed in; loaded on demand (see deferGeoJsonSources).
const deferredSources = ["gazetteer", "subdistricts", "neighbourhoods", "businesses"];
// Damascus is a single district and sub-district identical to the governorate outline.
const outsideDamascus: ["!=", ["get", string], string] = ["!=", ["get", "adm1_pcode"], "SY01"];
const boundaryAttribution =
  '<a href="https://data.humdata.org/dataset/cod-ab-syr" target="_blank" rel="noopener">OCHA COD-AB</a> (CC BY-IGO 3.0)';
const styleAttribution =
  '<a href="https://github.com/hyperknot/openfreemap-styles" target="_blank" rel="noopener">Liberty</a>';
/** The platform's own credit, first in the map credits. */
const ownerCredit = (text: string) =>
  `<a href="https://aisyria.org" target="_blank" rel="noopener">${text}</a>`;
export type DrawKind = "Point" | "LineString" | "Polygon" | "Rectangle" | "Circle" | "Freehand";
/** A search result to show: a pin at `point`, or the outline of an administrative area. */
export type PlaceView = {
  point: [number, number];
  bbox?: [number, number, number, number];
  area?: { level: AreaLevel; pcode: string };
  zoom: number;
  title: string;
  details: string[];
};
export interface MapHandle {
  begin(kind: DrawKind, feature?: Pick<MapFeature, "id" | "geometry">): void;
  geometry(): Geometry;
  cancel(): void;
  /** The opening view: Damascus with the Ghouta and the western suburbs. */
  home(): void;
  /** The whole Damascus and Rif Dimashq region, for the panel's region action. */
  fitRegion(): void;
  fitFeatures(): void;
  fitLayer(layerId: string): void;
  fitGeometry(geometry: Geometry): void;
  goTo(coordinates: [number, number]): void;
  jumpToCoord(coordinates: [number, number], zoom?: number): void;
  setScaleRatio(denominator: number): void;
  setBasemapGroup(group: BasemapGroupId, visible: boolean): void;
  boundaries(visible: boolean): void;
  zoomIn(): void;
  zoomOut(): void;
  resetBearing(): void;
  locate(): void;
  /** The centre of the visible map, beside any panel over it. */
  center(): [number, number] | undefined;
  showPlace(place: PlaceView): void;
  /** New text for the shown result's card, such as after a language switch; the map stays. */
  relabelPlace(place: PlaceView): void;
  clearPlace(): void;
  /** Extracts currently visible openmaptiles:transportation road line features (GP-11). */
  queryViewportRoads(): RoadInputFeature[];
}

/** A read-only area drawn with its own style, such as a named area the team drew. */
export type ReferenceArea = {
  id: string;
  name: string;
  /** What it is, for its card, such as "Development". */
  kind: string;
  geometry: GeoJSONGeometry;
  style: NamedAreaStyle;
  /** Drawn grey and dashed, such as an area hidden from members. */
  muted?: boolean;
};

/** The reference layers, from the bottom: the fill, one outline layer per line style, names. */
const REFERENCE_OUTLINES: [NamedAreaStyle["outline"], number[] | null][] = [
  ["solid", null],
  ["dashed", [3, 2]],
  ["dotted", [0.1, 2]],
];
const referenceLayers = ["reference-fill", ...REFERENCE_OUTLINES.map(([o]) => `reference-${o}`)];

/** A reference area's card: its name, what it is and its size (Karney WGS84 ellipsoidal). */
function referenceCard(reference: ReferenceArea, i18n: I18n) {
  const g = reference.geometry;
  const square = g.type === "Polygon" || g.type === "MultiPolygon" ? measurement(g).area : 0;
  const format = (value: number) =>
    new Intl.NumberFormat(gisNumberLocale(i18n.language), { maximumFractionDigits: 0 }).format(
      value,
    );
  const size = [
    `${format(square)} ${i18n.t("tools.squareMeters")}`,
    `${format(square / 1000)} ${i18n.t("map.reference.dunums")}`,
  ];
  return { title: reference.name, details: [reference.kind, size.join(" · ")] };
}

type Props = {
  features: MapFeature[];
  /** Areas drawn under your own features; they are never edited here. */
  reference?: ReferenceArea[];
  /** How strongly the reference areas show, 0 (hidden) to 1 (their own style). */
  referenceOpacity?: number;
  /** The reference area shown as chosen, with a wider outline. */
  referenceSelected?: string | null;
  /** A click on a reference area. Without it, the click opens the area's card. */
  onReference?(id: string): void;
  layers: Layer[];
  groups?: LayerGroup[];
  hiddenLayers?: string[];
  layerOpacities?: Record<string, number>;
  selected: string | null;
  /** Multi-selected feature IDs highlighted together on the map (GP-09). */
  selectedIds?: string[];
  editing: string | null;
  /** Pixels of the map hidden by panels on each side; framing and centring use the rest. */
  inset?: Padding;
  /** Active survey CRS for the optional coordinate grid overlay (GP-04). */
  displayCrs?: DisplayCrs;
  /** Whether the metric/graticule coordinate grid overlay is enabled (GP-04). */
  gridEnabled?: boolean;
  /** Active basemap overrides applied non-destructively at runtime (GP-05). */
  overrides?: BasemapOverride[];
  /** Whether hidden/replaced footprints & clear-zones show as dashed ghost outlines (GP-05). */
  ghostPreview?: boolean;
  /** Currently picked basemap building footprint highlighted on canvas (GP-05). */
  pickedBuilding?: PickedBasemapBuilding | null;
  /** Initial runtime basemap layer-group switches (GP-05). */
  basemapGroups?: BasemapGroupState;
  onSelect(id: string, options?: { shiftKey?: boolean }): void;
  onCreated(geometry: Geometry): void;
  onReady(ready: boolean): void;
  onError?(message: string): void;
  /** Height in pixels of the scale bar and credits, so overlays can stay clear of them. */
  onCreditsResize?(height: number): void;
  /** Live cursor coordinate updates for CoordStatusBar (GP-04). */
  onCursorMove?(coord: [number, number] | null): void;
  /** Camera center/zoom updates for CoordStatusBar live scale readout (GP-04). */
  onViewChange?(view: { center: [number, number]; zoom: number }): void;
  /** Invoked when the user manually zooms the map so scale lock can release cleanly. */
  onManualZoom?(): void;
  /** Invoked when clicking a z14+ openmaptiles basemap building while not drawing (GP-05). */
  onPickBasemapBuilding?(building: PickedBasemapBuilding): void;
  /** Invoked when clicking a ghost override footprint while Ghost Preview is enabled (GP-05). */
  onPickGhostOverride?(overrideId: string, point: [number, number]): void;
  /** Real-time snapping settings (GP-07). */
  snapConfig?: SnapConfig;
  /** Ortho 90°/45° drawing constraint settings (GP-07). */
  orthoConfig?: OrthoConfig;
  /** Live COGO geometry preview rendered on the canvas (GP-08). */
  cogoPreview?: Geometry | null;
  /** When true, clicking the map picks a coordinate for COGO instead of selecting features (GP-08). */
  pickPointMode?: boolean;
  /** Callback delivering the clicked [lng, lat] coordinate when pickPointMode is active (GP-08). */
  onPickPoint?(coord: CoordPair): void;
  /** Live CAD metric transform preview geometries rendered on canvas (GP-09). */
  cadPreviewGeometries?: Geometry[];
  /** When true, clicking a team feature picks it as a CAD cutter polygon (GP-09). */
  cadPickFeatureMode?: boolean;
  /** Callback delivering clicked feature ID when cadPickFeatureMode is active (GP-09). */
  onPickCadFeature?(id: string): void;
  /** Active snap-to-road mode: "route" adds waypoints, "segment" picks basemap roads (GP-11). */
  routeMode?: RoutePickerMode | null;
  /** Live route / corridor / waypoint / picked-road preview data (GP-11). */
  routePreview?: RoutePreviewData | null;
  /** Callback delivering viewport openmaptiles:transportation line features (GP-11). */
  onViewportRoads?(roads: RoadInputFeature[]): void;
  /** Callback delivering clicked [lng, lat] waypoint in route mode (GP-11). */
  onPickRouteWaypoint?(coord: CoordPair): void;
  /** Callback delivering clicked basemap road segment in segment pick mode (GP-11). */
  onPickBasemapRoad?(road: PickedBasemapRoad): void;
};

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Fit the camera limits to the part of the map that panels leave visible (`inset`). The map
 * keeps its place on screen, or, while it still shows the opening view, frames it again. When
 * the panel moves to the other side (a language switch), what was in the middle of the visible
 * part stays there instead of going under the panel.
 */
function applyInset(map: Map, inset: Padding, rehome: boolean) {
  const element = map.getContainer();
  const width = element.clientWidth - inset.left - inset.right;
  const height = element.clientHeight - inset.top - inset.bottom;
  const camera = regionCamera(REGION_BBOX, width, height, regionPadding);
  if (!camera) return;
  const { left = 0, right = 0 } = map.getPadding();
  const moved = (left > 0 && inset.right > 0) || (right > 0 && inset.left > 0);
  if (rehome) map.setPadding(inset);
  else
    map.jumpTo({
      center: moved
        ? map.getCenter()
        : map.unproject([inset.left + width / 2, inset.top + height / 2]),
      padding: inset,
    });
  map.setMinZoom(camera.minZoom);
  map.setMaxBounds(camera.maxBounds);
  if (rehome) map.fitBounds(START_BBOX, { padding: regionPadding, duration: 0 });
}

/** A line of digits, separators and signs only: a coordinate pair, which reads left to right. */
const coordinatePair = /^[\p{N}\p{P}\p{Z}\p{S}]+$/u;

/** The card shown for a search result; text only, so names cannot inject markup. */
function placeCard(place: Pick<PlaceView, "title" | "details">) {
  const card = document.createElement("div");
  card.className = "gis-place-card";
  const title = document.createElement("strong");
  title.textContent = place.title;
  card.append(title);
  for (const text of place.details) {
    const line = document.createElement("span");
    line.textContent = text;
    card.append(line);
  }
  // A coordinate pair is isolated and left to right, in Arabic too; a name knows its own.
  for (const child of card.children)
    child.setAttribute("dir", coordinatePair.test(child.textContent ?? "") ? "ltr" : "auto");
  return card;
}

/** Title and lines of the card for a clicked basemap feature, in the current language. */
function identifyCard(found: Identified, point: [number, number], i18n: I18n) {
  // Business kinds (hotel, station...) are named once, for search.
  const known = found.kinds
    .flatMap((kind) => [`identify.kinds.${kind}`, `search.kinds.${kind}`])
    .find((key) => i18n.exists(key));
  const kind = known ? i18n.t(known) : found.kinds[0]!.replaceAll("_", " ");
  const format = new Intl.NumberFormat(gisNumberLocale(i18n.language), {
    minimumFractionDigits: 5,
    maximumFractionDigits: 5,
    useGrouping: false,
  });
  const separator = i18n.language === "ar" ? "، " : ", ";
  return {
    title: found.name ?? kind,
    details: [
      [found.name && kind, found.ref].filter(Boolean).join(" · "),
      // The map credits name OpenStreetMap; its features need no source line of their own.
      found.source !== "osm" && i18n.t(`identify.sources.${found.source}`),
      `${format.format(point[1])}${separator}${format.format(point[0])}`,
    ].filter((line): line is string => Boolean(line)),
  };
}

/** The map as printed: its scale on paper, a scale bar for it, its credits and its rotation. */
type Printed = {
  width: number;
  height: number;
  zoom: number;
  bar: number;
  distance: string;
  credits: string;
  bearing: number;
};

function printed(map: Map, i18n: I18n): Printed {
  const element = map.getContainer();
  const { zoom, metres, bar } = printScale(
    element.clientWidth,
    element.clientHeight,
    metresPerPixel(map.getCenter().lat, map.getZoom()),
  );
  const format = new Intl.NumberFormat(gisNumberLocale(i18n.language)).format;
  return {
    width: element.clientWidth,
    height: element.clientHeight,
    zoom,
    bar,
    distance:
      metres < 1000
        ? `${format(metres)} ${i18n.t("tools.meters")}`
        : `${format(metres / 1000)} ${i18n.t("tools.kilometers")}`,
    credits: element.querySelector(".maplibregl-ctrl-attrib-inner")?.textContent ?? "",
    bearing: map.getBearing(),
  };
}

/** The shape being drawn or edited, when it has a length or area to show. */
function measurable(geometry: GeoJSONGeometry | undefined | null): LineString | Polygon | null {
  return geometry?.type === "LineString" || geometry?.type === "Polygon" ? geometry : null;
}

const CORRIDOR_ARROW_ICON_ID = "gis-corridor-arrow";

/** Registers a crisp SDF directional arrow icon pointing North (0° bearing) for street corridors. */
function registerCorridorArrowIcon(map: Map): void {
  try {
    if (map.hasImage(CORRIDOR_ARROW_ICON_ID)) return;
    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(size / 2, 3);
    ctx.lineTo(size - 4, size - 4);
    ctx.lineTo(size / 2, size - 9);
    ctx.lineTo(4, size - 4);
    ctx.closePath();
    ctx.fill();
    const img = ctx.getImageData(0, 0, size, size);
    map.addImage(CORRIDOR_ARROW_ICON_ID, img, { sdf: true, pixelRatio: 2 });
  } catch {
    // Non-canvas/test fallback: arrow symbol layers safely skip missing icon.
  }
}

/** Discovers currently loaded & visible openmaptiles:transportation line layers (excluding casings/rail). */
function getVisibleTransportationLineLayers(map: Map): string[] {
  const styleLayers = map.getStyle()?.layers ?? [];
  const ids: string[] = [];
  for (const layer of styleLayers) {
    if (
      layer.type === "line" &&
      "source" in layer &&
      layer.source === "openmaptiles" &&
      "source-layer" in layer &&
      layer["source-layer"] === "transportation" &&
      !layer.id.endsWith("_casing") &&
      !layer.id.includes("rail")
    ) {
      if (!map.getLayer(layer.id)) continue;
      if (map.getLayoutProperty(layer.id, "visibility") === "none") continue;
      ids.push(layer.id);
    }
  }
  return ids;
}

/** Safely extracts visible basemap road line features in the current viewport without throwing. */
function extractViewportRoadsFromMap(map: Map): RoadInputFeature[] {
  const layers = getVisibleTransportationLineLayers(map);
  if (layers.length === 0) return [];
  try {
    const queried = map.queryRenderedFeatures({ layers });
    const out: RoadInputFeature[] = [];
    for (const f of queried) {
      if (f.geometry.type !== "LineString" && f.geometry.type !== "MultiLineString") continue;
      const props = (f.properties ?? {}) as Record<string, unknown>;
      out.push({
        id: f.id,
        geometry: f.geometry as LineString | MultiLineString,
        properties: {
          class: typeof props.class === "string" ? props.class : undefined,
          subclass: typeof props.subclass === "string" ? props.subclass : undefined,
          oneway:
            typeof props.oneway === "number" ||
            typeof props.oneway === "boolean" ||
            typeof props.oneway === "string"
              ? props.oneway
              : undefined,
          name: typeof props.name === "string" ? props.name : undefined,
          "name:ar": typeof props["name:ar"] === "string" ? props["name:ar"] : undefined,
          "name:en": typeof props["name:en"] === "string" ? props["name:en"] : undefined,
        },
      });
    }
    return out;
  } catch {
    return [];
  }
}

function resolveFeatureRoadWidth(feature: MapFeature): number {
  const fromStyle = feature.style?.roadWidthMeters;
  if (typeof fromStyle === "number" && Number.isFinite(fromStyle) && fromStyle > 0) {
    return fromStyle;
  }
  const fromProp = Number(feature.properties.roadWidthMeters);
  if (Number.isFinite(fromProp) && fromProp > 0) {
    return fromProp;
  }
  return 0;
}

function resolveFeatureOneway(feature: MapFeature): boolean {
  if (feature.style?.direction === "oneway") return true;
  const raw = feature.properties.oneway;
  return raw === true || raw === 1 || raw === "1" || raw === "yes" || raw === "true";
}

export default forwardRef<MapHandle, Props>(function MapCanvas(props, ref) {
  const { t, i18n } = useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const draw = useRef<TerraDraw | null>(null);
  const current = useRef(props);
  current.current = props;
  const draftId = useRef<string | number | null>(null);
  const drawing = useRef(false);
  const boundariesVisible = useRef(true);
  const [ready, setReady] = useState(false);
  const [teamZoom, setTeamZoom] = useState(12);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [labels, setLabels] = useState("");
  // True until the camera leaves the opening view, which panel changes then keep framed.
  const homed = useRef(true);
  const loadSource = useRef<(id: string) => void>(undefined);
  const pinned = useRef<{ marker?: Marker; popup?: Popup }>({});
  const [place, setPlace] = useState("");
  // The card for a clicked basemap feature, and its title for tests and assistive tools.
  const identified = useRef<Popup | null>(null);
  const [identifiedTitle, setIdentifiedTitle] = useState("");
  // The shape being drawn or edited, for the live measurement; updated once per frame.
  const [sketch, setSketch] = useState<LineString | Polygon | null>(null);
  const sketchFrame = useRef(0);
  const cursorFrame = useRef(0);
  const jumpTimer = useRef<number | null>(null);
  const baseBuildingFilters = useRef(new globalThis.Map<string, FilterSpecification | undefined>());
  const registeredHatches = useRef(new Set<string>());
  const [legendCollapsed, setLegendCollapsed] = useState(false);
  const [print, setPrint] = useState<Printed | null>(null);
  const [snapBadge, setSnapBadge] = useState<{ kind: SnapTargetKind; angleDeg?: number } | null>(
    null,
  );
  const snapToCustomRef = useRef<SnapToCustom | null>(null);
  const inset = props.inset ?? noInset;
  const sourceId = "shared-map-features";
  const fa225DetailSourceId = "marota-fa225-detail";
  const referenceId = "reference-areas";
  const coordGridSourceId = "coord-grid";
  const jumpTargetSourceId = "coord-jump-target";
  const clearZonesSourceId = "basemap-clear-zones";
  const hideRoadsSourceId = "basemap-hide-roads";
  const ghostSourceId = "basemap-overrides-ghost";
  const pickedSourceId = "basemap-picked-highlight";
  const snapSourceId = "gis-snap-overlay";
  const orthoSourceId = "gis-ortho-guide";
  const edgeLabelsSourceId = "gis-live-edge-labels";
  const cogoPreviewSourceId = "gis-cogo-preview";
  const savedCorridorsSourceId = "gis-saved-corridors";
  const savedCorridorArrowsSourceId = "gis-saved-corridor-arrows";
  const cadPreviewSourceId = "gis-cad-preview";
  const routePreviewSourceId = "gis-route-preview";
  const routePreviewArrowsSourceId = "gis-route-preview-arrows";
  const routePreviewWaypointsSourceId = "gis-route-preview-waypoints";
  function clearSnapOverlays() {
    const m = map.current;
    m?.getSource<GeoJSONSource>(snapSourceId)?.setData({
      type: "FeatureCollection",
      features: [],
    });
    m?.getSource<GeoJSONSource>(orthoSourceId)?.setData({
      type: "FeatureCollection",
      features: [],
    });
    setSnapBadge((prev) => (prev === null ? prev : null));
  }
  function showSketch(geometry: GeoJSONGeometry | undefined | null) {
    cancelAnimationFrame(sketchFrame.current);
    sketchFrame.current = requestAnimationFrame(() => setSketch(measurable(geometry)));
  }
  function clearIdentified() {
    identified.current?.remove();
    identified.current = null;
    setIdentifiedTitle("");
  }
  function clearResult() {
    const m = map.current;
    pinned.current.marker?.remove();
    pinned.current.popup?.remove();
    pinned.current = {};
    for (const level of Object.keys(searchAreas))
      for (const id of [`search-${level}-fill`, `search-${level}-line`])
        if (m?.getLayer(id)) m.setFilter(id, matchNothing);
    setPlace("");
  }
  useImperativeHandle(
    ref,
    () => ({
      begin(kind, feature) {
        const d = draw.current;
        if (!d || !ready) throw new Error("map_not_ready");
        // A search pin must not catch the clicks that draw, even right on top of it.
        pinned.current.popup?.remove();
        pinned.current.marker?.getElement().style.setProperty("pointer-events", "none");
        clearIdentified();
        clearSnapOverlays();
        showSketch(feature?.geometry);
        d.setMode("static");
        d.clear();
        draftId.current = null;
        if (feature) {
          const { geometry } = feature;
          if (
            geometry.type !== "Point" &&
            geometry.type !== "LineString" &&
            geometry.type !== "Polygon"
          ) {
            throw new Error("invalid_geometry");
          }
          const result = d.addFeatures([
            {
              type: "Feature",
              id: feature.id,
              geometry,
              properties: {
                mode: kind === "Point" ? "point" : kind === "LineString" ? "linestring" : "polygon",
              },
            },
          ]);
          if (result.some((r) => !r.valid)) throw new Error("invalid_geometry");
          draftId.current = feature.id;
          drawing.current = false;
          d.setMode("select");
          d.selectFeature(feature.id);
        } else {
          drawing.current = true;
          d.setMode(kind === "LineString" ? "linestring" : kind.toLowerCase());
        }
      },
      geometry() {
        if (draftId.current === null) throw new Error("finish_drawing");
        return geometrySchema.parse(
          normalizeDrawing(draw.current?.getSnapshotFeature(draftId.current)?.geometry),
        );
      },
      cancel() {
        drawing.current = false;
        draftId.current = null;
        draw.current?.setMode("static");
        draw.current?.clear();
        clearSnapOverlays();
        showSketch(null);
        pinned.current.marker?.getElement().style.removeProperty("pointer-events");
      },
      home() {
        homed.current = true;
        map.current?.fitBounds(START_BBOX, { padding: regionPadding, duration: 0 });
      },
      fitRegion() {
        // Not homed: a panel change keeps this view instead of snapping back to the opening one.
        homed.current = false;
        map.current?.fitBounds(REGION_BBOX, { padding: regionPadding, duration: 0 });
      },
      fitFeatures() {
        const bounds = new LngLatBounds();
        current.current.features.forEach((feature) =>
          vertices(feature.geometry).forEach((point) => bounds.extend(point)),
        );
        // Without features of your own, the reference areas, such as on the areas page.
        if (bounds.isEmpty())
          current.current.reference?.forEach(({ geometry: g }) => {
            const polygons =
              g.type === "Polygon"
                ? [g.coordinates]
                : g.type === "MultiPolygon"
                  ? g.coordinates
                  : [];
            polygons.forEach((rings) => rings[0]?.forEach((p) => bounds.extend([p[0]!, p[1]!])));
          });
        if (bounds.isEmpty()) return;
        homed.current = false;
        map.current?.fitBounds(bounds, { padding: 60, maxZoom: 17, duration: 0 });
      },
      fitLayer(layerId) {
        const bounds = new LngLatBounds();
        current.current.features
          .filter((feature) => feature.layerId === layerId)
          .forEach((feature) =>
            vertices(feature.geometry).forEach((point) => bounds.extend(point)),
          );
        if (bounds.isEmpty()) return;
        homed.current = false;
        map.current?.fitBounds(bounds, {
          padding: 70,
          maxZoom: 17,
          duration: reducedMotion() ? 0 : 400,
        });
      },
      fitGeometry(geometry) {
        const bounds = new LngLatBounds();
        geometryPositions(geometry).forEach((p) => bounds.extend(p));
        if (bounds.isEmpty()) return;
        homed.current = false;
        map.current?.fitBounds(bounds, {
          padding: 80,
          maxZoom: 19,
          duration: reducedMotion() ? 0 : 450,
        });
      },
      goTo(coordinates) {
        homed.current = false;
        map.current?.jumpTo({ center: coordinates, zoom: 16 });
      },
      jumpToCoord(coordinates, zoom) {
        const m = map.current;
        if (!m) return;
        homed.current = false;
        const targetZoom = Math.min(22, Math.max(m.getZoom(), zoom ?? 17));
        if (reducedMotion()) m.jumpTo({ center: coordinates, zoom: targetZoom });
        else m.flyTo({ center: coordinates, zoom: targetZoom, duration: 600 });

        const src = m.getSource<GeoJSONSource>(jumpTargetSourceId);
        if (src) {
          src.setData({
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                geometry: { type: "Point", coordinates },
                properties: {},
              },
            ],
          });
          if (jumpTimer.current !== null) window.clearTimeout(jumpTimer.current);
          jumpTimer.current = window.setTimeout(() => {
            map.current?.getSource<GeoJSONSource>(jumpTargetSourceId)?.setData({
              type: "FeatureCollection",
              features: [],
            });
            jumpTimer.current = null;
          }, 2600);
        }
      },
      setScaleRatio(denominator) {
        const m = map.current;
        if (!m) return;
        const lat = m.getCenter().lat;
        const targetZoom = Math.min(
          22,
          Math.max(m.getMinZoom(), zoomForScaleRatio(lat, denominator)),
        );
        homed.current = false;
        if (reducedMotion()) m.jumpTo({ zoom: targetZoom });
        else m.easeTo({ zoom: targetZoom, duration: 220 });
      },
      setBasemapGroup(group, visible) {
        const m = map.current;
        if (!m) return;
        if (group === "boundaries") boundariesVisible.current = visible;
        applyBasemapGroupVisibility(m, group, visible);
      },
      center() {
        const centre = map.current?.getCenter();
        return centre && [centre.lng, centre.lat];
      },
      showPlace(view) {
        const m = map.current;
        if (!m) return;
        clearResult();
        clearIdentified();
        const popup = new Popup({
          offset: view.area ? 8 : 32,
          maxWidth: "280px",
          focusAfterOpen: false,
          className: "gis-place-popup",
        })
          .setLngLat(view.point)
          .setDOMContent(placeCard(view));
        if (view.area) {
          const [source, property] = searchAreas[view.area.level];
          loadSource.current?.(source);
          for (const id of [`search-${view.area.level}-fill`, `search-${view.area.level}-line`])
            if (m.getLayer(id)) m.setFilter(id, ["==", ["get", property], view.area.pcode]);
          pinned.current = { popup: popup.addTo(m) };
        } else {
          // Closing the card keeps the pin; the pin reopens it. Clearing the search removes both.
          const marker = new Marker({ color: searchColor })
            .setLngLat(view.point)
            .setPopup(popup)
            .addTo(m);
          marker.togglePopup();
          // MapLibre keeps the UI strings of the language the map started in.
          marker.getElement().setAttribute("aria-label", t("search.pin"));
          pinned.current = { marker, popup };
        }
        popup
          .getElement()
          ?.querySelector(".maplibregl-popup-close-button")
          ?.setAttribute("aria-label", t("tools.dismiss"));
        homed.current = false;
        const duration = reducedMotion() ? 0 : undefined;
        if (view.bbox) m.fitBounds(view.bbox, { padding: 40, maxZoom: 16, duration });
        else if (duration === 0) m.jumpTo({ center: view.point, zoom: view.zoom });
        else m.flyTo({ center: view.point, zoom: view.zoom });
        setPlace(view.title);
      },
      relabelPlace(view) {
        const { marker, popup } = pinned.current;
        if (!popup) return;
        const card = placeCard(view);
        // New content brings a new close button, also while the card is closed.
        popup.setDOMContent(card);
        card.parentElement
          ?.querySelector(".maplibregl-popup-close-button")
          ?.setAttribute("aria-label", t("tools.dismiss"));
        marker?.getElement().setAttribute("aria-label", t("search.pin"));
        setPlace(view.title);
      },
      clearPlace() {
        clearResult();
      },
      boundaries(visible) {
        boundariesVisible.current = visible;
        const m = map.current;
        for (const id of boundaryLayers)
          if (m?.getLayer(id)) m.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
      },
      zoomIn() {
        map.current?.zoomIn();
      },
      zoomOut() {
        map.current?.zoomOut();
      },
      resetBearing() {
        map.current?.resetNorthPitch({ duration: 300 });
      },
      locate() {
        if (!navigator.geolocation) {
          current.current.onError?.("location_failed");
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const coords: [number, number] = [pos.coords.longitude, pos.coords.latitude];
            void requireRegion({ type: "Point", coordinates: coords })
              .then(() => {
                homed.current = false;
                map.current?.flyTo({ center: coords, zoom: 15 });
              })
              .catch(() => {
                current.current.onError?.("outside_region");
              });
          },
          () => current.current.onError?.("location_failed"),
          { enableHighAccuracy: true, timeout: 10000 },
        );
      },
      queryViewportRoads() {
        const m = map.current;
        if (!m || !ready) return [];
        return extractViewportRoadsFromMap(m);
      },
    }),
    // `t` changes with the language; the card and pin labels need the current one.
    [ready, t],
  );

  useEffect(() => {
    let disposed = false;
    let instance: Map | undefined;
    let stopWatchdog: (() => void) | undefined;
    let stopFetchTimer: (() => void) | undefined;
    let credits: ResizeObserver | undefined;
    let attribution: Element | null = null;
    let stopCreditsTimer: (() => void) | undefined;
    let stopMapLayers: (() => void) | undefined;
    let stopMapLayersSub: (() => void) | undefined;
    let stopClearZoneTheme: MutationObserver | undefined;
    let stopZoning: (() => void) | undefined;
    let stopMapTheme: (() => void) | undefined;
    let loaded = false;
    const controller = new AbortController();
    setReady(false);
    setFailed(false);
    current.current.onReady(false);
    async function start() {
      try {
        registerBasemapProtocol();
        stopFetchTimer = runWhenVisible(() => controller.abort(), 20000, document);
        const [style, region, adm1] = await Promise.all([
          loadBasemapStyle(i18n.language, controller.signal),
          regionBoundary(),
          governorates(),
        ]);
        stopFetchTimer();
        const visibility = boundariesVisible.current ? "visible" : "none";
        // The basemap is clipped to the region; a cover in the background colour hides the
        // clipping buffer and ragged tile edges, so outside reads as plain background.
        style.sources["region-mask"] = { type: "geojson", data: outsideMask(region) };
        style.sources["region"] = { type: "geojson", data: region };
        style.sources["governorates"] = {
          type: "geojson",
          data: adm1,
          attribution: boundaryAttribution,
        };
        style.sources["governorate-labels"] = { type: "geojson", data: governorateLabels(adm1) };
        for (const [id, file] of [
          ["districts", "damascus-rif-adm2"],
          ["subdistricts", "damascus-rif-adm3"],
          ["neighbourhoods", "damascus-rif-neighbourhoods"],
          ["admin-labels", "damascus-rif-admin-labels"],
        ] as const)
          style.sources[id] = {
            type: "geojson",
            data: `/data/${file}.geojson`,
            attribution: boundaryAttribution,
          };
        // District, sub-district and neighbourhood names, sized from minzoom to minzoom + 3.
        const adminLabel = (
          level: string,
          minzoom: number,
          font: string,
          [small, large]: [number, number],
          color: string,
        ): SymbolLayerSpecification => ({
          id: `${level}-labels`,
          type: "symbol",
          source: "admin-labels",
          minzoom,
          filter: ["==", ["get", "level"], level],
          layout: {
            visibility,
            "text-field": labelField(i18n.language),
            "text-font": [font],
            "text-size": ["interpolate", ["linear"], ["zoom"], minzoom, small, minzoom + 3, large],
            "text-max-width": 8,
          },
          paint: { "text-color": color, "text-halo-color": "#ffffff", "text-halo-width": 1.4 },
        });
        style.layers.push(
          {
            id: "region-mask",
            type: "fill",
            source: "region-mask",
            paint: { "fill-color": backgroundColor(style), "fill-opacity": 1 },
          },
          {
            id: "neighbourhood-lines",
            type: "line",
            source: "neighbourhoods",
            minzoom: 13,
            layout: { visibility },
            paint: { "line-color": "#9a8f84", "line-width": 0.8, "line-dasharray": [2, 2] },
          },
          {
            id: "subdistrict-lines",
            type: "line",
            source: "subdistricts",
            minzoom: 9,
            filter: outsideDamascus,
            layout: { visibility },
            paint: {
              "line-color": "#6f948b",
              "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.6, 14, 1.2],
              "line-dasharray": [1, 2],
            },
          },
          {
            id: "district-lines",
            type: "line",
            source: "districts",
            minzoom: 7,
            filter: outsideDamascus,
            layout: { visibility },
            paint: {
              "line-color": "#47766d",
              "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.8, 12, 1.6],
              "line-dasharray": [3, 2],
            },
          },
          {
            id: "governorate-lines",
            type: "line",
            source: "governorates",
            layout: { visibility },
            paint: { "line-color": "#47766d", "line-width": 1.4, "line-dasharray": [4, 3] },
          },
          {
            id: "region-outline",
            type: "line",
            source: "region",
            paint: { "line-color": "#27645a", "line-width": 2 },
          },
          // Pushed before the governorate names, so those win any label collision.
          adminLabel("neighbourhood", 12.5, "Noto Sans Regular", [11, 14], "#6b5d52"),
          {
            ...adminLabel("subdistrict", 10, "Noto Sans Regular", [11, 13], "#3f6b62"),
            maxzoom: 13,
          },
          { ...adminLabel("district", 8, "Noto Sans Bold", [11, 14], "#47766d"), maxzoom: 11 },
          {
            id: "governorate-labels",
            type: "symbol",
            source: "governorate-labels",
            maxzoom: 11,
            layout: {
              visibility,
              "text-field": labelField(i18n.language),
              "text-font": ["Noto Sans Bold"],
              "text-size": ["interpolate", ["linear"], ["zoom"], 6, 13, 10, 17],
            },
            paint: {
              "text-color": "#27645a",
              "text-halo-color": "#ffffff",
              "text-halo-width": 1.5,
            },
          },
        );
        const deferred = deferGeoJsonSources(style, deferredSources);
        // Search outlines come after the deferral, so they never load zoomed-in data at start-up;
        // showPlace loads a source when a result needs it.
        for (const [level, [source]] of Object.entries(searchAreas))
          style.layers.push(
            {
              id: `search-${level}-fill`,
              type: "fill",
              source,
              filter: matchNothing,
              paint: { "fill-color": searchColor, "fill-opacity": 0.08 },
            },
            {
              id: `search-${level}-line`,
              type: "line",
              source,
              filter: matchNothing,
              paint: { "line-color": searchColor, "line-width": 3 },
            },
          );
        if (disposed || !container.current) return;
        // The camera limits stay the whole region, so people can still zoom out to all of it.
        const camera = regionCamera(
          REGION_BBOX,
          container.current.clientWidth,
          container.current.clientHeight,
          regionPadding,
        );
        instance = new Map({
          container: container.current,
          style,
          bounds: START_BBOX,
          fitBoundsOptions: { padding: regionPadding },
          ...(camera && { maxBounds: camera.maxBounds, minZoom: camera.minZoom }),
          maxZoom: 22,
          // SAAE first, then the sources the licences require. MapLibre's compact control shows
          // them on load and folds them into its "i" button on the first move; the timer below
          // folds a map nobody moved.
          attributionControl: {
            compact: true,
            customAttribution: [ownerCredit(t("map.owner")), styleAttribution],
          },
          locale: {
            "Map.Title": t("map.canvas"),
            "AttributionControl.ToggleAttribution": t("map.credits"),
            "Marker.Title": t("search.pin"),
            "Popup.Close": t("tools.dismiss"),
          },
          canvasContextAttributes: { preserveDrawingBuffer: true },
          dragRotate: false,
          pitchWithRotate: false,
          renderWorldCopies: false,
        });
        map.current = instance;
        if (import.meta.env.DEV) window.__gisMap = instance;
        homed.current = true;
        applyInset(instance, current.current.inset ?? noInset, true);
        // Keep the whole region reachable, and nothing beyond it, when the viewport changes.
        instance.on("resize", () => {
          // A print layout is not a new viewport: the printed view must match its scale bar.
          if (instance && !matchMedia("print").matches)
            applyInset(instance, current.current.inset ?? noInset, homed.current);
        });
        // Dragging, zooming and keys move the map away from the opening view; MapLibre also
        // passes window resizes as the original event, and those keep it. On compact maps the
        // first movement (MapLibre folds the credits itself on a drag) also folds the credits here.
        instance.on("movestart", (event) => {
          const cause = "originalEvent" in event ? event.originalEvent : undefined;
          if (!cause || cause.type === "resize") return;
          homed.current = false;
          attribution?.classList.remove("maplibregl-compact-show");
        });
        instance.on("zoomstart", (event) => {
          const cause = "originalEvent" in event ? event.originalEvent : undefined;
          if (cause) current.current.onManualZoom?.();
        });
        loadSource.current = (id) => {
          const entry = deferred.get(id);
          if (!entry) return;
          instance?.getSource<GeoJSONSource>(id)?.setData(entry.url);
          deferred.delete(id);
        };
        // Zoom, location and full screen are MapControls; the scale bar joins the credits in
        // one corner (workspace.css places it), above them.
        instance.addControl(new ScaleControl({ unit: "metric" }), "bottom-right");
        const corner = instance.getContainer().querySelector(".maplibregl-ctrl-bottom-right");
        if (corner) {
          credits = new ResizeObserver(() =>
            current.current.onCreditsResize?.(corner.getBoundingClientRect().height),
          );
          credits.observe(corner);
        }
        attribution = instance.getContainer().querySelector(".maplibregl-ctrl-attrib");
        if (attribution) {
          stopCreditsTimer = runWhenVisible(
            () => attribution?.classList.remove("maplibregl-compact-show"),
            5000,
            document,
          );
        }
        const loadDeferred = () => {
          const zoom = instance?.getZoom() ?? 0;
          for (const [id, { url, zoom: at }] of deferred)
            if (zoom >= at) {
              instance?.getSource<GeoJSONSource>(id)?.setData(url);
              deferred.delete(id);
            }
        };
        instance.on("zoom", () => {
          if (loaded) loadDeferred();
        });
        stopWatchdog = runWhenVisible(
          () => {
            if (!disposed && !loaded) setFailed(true);
          },
          25000,
          document,
        );
        instance.on("error", (event) => {
          if (disposed || loaded) return;
          const sourceId = "sourceId" in event ? event.sourceId : undefined;
          if (typeof sourceId === "string" && optionalSources.has(sourceId)) return;
          stopWatchdog?.();
          setFailed(true);
        });
        instance.on("load", () => {
          if (disposed || !instance) return;
          loaded = true;
          stopWatchdog?.();
          loadDeferred();
          stopMapTheme = installMapTheme(instance);
          // Snapshot original filters of openmaptiles building layers before any override runs.
          baseBuildingFilters.current.clear();
          for (const layer of instance.getStyle().layers) {
            if (
              "source" in layer &&
              layer.source === "openmaptiles" &&
              "source-layer" in layer &&
              layer["source-layer"] === "building"
            ) {
              baseBuildingFilters.current.set(
                layer.id,
                instance.getFilter(layer.id) as FilterSpecification | undefined,
              );
            }
          }
          // Before the layer switches, so the saved zoning switch finds its layers.
          stopZoning = installZoning(instance);
          stopMapLayers = installMapLayers(instance, () => ({
            unit: i18n.t("map.basemapLayers.metres"),
            locale: i18n.language,
          }));
          // Non-destructive clear-zone demolition mask placed right above basemap buildings and
          // below zoning, roads/labels, and team layers; steps aside when satellite imagery is on.
          registerCorridorArrowIcon(instance);
          instance.addSource(clearZonesSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addSource(hideRoadsSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          const styleLayers = instance.getStyle().layers;
          let lastBaseBuildingIdx = -1;
          let lastBaseRoadIdx = -1;
          styleLayers.forEach((layer, idx) => {
            if (layer.id.startsWith("building") && !layer.id.startsWith("buildings")) {
              lastBaseBuildingIdx = idx;
            }
            if (
              layer.type === "line" &&
              "source" in layer &&
              layer.source === "openmaptiles" &&
              "source-layer" in layer &&
              layer["source-layer"] === "transportation"
            ) {
              lastBaseRoadIdx = idx;
            }
          });
          const clearZoneBefore =
            (instance.getLayer("zoning-park-mask") && "zoning-park-mask") ||
            (lastBaseBuildingIdx >= 0 ? styleLayers[lastBaseBuildingIdx + 1]?.id : undefined) ||
            styleLayers.find((layer) => layer.type === "symbol")?.id;
          const hideRoadBefore =
            (lastBaseRoadIdx >= 0 ? styleLayers[lastBaseRoadIdx + 1]?.id : undefined) ||
            styleLayers.find((layer) => layer.type === "symbol")?.id;
          const resolveLandColor = () => {
            const bg = instance?.getLayer("background")
              ? instance.getPaintProperty("background", "background-color")
              : undefined;
            return typeof bg === "string" ? bg : "#f2efe9";
          };
          instance.addLayer(
            {
              id: "basemap-clear-zone-mask",
              type: "fill",
              source: clearZonesSourceId,
              layout: {
                visibility: getMapLayerState().satellite ? "none" : "visible",
              },
              paint: {
                "fill-color": resolveLandColor(),
                "fill-opacity": 1,
              },
            },
            clearZoneBefore,
          );
          instance.addLayer(
            {
              id: "basemap-hide-road-mask",
              type: "line",
              source: hideRoadsSourceId,
              layout: {
                visibility: getMapLayerState().satellite ? "none" : "visible",
                "line-cap": "round",
                "line-join": "round",
              },
              paint: {
                "line-color": resolveLandColor(),
                "line-width": ["interpolate", ["linear"], ["zoom"], 12, 5, 16, 14, 19, 24],
                "line-opacity": 1,
              },
            },
            hideRoadBefore,
          );
          stopMapLayersSub = subscribeMapLayers(() => {
            const vis = getMapLayerState().satellite ? "none" : "visible";
            if (instance?.getLayer("basemap-clear-zone-mask")) {
              instance.setLayoutProperty("basemap-clear-zone-mask", "visibility", vis);
            }
            if (instance?.getLayer("basemap-hide-road-mask")) {
              instance.setLayoutProperty("basemap-hide-road-mask", "visibility", vis);
            }
          });
          stopClearZoneTheme = new MutationObserver(() => {
            window.requestAnimationFrame(() => {
              const land = resolveLandColor();
              if (instance?.getLayer("basemap-clear-zone-mask")) {
                instance.setPaintProperty("basemap-clear-zone-mask", "fill-color", land);
              }
              if (instance?.getLayer("basemap-hide-road-mask")) {
                instance.setPaintProperty("basemap-hide-road-mask", "line-color", land);
              }
            });
          });
          stopClearZoneTheme.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["class"],
          });
          if (current.current.basemapGroups) {
            applyAllBasemapGroups(instance, current.current.basemapGroups);
          }
          // Reference outlines first, so your own features draw over them. They stay out of the
          // click query below, so a click on one never selects it.
          instance.addSource(referenceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "reference-fill",
            type: "fill",
            source: referenceId,
            paint: { "fill-color": ["get", "color"], "fill-opacity": ["get", "fill"] },
          });
          for (const [outline, dash] of REFERENCE_OUTLINES)
            instance.addLayer({
              id: `reference-${outline}`,
              type: "line",
              source: referenceId,
              filter: ["==", ["get", "outline"], outline],
              layout: { "line-cap": outline === "dotted" ? "round" : "butt" },
              paint: {
                "line-color": ["get", "color"],
                "line-width": ["get", "width"],
                "line-opacity": ["get", "opacity"],
                ...(dash ? { "line-dasharray": dash } : {}),
              },
            });
          instance.addSource(sourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          // GP-11: Persistent metric street corridor polygons, dashed centerlines, and direction arrows.
          const isDarkCorridorInit = document.documentElement.classList.contains("dark");
          instance.addSource(savedCorridorsSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addSource(savedCorridorArrowsSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "gis-corridors-fill",
            type: "fill",
            source: savedCorridorsSourceId,
            filter: ["==", ["get", "role"], "corridor"],
            layout: { "fill-sort-key": ["coalesce", ["get", "sortKey"], 0] },
            paint: {
              "fill-color": ["get", "color"],
              "fill-opacity": [
                "*",
                isDarkCorridorInit ? 0.3 : 0.22,
                ["coalesce", ["get", "layerOpacity"], 1],
              ],
            },
          });
          instance.addLayer({
            id: "gis-corridors-outline",
            type: "line",
            source: savedCorridorsSourceId,
            filter: ["==", ["get", "role"], "corridor"],
            layout: { "line-sort-key": ["coalesce", ["get", "sortKey"], 0] },
            paint: {
              "line-color": ["get", "color"],
              "line-width": ["case", ["get", "selected"], 3.5, 1.8],
              "line-opacity": ["coalesce", ["get", "layerOpacity"], 1],
            },
          });
          instance.addLayer({
            id: "gis-corridors-centerline",
            type: "line",
            source: savedCorridorsSourceId,
            filter: ["==", ["get", "role"], "centerline"],
            layout: { "line-sort-key": ["coalesce", ["get", "sortKey"], 0] },
            paint: {
              "line-color": isDarkCorridorInit ? "#E8EEF6" : "#14305E",
              "line-width": ["case", ["get", "selected"], 2.5, 1.6],
              "line-dasharray": [4, 3],
              "line-opacity": ["*", 0.9, ["coalesce", ["get", "layerOpacity"], 1]],
            },
          });
          instance.addLayer({
            id: "gis-corridors-arrows",
            type: "symbol",
            source: savedCorridorArrowsSourceId,
            layout: {
              "icon-image": CORRIDOR_ARROW_ICON_ID,
              "icon-size": 0.72,
              "icon-rotate": ["get", "bearing"],
              "icon-rotation-alignment": "map",
              "icon-allow-overlap": true,
              "icon-ignore-placement": true,
            },
            paint: {
              "icon-color": isDarkCorridorInit ? "#5CC3CB" : "#14305E",
              "icon-halo-color": isDarkCorridorInit ? "#0E1828" : "#FFFFFF",
              "icon-halo-width": 1.2,
              "icon-opacity": ["coalesce", ["get", "layerOpacity"], 1],
            },
          });
          addRoadAwareLayer(instance, {
            id: "areas",
            type: "fill",
            source: sourceId,
            filter: ["all", ["==", ["geometry-type"], "Polygon"], ["!", ["has", "height"]]],
            layout: { "fill-sort-key": ["coalesce", ["get", "sortKey"], 0] },
            paint: {
              "fill-color": ["get", "color"],
              "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.25],
            },
          });
          addRoadAwareLayer(instance, {
            id: "areas-hatch",
            type: "fill",
            source: sourceId,
            filter: [
              "all",
              ["==", ["geometry-type"], "Polygon"],
              ["!", ["has", "height"]],
              ["has", "hatchPattern"],
            ],
            layout: { "fill-sort-key": ["coalesce", ["get", "sortKey"], 0] },
            paint: {
              "fill-pattern": ["get", "hatchPattern"],
              "fill-opacity": ["coalesce", ["get", "hatchOpacity"], 0.85],
            },
          });
          // Buildings look like the basemap's own unless the layer opts into custom building color.
          const isBuilding: FilterSpecification = [
            "all",
            ["==", ["geometry-type"], "Polygon"],
            ["has", "height"],
          ];
          const basemap = (
            id: string,
            property: Parameters<Map["getPaintProperty"]>[1],
            fallback: unknown,
          ) => (instance?.getLayer(id) && instance.getPaintProperty(id, property)) ?? fallback;
          const baseBuildingFill = basemap("building", "fill-color", "#ddd7cd");
          const baseBuildingOutline = basemap("building", "fill-outline-color", "#c5beb2");
          const baseBuilding3d = basemap("building-3d", "fill-extrusion-color", "#ddd7cd");
          instance.addLayer({
            id: "buildings-shadow",
            type: "fill",
            source: sourceId,
            filter: isBuilding,
            paint: {
              "fill-color": basemap("building-shadow", "fill-color", "rgba(90,80,65,0.18)"),
              "fill-translate": [1.5, 1.5],
              "fill-translate-anchor": "map",
            },
          } as LayerSpecification);
          instance.addLayer({
            id: "buildings-flat",
            type: "fill",
            source: sourceId,
            filter: isBuilding,
            layout: { "fill-sort-key": ["coalesce", ["get", "sortKey"], 0] },
            paint: {
              "fill-color": ["coalesce", ["get", "buildingColor"], baseBuildingFill],
              "fill-outline-color": ["coalesce", ["get", "buildingOutline"], baseBuildingOutline],
              "fill-opacity": ["coalesce", ["get", "layerOpacity"], 1],
            },
          } as LayerSpecification);
          instance.addLayer({
            id: "buildings",
            type: "fill-extrusion",
            source: sourceId,
            filter: isBuilding,
            layout: {
              visibility:
                instance.getLayer("building-3d") &&
                instance.getLayoutProperty("building-3d", "visibility") === "visible"
                  ? "visible"
                  : "none",
            },
            paint: {
              "fill-extrusion-color": ["coalesce", ["get", "buildingColor"], baseBuilding3d],
              "fill-extrusion-height": ["get", "height"],
              "fill-extrusion-opacity": ["*", 0.85, ["coalesce", ["get", "layerOpacity"], 1]],
            },
          } as LayerSpecification);
          addRoadAwareLayer(instance, {
            id: "lines",
            type: "line",
            source: sourceId,
            filter: [
              "all",
              ["!=", ["geometry-type"], "Point"],
              ["any", ["!", ["has", "height"]], ["==", ["get", "selected"], true]],
              [
                "any",
                ["==", ["get", "selected"], true],
                ["==", ["coalesce", ["get", "outlineStyle"], "solid"], "solid"],
              ],
            ],
            layout: { "line-sort-key": ["coalesce", ["get", "sortKey"], 0] },
            paint: {
              "line-color": ["coalesce", ["get", "outlineColor"], ["get", "color"]],
              "line-width": [
                "case",
                ["get", "selected"],
                5,
                ["coalesce", ["get", "outlineWidth"], 2],
              ],
              "line-opacity": ["coalesce", ["get", "layerOpacity"], 1],
            },
          });
          addRoadAwareLayer(instance, {
            id: "lines-dashed",
            type: "line",
            source: sourceId,
            filter: [
              "all",
              ["!=", ["geometry-type"], "Point"],
              ["any", ["!", ["has", "height"]], ["==", ["get", "selected"], true]],
              ["!", ["get", "selected"]],
              ["==", ["get", "outlineStyle"], "dashed"],
            ],
            layout: { "line-sort-key": ["coalesce", ["get", "sortKey"], 0] },
            paint: {
              "line-color": ["coalesce", ["get", "outlineColor"], ["get", "color"]],
              "line-width": ["coalesce", ["get", "outlineWidth"], 2],
              "line-opacity": ["coalesce", ["get", "layerOpacity"], 1],
              "line-dasharray": [3, 2],
            },
          });
          addRoadAwareLayer(instance, {
            id: "lines-dotted",
            type: "line",
            source: sourceId,
            filter: [
              "all",
              ["!=", ["geometry-type"], "Point"],
              ["any", ["!", ["has", "height"]], ["==", ["get", "selected"], true]],
              ["!", ["get", "selected"]],
              ["==", ["get", "outlineStyle"], "dotted"],
            ],
            layout: {
              "line-cap": "round",
              "line-sort-key": ["coalesce", ["get", "sortKey"], 0],
            },
            paint: {
              "line-color": ["coalesce", ["get", "outlineColor"], ["get", "color"]],
              "line-width": ["coalesce", ["get", "outlineWidth"], 2],
              "line-opacity": ["coalesce", ["get", "layerOpacity"], 1],
              "line-dasharray": [0.2, 2],
            },
          });
          const ordinaryPoints: FilterSpecification = [
            "all",
            ["==", ["geometry-type"], "Point"],
            ["!", ["has", "fixedAreaLabel"]],
          ];
          instance.addLayer({
            id: "points",
            type: "circle",
            source: sourceId,
            filter: ordinaryPoints,
            layout: { "circle-sort-key": ["coalesce", ["get", "sortKey"], 0] },
            paint: {
              "circle-color": ["get", "color"],
              "circle-radius": ["case", ["get", "selected"], 9, 6],
              "circle-opacity": ["coalesce", ["get", "layerOpacity"], 1],
              "circle-stroke-color": ["coalesce", ["get", "outlineColor"], "#ffffff"],
              "circle-stroke-width": 2,
            },
          });
          instance.addSource(fa225DetailSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "marota-fa225-landscape",
            type: "fill",
            source: fa225DetailSourceId,
            minzoom: 17,
            filter: ["==", ["geometry-type"], "Polygon"],
            paint: {
              "fill-color": ["get", "color"],
              "fill-opacity": ["get", "opacity"],
            },
          });
          instance.addLayer({
            id: "marota-fa225-linework",
            type: "line",
            source: fa225DetailSourceId,
            minzoom: 17,
            filter: ["==", ["geometry-type"], "LineString"],
            paint: {
              "line-color": ["get", "color"],
              "line-opacity": ["get", "opacity"],
              "line-width": ["interpolate", ["linear"], ["zoom"], 17, 0.65, 20, 1.1],
            },
          });
          // Names of your own features: beside points, along lines, inside areas. Added after the
          // basemap labels, so they are placed first when labels collide.
          const featureLabel: SymbolLayerSpecification["layout"] = {
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Bold"],
            "text-size": 12,
            "text-max-width": 10,
          };
          const featureLabelPaint = {
            "text-color": "#1e293b",
            "text-halo-color": "#ffffff",
            "text-halo-width": 1.6,
          };
          // Under your own labels, so theirs win where the two meet.
          instance.addLayer({
            id: "reference-labels",
            type: "symbol",
            source: referenceId,
            filter: ["get", "label"],
            layout: featureLabel,
            paint: {
              ...featureLabelPaint,
              "text-color": ["get", "color"],
              "text-opacity": ["get", "opacity"],
            },
          });
          instance.addLayer({
            id: "area-labels",
            type: "symbol",
            source: sourceId,
            filter: [
              "any",
              ["all", ["==", ["geometry-type"], "Polygon"], ["!", ["has", "fixedAreaLabel"]]],
              ["all", ["==", ["geometry-type"], "Point"], ["has", "fixedAreaLabel"]],
            ],
            layout: featureLabel,
            paint: {
              ...featureLabelPaint,
              "text-color": ["case", ["has", "fixedAreaLabel"], "#da151a", "#1e293b"],
            },
          });
          instance.addLayer({
            id: "line-labels",
            type: "symbol",
            source: sourceId,
            filter: ["==", ["geometry-type"], "LineString"],
            layout: { ...featureLabel, "symbol-placement": "line" },
            paint: featureLabelPaint,
          });
          instance.addLayer({
            id: "point-labels",
            type: "symbol",
            source: sourceId,
            filter: ordinaryPoints,
            layout: { ...featureLabel, "text-anchor": "top", "text-offset": [0, 0.8] },
            paint: featureLabelPaint,
          });
          // GP-04: Metric / lat-lng coordinate grid overlay (clean GeoJSON, never mutates basemap).
          instance.addSource(coordGridSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "coord-grid-lines",
            type: "line",
            source: coordGridSourceId,
            filter: ["==", ["geometry-type"], "LineString"],
            layout: { visibility: current.current.gridEnabled ? "visible" : "none" },
            paint: {
              "line-color": "#0f766e",
              "line-width": 1,
              "line-opacity": 0.4,
              "line-dasharray": [4, 3],
            },
          });
          instance.addLayer({
            id: "coord-grid-labels",
            type: "symbol",
            source: coordGridSourceId,
            filter: ["==", ["geometry-type"], "Point"],
            layout: {
              visibility: current.current.gridEnabled ? "visible" : "none",
              "text-field": ["get", "label"],
              "text-font": ["Noto Sans Regular"],
              "text-size": 10,
              "text-allow-overlap": false,
            },
            paint: {
              "text-color": "#0f766e",
              "text-halo-color": "#ffffff",
              "text-halo-width": 1.4,
            },
          });

          // GP-05: Ghost preview outlines for hidden/replaced basemap footprints & clear zones.
          instance.addSource(ghostSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "basemap-overrides-ghost-fill",
            type: "fill",
            source: ghostSourceId,
            layout: { visibility: current.current.ghostPreview ? "visible" : "none" },
            paint: {
              "fill-color": [
                "match",
                ["get", "action"],
                "replace",
                "#2563eb",
                "clear_zone",
                "#d97706",
                "#dc2626",
              ],
              "fill-opacity": 0.16,
            },
          });
          instance.addLayer({
            id: "basemap-overrides-ghost-line",
            type: "line",
            source: ghostSourceId,
            layout: { visibility: current.current.ghostPreview ? "visible" : "none" },
            paint: {
              "line-color": [
                "match",
                ["get", "action"],
                "replace",
                "#2563eb",
                "clear_zone",
                "#d97706",
                "#dc2626",
              ],
              "line-width": 2,
              "line-dasharray": [4, 2],
            },
          });

          // GP-05: Picked basemap building footprint highlight.
          instance.addSource(pickedSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "basemap-picked-highlight-fill",
            type: "fill",
            source: pickedSourceId,
            paint: { "fill-color": "#0ea5e9", "fill-opacity": 0.25 },
          });
          instance.addLayer({
            id: "basemap-picked-highlight-line",
            type: "line",
            source: pickedSourceId,
            paint: { "line-color": "#0284c7", "line-width": 3 },
          });

          // GP-04: Brief target highlight for Jump-to-Coord.
          instance.addSource(jumpTargetSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "coord-jump-target-ring",
            type: "circle",
            source: jumpTargetSourceId,
            paint: {
              "circle-radius": 18,
              "circle-color": "#0ea5e9",
              "circle-opacity": 0.18,
              "circle-stroke-color": "#0284c7",
              "circle-stroke-width": 2,
            },
          });
          instance.addLayer({
            id: "coord-jump-target-dot",
            type: "circle",
            source: jumpTargetSourceId,
            paint: {
              "circle-radius": 5,
              "circle-color": "#0284c7",
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 2,
            },
          });

          // GP-07 & GP-08: Real-time snap ring, ortho dashed guide, live edge/angle labels, and COGO preview.
          const isDarkInit = document.documentElement.classList.contains("dark");
          const snapColorInit = isDarkInit ? "#5CC3CB" : "#0E98A3";
          const orthoColorInit = isDarkInit ? "#6A93C7" : "#4A7BB7";
          const labelHaloInit = isDarkInit ? "#0E1828" : "#FFFFFF";
          const edgeTextInit = isDarkInit ? "#F0F4F8" : "#14305E";
          const angleTextInit = isDarkInit ? "#5CC3CB" : "#037E87";

          instance.addSource(cogoPreviewSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "gis-cogo-preview-fill",
            type: "fill",
            source: cogoPreviewSourceId,
            filter: ["==", ["geometry-type"], "Polygon"],
            paint: { "fill-color": snapColorInit, "fill-opacity": 0.16 },
          });
          instance.addLayer({
            id: "gis-cogo-preview-line",
            type: "line",
            source: cogoPreviewSourceId,
            filter: ["in", ["geometry-type"], ["literal", ["LineString", "Polygon"]]],
            paint: {
              "line-color": snapColorInit,
              "line-width": 2.5,
              "line-dasharray": [5, 3],
            },
          });
          instance.addLayer({
            id: "gis-cogo-preview-point",
            type: "circle",
            source: cogoPreviewSourceId,
            filter: ["==", ["geometry-type"], "Point"],
            paint: {
              "circle-radius": 6,
              "circle-color": snapColorInit,
              "circle-stroke-color": labelHaloInit,
              "circle-stroke-width": 2,
            },
          });

          instance.addSource(orthoSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "gis-ortho-line",
            type: "line",
            source: orthoSourceId,
            paint: {
              "line-color": orthoColorInit,
              "line-width": 2,
              "line-dasharray": [6, 4],
            },
          });

          instance.addSource(snapSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "gis-snap-ring",
            type: "circle",
            source: snapSourceId,
            paint: {
              "circle-radius": 9,
              "circle-color": "transparent",
              "circle-stroke-color": snapColorInit,
              "circle-stroke-width": 2.5,
            },
          });
          instance.addLayer({
            id: "gis-snap-dot",
            type: "circle",
            source: snapSourceId,
            paint: {
              "circle-radius": 3,
              "circle-color": snapColorInit,
              "circle-stroke-color": labelHaloInit,
              "circle-stroke-width": 1.5,
            },
          });

          instance.addSource(edgeLabelsSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "gis-edge-length-labels",
            type: "symbol",
            source: edgeLabelsSourceId,
            filter: ["==", ["get", "kind"], "edge"],
            layout: {
              "text-field": ["get", "label"],
              "text-font": ["Noto Sans Bold"],
              "text-size": 11,
              "text-allow-overlap": true,
              "text-ignore-placement": true,
            },
            paint: {
              "text-color": edgeTextInit,
              "text-halo-color": labelHaloInit,
              "text-halo-width": 2,
            },
          });
          instance.addLayer({
            id: "gis-edge-angle-labels",
            type: "symbol",
            source: edgeLabelsSourceId,
            filter: ["==", ["get", "kind"], "angle"],
            layout: {
              "text-field": ["get", "label"],
              "text-font": ["Noto Sans Regular"],
              "text-size": 10,
              "text-offset": [0, -1.2],
              "text-allow-overlap": true,
              "text-ignore-placement": true,
            },
            paint: {
              "text-color": angleTextInit,
              "text-halo-color": labelHaloInit,
              "text-halo-width": 1.8,
            },
          });

          // GP-09: Live CAD metric transform preview overlay (Brandkit Ridge Blue).
          instance.addSource(cadPreviewSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "gis-cad-preview-fill",
            type: "fill",
            source: cadPreviewSourceId,
            filter: ["==", ["geometry-type"], "Polygon"],
            paint: { "fill-color": orthoColorInit, "fill-opacity": 0.18 },
          });
          instance.addLayer({
            id: "gis-cad-preview-line",
            type: "line",
            source: cadPreviewSourceId,
            filter: ["in", ["geometry-type"], ["literal", ["LineString", "Polygon"]]],
            paint: {
              "line-color": orthoColorInit,
              "line-width": 2.5,
              "line-dasharray": [5, 3],
            },
          });
          instance.addLayer({
            id: "gis-cad-preview-point",
            type: "circle",
            source: cadPreviewSourceId,
            filter: ["==", ["geometry-type"], "Point"],
            paint: {
              "circle-radius": 6,
              "circle-color": orthoColorInit,
              "circle-stroke-color": labelHaloInit,
              "circle-stroke-width": 2,
            },
          });

          // GP-11: Live Snap-to-Road A* route, right-of-way corridor, arrows, and numbered waypoints.
          const routePrimaryInit = isDarkInit ? "#5CC3CB" : "#037E87";
          const routeWarnInit = isDarkInit ? "#F3D27A" : "#8A5A0B";
          instance.addSource(routePreviewSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addSource(routePreviewArrowsSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addSource(routePreviewWaypointsSourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "gis-route-preview-corridor-fill",
            type: "fill",
            source: routePreviewSourceId,
            filter: ["==", ["get", "role"], "corridor"],
            paint: {
              "fill-color": routePrimaryInit,
              "fill-opacity": isDarkInit ? 0.28 : 0.2,
            },
          });
          instance.addLayer({
            id: "gis-route-preview-corridor-outline",
            type: "line",
            source: routePreviewSourceId,
            filter: ["==", ["get", "role"], "corridor"],
            paint: {
              "line-color": routePrimaryInit,
              "line-width": 2,
            },
          });
          instance.addLayer({
            id: "gis-route-preview-line",
            type: "line",
            source: routePreviewSourceId,
            filter: ["all", ["==", ["get", "role"], "route"], ["!=", ["get", "fallback"], true]],
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": routePrimaryInit,
              "line-width": 4,
              "line-opacity": 0.92,
            },
          });
          instance.addLayer({
            id: "gis-route-preview-line-fallback",
            type: "line",
            source: routePreviewSourceId,
            filter: ["all", ["==", ["get", "role"], "route"], ["==", ["get", "fallback"], true]],
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": routeWarnInit,
              "line-width": 3.5,
              "line-dasharray": [4, 3],
              "line-opacity": 0.92,
            },
          });
          instance.addLayer({
            id: "gis-route-preview-centerline",
            type: "line",
            source: routePreviewSourceId,
            filter: ["==", ["get", "role"], "centerline"],
            paint: {
              "line-color": isDarkInit ? "#E8EEF6" : "#14305E",
              "line-width": 1.8,
              "line-dasharray": [4, 3],
            },
          });
          instance.addLayer({
            id: "gis-route-preview-arrows",
            type: "symbol",
            source: routePreviewArrowsSourceId,
            layout: {
              "icon-image": CORRIDOR_ARROW_ICON_ID,
              "icon-size": 0.78,
              "icon-rotate": ["get", "bearing"],
              "icon-rotation-alignment": "map",
              "icon-allow-overlap": true,
              "icon-ignore-placement": true,
            },
            paint: {
              "icon-color": isDarkInit ? "#5CC3CB" : "#14305E",
              "icon-halo-color": labelHaloInit,
              "icon-halo-width": 1.4,
            },
          });
          instance.addLayer({
            id: "gis-route-preview-waypoints-circle",
            type: "circle",
            source: routePreviewWaypointsSourceId,
            paint: {
              "circle-radius": 10,
              "circle-color": ["case", ["get", "snapped"], routePrimaryInit, routeWarnInit],
              "circle-stroke-color": labelHaloInit,
              "circle-stroke-width": 2,
            },
          });
          instance.addLayer({
            id: "gis-route-preview-waypoints-label",
            type: "symbol",
            source: routePreviewWaypointsSourceId,
            layout: {
              "text-field": ["get", "label"],
              "text-font": ["Noto Sans Bold"],
              "text-size": 11,
              "text-allow-overlap": true,
              "text-ignore-placement": true,
            },
            paint: {
              "text-color": isDarkInit ? "#0E1828" : "#FFFFFF",
            },
          });

          // Live custom snapping + ortho solver bridged into TerraDraw modes via ref.
          snapToCustomRef.current = (event, context) => {
            const m = instance;
            if (!m) return undefined;
            const snapCfg = current.current.snapConfig ?? DEFAULT_SNAP_CONFIG;
            const orthoCfg = current.current.orthoConfig ?? DEFAULT_ORTHO_CONFIG;
            const shiftHeld = event.heldKeys.some((k) => k.toLowerCase() === "shift");
            const orthoActive = orthoCfg.enabled || shiftHeld;

            let workingCoord: CoordPair = [event.lng, event.lat];
            let orthoResult: ReturnType<typeof applyOrthoConstraint> | null = null;

            if (orthoActive) {
              const snapshot = context.getCurrentGeometrySnapshot();
              const anchorInfo = extractActiveDraftAnchor(snapshot, context.currentCoordinate);
              if (anchorInfo) {
                orthoResult = applyOrthoConstraint(
                  anchorInfo.anchor,
                  workingCoord,
                  anchorInfo.prevBearingDeg,
                  orthoCfg.stepDeg,
                );
                workingCoord = orthoResult.snappedLngLat;
                m.getSource<GeoJSONSource>(orthoSourceId)?.setData({
                  type: "FeatureCollection",
                  features: [
                    {
                      type: "Feature",
                      properties: {},
                      geometry: { type: "LineString", coordinates: orthoResult.guideLine },
                    },
                  ],
                });
              } else {
                m.getSource<GeoJSONSource>(orthoSourceId)?.setData({
                  type: "FeatureCollection",
                  features: [],
                });
              }
            } else {
              m.getSource<GeoJSONSource>(orthoSourceId)?.setData({
                type: "FeatureCollection",
                features: [],
              });
            }

            if (snapCfg.enabled) {
              const candidates: SnapCandidate[] = current.current.features.map((f) => ({
                id: f.id,
                source: "layer",
                geometry: f.geometry,
              }));
              if (snapCfg.basemapBuildings && m.getZoom() >= 14) {
                const buildingLayers = ["building", "building-3d"].filter((id) =>
                  Boolean(m.getLayer(id)),
                );
                if (buildingLayers.length > 0) {
                  const pad = snapCfg.tolerancePx + 18;
                  const queried = m.queryRenderedFeatures(
                    [
                      [event.containerX - pad, event.containerY - pad],
                      [event.containerX + pad, event.containerY + pad],
                    ],
                    { layers: buildingLayers },
                  );
                  for (const bf of queried) {
                    if (bf.geometry.type === "Polygon" || bf.geometry.type === "MultiPolygon") {
                      candidates.push({
                        id: bf.id !== undefined ? `basemap-${String(bf.id)}` : undefined,
                        source: "basemap",
                        geometry: bf.geometry,
                      });
                    }
                  }
                }
              }

              const hit = findBestSnap(workingCoord, candidates, {
                project: context.project,
                unproject: context.unproject,
                tolerancePx: snapCfg.tolerancePx,
                targets: {
                  vertex: snapCfg.vertices,
                  midpoint: snapCfg.midpoints,
                  edge: snapCfg.edges,
                },
                excludeFeatureId: current.current.editing ?? undefined,
              });
              if (hit) {
                m.getSource<GeoJSONSource>(snapSourceId)?.setData({
                  type: "FeatureCollection",
                  features: [
                    {
                      type: "Feature",
                      properties: { kind: hit.kind },
                      geometry: { type: "Point", coordinates: hit.lngLat },
                    },
                  ],
                });
                setSnapBadge((prev) =>
                  prev?.kind === hit.kind && prev.angleDeg === undefined
                    ? prev
                    : { kind: hit.kind },
                );
                return hit.lngLat;
              }
            }

            m.getSource<GeoJSONSource>(snapSourceId)?.setData({
              type: "FeatureCollection",
              features: [],
            });
            if (orthoResult) {
              const rounded = Math.round(orthoResult.angleDeg);
              setSnapBadge((prev) =>
                prev?.kind === "ortho" && prev.angleDeg === rounded
                  ? prev
                  : { kind: "ortho", angleDeg: rounded },
              );
              return orthoResult.snappedLngLat;
            }
            setSnapBadge((prev) => (prev === null ? prev : null));
            return undefined;
          };

          const customSnapping: SnapToCustom = (event, context) =>
            snapToCustomRef.current?.(event, context);

          const d = new TerraDraw({
            adapter: new TerraDrawMapLibreGLAdapter({ map: instance, coordinatePrecision: 7 }),
            modes: [
              new TerraDrawPointMode({ snapping: { toCustom: customSnapping } }),
              new TerraDrawLineStringMode({ snapping: { toCustom: customSnapping } }),
              new TerraDrawPolygonMode({ snapping: { toCustom: customSnapping } }),
              new TerraDrawRectangleMode(),
              new TerraDrawCircleMode({ segments: 64 }),
              new TerraDrawFreehandMode({ drawInteraction: "click-drag" }),
              new TerraDrawSelectMode({
                flags: {
                  point: { feature: { draggable: true } },
                  linestring: {
                    feature: {
                      draggable: true,
                      coordinates: { draggable: true, midpoints: true, deletable: true },
                    },
                  },
                  polygon: {
                    feature: {
                      draggable: true,
                      coordinates: { draggable: true, midpoints: true, deletable: true },
                    },
                  },
                },
              }),
            ],
          });
          draw.current = d;
          d.start();
          d.setMode("static");
          d.on("finish", (id) => {
            if (!drawing.current) return;
            clearSnapOverlays();
            const parsed = geometrySchema.safeParse(
              normalizeDrawing(d.getSnapshotFeature(id)?.geometry),
            );
            if (!parsed.success) {
              d.removeFeatures([id]);
              current.current.onError?.("invalid_geometry");
              return;
            }
            draftId.current = id;
            drawing.current = false;
            queueMicrotask(() => {
              if (!disposed) {
                const { data } = parsed;
                const mode =
                  data.type === "Point"
                    ? "point"
                    : data.type === "LineString"
                      ? "linestring"
                      : "polygon";
                if (
                  (data.type === "Point" ||
                    data.type === "LineString" ||
                    data.type === "Polygon") &&
                  (d.getSnapshotFeature(id)?.properties.mode !== mode ||
                    JSON.stringify(d.getSnapshotFeature(id)?.geometry) !== JSON.stringify(data))
                ) {
                  d.removeFeatures([id]);
                  d.addFeatures([{ type: "Feature", id, geometry: data, properties: { mode } }]);
                }
                d.setMode("select");
                d.selectFeature(id);
                showSketch(data);
                current.current.onCreated(data);
              }
            });
          });
          d.on("change", () => {
            if (drawing.current) {
              // While drawing, the shape is the only line or polygon; the rest are guide points.
              showSketch(d.getSnapshot().find((f) => f.geometry.type !== "Point")?.geometry);
              return;
            }
            if (draftId.current === null) return;
            const geometry = d.getSnapshotFeature(draftId.current)?.geometry;
            showSketch(geometry);
            const parsed = geometrySchema.safeParse(geometry);
            if (parsed.success) current.current.onCreated(parsed.data);
          });
          instance.on("click", (event) => {
            if (!instance) return;
            const clickableTeamLayers = [
              "points",
              "lines",
              "lines-dashed",
              "lines-dotted",
              "gis-corridors-fill",
              "areas-hatch",
              "areas",
              "marota-areas",
              "marota-areas-hatch",
              "marota-lines",
              "marota-lines-dashed",
              "marota-lines-dotted",
              "buildings-flat",
              "buildings",
            ].filter((id) => Boolean(instance?.getLayer(id)));

            // GP-09: Picking a cutter polygon on the map for Clip / Erase.
            if (current.current.cadPickFeatureMode && current.current.onPickCadFeature) {
              const hit = instance.queryRenderedFeatures(event.point, {
                layers: clickableTeamLayers,
              })[0];
              if (typeof hit?.properties.id === "string") {
                clearIdentified();
                current.current.onPickCadFeature(hit.properties.id);
              }
              return;
            }
            if (current.current.pickPointMode && current.current.onPickPoint) {
              current.current.onPickPoint([event.lngLat.lng, event.lngLat.lat]);
              return;
            }
            // GP-11: Route waypoint placement or single basemap road segment pick.
            if (current.current.routeMode === "route" && current.current.onPickRouteWaypoint) {
              clearIdentified();
              current.current.onPickRouteWaypoint([event.lngLat.lng, event.lngLat.lat]);
              return;
            }
            if (current.current.routeMode === "segment" && current.current.onPickBasemapRoad) {
              clearIdentified();
              const roadLayers = getVisibleTransportationLineLayers(instance);
              if (roadLayers.length > 0) {
                const { x, y } = event.point;
                try {
                  const roadHit = instance.queryRenderedFeatures(
                    [
                      [x - 8, y - 8],
                      [x + 8, y + 8],
                    ],
                    { layers: roadLayers },
                  )[0];
                  if (
                    roadHit &&
                    (roadHit.geometry.type === "LineString" ||
                      roadHit.geometry.type === "MultiLineString")
                  ) {
                    const lineGeom: LineString =
                      roadHit.geometry.type === "LineString"
                        ? (roadHit.geometry as LineString)
                        : {
                            type: "LineString",
                            coordinates: (roadHit.geometry as MultiLineString).coordinates[0] ?? [],
                          };
                    if (lineGeom.coordinates.length >= 2) {
                      const rProps = (roadHit.properties ?? {}) as Record<string, unknown>;
                      let name: string | null =
                        (typeof rProps[`name:${i18n.language}`] === "string" &&
                          String(rProps[`name:${i18n.language}`])) ||
                        (typeof rProps.name === "string" && rProps.name) ||
                        (typeof rProps["name:ar"] === "string" && rProps["name:ar"]) ||
                        (typeof rProps["name:en"] === "string" && rProps["name:en"]) ||
                        null;
                      if (!name) {
                        const nameLayerIds = [
                          "highway-name-major",
                          "highway-name-minor",
                          "highway-name-path",
                        ].filter((id) => Boolean(instance?.getLayer(id)));
                        if (nameLayerIds.length > 0) {
                          const labelHit = instance.queryRenderedFeatures(
                            [
                              [x - 16, y - 16],
                              [x + 16, y + 16],
                            ],
                            { layers: nameLayerIds },
                          )[0];
                          const lProps = (labelHit?.properties ?? {}) as Record<string, unknown>;
                          name =
                            (typeof lProps[`name:${i18n.language}`] === "string" &&
                              String(lProps[`name:${i18n.language}`])) ||
                            (typeof lProps.name === "string" && lProps.name) ||
                            (typeof lProps["name:ar"] === "string" && lProps["name:ar"]) ||
                            (typeof lProps["name:en"] === "string" && lProps["name:en"]) ||
                            null;
                        }
                      }
                      const rawOneway = rProps.oneway;
                      const oneway =
                        rawOneway === 1 ||
                        rawOneway === "1" ||
                        rawOneway === -1 ||
                        rawOneway === "-1" ||
                        rawOneway === true ||
                        rawOneway === "yes";
                      current.current.onPickBasemapRoad({
                        sourceId: extractBasemapSourceId(roadHit),
                        geometry: lineGeom,
                        roadClass: typeof rProps.class === "string" ? rProps.class : "road",
                        name,
                        oneway,
                        lengthMeters: measurement(lineGeom).length,
                      });
                    }
                  }
                } catch {
                  // Ignore query errors on unloaded layers.
                }
              }
              return;
            }
            if (drawing.current || draftId.current !== null) return;
            const item = instance.queryRenderedFeatures(event.point, {
              layers: clickableTeamLayers,
            })[0];
            if (typeof item?.properties.id === "string") {
              clearIdentified();
              current.current.onSelect(item.properties.id, {
                shiftKey: Boolean(event.originalEvent?.shiftKey),
              });
              return;
            }
            const point: [number, number] = [event.lngLat.lng, event.lngLat.lat];
            // Ghost preview outlines: 1-click restore popover when Ghost Preview is active.
            if (current.current.ghostPreview && current.current.onPickGhostOverride) {
              const ghostHit = instance.queryRenderedFeatures(event.point, {
                layers: ["basemap-overrides-ghost-fill", "basemap-overrides-ghost-line"].filter(
                  (id) => instance?.getLayer(id),
                ),
              })[0];
              const overrideId =
                typeof ghostHit?.properties?.id === "string" ? ghostHit.properties.id : null;
              if (overrideId) {
                clearIdentified();
                current.current.onPickGhostOverride(overrideId, point);
                return;
              }
            }
            // The zoning plan (team map): the building, else the plot, else the pavement.
            const zoningHits = instance.queryRenderedFeatures(event.point, {
              layers: ZONING_CLICKABLE.filter((id) => instance?.getLayer(id)),
            });
            const zoningHit = ZONING_CLICKABLE.map((id) =>
              zoningHits.find((h) => h.layer.id === id),
            ).find(Boolean);
            const zoned = zoningRecord(zoningHit?.properties.key);
            if (zoned) {
              clearIdentified();
              showCard(point, zoningCard(zoned, i18n.t.bind(i18n), i18n.language));
              return;
            }
            const hit = instance.queryRenderedFeatures(event.point, { layers: referenceLayers })[0];
            const reference = current.current.reference?.find((a) => a.id === hit?.properties.id);
            if (reference) {
              clearIdentified();
              if (current.current.onReference) current.current.onReference(reference.id);
              else showCard(point, referenceCard(reference, i18n));
              return;
            }
            const zoningMasks = ZONING_MASK_LAYERS.filter((id) => instance?.getLayer(id));
            if (
              zoningMasks.length > 0 &&
              instance.queryRenderedFeatures(event.point, { layers: zoningMasks }).length > 0
            ) {
              clearIdentified();
              return;
            }
            // GP-05: Click a z14+ openmaptiles basemap building to Hide or Adopt & Edit.
            if (current.current.onPickBasemapBuilding && instance.getZoom() >= 14) {
              const buildingLayers = ["building-3d", "building"].filter((id) =>
                instance?.getLayer(id),
              );
              const bHit =
                buildingLayers.length > 0
                  ? instance.queryRenderedFeatures(event.point, { layers: buildingLayers })[0]
                  : undefined;
              const bSourceId = bHit ? extractBasemapSourceId(bHit) : null;
              if (bHit && bSourceId && bHit.source === "openmaptiles") {
                const rawPropSourceId = bHit.properties?.source_id;
                const fragments: (Polygon | MultiPolygon)[] = [];
                if (bHit.geometry.type === "Polygon" || bHit.geometry.type === "MultiPolygon") {
                  fragments.push(bHit.geometry);
                }
                if (rawPropSourceId !== undefined && rawPropSourceId !== null) {
                  try {
                    const sourceHits = instance.querySourceFeatures("openmaptiles", {
                      sourceLayer: "building",
                      filter: ["==", ["get", "source_id"], rawPropSourceId],
                    });
                    for (const sf of sourceHits) {
                      if (sf.geometry.type === "Polygon" || sf.geometry.type === "MultiPolygon") {
                        fragments.push(sf.geometry);
                      }
                    }
                  } catch {
                    // Keep rendered fragment fallback.
                  }
                }
                const stitched = stitchBuildingFootprint(fragments);
                if (stitched) {
                  clearIdentified();
                  const { heightMeters, estimatedFloors } = estimateBuildingFloors(bHit.properties);
                  current.current.onPickBasemapBuilding({
                    sourceId: bSourceId,
                    source: bHit.properties?.source === "microsoft" ? "ai" : "osm",
                    geometry: stitched,
                    point,
                    heightMeters,
                    estimatedFloors,
                    areaSqM: measurement(stitched).area,
                    fragmentCount: fragments.length,
                  });
                  return;
                }
              }
            }
            // Anything else: say what the basemap shows there, or close the last card.
            const { x, y } = event.point;
            const found = identify(
              instance
                .queryRenderedFeatures([
                  [x - 6, y - 6],
                  [x + 6, y + 6],
                ])
                .map((hit) => ({
                  source: hit.source,
                  sourceLayer: hit.sourceLayer,
                  properties: hit.properties,
                })),
              i18n.language,
            );
            clearIdentified();
            if (found) showCard(point, identifyCard(found, point, i18n));
          });
          // A card at a point: what the basemap or a reference area shows there.
          function showCard(point: [number, number], card: { title: string; details: string[] }) {
            if (!instance) return;
            const popup = new Popup({
              maxWidth: "280px",
              focusAfterOpen: false,
              className: "gis-place-popup gis-identify-popup",
            })
              .setLngLat(point)
              .setDOMContent(placeCard(card))
              .addTo(instance);
            popup
              .getElement()
              ?.querySelector(".maplibregl-popup-close-button")
              ?.setAttribute("aria-label", i18n.t("tools.dismiss"));
            popup.on("close", () => {
              if (identified.current !== popup) return;
              identified.current = null;
              setIdentifiedTitle("");
            });
            identified.current = popup;
            setIdentifiedTitle(card.title);
          }
          const emitView = () => {
            if (!instance) return;
            const c = instance.getCenter();
            const z = instance.getZoom();
            current.current.onViewChange?.({ center: [c.lng, c.lat], zoom: z });
          };
          const refreshCoordGrid = () => {
            if (!instance || !current.current.gridEnabled) return;
            const src = instance.getSource<GeoJSONSource>(coordGridSourceId);
            if (!src) return;
            const b = instance.getBounds();
            const { collection } = buildCoordGrid(
              [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
              current.current.displayCrs ?? "EPSG:4326",
            );
            src.setData(collection);
          };
          const refreshViewportRoads = () => {
            if (!instance || !current.current.routeMode || !current.current.onViewportRoads) return;
            current.current.onViewportRoads(extractViewportRoadsFromMap(instance));
          };
          instance.on("mousemove", (event) => {
            const lng = event.lngLat.lng;
            const lat = event.lngLat.lat;
            cancelAnimationFrame(cursorFrame.current);
            cursorFrame.current = requestAnimationFrame(() => {
              current.current.onCursorMove?.([lng, lat]);
            });
          });
          instance.on("mouseout", () => {
            cancelAnimationFrame(cursorFrame.current);
            current.current.onCursorMove?.(null);
          });
          instance.on("move", emitView);
          instance.on("moveend", () => {
            emitView();
            refreshCoordGrid();
            refreshViewportRoads();
          });
          const syncTeamZoom = () => {
            if (!instance) return;
            const hasZoomBounds = current.current.layers.some(
              (l) => l.minZoom != null || l.maxZoom != null,
            );
            if (!hasZoomBounds) return;
            const z = Math.round(instance.getZoom() * 4) / 4;
            setTeamZoom((prev) => (prev === z ? prev : z));
          };
          instance.on("zoomend", () => {
            syncTeamZoom();
            emitView();
            refreshCoordGrid();
            refreshViewportRoads();
          });
          emitView();
          setTeamZoom(Math.round(instance.getZoom() * 4) / 4);
          setFailed(false);
          setReady(true);
          current.current.onReady(true);
        });
      } catch {
        stopFetchTimer?.();
        stopWatchdog?.();
        if (!disposed) setFailed(true);
      }
    }
    void start();
    return () => {
      disposed = true;
      controller.abort();
      stopFetchTimer?.();
      stopWatchdog?.();
      credits?.disconnect();
      stopCreditsTimer?.();
      stopMapLayers?.();
      stopMapLayersSub?.();
      stopClearZoneTheme?.disconnect();
      stopZoning?.();
      stopMapTheme?.();
      draw.current?.stop();
      draw.current = null;
      map.current = null;
      loadSource.current = undefined;
      pinned.current = {};
      identified.current = null;
      cancelAnimationFrame(sketchFrame.current);
      cancelAnimationFrame(cursorFrame.current);
      if (jumpTimer.current !== null) {
        window.clearTimeout(jumpTimer.current);
        jumpTimer.current = null;
      }
      if (instance) {
        try {
          clearHatchPatterns(instance, registeredHatches.current);
        } catch {
          // Map may already be torn down.
        }
      }
      if (import.meta.env.DEV && window.__gisMap === instance) delete window.__gisMap;
      instance?.remove();
    };
  }, [retry]);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    for (const layer of nameLayers(m.getStyle().layers))
      m.setLayoutProperty(layer.id, "text-field", labelField(i18n.language));
    updateMapLayerLabels(m);
    // MapLibre reads its own UI strings once, when the map is created.
    m.getCanvas().setAttribute("aria-label", t("map.canvas"));
    const toggle = m.getContainer().querySelector(".maplibregl-ctrl-attrib-button");
    toggle?.setAttribute("title", t("map.credits"));
    toggle?.setAttribute("aria-label", t("map.credits"));
    // A card in the old language would mislead; a new click brings it back in the new one.
    clearIdentified();
    setLabels(i18n.language);
  }, [ready, i18n.language]);
  useEffect(() => {
    const m = map.current;
    const data = m?.getSource<GeoJSONSource>(sourceId);
    if (!ready || !m || !data) return;
    const layerById = new globalThis.Map<string, Layer>(props.layers.map((l) => [l.id, l]));
    const groupZ = new globalThis.Map<string, number>(
      (props.groups ?? []).map((g) => [g.id, g.zIndex]),
    );
    const opacities = props.layerOpacities ?? {};
    const selectedSet = new Set(props.selectedIds ?? []);

    const sortKeyFor = (layer: Layer | undefined): number => {
      if (!layer) return 0;
      const gZ = layer.groupId ? (groupZ.get(layer.groupId) ?? 0) : 0;
      return gZ * 10000 + (layer.zIndex ?? 0);
    };

    const rendered = props.features
      .filter((f) => {
        if (f.id === props.editing) return false;
        const layer = layerById.get(f.layerId);
        if (!layer) return true;
        if (layer.minZoom != null && teamZoom < layer.minZoom) return false;
        if (layer.maxZoom != null && teamZoom > layer.maxZoom) return false;
        return true;
      })
      .sort((a, b) => sortKeyFor(layerById.get(a.layerId)) - sortKeyFor(layerById.get(b.layerId)));

    const hatchSpecs: HatchPatternSpec[] = [];
    const corridorFeatures: GeoJSON.Feature[] = [];
    const corridorArrowFeatures: GeoJSON.Feature[] = [];
    const fa225DetailFeatures: GeoJSON.Feature[] = [];

    const geoFeatures = rendered.flatMap((f): GeoJSON.Feature[] => {
      const layer = layerById.get(f.layerId);
      const layerOpacity = opacities[f.layerId] ?? 1;
      const isSelected = props.selected === f.id || selectedSet.has(f.id);
      const sortKey = sortKeyFor(layer);
      const { properties, hatchSpec } = resolveFeatureSymbology(
        f,
        layer,
        layerOpacity,
        isSelected,
        sortKey,
      );
      if (hatchSpec) hatchSpecs.push(hatchSpec);

      // GP-11: Persistent metric right-of-way corridor rendering for saved LineString/MultiLineString routes.
      if (f.geometry.type === "LineString" || f.geometry.type === "MultiLineString") {
        const roadWidthMeters = resolveFeatureRoadWidth(f);
        if (roadWidthMeters > 0) {
          const oneway = resolveFeatureOneway(f);
          try {
            const built = buildStreetCorridor(f.geometry, roadWidthMeters, { oneway });
            corridorFeatures.push(
              {
                type: "Feature",
                geometry: built.corridor,
                properties: {
                  id: f.id,
                  role: "corridor",
                  color: properties.color,
                  layerOpacity: properties.layerOpacity,
                  selected: isSelected,
                  sortKey,
                },
              },
              {
                type: "Feature",
                geometry: f.geometry,
                properties: {
                  id: f.id,
                  role: "centerline",
                  color: properties.color,
                  layerOpacity: properties.layerOpacity,
                  selected: isSelected,
                  sortKey,
                },
              },
            );
            if (oneway) {
              for (const arrow of built.arrows) {
                corridorArrowFeatures.push({
                  type: "Feature",
                  geometry: { type: "Point", coordinates: arrow.lngLat },
                  properties: {
                    id: f.id,
                    bearing: arrow.bearingDeg,
                    layerOpacity: properties.layerOpacity,
                  },
                });
              }
            }
          } catch {
            // Skip degenerate route corridor silently.
          }
        }
      }

      const marotaParcel =
        (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon") &&
        properties.height === undefined &&
        f.properties["النوع"] === "مقسم مخطط" &&
        isMarotaImport(f.properties);
      const plan = marotaParcel ? getFa225Plan(f) : null;
      const feature: GeoJSON.Feature = {
        type: "Feature",
        id: f.id,
        geometry: plan?.footprint ?? f.geometry,
        properties: marotaParcel ? { ...properties, belowBasemapRoads: true } : properties,
      };
      if (!plan) return [feature];

      fa225DetailFeatures.push(
        {
          type: "Feature",
          geometry: plan.divisions,
          properties: { color: "#4b4b4b", opacity: layerOpacity },
        },
        {
          type: "Feature",
          geometry: plan.hatch,
          properties: { color: "#2424ec", opacity: layerOpacity },
        },
        {
          type: "Feature",
          geometry: plan.landscape,
          properties: { color: "#25470d", opacity: layerOpacity },
        },
      );

      // Tile clipping can otherwise create a parcel label on both sides of a tile boundary.
      return [
        {
          ...feature,
          properties: {
            ...feature.properties,
            color: "#ffffff",
            outlineColor: "#4b4b4b",
            outlineWidth: 1,
            fillOpacity: 0.65 * layerOpacity,
            fixedAreaLabel: true,
          },
        },
        {
          type: "Feature",
          geometry: plan.label,
          properties: { name: properties.name, fixedAreaLabel: true },
        },
      ];
    });

    // Register DPR-aware canvas hatch textures before updating GeoJSON data.
    syncHatchPatterns(m, hatchSpecs, registeredHatches.current);

    // Apply MapLibre match/case thematic expressions on team layers (never touches basemap layers).
    const colorExpr = buildLayersColorExpression(props.layers, "color");
    const fillOpacityExpr = buildLayersFillOpacityExpression(props.layers);
    for (const id of ["areas", "marota-areas"]) {
      if (!m.getLayer(id)) continue;
      m.setPaintProperty(id, "fill-color", colorExpr);
      m.setPaintProperty(id, "fill-opacity", fillOpacityExpr);
    }
    if (m.getLayer("points")) {
      m.setPaintProperty("points", "circle-color", colorExpr);
    }

    data.setData({
      type: "FeatureCollection",
      features: geoFeatures,
    });
    m.getSource<GeoJSONSource>(fa225DetailSourceId)?.setData({
      type: "FeatureCollection",
      features: fa225DetailFeatures,
    });
    m.getSource<GeoJSONSource>(savedCorridorsSourceId)?.setData({
      type: "FeatureCollection",
      features: corridorFeatures,
    });
    m.getSource<GeoJSONSource>(savedCorridorArrowsSourceId)?.setData({
      type: "FeatureCollection",
      features: corridorArrowFeatures,
    });
  }, [
    props.features,
    props.layers,
    props.groups,
    props.layerOpacities,
    props.selected,
    props.selectedIds,
    props.editing,
    teamZoom,
    ready,
  ]);
  useEffect(() => {
    const data = map.current?.getSource<GeoJSONSource>(referenceId);
    if (!ready || !data) return;
    const opacity = props.referenceOpacity ?? 1;
    data.setData({
      type: "FeatureCollection",
      features:
        opacity <= 0
          ? []
          : (props.reference ?? []).map((reference) => {
              const style: NamedAreaStyle = reference.muted
                ? { ...reference.style, color: "#94a3b8", outline: "dashed" }
                : reference.style;
              const chosen = reference.id === props.referenceSelected;
              // A chosen area always shows its edge, even when its style draws none.
              const outline = chosen && style.outline === "none" ? "solid" : style.outline;
              return {
                type: "Feature",
                geometry: reference.geometry,
                properties: {
                  id: reference.id,
                  name: reference.name,
                  color: style.color,
                  fill: style.fill * opacity,
                  outline,
                  width: style.width + (chosen ? 2 : 0),
                  opacity,
                  label: style.label,
                },
              };
            }),
    });
  }, [props.reference, props.referenceOpacity, props.referenceSelected, ready]);
  // GP-05 & GP-11: Sync non-destructive basemap overrides (hide_building, hide_road, clear_zone, ghost outlines).
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const overrides = props.overrides ?? [];
    const hiddenIds = hiddenBuildingSourceIds(overrides);
    for (const [layerId, baseFilter] of baseBuildingFilters.current.entries()) {
      if (!m.getLayer(layerId)) continue;
      const nextFilter = composeHideBuildingsFilter(baseFilter, hiddenIds);
      m.setFilter(layerId, nextFilter ?? null);
    }
    m.getSource<GeoJSONSource>(clearZonesSourceId)?.setData(clearZonesCollection(overrides));
    m.getSource<GeoJSONSource>(hideRoadsSourceId)?.setData({
      type: "FeatureCollection",
      features: overrides
        .filter(
          (o) =>
            o.kind === "hide_road" &&
            (o.geometry.type === "LineString" || o.geometry.type === "MultiLineString"),
        )
        .map((o) => ({
          type: "Feature" as const,
          id: o.id,
          geometry: o.geometry,
          properties: { id: o.id },
        })),
    });
    m.getSource<GeoJSONSource>(ghostSourceId)?.setData(ghostOverridesCollection(overrides));
  }, [props.overrides, ready]);
  // GP-05: Toggle dashed ghost preview visibility.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const vis = props.ghostPreview ? "visible" : "none";
    for (const id of ["basemap-overrides-ghost-fill", "basemap-overrides-ghost-line"]) {
      if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", vis);
    }
  }, [props.ghostPreview, ready]);
  // GP-05: Highlight currently picked basemap building footprint.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const src = m.getSource<GeoJSONSource>(pickedSourceId);
    if (!src) return;
    const picked = props.pickedBuilding;
    src.setData({
      type: "FeatureCollection",
      features: picked
        ? [
            {
              type: "Feature",
              geometry: picked.geometry,
              properties: { sourceId: picked.sourceId },
            },
          ]
        : [],
    });
  }, [props.pickedBuilding, ready]);
  // GP-04: Toggle and rebuild projected metric / lat-lng coordinate grid overlay.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const enabled = Boolean(props.gridEnabled);
    const vis = enabled ? "visible" : "none";
    for (const id of ["coord-grid-lines", "coord-grid-labels"]) {
      if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", vis);
    }
    const src = m.getSource<GeoJSONSource>(coordGridSourceId);
    if (!src) return;
    if (!enabled) {
      src.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    const b = m.getBounds();
    const { collection } = buildCoordGrid(
      [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
      props.displayCrs ?? "EPSG:4326",
    );
    src.setData(collection);
  }, [props.gridEnabled, props.displayCrs, ready]);
  useEffect(() => {
    if ((current.current.selectedIds?.length ?? 0) > 1) return;
    const feature = current.current.features.find((f) => f.id === props.selected);
    if (!feature || !ready) return;
    const bounds = new LngLatBounds();
    geometryPositions(feature.geometry).forEach((p) => bounds.extend(p));
    homed.current = false;
    map.current?.fitBounds(bounds, {
      padding: 80,
      maxZoom: 16,
      duration: reducedMotion() ? 0 : 500,
    });
  }, [props.selected, ready]);
  // A chosen reference area is brought into view, as a chosen feature is.
  useEffect(() => {
    const reference = current.current.reference?.find((a) => a.id === props.referenceSelected);
    if (!reference || !ready) return;
    const g = reference.geometry;
    const polygons =
      g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    const bounds = new LngLatBounds();
    polygons.forEach((rings) => rings[0]?.forEach((p) => bounds.extend([p[0]!, p[1]!])));
    if (bounds.isEmpty()) return;
    homed.current = false;
    map.current?.fitBounds(bounds, {
      padding: 80,
      maxZoom: 16,
      duration: reducedMotion() ? 0 : 500,
    });
  }, [props.referenceSelected, ready]);
  // GP-08: Live COGO geometry preview overlay.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const src = m.getSource<GeoJSONSource>(cogoPreviewSourceId);
    if (!src) return;
    src.setData({
      type: "FeatureCollection",
      features: props.cogoPreview
        ? [{ type: "Feature", properties: {}, geometry: props.cogoPreview }]
        : [],
    });
  }, [props.cogoPreview, ready]);
  // GP-09: Live CAD metric transform preview overlay.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const src = m.getSource<GeoJSONSource>(cadPreviewSourceId);
    if (!src) return;
    src.setData({
      type: "FeatureCollection",
      features: (props.cadPreviewGeometries ?? []).map((geometry) => ({
        type: "Feature" as const,
        properties: {},
        geometry,
      })),
    });
  }, [props.cadPreviewGeometries, ready]);
  // GP-11: Live Snap-to-Road A* route, corridor, arrows, and numbered waypoint preview.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const routeSrc = m.getSource<GeoJSONSource>(routePreviewSourceId);
    const arrowSrc = m.getSource<GeoJSONSource>(routePreviewArrowsSourceId);
    const wpSrc = m.getSource<GeoJSONSource>(routePreviewWaypointsSourceId);
    if (!routeSrc || !arrowSrc || !wpSrc) return;

    const preview = props.routePreview;
    if (!preview) {
      routeSrc.setData({ type: "FeatureCollection", features: [] });
      arrowSrc.setData({ type: "FeatureCollection", features: [] });
      wpSrc.setData({ type: "FeatureCollection", features: [] });
      return;
    }

    const lineAndCorridorFeatures: GeoJSON.Feature[] = [];
    if (preview.corridor) {
      lineAndCorridorFeatures.push({
        type: "Feature",
        geometry: preview.corridor.corridor,
        properties: { role: "corridor" },
      });
    }
    if (preview.routeLine) {
      lineAndCorridorFeatures.push({
        type: "Feature",
        geometry: preview.routeLine,
        properties: {
          role: preview.corridor ? "centerline" : "route",
          fallback: preview.isFallback,
        },
      });
      if (preview.corridor && preview.isFallback) {
        lineAndCorridorFeatures.push({
          type: "Feature",
          geometry: preview.routeLine,
          properties: { role: "route", fallback: true },
        });
      }
    }
    routeSrc.setData({ type: "FeatureCollection", features: lineAndCorridorFeatures });

    arrowSrc.setData({
      type: "FeatureCollection",
      features:
        preview.corridor && preview.corridor.oneway
          ? preview.corridor.arrows.map((arrow) => ({
              type: "Feature" as const,
              geometry: { type: "Point" as const, coordinates: arrow.lngLat },
              properties: { bearing: arrow.bearingDeg },
            }))
          : [],
    });

    wpSrc.setData({
      type: "FeatureCollection",
      features: preview.waypoints.map((wp) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: wp.lngLat },
        properties: { label: String(wp.index), snapped: wp.snapped },
      })),
    });
  }, [props.routePreview, ready]);
  // GP-11: Extract viewport roads immediately when Route Picker opens.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !props.routeMode || !props.onViewportRoads) return;
    props.onViewportRoads(extractViewportRoadsFromMap(m));
  }, [props.routeMode, ready]);
  // GP-07: Live per-edge ellipsoidal lengths and interior vertex angles on active draft, COGO preview, or selected shape.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const src = m.getSource<GeoJSONSource>(edgeLabelsSourceId);
    if (!src) return;
    const activeGeom =
      sketch ??
      props.cogoPreview ??
      (props.selected
        ? (props.features.find((f) => f.id === props.selected)?.geometry ?? null)
        : null);
    if (!activeGeom) {
      src.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    if (activeGeom.type === "Polygon") {
      src.setData(buildLiveEdgeLabels(activeGeom.coordinates[0] ?? [], true));
    } else if (activeGeom.type === "LineString") {
      src.setData(buildLiveEdgeLabels(activeGeom.coordinates, false));
    } else {
      src.setData({ type: "FeatureCollection", features: [] });
    }
  }, [sketch, props.cogoPreview, props.selected, props.features, ready]);
  // GP-08 / GP-09 / GP-11: Crosshair cursor when picking coordinates, CAD cutter, or route stops/roads.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const canvasEl = m.getCanvas();
    if (props.pickPointMode || props.cadPickFeatureMode || Boolean(props.routeMode)) {
      canvasEl.style.cursor = "crosshair";
      return () => {
        canvasEl.style.cursor = "";
      };
    }
    canvasEl.style.cursor = "";
  }, [props.pickPointMode, props.cadPickFeatureMode, props.routeMode, ready]);
  // GP-07 / GP-09 / GP-11: Sync Brandkit Light/Dark overlay colors when root `.dark` class toggles.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const syncColors = () => {
      const dark = document.documentElement.classList.contains("dark");
      const snapColor = dark ? "#5CC3CB" : "#0E98A3";
      const orthoColor = dark ? "#6A93C7" : "#4A7BB7";
      const halo = dark ? "#0E1828" : "#FFFFFF";
      const edgeText = dark ? "#F0F4F8" : "#14305E";
      const angleText = dark ? "#5CC3CB" : "#037E87";
      const routePrimary = dark ? "#5CC3CB" : "#037E87";
      const routeWarn = dark ? "#F3D27A" : "#8A5A0B";
      const centerline = dark ? "#E8EEF6" : "#14305E";
      const arrowColor = dark ? "#5CC3CB" : "#14305E";
      const wpText = dark ? "#0E1828" : "#FFFFFF";

      if (m.getLayer("gis-snap-ring"))
        m.setPaintProperty("gis-snap-ring", "circle-stroke-color", snapColor);
      if (m.getLayer("gis-snap-dot")) {
        m.setPaintProperty("gis-snap-dot", "circle-color", snapColor);
        m.setPaintProperty("gis-snap-dot", "circle-stroke-color", halo);
      }
      if (m.getLayer("gis-ortho-line"))
        m.setPaintProperty("gis-ortho-line", "line-color", orthoColor);
      if (m.getLayer("gis-edge-length-labels")) {
        m.setPaintProperty("gis-edge-length-labels", "text-color", edgeText);
        m.setPaintProperty("gis-edge-length-labels", "text-halo-color", halo);
      }
      if (m.getLayer("gis-edge-angle-labels")) {
        m.setPaintProperty("gis-edge-angle-labels", "text-color", angleText);
        m.setPaintProperty("gis-edge-angle-labels", "text-halo-color", halo);
      }
      if (m.getLayer("gis-cogo-preview-fill"))
        m.setPaintProperty("gis-cogo-preview-fill", "fill-color", snapColor);
      if (m.getLayer("gis-cogo-preview-line"))
        m.setPaintProperty("gis-cogo-preview-line", "line-color", snapColor);
      if (m.getLayer("gis-cogo-preview-point")) {
        m.setPaintProperty("gis-cogo-preview-point", "circle-color", snapColor);
        m.setPaintProperty("gis-cogo-preview-point", "circle-stroke-color", halo);
      }
      if (m.getLayer("gis-cad-preview-fill"))
        m.setPaintProperty("gis-cad-preview-fill", "fill-color", orthoColor);
      if (m.getLayer("gis-cad-preview-line"))
        m.setPaintProperty("gis-cad-preview-line", "line-color", orthoColor);
      if (m.getLayer("gis-cad-preview-point")) {
        m.setPaintProperty("gis-cad-preview-point", "circle-color", orthoColor);
        m.setPaintProperty("gis-cad-preview-point", "circle-stroke-color", halo);
      }
      if (m.getLayer("gis-corridors-fill")) {
        m.setPaintProperty("gis-corridors-fill", "fill-opacity", [
          "*",
          dark ? 0.3 : 0.22,
          ["coalesce", ["get", "layerOpacity"], 1],
        ]);
      }
      if (m.getLayer("gis-corridors-centerline")) {
        m.setPaintProperty("gis-corridors-centerline", "line-color", centerline);
      }
      if (m.getLayer("gis-corridors-arrows")) {
        m.setPaintProperty("gis-corridors-arrows", "icon-color", arrowColor);
        m.setPaintProperty("gis-corridors-arrows", "icon-halo-color", halo);
      }
      if (m.getLayer("gis-route-preview-corridor-fill")) {
        m.setPaintProperty("gis-route-preview-corridor-fill", "fill-color", routePrimary);
        m.setPaintProperty("gis-route-preview-corridor-fill", "fill-opacity", dark ? 0.28 : 0.2);
      }
      if (m.getLayer("gis-route-preview-corridor-outline")) {
        m.setPaintProperty("gis-route-preview-corridor-outline", "line-color", routePrimary);
      }
      if (m.getLayer("gis-route-preview-line")) {
        m.setPaintProperty("gis-route-preview-line", "line-color", routePrimary);
      }
      if (m.getLayer("gis-route-preview-line-fallback")) {
        m.setPaintProperty("gis-route-preview-line-fallback", "line-color", routeWarn);
      }
      if (m.getLayer("gis-route-preview-centerline")) {
        m.setPaintProperty("gis-route-preview-centerline", "line-color", centerline);
      }
      if (m.getLayer("gis-route-preview-arrows")) {
        m.setPaintProperty("gis-route-preview-arrows", "icon-color", arrowColor);
        m.setPaintProperty("gis-route-preview-arrows", "icon-halo-color", halo);
      }
      if (m.getLayer("gis-route-preview-waypoints-circle")) {
        m.setPaintProperty("gis-route-preview-waypoints-circle", "circle-color", [
          "case",
          ["get", "snapped"],
          routePrimary,
          routeWarn,
        ]);
        m.setPaintProperty("gis-route-preview-waypoints-circle", "circle-stroke-color", halo);
      }
      if (m.getLayer("gis-route-preview-waypoints-label")) {
        m.setPaintProperty("gis-route-preview-waypoints-label", "text-color", wpText);
      }
    };
    const observer = new MutationObserver(syncColors);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [ready]);
  useEffect(() => {
    if (map.current) applyInset(map.current, inset, homed.current);
  }, [inset.top, inset.right, inset.bottom, inset.left]);
  // The page is laid out for printing right after this event: the print styles scale the whole
  // map to fit the paper, and the scale bar and credits below it are set for that size.
  useEffect(() => {
    if (!ready) return;
    const before = () => {
      const m = map.current;
      if (m) flushSync(() => setPrint(printed(m, i18n)));
    };
    window.addEventListener("beforeprint", before);
    return () => window.removeEventListener("beforeprint", before);
  }, [ready]);
  return (
    <div
      className="gis-map"
      data-testid="map-canvas"
      data-ready={ready}
      data-scope="damascus-rif"
      data-labels={labels}
      data-place={place || undefined}
      data-identified={identifiedTitle || undefined}
      style={
        print
          ? ({
              "--gis-map-width": `${print.width}px`,
              "--gis-map-height": `${print.height}px`,
              "--gis-print-zoom": print.zoom,
            } as CSSProperties)
          : undefined
      }
    >
      <div ref={container} className="gis-map-inner" aria-label={t("map.canvas")} />
      {/* Printed page only: north, the scale bar and the credits */}
      <div
        className="gis-print-north"
        aria-hidden="true"
        style={{ transform: `rotate(${-(print?.bearing ?? 0)}deg)` }}
      >
        <span>↑</span>
        <span>{t("print.north")}</span>
      </div>
      <div className="gis-print-footer" data-testid="print-footer">
        {print && (
          <span className="gis-print-scale">
            <span className="gis-print-bar" style={{ width: `${print.bar}px` }} />
            <span>{print.distance}</span>
          </span>
        )}
        <span dir="ltr">{print?.credits}</span>
      </div>
      {(sketch || snapBadge) && (
        <div className="gis-readout gis-no-print flex items-center gap-2">
          {sketch && (
            <div className="glass-pill rounded-full px-3 py-1" data-testid="measure-readout">
              <MeasurementSummary geometry={sketch} inline />
            </div>
          )}
          {snapBadge && (
            <div
              data-testid="snap-badge"
              className="rounded-full border border-primary/40 bg-surface-raised/95 px-2.5 py-1 text-xs font-bold text-primary-strong shadow-sm dark:shadow-none"
            >
              {snapBadge.kind === "ortho"
                ? t("snapping.badge.ortho", { angle: snapBadge.angleDeg ?? 0 })
                : t(`snapping.badge.${snapBadge.kind}`)}
            </div>
          )}
        </div>
      )}
      {(() => {
        const legendGroups = buildThematicLegend(
          props.layers,
          props.hiddenLayers ?? [],
          props.features,
        );
        if (legendGroups.length === 0) return null;
        return (
          <aside
            data-testid="thematic-legend"
            aria-label={t("layers.symbology.legendTitle")}
            className="gis-thematic-legend gis-no-print solid-panel rounded-xl border border-line/80 shadow-lg dark:shadow-none text-xs"
          >
            <button
              type="button"
              data-testid="thematic-legend-toggle"
              aria-expanded={!legendCollapsed}
              aria-label={t(
                legendCollapsed
                  ? "layers.symbology.expandLegend"
                  : "layers.symbology.collapseLegend",
              )}
              onClick={() => setLegendCollapsed((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-start font-bold text-ink"
            >
              <span className="truncate text-xs">{t("layers.symbology.legendTitle")}</span>
              {legendCollapsed ? (
                <ChevronUp className="size-3.5 shrink-0 text-ink-muted" />
              ) : (
                <ChevronDown className="size-3.5 shrink-0 text-ink-muted" />
              )}
            </button>
            {!legendCollapsed && (
              <div className="max-h-44 overflow-y-auto border-t border-line/50 px-2.5 py-2 space-y-2">
                {legendGroups.map((group) => (
                  <div key={group.layerId} className="space-y-1">
                    <div className="flex items-center justify-between gap-1 text-xs font-bold text-ink-muted">
                      <span className="truncate">{layerName(group.layerName, t)}</span>
                      <span dir="ltr" className="shrink-0 font-mono text-[10px] text-ink-faint">
                        {group.colorBy}
                      </span>
                    </div>
                    <ul className="space-y-1">
                      {group.entries.map((entry) => {
                        const hatchBg = hatchCssPreview(entry.hatch, entry.color);
                        return (
                          <li
                            key={`${group.layerId}:${entry.value}`}
                            className="flex items-center gap-1.5 text-xs text-ink"
                          >
                            <span
                              className="relative size-3.5 shrink-0 rounded border border-black/20 overflow-hidden bg-surface-elevated"
                              aria-hidden="true"
                            >
                              <span
                                className="absolute inset-0"
                                style={{ backgroundColor: entry.color, opacity: 0.7 }}
                              />
                              {hatchBg && (
                                <span
                                  className="absolute inset-0"
                                  style={{
                                    backgroundImage: hatchBg,
                                    backgroundSize:
                                      entry.hatch === "dots" || entry.hatch === "grid"
                                        ? "6px 6px"
                                        : undefined,
                                  }}
                                />
                              )}
                            </span>
                            <span className="truncate flex-1">{entry.label}</span>
                            {entry.count > 0 && (
                              <span className="shrink-0 font-mono text-xs text-ink-faint tabular-nums">
                                {entry.count}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </aside>
        );
      })()}
      {!ready && !failed && (
        <p className="gis-map-message" role="status">
          {t("map.loading")}
        </p>
      )}
      {failed && (
        <div className="gis-map-message" role="alert">
          <p>{t("map.sourceFailed")}</p>
          <button
            type="button"
            onClick={() => {
              setRetry((n) => n + 1);
            }}
          >
            {t("map.retry")}
          </button>
        </div>
      )}
    </div>
  );
});
