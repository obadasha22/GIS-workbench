import type { ListingPin, ListingShape } from "@damascus/shared";
import { Legend } from "@damascus/ui";
import type { FeatureCollection, Geometry, Point } from "geojson";
import {
  type FilterSpecification,
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  type SymbolLayerSpecification,
} from "maplibre-gl";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { catalogCodes, catalogColor, catalogLabel, formatMoney } from "../lib/format";
import {
  loadWhenZoomed,
  loadBasemapStyle,
  REGION_BBOX,
  registerBasemapProtocol,
  START_BBOX,
} from "./basemap";
import MiniCard from "./MiniCard";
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
};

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

const PIN_COLOR = "#ffffff";
const PIN_ACTIVE = "#0f172a";
const CLUSTER_COLOR = "#1C6B4C";
const EMPTY: FeatureCollection<Point> = { type: "FeatureCollection", features: [] };
const NO_SHAPES: FeatureCollection<Geometry> = { type: "FeatureCollection", features: [] };
/** The gold of the tokens: the hovered or opened outline. */
const GOLD = "#E8B53A";
const OTHER_OWNER = "#78827D";
/** Below this zoom an outlined listing is a dot as well, so it can be found. */
const DOT_MAX_ZOOM = 13;
const ownerColor = (kind: string) => catalogColor("owner_kind", kind) ?? OTHER_OWNER;
const SELECTABLE = ["pin-prices", "pin-prices-active", "shape-fill", "shape-dots"];

/** A rounded pill drawn once and stretched around each price (MapLibre's icon-text-fit). */
function pillImage(fill: string, stroke: string) {
  const ratio = 2;
  const size = 24 * ratio;
  const radius = 10 * ratio;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  context.fillStyle = fill;
  context.strokeStyle = stroke;
  context.lineWidth = ratio;
  context.beginPath();
  context.roundRect(ratio, ratio, size - 2 * ratio, size - 2 * ratio, radius - ratio);
  context.fill();
  context.stroke();
  return {
    image: context.getImageData(0, 0, size, size),
    options: {
      pixelRatio: ratio,
      stretchX: [[radius, size - radius]] as [number, number][],
      stretchY: [[radius, size - radius]] as [number, number][],
      // The text sits inside this box; the corners stay round outside the stretched middle.
      content: [6 * ratio, 4 * ratio, size - 6 * ratio, size - 4 * ratio] as [
        number,
        number,
        number,
        number,
      ],
    },
  };
}

// The opened and hovered pins, drawn dark above the rest; the filter is set as they change.
const ACTIVE_NONE: FilterSpecification = ["in", ["get", "id"], ["literal", []]];

function priceLayer(
  id: string,
  filter: FilterSpecification,
  image: string,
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
  } = props;
  const { t, i18n } = useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [moved, setMoved] = useState(false);
  // A view from the URL wins over the first fit to the pins.
  const keepView = useRef(viewFromHash(location.hash) !== null);
  // After flying to a chosen area, the next pins do not move the map when they lie inside it
  // (even while the flight is still on its way).
  const focusedArea = useRef<LngLatBounds | null>(null);
  const handlers = useRef({ onHover, onSelect, onSearchArea });
  handlers.current = { onHover, onSelect, onSearchArea };

  // The map is made once per language (labels and pill prices follow it).
  useEffect(() => {
    let disposed = false;
    let instance: MapLibreMap | undefined;
    const controller = new AbortController();
    setReady(false);
    setMapFailed(false);
    registerBasemapProtocol();
    loadBasemapStyle(i18n.language, controller.signal)
      .then(({ style, deferred }) => {
        if (disposed || !container.current) return;
        style.sources.pins = {
          type: "geojson",
          data: EMPTY,
          cluster: true,
          clusterRadius: 48,
          clusterMaxZoom: 15,
        };
        style.sources.shapes = { type: "geojson", data: NO_SHAPES };
        style.sources.dots = { type: "geojson", data: EMPTY };
        style.layers.push(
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
            paint: { "line-color": ["get", "color"], "line-width": 2 },
          },
          {
            id: "shape-active",
            type: "line",
            source: "shapes",
            filter: ["in", ["get", "id"], ["literal", []]],
            paint: { "line-color": GOLD, "line-width": 4 },
          },
          {
            id: "shape-dots",
            type: "circle",
            source: "dots",
            maxzoom: DOT_MAX_ZOOM,
            paint: {
              "circle-color": ["get", "color"],
              "circle-radius": 7,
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
              "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 50, 26],
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 2,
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
          priceLayer("pin-prices", ["!", ["has", "point_count"]], "pill", PIN_ACTIVE),
          priceLayer("pin-prices-active", ACTIVE_NONE, "pill-active", PIN_COLOR),
        );
        instance = new MapLibreMap({
          container: container.current,
          style,
          ...(viewFromHash(location.hash) ?? { bounds: START_BBOX }),
          maxBounds: REGION_BBOX,
          maxZoom: 19,
          // The credits fold into MapLibre's "i" button at every width.
          attributionControl: { compact: true },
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
        instance.on("moveend", () => {
          if (disposed || location.pathname !== page) return;
          const center = instance!.getCenter();
          const hash = hashFromView(instance!.getZoom(), center.lng, center.lat);
          history.replaceState(history.state, "", `${location.pathname}${location.search}${hash}`);
        });
        // Only a move the user made offers "Search this area"; fitBounds has no event.
        instance.on("movestart", (event) => {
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
          const pill = pillImage(PIN_COLOR, "#cbd5e1");
          const active = pillImage(PIN_ACTIVE, PIN_ACTIVE);
          instance.addImage("pill", pill.image, pill.options);
          instance.addImage("pill-active", active.image, active.options);

          loadWhenZoomed(instance, deferred);
          setReady(true);
        });
        instance.on("error", (event) => {
          if (String(event.error?.message).startsWith("basemap_failed")) setMapFailed(true);
        });
        for (const layer of SELECTABLE) {
          instance.on("click", layer, (event) => {
            const id = event.features?.[0]?.properties?.id as string | undefined;
            if (id) handlers.current.onSelect(id);
          });
          instance.on("mouseenter", layer, (event) => {
            instance!.getCanvas().style.cursor = "pointer";
            handlers.current.onHover((event.features?.[0]?.properties?.id as string) ?? null);
          });
          instance.on("mouseleave", layer, () => {
            instance!.getCanvas().style.cursor = "";
            handlers.current.onHover(null);
          });
        }
        instance.on("click", "pin-clusters", async (event) => {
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
          const hits = instance!.queryRenderedFeatures(event.point, {
            layers: [...SELECTABLE, "pin-clusters"],
          });
          if (hits.length === 0) handlers.current.onSelect(null);
        });
      })
      .catch(() => {
        if (!disposed) setMapFailed(true);
      });
    return () => {
      disposed = true;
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

  // The hovered card and the opened pin are drawn dark above the rest.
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

  // The legend is a small button now, so Escape closes it as well as a second click.
  useEffect(() => {
    if (!legendOpen) return;
    const key = (event: KeyboardEvent) => event.key === "Escape" && setLegendOpen(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [legendOpen]);

  return (
    <div
      className="gis-results-map absolute inset-0"
      data-testid="results-map"
      data-outlines={shapes.length}
      style={
        {
          "--sheet-height":
            sheetHeight === "peek" ? "9rem" : sheetHeight === "half" ? "50svh" : "92svh",
        } as CSSProperties
      }
    >
      <div ref={container} className="h-full w-full" />
      {moved && (
        <button
          type="button"
          onClick={() => {
            const instance = map.current;
            if (!instance) return;
            setMoved(false);
            handlers.current.onSearchArea(viewBox(instance));
          }}
          className="absolute start-1/2 top-3 z-[6] -translate-x-1/2 rounded-full bg-primary px-3.5 py-2 text-xs font-semibold text-white shadow-lg rtl:translate-x-1/2"
        >
          {t("search.searchArea")}
        </button>
      )}
      {(mapFailed || failed) && (
        <p className="absolute inset-x-4 top-4 rounded-lg bg-warn-subtle p-3 text-sm text-warn shadow">
          {t(mapFailed ? "map.failed" : "search.busy")}
        </p>
      )}
      <div className="gis-map-legend absolute start-2 z-[6]">
        {legendOpen && (
          <div className="mb-2 rounded-lg border border-line bg-surface-elevated p-2 shadow-lg">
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
          className="rounded-full border border-line bg-surface-elevated px-2.5 py-1 text-xs font-medium shadow"
        >
          {t("map.legend")}
        </button>
      </div>
      {selected && <MiniCard id={selected} search={search} onClose={() => onSelect(null)} />}
    </div>
  );
}
