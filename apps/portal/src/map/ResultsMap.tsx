import {
  REGION_BBOX as SEARCH_BBOX,
  type ListingCard,
  type ListingPin,
  type ListingShape,
  namedAreaStyle,
  type NamedAreaOutline,
  type NamedAreaPublic,
  type PublishedBasemapOverride,
  type PublishedFeature,
  type PublishedLayer,
  type PublishedLayerGroup,
} from "@damascus/shared";
import type { i18n as I18n } from "i18next";
import { Legend } from "@damascus/ui";
import type { FeatureCollection, Geometry, Point } from "geojson";
import {
  type ExpressionSpecification,
  type FilterSpecification,
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  type LayerSpecification,
  Popup,
  type SymbolLayerSpecification,
} from "maplibre-gl";
import { Check, Maximize2, Minimize2, PenLine, X } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { catalogCodes, catalogColor, catalogLabel, formatMoney, formatNumber } from "../lib/format";
import {
  basemapPaint,
  loadWhenZoomed,
  loadBasemapStyle,
  ownerCredit,
  REGION_BBOX,
  registerBasemapProtocol,
  START_BBOX,
} from "./basemap";
import {
  CLEAR_ZONE_LAYER_ID,
  CLEAR_ZONE_SOURCE_ID,
  applyPublishedBasemapOverrides,
  findClearZoneBeforeLayerId,
  resolveBasemapLandColor,
  snapshotBaseBuildingFilters,
} from "./basemap-overrides";
import {
  ROUTE_ARROW_IMAGE_ID,
  TEAM_CORRIDORS_SOURCE_ID,
  TEAM_INTERACTIVE_LAYERS,
  TEAM_ROUTES_SOURCE_ID,
  TEAM_SOURCE_ID,
  buildPortalTeamData,
  buildTeamFeatureCardData,
  createHatchPatternImage,
  createRouteArrowImage,
  hatchPatternId,
} from "./portal-layers";
import { useAreaName } from "../lib/areas";
import HoverCard, { useHoverListing } from "./HoverCard";
import MiniCard from "./MiniCard";
import { tagFill } from "./tag-color";
import { hashFromView, viewFromHash } from "./view-hash";

export type ResultsMapProps = {
  pins: ListingPin[];
  /** Outlines of the listings with a published parcel; their pins become dots below zoom 13. */
  shapes: ListingShape[];
  failed: boolean;
  hovered: string | null;
  selected: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string | null) => void;
  /** The box of the button after a move the user made; four decimals. */
  onSearchArea: (bbox: [number, number, number, number]) => void;
  /** A box from the URL: the map shows it and stops fitting itself to the pins. */
  searchArea: boolean;
  /** Whether the phone view shows the map (it is resized when shown). */
  visible: boolean;
  /** The phone results sheet's height, so the legend button stays above it. */
  sheetHeight: "peek" | "half" | "full";
  search: string;
  /** A place chosen in the search box: the map flies there and marks it for a moment. */
  focus?: PlaceFocus | null;
  /** The list page's cards: a hovered pin among them needs no request for its hover card. */
  cards?: ListingCard[];
  /** The drawn search area from the URL (a closed ring), shown dashed. */
  polygon?: [number, number][];
  /** A finished drawing: a closed ring inside the search region. */
  onPolygon?: (ring: [number, number][]) => void;
  /** Drawing starts: on phones the page lowers the results sheet so the map is free. */
  onDrawStart?: () => void;
  /** The named areas the team drew, in the style the team chose; a click shows their card. */
  namedAreas?: NamedAreaPublic[];
  /** Published layer groups returned for this member. */
  teamGroups?: PublishedLayerGroup[];
  /**
   * The team map layers shown to members: buildings, zoning hatches/thematics, route corridors,
   * areas, and other shapes; a click shows a shape's card.
   */
  teamLayers?: PublishedLayer[];
  /** Layer IDs currently toggled off by the member in ClientLayerPanel. */
  hiddenTeamLayerIds?: ReadonlySet<string>;
  /** Published non-destructive basemap overrides (hide_building, clear_zone). */
  basemapOverrides?: PublishedBasemapOverride[];
  /** Access-package-gated ClientLayerPanel rendered inside the map tools container. */
  layerPanel?: ReactNode;
};

/** The API takes a ring of at most 100 positions, the first repeated last. */
const DRAW_MAX_POINTS = 99;
/** A click this close to the first point (in pixels) closes the shape. */
const CLOSE_PX = 12;
const roundPosition = ([lon, lat]: [number, number]): [number, number] => {
  const [west, south, east, north] = SEARCH_BBOX;
  const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
  const five = (value: number) => Math.round(value * 100_000) / 100_000;
  return [five(clamp(lon, west, east)), five(clamp(lat, south, north))];
};

/** How long the pointer rests on a tag, dot or outline before its card shows. */
const HOVER_DELAY_MS = 200;

export type PlaceFocus = {
  /** A new key for each choice, so choosing the same place again flies again. */
  key: number;
  point: [number, number];
  /** An area's frame; without it the map centres on the point at `zoom`. */
  bbox?: [number, number, number, number];
  zoom?: number;
  /** After the flight, search the visible map exactly like "Search this area". */
  searchArea: boolean;
};

const round = (value: number) => Math.round(value * 10_000) / 10_000;
/** The visible map as a search box, four decimals. */
function viewBox(instance: MapLibreMap): [number, number, number, number] {
  const box = instance.getBounds();
  return [round(box.getWest()), round(box.getSouth()), round(box.getEast()), round(box.getNorth())];
}
/** On phones the results sheet covers the lower half of the map. */
const sheetCover = (instance: MapLibreMap) =>
  matchMedia("(max-width: 1023px)").matches ? instance.getContainer().clientHeight / 2 : 0;

/** Text on the tags: white on the owner colours and Ridge Blue active tag. */
const TAG_TEXT = "#ffffff";
const INK = "#14305E";
const CLUSTER_COLOR = "#037E87";
const EMPTY: FeatureCollection<Point> = { type: "FeatureCollection", features: [] };
const NO_SHAPES: FeatureCollection<Geometry> = { type: "FeatureCollection", features: [] };
/** Brandkit Ridge Blue: the hovered or opened outline and active price tag. */
const GOLD = "#4A7BB7";
const OTHER_OWNER = "#78827D";
/** Below this zoom an outlined listing is a dot as well, so it can be found. */
const DOT_MAX_ZOOM = 13;
const ownerColor = (kind: string) => catalogColor("owner_kind", kind) ?? OTHER_OWNER;
const SELECTABLE = ["pin-prices", "pin-prices-active", "shape-fill", "shape-dots"];
/** Named areas show from this zoom, where a development's outline is big enough to read. */
const NAMED_MIN_ZOOM = 12;
/** One outline layer per line style; line dashes cannot change from one area to the next. */
const NAMED_OUTLINES: [NamedAreaOutline, number[] | null][] = [
  ["solid", null],
  ["dashed", [3, 2]],
  ["dotted", [0.1, 2]],
];
const NAMED_LAYERS = ["named-fill", ...NAMED_OUTLINES.map(([outline]) => `named-${outline}`)];

/** A size line: square metres and dunums. */
function sizeText(squareMetres: number, i18n: I18n) {
  return [
    `${formatNumber(squareMetres, i18n.language)} ${i18n.t("map.namedArea.squareMeters")}`,
    `${formatNumber(squareMetres / 1000, i18n.language)} ${i18n.t("map.namedArea.dunums")}`,
  ].join(" · ");
}

/** A route's length line in metres or kilometres. */
function lengthText(lengthMeters: number, i18n: I18n) {
  if (lengthMeters >= 1000) {
    return i18n.t("map.teamLayer.lengthKm", {
      value: formatNumber(lengthMeters / 1000, i18n.language, { maximumFractionDigits: 1 }),
    });
  }
  return i18n.t("map.teamLayer.lengthMeters", {
    value: formatNumber(lengthMeters, i18n.language),
  });
}

/** A team shape's card: name, layer, floors/use, Karney/server area or route metrics, and opted-in fields. */
function teamShapeCard(layer: PublishedLayer, shape: PublishedFeature, i18n: I18n) {
  const data = buildTeamFeatureCardData(layer, shape, i18n.language);
  const card = document.createElement("div");
  card.className = "named-area-card";
  const building = [
    data.floors === null ? null : i18n.t("map.teamLayer.floors", { count: data.floors }),
    data.use === null ? null : i18n.t(`map.teamLayer.uses.${data.use}`),
  ].filter(Boolean);
  const routeParts = [
    data.lengthMeters !== null && data.lengthMeters > 0
      ? lengthText(data.lengthMeters, i18n)
      : null,
    data.roadWidthMeters !== null
      ? i18n.t("map.teamLayer.roadWidth", {
          value: formatNumber(data.roadWidthMeters, i18n.language, { maximumFractionDigits: 1 }),
        })
      : null,
  ].filter(Boolean);
  const lines = [
    data.title,
    data.layerName,
    building.length ? building.join(" · ") : null,
    data.areaSqM !== null ? sizeText(data.areaSqM, i18n) : null,
    routeParts.length ? routeParts.join(" · ") : null,
  ];
  lines.forEach((text, index) => {
    if (!text) return;
    const line = document.createElement(index === 0 ? "strong" : "span");
    line.textContent = text;
    line.setAttribute("dir", "auto");
    card.append(line);
  });

  if (data.attributes.length > 0) {
    const list = document.createElement("dl");
    list.className = "team-card-attrs";
    for (const attr of data.attributes) {
      const row = document.createElement("div");
      row.className = "team-card-attr-row";
      const dt = document.createElement("dt");
      dt.textContent = attr.label;
      dt.setAttribute("dir", "auto");
      const dd = document.createElement("dd");
      dd.textContent =
        typeof attr.value === "boolean"
          ? i18n.t(attr.value ? "map.teamLayer.boolYes" : "map.teamLayer.boolNo")
          : typeof attr.value === "number"
            ? formatNumber(attr.value, i18n.language, { maximumFractionDigits: 3 })
            : String(attr.value);
      dd.setAttribute("dir", "auto");
      row.append(dt, dd);
      list.append(row);
    }
    card.append(list);
  }

  return card;
}

/** A named area's card: its name, what it is and its size; text only. */
function namedAreaCard(area: NamedAreaPublic, name: string, i18n: I18n) {
  const card = document.createElement("div");
  card.className = "named-area-card";
  const title = document.createElement("strong");
  title.textContent = name;
  const kind = document.createElement("span");
  kind.textContent = i18n.t(`places.kinds.${area.kind}`);
  const size = document.createElement("span");
  size.textContent = sizeText(area.area, i18n);
  card.append(title, kind, size);
  for (const child of card.children) child.setAttribute("dir", "auto");
  return card;
}
const NO_AREAS: NamedAreaPublic[] = [];
const NO_GROUPS: PublishedLayerGroup[] = [];
const NO_LAYERS: PublishedLayer[] = [];
const NO_OVERRIDES: PublishedBasemapOverride[] = [];
const EMPTY_HIDDEN: ReadonlySet<string> = new Set();

/**
 * A price tag: a rounded pill with a small tail whose tip marks the exact spot. It is drawn
 * once per fill colour and stretched around each price (MapLibre's icon-text-fit); the two
 * stretch zones beside the tail keep it centred and unstretched.
 */
const TAG = { width: 40, height: 30, bottom: 23, radius: 2, tail: 5, tip: 29 } as const;
/** The tail below the text box, in ems of the 13 px price, so the tip sits on the point. */
const TAG_LIFT = -(TAG.tip - (TAG.bottom - 4)) / 13;
function tagImage(fill: string) {
  const ratio = 2;
  const { width, height, bottom, radius: r, tail, tip } = TAG;
  const middle = width / 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const context = canvas.getContext("2d")!;
  context.scale(ratio, ratio);
  context.beginPath();
  context.moveTo(r + 1, 1);
  context.arcTo(width - 1, 1, width - 1, bottom, r);
  context.arcTo(width - 1, bottom, 1, bottom, r);
  context.lineTo(middle + tail, bottom);
  context.lineTo(middle, tip);
  context.lineTo(middle - tail, bottom);
  context.arcTo(1, bottom, 1, 1, r);
  context.arcTo(1, 1, width - 1, 1, r);
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  context.lineWidth = 1.5;
  context.strokeStyle = "#ffffff";
  context.stroke();
  const px = (value: number) => value * ratio;
  return {
    image: context.getImageData(0, 0, canvas.width, canvas.height),
    options: {
      pixelRatio: ratio,
      stretchX: [
        [px(r + 1), px(middle - tail - 1)],
        [px(middle + tail + 1), px(width - r - 1)],
      ] as [number, number][],
      stretchY: [[px(r + 1), px(bottom - r)]] as [number, number][],
      // The text sits inside this box; the corners and the tail stay outside it.
      content: [px(7), px(4), px(width - 7), px(bottom - 4)] as [number, number, number, number],
    },
  };
}
const TAG_PREFIX = "tag:";
const tagId = (ownerKind: string) => `${TAG_PREFIX}${tagFill(ownerColor(ownerKind))}`;
/** One tag image per owner colour, drawn the first time a pin needs it. */
function addTag(instance: MapLibreMap, id: string) {
  if (instance.hasImage(id)) return;
  const tag = tagImage(id.slice(TAG_PREFIX.length));
  instance.addImage(id, tag.image, tag.options);
}

// The opened and hovered tags, drawn gold above the rest; the filter is set as they change.
const ACTIVE_NONE: FilterSpecification = ["in", ["get", "id"], ["literal", []]];

function priceLayer(
  id: string,
  filter: FilterSpecification,
  image: string | ExpressionSpecification,
  color: string,
): SymbolLayerSpecification {
  return {
    id,
    type: "symbol",
    source: "pins",
    filter,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 13,
      "text-anchor": "bottom",
      "text-offset": [0, TAG_LIFT],
      "icon-image": image,
      "icon-text-fit": "both",
      "icon-allow-overlap": true,
      "text-allow-overlap": true,
    },
    paint: { "text-color": color },
  };
}

export default function ResultsMap(props: ResultsMapProps) {
  const {
    pins,
    shapes,
    failed,
    hovered,
    selected,
    onHover,
    onSelect,
    onSearchArea,
    searchArea,
    visible,
    sheetHeight,
    search,
    focus,
    cards = [],
    polygon,
    onPolygon,
    onDrawStart,
    namedAreas = NO_AREAS,
    teamGroups = NO_GROUPS,
    teamLayers = NO_LAYERS,
    hiddenTeamLayerIds = EMPTY_HIDDEN,
    basemapOverrides = NO_OVERRIDES,
    layerPanel,
  } = props;
  const { t, i18n } = useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [mapZoom, setMapZoom] = useState<number>(12);
  const [mapFailed, setMapFailed] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [moved, setMoved] = useState(false);
  const baseBuildingFilters = useRef<Map<string, FilterSpecification | undefined>>(new Map());
  // A view from the URL wins over the first fit to the pins.
  const keepView = useRef(viewFromHash(location.hash) !== null);
  // After flying to a chosen area, the next pins do not move the map when they lie inside it
  // (even while the flight is still on its way).
  const focusedArea = useRef<LngLatBounds | null>(null);
  // The hover card: desktop pointers only, after a short rest on one listing.
  const [hoverAt, setHoverAt] = useState<{ id: string; x: number; y: number } | null>(null);
  const hoverListing = useHoverListing(hoverAt?.id ?? null, cards);
  const areaName = useAreaName(i18n.language);
  // Draw to search: the points so far, and where the pointer is for the next edge.
  const [drawing, setDrawing] = useState(false);
  const [draft, setDraft] = useState<[number, number][]>([]);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const drawingRef = useRef(false);
  drawingRef.current = drawing;
  // The points as clicked, ahead of the next render (two quick clicks both count).
  const draftRef = useRef<[number, number][]>([]);
  const namedRef = useRef(namedAreas);
  namedRef.current = namedAreas;
  const teamRef = useRef(teamLayers);
  teamRef.current = teamLayers;
  const areaCard = useRef<Popup | null>(null);
  const handlers = useRef({ onHover, onSelect, onSearchArea, onPolygon });
  handlers.current = { onHover, onSelect, onSearchArea, onPolygon };
  const finishRef = useRef<() => void>(() => undefined);
  // Full screen: the map covers the header, search rows and list (CSS alone, as on iPhone
  // Safari), and also uses the browser's Fullscreen API where it exists.
  const [full, setFull] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // The map is made once per language (labels and pill prices follow it).
  useEffect(() => {
    let disposed = false;
    let instance: MapLibreMap | undefined;
    let stopClearZoneTheme: MutationObserver | undefined;
    const controller = new AbortController();
    setReady(false);
    setMapFailed(false);
    registerBasemapProtocol();
    loadBasemapStyle(i18n.language, controller.signal)
      .then(({ style, deferred }) => {
        if (disposed || !container.current) return;
        // Snapshot original filters on openmaptiles building layers before applying overrides.
        baseBuildingFilters.current = snapshotBaseBuildingFilters(style.layers);
        const clearZoneBefore = findClearZoneBeforeLayerId(style.layers);
        const isDark = document.documentElement.classList.contains("dark");
        const clearZoneLayer: LayerSpecification = {
          id: CLEAR_ZONE_LAYER_ID,
          type: "fill",
          source: CLEAR_ZONE_SOURCE_ID,
          paint: {
            "fill-color": resolveBasemapLandColor(style, isDark),
            "fill-opacity": 1,
          },
        };
        style.sources[CLEAR_ZONE_SOURCE_ID] = { type: "geojson", data: NO_SHAPES };
        if (clearZoneBefore) {
          const insertIdx = style.layers.findIndex((l) => l.id === clearZoneBefore);
          if (insertIdx >= 0) style.layers.splice(insertIdx, 0, clearZoneLayer);
          else style.layers.push(clearZoneLayer);
        } else {
          style.layers.push(clearZoneLayer);
        }

        style.sources.pins = {
          type: "geojson",
          data: EMPTY,
          cluster: true,
          clusterRadius: 48,
          clusterMaxZoom: 15,
        };
        style.sources.shapes = { type: "geojson", data: NO_SHAPES };
        style.sources.dots = { type: "geojson", data: EMPTY };
        style.sources.area = { type: "geojson", data: NO_SHAPES };
        style.sources.draft = { type: "geojson", data: NO_SHAPES };
        style.sources.named = { type: "geojson", data: NO_SHAPES };
        style.sources["named-labels"] = { type: "geojson", data: EMPTY };
        style.sources[TEAM_SOURCE_ID] = { type: "geojson", data: NO_SHAPES };
        style.sources[TEAM_CORRIDORS_SOURCE_ID] = { type: "geojson", data: NO_SHAPES };
        style.sources[TEAM_ROUTES_SOURCE_ID] = { type: "geojson", data: NO_SHAPES };

        const defaultBuildingFill = basemapPaint(style, "building", "fill-color", "#ddd7cd");
        const defaultBuildingOutline = basemapPaint(
          style,
          "building",
          "fill-outline-color",
          "#c5beb2",
        );

        style.layers.push(
          // Named areas, under everything else; pins win over their names where they meet.
          {
            id: "named-fill",
            type: "fill",
            source: "named",
            minzoom: NAMED_MIN_ZOOM,
            paint: { "fill-color": ["get", "color"], "fill-opacity": ["get", "fill"] },
          },
          ...NAMED_OUTLINES.map(([outline, dash]): LayerSpecification => ({
            id: `named-${outline}`,
            type: "line",
            source: "named",
            minzoom: NAMED_MIN_ZOOM,
            filter: ["==", ["get", "outline"], outline],
            layout: { "line-cap": outline === "dotted" ? "round" : "butt" },
            paint: {
              "line-color": ["get", "color"],
              "line-width": ["get", "width"],
              ...(dash ? { "line-dasharray": dash } : {}),
            },
          })),
          {
            id: "named-label",
            type: "symbol",
            source: "named-labels",
            minzoom: NAMED_MIN_ZOOM,
            layout: {
              "text-field": ["get", "name"],
              "text-font": ["Noto Sans Bold"],
              "text-size": 12,
              "text-max-width": 8,
            },
            filter: ["get", "label"],
            paint: {
              "text-color": ["get", "color"],
              "text-halo-color": "#ffffff",
              "text-halo-width": 1.5,
            },
          },
          // Published team GIS layers (zIndex-ordered, styled, thematic, hatches, route corridors).
          {
            id: "team-fill",
            type: "fill",
            source: TEAM_SOURCE_ID,
            filter: ["all", ["==", ["geometry-type"], "Polygon"], ["!", ["has", "height"]]],
            layout: { "fill-sort-key": ["get", "sortKey"] },
            paint: {
              "fill-color": ["get", "color"],
              "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.22],
            },
          },
          {
            id: "team-hatch",
            type: "fill",
            source: TEAM_SOURCE_ID,
            filter: [
              "all",
              ["==", ["geometry-type"], "Polygon"],
              ["!", ["has", "height"]],
              ["has", "hatchImage"],
            ],
            layout: { "fill-sort-key": ["get", "sortKey"] },
            paint: {
              "fill-pattern": ["get", "hatchImage"],
              "fill-opacity": ["coalesce", ["get", "hatchOpacity"], 0.65],
            },
          },
          {
            id: "team-corridor-fill",
            type: "fill",
            source: TEAM_CORRIDORS_SOURCE_ID,
            layout: { "fill-sort-key": ["get", "sortKey"] },
            paint: {
              "fill-color": ["get", "color"],
              "fill-opacity": ["coalesce", ["get", "fillOpacity"], 0.45],
            },
          },
          {
            id: "team-corridor-outline",
            type: "line",
            source: TEAM_CORRIDORS_SOURCE_ID,
            filter: ["!=", ["coalesce", ["get", "outlineStyle"], "solid"], "none"],
            layout: { "line-sort-key": ["get", "sortKey"] },
            paint: {
              "line-color": ["coalesce", ["get", "outlineColor"], ["get", "color"]],
              "line-width": ["coalesce", ["get", "outlineWidth"], 1.5],
            },
          },
          {
            id: "team-lines-solid",
            type: "line",
            source: TEAM_SOURCE_ID,
            filter: [
              "all",
              ["!=", ["geometry-type"], "Point"],
              ["!", ["has", "height"]],
              ["==", ["coalesce", ["get", "outlineStyle"], "solid"], "solid"],
            ],
            layout: { "line-sort-key": ["get", "sortKey"] },
            paint: {
              "line-color": ["coalesce", ["get", "outlineColor"], ["get", "color"]],
              "line-width": ["coalesce", ["get", "outlineWidth"], 1.5],
            },
          },
          {
            id: "team-lines-dashed",
            type: "line",
            source: TEAM_SOURCE_ID,
            filter: [
              "all",
              ["!=", ["geometry-type"], "Point"],
              ["!", ["has", "height"]],
              ["==", ["get", "outlineStyle"], "dashed"],
            ],
            layout: { "line-sort-key": ["get", "sortKey"] },
            paint: {
              "line-color": ["coalesce", ["get", "outlineColor"], ["get", "color"]],
              "line-width": ["coalesce", ["get", "outlineWidth"], 1.5],
              "line-dasharray": [4, 2.5],
            },
          },
          {
            id: "team-lines-dotted",
            type: "line",
            source: TEAM_SOURCE_ID,
            filter: [
              "all",
              ["!=", ["geometry-type"], "Point"],
              ["!", ["has", "height"]],
              ["==", ["get", "outlineStyle"], "dotted"],
            ],
            layout: { "line-cap": "round", "line-sort-key": ["get", "sortKey"] },
            paint: {
              "line-color": ["coalesce", ["get", "outlineColor"], ["get", "color"]],
              "line-width": ["coalesce", ["get", "outlineWidth"], 1.5],
              "line-dasharray": [0.2, 2.2],
            },
          },
          {
            id: "team-routes-centerline",
            type: "line",
            source: TEAM_ROUTES_SOURCE_ID,
            layout: { "line-sort-key": ["get", "sortKey"] },
            paint: {
              "line-color": "#ffffff",
              "line-opacity": 0.85,
              "line-width": 1.5,
              "line-dasharray": [3, 3],
            },
          },
          {
            id: "team-routes-arrows",
            type: "symbol",
            source: TEAM_ROUTES_SOURCE_ID,
            filter: ["==", ["get", "direction"], "oneway"],
            layout: {
              "symbol-placement": "line",
              "symbol-spacing": 64,
              "icon-image": ROUTE_ARROW_IMAGE_ID,
              "icon-rotation-alignment": "map",
              "icon-allow-overlap": true,
              "icon-ignore-placement": true,
            },
          },
          // Team buildings: basemap look by default, or custom buildingColor when configured.
          {
            id: "team-buildings-shadow",
            type: "fill",
            source: TEAM_SOURCE_ID,
            filter: ["has", "height"],
            layout: { "fill-sort-key": ["get", "sortKey"] },
            paint: {
              "fill-color": basemapPaint(
                style,
                "building-shadow",
                "fill-color",
                "rgba(90,80,65,0.18)",
              ),
              "fill-translate": [1.5, 1.5],
              "fill-translate-anchor": "map",
            },
          } as LayerSpecification,
          {
            id: "team-buildings",
            type: "fill",
            source: TEAM_SOURCE_ID,
            filter: ["has", "height"],
            layout: { "fill-sort-key": ["get", "sortKey"] },
            paint: {
              "fill-color": ["coalesce", ["get", "buildingColor"], defaultBuildingFill],
              "fill-outline-color": [
                "coalesce",
                ["get", "buildingOutline"],
                defaultBuildingOutline,
              ],
              "fill-opacity": ["coalesce", ["get", "fillOpacity"], 1],
            },
          } as LayerSpecification,
          {
            id: "team-points",
            type: "circle",
            source: TEAM_SOURCE_ID,
            filter: ["==", ["geometry-type"], "Point"],
            layout: { "circle-sort-key": ["get", "sortKey"] },
            paint: {
              "circle-color": ["get", "color"],
              "circle-radius": 5,
              "circle-stroke-color": ["coalesce", ["get", "outlineColor"], "#ffffff"],
              "circle-stroke-width": ["coalesce", ["get", "outlineWidth"], 1.5],
            },
          },
          {
            id: "team-label",
            type: "symbol",
            source: TEAM_SOURCE_ID,
            filter: ["!=", ["get", "name"], ""],
            layout: {
              "text-field": ["get", "name"],
              "text-font": ["Noto Sans Bold"],
              "text-size": 11,
              "text-max-width": 8,
              "symbol-sort-key": ["get", "sortKey"],
            },
            paint: {
              "text-color": "#1e293b",
              "text-halo-color": "#ffffff",
              "text-halo-width": 1.5,
            },
          },
          {
            id: "team-route-label",
            type: "symbol",
            source: TEAM_ROUTES_SOURCE_ID,
            filter: ["!=", ["get", "name"], ""],
            layout: {
              "symbol-placement": "line",
              "text-field": ["get", "name"],
              "text-font": ["Noto Sans Bold"],
              "text-size": 11,
              "text-max-angle": 35,
            },
            paint: {
              "text-color": "#1e293b",
              "text-halo-color": "#ffffff",
              "text-halo-width": 1.5,
            },
          },
          // The drawn search area, under the listings.
          {
            id: "area-fill",
            type: "fill",
            source: "area",
            paint: { "fill-color": GOLD, "fill-opacity": 0.08 },
          },
          {
            id: "area-line",
            type: "line",
            source: "area",
            paint: { "line-color": INK, "line-width": 2, "line-dasharray": [2, 1.5] },
          },
          {
            id: "shape-fill",
            type: "fill",
            source: "shapes",
            paint: { "fill-color": ["get", "color"], "fill-opacity": 0.3 },
          },
          {
            id: "shape-line",
            type: "line",
            source: "shapes",
            // Thicker from zoom 14, where a plot's edge is what people look at.
            paint: {
              "line-color": ["get", "color"],
              "line-width": ["interpolate", ["linear"], ["zoom"], 13, 2, 14, 3, 17, 4],
            },
          },
          {
            id: "shape-active",
            type: "line",
            source: "shapes",
            filter: ["in", ["get", "id"], ["literal", []]],
            paint: {
              "line-color": GOLD,
              "line-width": ["interpolate", ["linear"], ["zoom"], 13, 4, 14, 5, 17, 6],
            },
          },
          {
            id: "shape-dots",
            type: "circle",
            source: "dots",
            maxzoom: DOT_MAX_ZOOM,
            paint: {
              "circle-color": ["get", "color"],
              "circle-radius": 8,
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 2,
            },
          },
          {
            id: "pin-clusters",
            type: "circle",
            source: "pins",
            filter: ["has", "point_count"],
            paint: {
              "circle-color": CLUSTER_COLOR,
              "circle-radius": ["step", ["get", "point_count"], 18, 10, 22, 50, 28],
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 3,
            },
          },
          {
            id: "pin-cluster-count",
            type: "symbol",
            source: "pins",
            filter: ["has", "point_count"],
            layout: {
              "text-field": ["get", "point_count_abbreviated"],
              "text-font": ["Noto Sans Bold"],
              "text-size": 13,
              "text-allow-overlap": true,
            },
            paint: { "text-color": "#ffffff" },
          },
          priceLayer("pin-prices", ["!", ["has", "point_count"]], ["get", "tag"], TAG_TEXT),
          priceLayer("pin-prices-active", ACTIVE_NONE, "tag-active", TAG_TEXT),
          // The shape being drawn: its edges, the next edge to the pointer, and its points.
          {
            id: "draft-line",
            type: "line",
            source: "draft",
            filter: ["==", ["geometry-type"], "LineString"],
            paint: { "line-color": INK, "line-width": 2, "line-dasharray": [2, 1.5] },
          },
          {
            id: "draft-points",
            type: "circle",
            source: "draft",
            filter: ["==", ["geometry-type"], "Point"],
            paint: {
              "circle-color": ["case", ["get", "first"], GOLD, "#ffffff"],
              "circle-radius": ["case", ["get", "first"], 7, 5],
              "circle-stroke-color": INK,
              "circle-stroke-width": 2,
            },
          },
        );
        instance = new MapLibreMap({
          container: container.current,
          style,
          ...(viewFromHash(location.hash) ?? { bounds: START_BBOX }),
          maxBounds: REGION_BBOX,
          maxZoom: 22,
          // SAAE first; the credits fold into MapLibre's "i" button at every width.
          attributionControl: { compact: true, customAttribution: ownerCredit(t("map.owner")) },
          dragRotate: false,
          pitchWithRotate: false,
          renderWorldCopies: false,
          locale: { "Map.Title": t("map.title") },
        });
        map.current = instance;
        instance.touchZoomRotate.disableRotation();
        instance.addControl(
          new NavigationControl({ showCompass: false }),
          i18n.language === "ar" ? "top-left" : "top-right",
        );
        // The pill images join the style once it has loaded, so they are not dropped with it.
        // Only while the search page is shown: a late event must not touch another page's URL.
        const page = location.pathname;
        const syncZoom = () => {
          if (disposed || !instance) return;
          const quantized = Math.floor(instance.getZoom() * 2) / 2;
          setMapZoom((prev) => (prev === quantized ? prev : quantized));
        };
        instance.on("zoom", syncZoom);
        instance.on("zoomend", syncZoom);
        instance.on("moveend", () => {
          if (disposed || location.pathname !== page) return;
          const center = instance!.getCenter();
          const hash = hashFromView(instance!.getZoom(), center.lng, center.lat);
          history.replaceState(history.state, "", `${location.pathname}${location.search}${hash}`);
        });
        // Only a move the user made offers "Search this area"; fitBounds has no event.
        // A pointer that can rest on a pin (not a finger): only then do hover cards show.
        const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
        let resting: { id: string; timer: ReturnType<typeof setTimeout> } | null = null;
        const stopHover = () => {
          if (resting) clearTimeout(resting.timer);
          resting = null;
          setHoverAt(null);
        };
        instance.on("movestart", (event) => {
          stopHover();
          const cause = "originalEvent" in event ? event.originalEvent : undefined;
          if (!cause || cause.type === "resize") return;
          setMoved(true);
        });
        instance.on("load", () => {
          if (disposed || !instance) return;
          // MapLibre opens the compact credits at add time; the plan wants the "i" alone.
          instance
            .getContainer()
            .querySelector(".maplibregl-ctrl-attrib")
            ?.classList.remove("maplibregl-compact-show");
          const active = tagImage(GOLD);
          instance.addImage("tag-active", active.image, active.options);
          const arrow = createRouteArrowImage();
          if (arrow && !instance.hasImage(ROUTE_ARROW_IMAGE_ID)) {
            instance.addImage(ROUTE_ARROW_IMAGE_ID, arrow.data, { pixelRatio: arrow.pixelRatio });
          }

          // Re-snapshot runtime openmaptiles building filters before overrides apply.
          baseBuildingFilters.current = snapshotBaseBuildingFilters(
            instance.getStyle().layers,
            (id) => instance!.getFilter(id) as FilterSpecification | undefined,
          );
          stopClearZoneTheme = new MutationObserver(() => {
            if (!instance || disposed || !instance.getLayer(CLEAR_ZONE_LAYER_ID)) return;
            window.requestAnimationFrame(() => {
              if (!instance || disposed || !instance.getLayer(CLEAR_ZONE_LAYER_ID)) return;
              const darkNow = document.documentElement.classList.contains("dark");
              instance.setPaintProperty(
                CLEAR_ZONE_LAYER_ID,
                "fill-color",
                resolveBasemapLandColor(instance, darkNow),
              );
            });
          });
          stopClearZoneTheme.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["class", "data-theme"],
          });

          loadWhenZoomed(instance, deferred);
          syncZoom();
          setReady(true);
        });
        instance.on("error", (event) => {
          if (String(event.error?.message).startsWith("basemap_failed")) setMapFailed(true);
        });
        for (const layer of SELECTABLE) {
          instance.on("click", layer, (event) => {
            const id = event.features?.[0]?.properties?.id as string | undefined;
            if (id && !drawingRef.current) handlers.current.onSelect(id);
          });
          instance.on("mouseenter", layer, (event) => {
            instance!.getCanvas().style.cursor = "pointer";
            handlers.current.onHover((event.features?.[0]?.properties?.id as string) ?? null);
          });
          instance.on("mouseleave", layer, () => {
            instance!.getCanvas().style.cursor = "";
            handlers.current.onHover(null);
            stopHover();
          });
          instance.on("mousemove", layer, (event) => {
            const id = event.features?.[0]?.properties?.id as string | undefined;
            if (!fine || !id || resting?.id === id || drawingRef.current) return;
            stopHover();
            const { x, y } = event.point;
            resting = { id, timer: setTimeout(() => setHoverAt({ id, x, y }), HOVER_DELAY_MS) };
          });
        }
        instance.on("click", "pin-clusters", async (event) => {
          if (drawingRef.current) return;
          const feature = event.features?.[0];
          const source = instance!.getSource<GeoJSONSource>("pins");
          if (!feature || !source || feature.geometry.type !== "Point") return;
          const zoom = await source.getClusterExpansionZoom(
            feature.properties.cluster_id as number,
          );
          instance!.easeTo({ center: feature.geometry.coordinates as [number, number], zoom });
        });
        instance.on(
          "mouseenter",
          "pin-clusters",
          () => (instance!.getCanvas().style.cursor = "pointer"),
        );
        instance.on("mouseleave", "pin-clusters", () => (instance!.getCanvas().style.cursor = ""));
        // A click on the map away from any pin closes the mini card.
        instance.on("click", (event) => {
          if (drawingRef.current) {
            const points = draftRef.current;
            const near = (position: [number, number] | undefined, px: number) => {
              if (!position) return false;
              const screen = instance!.project(position);
              return Math.hypot(screen.x - event.point.x, screen.y - event.point.y) <= px;
            };
            // A click on the first point closes the shape; a second click on the last point
            // (half of a double-click) adds nothing.
            if (points.length >= 3 && near(points[0], CLOSE_PX)) finishRef.current();
            else if (!near(points[points.length - 1], 6)) {
              const next = [...points, roundPosition([event.lngLat.lng, event.lngLat.lat])];
              draftRef.current = next;
              setDraft(next);
              if (next.length >= DRAW_MAX_POINTS) finishRef.current();
            }
            return;
          }
          const hits = instance!.queryRenderedFeatures(event.point, {
            layers: [...SELECTABLE, "pin-clusters"],
          });
          if (hits.length > 0) return;
          handlers.current.onSelect(null);
          // Away from the pins, a team shape or else a named area shows its card.
          areaCard.current?.remove();
          const teamHit = instance!.queryRenderedFeatures(event.point, {
            layers: TEAM_INTERACTIVE_LAYERS.filter((id) => Boolean(instance!.getLayer(id))),
          })[0];
          const shapeId = teamHit?.properties?.id as string | undefined;
          const hitLayerId = teamHit?.properties?.layerId as string | undefined;
          const layer = hitLayerId
            ? teamRef.current.find((l) => l.id === hitLayerId)
            : teamRef.current.find((l) => l.features.some((f) => f.id === shapeId));
          const shape = layer?.features.find((f) => f.id === shapeId);
          const hit = instance!.queryRenderedFeatures(event.point, { layers: NAMED_LAYERS })[0];
          const area = namedRef.current.find((a) => a.id === hit?.properties.id);
          const content =
            layer && shape
              ? teamShapeCard(layer, shape, i18n)
              : area &&
                namedAreaCard(
                  area,
                  i18n.language.startsWith("en") ? area.name.en : area.name.ar,
                  i18n,
                );
          if (!content) return;
          const popup = new Popup({
            maxWidth: "280px",
            focusAfterOpen: false,
            className: "named-area-popup",
          })
            .setLngLat(event.lngLat)
            .setDOMContent(content)
            .addTo(instance!);
          popup
            .getElement()
            ?.querySelector(".maplibregl-popup-close-button")
            ?.setAttribute("aria-label", i18n.t("map.namedArea.close"));
          areaCard.current = popup;
        });
        for (const id of ["named-fill", ...TEAM_INTERACTIVE_LAYERS]) {
          instance.on("mouseenter", id, () => {
            if (!drawingRef.current) instance!.getCanvas().style.cursor = "pointer";
          });
          instance.on("mouseleave", id, () => {
            if (!drawingRef.current) instance!.getCanvas().style.cursor = "";
          });
        }
        instance.on("dblclick", (event) => {
          if (!drawingRef.current) return;
          event.preventDefault();
          finishRef.current();
        });
        instance.on("mousemove", (event) => {
          if (drawingRef.current) setCursor([event.lngLat.lng, event.lngLat.lat]);
        });
      })
      .catch(() => {
        if (!disposed) setMapFailed(true);
      });
    return () => {
      disposed = true;
      stopClearZoneTheme?.disconnect();
      controller.abort();
      instance?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i18n.language]);

  // New pins and outlines (one request each per filter change): redraw and fit the map.
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const outlined = new Set(shapes.map((shape) => shape.listingId));
    for (const pin of pins) addTag(instance, tagId(pin.ownerKind));
    const point = (pin: ListingPin, properties: Record<string, string>) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: pin.position },
      properties: { id: pin.id, ...properties },
    });
    instance.getSource<GeoJSONSource>("pins")?.setData({
      type: "FeatureCollection",
      features: pins
        .filter((pin) => !outlined.has(pin.id))
        .map((pin) =>
          point(pin, {
            tag: tagId(pin.ownerKind),
            label: pin.price
              ? formatMoney(pin.price, t, i18n.language, true)
              : t(pin.offerMethod === "direct" ? "map.onRequest" : "listing.byBid"),
          }),
        ),
    });
    instance.getSource<GeoJSONSource>("dots")?.setData({
      type: "FeatureCollection",
      features: pins
        .filter((pin) => outlined.has(pin.id))
        .map((pin) => point(pin, { color: ownerColor(pin.ownerKind) })),
    });
    instance.getSource<GeoJSONSource>("shapes")?.setData({
      type: "FeatureCollection",
      features: shapes.map((shape) => ({
        type: "Feature",
        geometry: shape.geometry,
        properties: { id: shape.listingId, color: ownerColor(shape.ownerKind) },
      })),
    });
    if (pins.length === 0) return;
    // A box in the URL is the area the user chose; the map stays where it is.
    if (searchArea) return;
    if (keepView.current) {
      keepView.current = false;
      return;
    }
    const area = focusedArea.current;
    focusedArea.current = null;
    if (area && pins.every((pin) => area.contains(pin.position))) return;
    const bounds = new LngLatBounds();
    for (const pin of pins) bounds.extend(pin.position);
    // On phones the results sheet covers the lower half: fit the pins above it.
    const sheet = sheetCover(instance);
    instance.fitBounds(bounds, {
      padding: { top: 60, left: 60, right: 60, bottom: 60 + sheet },
      maxZoom: 15,
      duration: 0,
    });
  }, [pins, shapes, ready, t, i18n.language, searchArea]);

  // The hovered card and the opened pin are drawn gold above the rest.
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const ids = [hovered, selected].filter((id): id is string => id !== null);
    instance.setFilter("pin-prices-active", ["in", ["get", "id"], ["literal", ids]]);
    instance.setFilter("shape-active", ["in", ["get", "id"], ["literal", ids]]);
  }, [hovered, selected, ready]);

  // A chosen place: fly there, mark it, and for a point search the area now in view.
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || !focus) return;
    setMoved(false);
    focusedArea.current = focus.bbox ? LngLatBounds.convert(focus.bbox) : null;
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 900;
    const sheet = sheetCover(instance);
    const arrived = () => {
      if (focus.searchArea) handlers.current.onSearchArea(viewBox(instance));
    };
    instance.once("moveend", arrived);
    if (focus.bbox)
      instance.fitBounds(focus.bbox, {
        padding: { top: 40, left: 40, right: 40, bottom: 40 + sheet },
        maxZoom: 16,
        duration,
      });
    else
      instance.flyTo({
        center: focus.point,
        zoom: focus.zoom ?? 15,
        offset: [0, -sheet / 2],
        duration,
      });
    const element = document.createElement("div");
    element.className = "gis-place-mark";
    element.setAttribute("aria-hidden", "true");
    const marker = new Marker({ element }).setLngLat(focus.point).addTo(instance);
    const timer = setTimeout(() => marker.remove(), 4000);
    return () => {
      instance.off("moveend", arrived);
      clearTimeout(timer);
      marker.remove();
    };
  }, [focus, ready]);

  // Drawing: a crosshair, no double-click zoom (a double-click closes the shape), and Escape
  // stops it. The finished ring goes to the page, which puts it in the URL.
  const cancelDrawing = () => {
    draftRef.current = [];
    setDrawing(false);
    setDraft([]);
    setCursor(null);
  };
  finishRef.current = () => {
    const points = draftRef.current;
    cancelDrawing();
    if (points.length >= 3) handlers.current.onPolygon?.([...points, points[0]!]);
  };
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || !drawing) return;
    instance.doubleClickZoom.disable();
    instance.getCanvas().style.cursor = "crosshair";
    setMoved(false);
    setHoverAt(null);
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      draftRef.current = [];
      setDrawing(false);
      setDraft([]);
      setCursor(null);
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      instance.doubleClickZoom.enable();
      instance.getCanvas().style.cursor = "";
    };
  }, [drawing, ready]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const edges = cursor && draft.length > 0 ? [...draft, cursor] : draft;
    instance.getSource<GeoJSONSource>("draft")?.setData({
      type: "FeatureCollection",
      features: [
        ...(edges.length >= 2
          ? [
              {
                type: "Feature" as const,
                geometry: { type: "LineString" as const, coordinates: edges },
                properties: {},
              },
            ]
          : []),
        ...draft.map((position, i) => ({
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates: position },
          properties: { first: i === 0 },
        })),
      ],
    });
  }, [draft, cursor, ready]);

  // The named areas, labelled in the interface language.
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const en = i18n.language.startsWith("en");
    instance.getSource<GeoJSONSource>("named")?.setData({
      type: "FeatureCollection",
      features: namedAreas.map((area) => {
        const style = namedAreaStyle(area);
        return {
          type: "Feature",
          geometry: area.geometry,
          properties: {
            id: area.id,
            color: style.color,
            fill: style.fill,
            outline: style.outline,
            width: style.width,
          },
        };
      }),
    });
    instance.getSource<GeoJSONSource>("named-labels")?.setData({
      type: "FeatureCollection",
      features: namedAreas.map((area) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: area.label },
        properties: {
          id: area.id,
          name: en ? area.name.en : area.name.ar,
          color: namedAreaStyle(area).color,
          label: namedAreaStyle(area).label,
        },
      })),
    });
  }, [namedAreas, ready, i18n.language]);

  // Published non-destructive basemap overrides (hide_building filter + clear_zone demolition mask).
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    applyPublishedBasemapOverrides(instance, baseBuildingFilters.current, basemapOverrides);
  }, [basemapOverrides, ready]);

  // Published team GIS layers: zIndex ordering, minZoom/maxZoom, hatches, thematic rules, corridors.
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const built = buildPortalTeamData(teamLayers, teamGroups, {
      hiddenLayerIds: hiddenTeamLayerIds,
      zoom: mapZoom,
    });
    for (const { hatch, color } of built.requiredHatches) {
      const id = hatchPatternId(hatch, color);
      if (!id || instance.hasImage(id)) continue;
      const pattern = createHatchPatternImage(hatch, color);
      if (pattern) instance.addImage(id, pattern.data, { pixelRatio: pattern.pixelRatio });
    }
    if (built.hasOnewayRoutes && !instance.hasImage(ROUTE_ARROW_IMAGE_ID)) {
      const arrow = createRouteArrowImage();
      if (arrow) instance.addImage(ROUTE_ARROW_IMAGE_ID, arrow.data, { pixelRatio: arrow.pixelRatio });
    }
    instance.getSource<GeoJSONSource>(TEAM_SOURCE_ID)?.setData(built.main);
    instance.getSource<GeoJSONSource>(TEAM_CORRIDORS_SOURCE_ID)?.setData(built.corridors);
    instance.getSource<GeoJSONSource>(TEAM_ROUTES_SOURCE_ID)?.setData(built.routeLines);
  }, [teamLayers, teamGroups, hiddenTeamLayerIds, mapZoom, ready]);

  // The drawn area from the URL, dashed under the listings.
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    instance.getSource<GeoJSONSource>("area")?.setData({
      type: "FeatureCollection",
      features: polygon
        ? [
            {
              type: "Feature",
              geometry: { type: "Polygon", coordinates: [polygon] },
              properties: {},
            },
          ]
        : [],
    });
  }, [polygon, ready]);

  // The phone view hides the map pane, and the desktop list can be collapsed: the map follows
  // its container's width either way.
  useEffect(() => {
    if (visible) map.current?.resize();
  }, [visible]);

  useEffect(() => {
    const instance = map.current;
    const node = container.current;
    if (!ready || !instance || !node) return;
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(node);
    return () => observer.disconnect();
  }, [ready]);

  const enterFull = () => {
    setFull(true);
    root.current?.requestFullscreen?.().catch(() => undefined);
  };
  const exitFull = () => {
    setFull(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  };
  // Escape leaves full screen unless it is closing the legend or a drawing first; the
  // browser's own exit (its Escape, or a gesture) ends the CSS cover too.
  useEffect(() => {
    if (!full) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !legendOpen && !drawingRef.current) exitFull();
    };
    const change = () => !document.fullscreenElement && setFull(false);
    window.addEventListener("keydown", key);
    document.addEventListener("fullscreenchange", change);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("fullscreenchange", change);
    };
  }, [full, legendOpen]);

  // The legend is a small button now, so Escape closes it as well as a second click.
  useEffect(() => {
    if (!legendOpen) return;
    const key = (event: KeyboardEvent) => event.key === "Escape" && setLegendOpen(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [legendOpen]);

  return (
    <div
      ref={root}
      className={`gis-results-map ${full ? "fixed inset-0 z-50 bg-surface" : "absolute inset-0"}`}
      data-testid="results-map"
      data-outlines={shapes.length}
      data-full={full}
      style={
        {
          "--sheet-height": full
            ? "0px"
            : sheetHeight === "peek"
              ? "9rem"
              : sheetHeight === "half"
                ? "50svh"
                : "92svh",
        } as CSSProperties
      }
    >
      <div ref={container} className="h-full w-full" />
      {/* Map tools: under the zoom buttons on desktop; on phones in the top corner opposite
          them, where the results sheet never reaches. */}
      <div
        className={`absolute start-2.5 top-2.5 z-[7] flex-col items-start gap-2 lg:start-auto lg:end-2.5 lg:top-20 lg:flex lg:items-end ${
          drawing ? "hidden" : "flex"
        }`}
      >
        <button
          type="button"
          aria-pressed={drawing}
          onClick={() => {
            if (drawing) return cancelDrawing();
            setDrawing(true);
            onDrawStart?.();
          }}
          className={`flex items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-sm font-bold shadow dark:shadow-none ${
            drawing
              ? "border-primary bg-primary text-on-primary"
              : "border-line-strong bg-surface-raised text-ink hover:bg-surface"
          }`}
        >
          <PenLine className="size-4" aria-hidden />
          {t("map.draw")}
        </button>
        <button
          type="button"
          aria-pressed={full}
          onClick={() => (full ? exitFull() : enterFull())}
          className="flex items-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-raised px-3 py-1.5 text-sm font-bold text-ink shadow hover:bg-surface dark:shadow-none"
        >
          {full ? (
            <Minimize2 className="size-4" aria-hidden />
          ) : (
            <Maximize2 className="size-4" aria-hidden />
          )}
          {t(full ? "map.fullExit" : "map.full")}
        </button>
        {!drawing && layerPanel}
      </div>
      {drawing && (
        <div
          role="status"
          className="absolute start-1/2 top-3 z-[7] flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-[4px] border border-header-line bg-header py-1.5 ps-3.5 pe-1.5 text-sm font-medium text-on-header shadow-lg dark:shadow-none rtl:translate-x-1/2"
        >
          <span>{t("map.drawHint")}</span>
          <button
            type="button"
            onClick={() => finishRef.current()}
            disabled={draft.length < 3}
            className="flex shrink-0 items-center gap-1 rounded-[2px] bg-primary px-3 py-1 text-sm font-bold text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            <Check className="size-4" aria-hidden />
            {t("map.drawDone")}
          </button>
          <button
            type="button"
            onClick={cancelDrawing}
            className="shrink-0 rounded-[2px] p-1 hover:bg-white/15"
            aria-label={t("map.drawCancel")}
            title={t("map.drawCancel")}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}
      {moved && !drawing && (
        <button
          type="button"
          onClick={() => {
            const instance = map.current;
            if (!instance) return;
            setMoved(false);
            handlers.current.onSearchArea(viewBox(instance));
          }}
          className="absolute start-1/2 top-3 z-[6] -translate-x-1/2 rounded-[4px] border border-primary bg-header px-4 py-1.5 text-sm font-bold text-on-header shadow-lg transition-colors hover:bg-primary dark:shadow-none rtl:translate-x-1/2"
        >
          {t("search.searchArea")}
        </button>
      )}
      {(mapFailed || failed) && (
        <p className="absolute inset-x-4 top-4 rounded-[4px] border border-warn/30 bg-warn-subtle p-3 text-sm font-medium text-warn shadow dark:shadow-none">
          {t(mapFailed ? "map.failed" : "search.busy")}
        </p>
      )}
      <div className="gis-map-legend absolute start-2 z-[6]">
        {legendOpen && (
          <div className="mb-2">
            <Legend
              title={t("map.legend")}
              items={catalogCodes("owner_kind").map((kind) => ({
                label: catalogLabel("owner_kind", kind, i18n.language),
                color: ownerColor(kind),
              }))}
            />
          </div>
        )}
        <button
          type="button"
          aria-expanded={legendOpen}
          onClick={() => setLegendOpen(!legendOpen)}
          className="rounded-[4px] border border-line-strong bg-surface-raised px-3 py-1.5 text-sm font-bold text-ink shadow hover:bg-surface dark:shadow-none"
        >
          {t("map.legend")}
        </button>
      </div>
      {hoverAt && hoverListing && hoverAt.id !== selected && container.current && (
        <HoverCard
          listing={hoverListing}
          point={hoverAt}
          bounds={{
            width: container.current.clientWidth,
            height: container.current.clientHeight,
          }}
          areaName={areaName(hoverListing.adminArea)}
        />
      )}
      {selected && <MiniCard id={selected} search={search} onClose={() => onSelect(null)} />}
    </div>
  );
}
