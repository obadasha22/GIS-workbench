import type { ListingPin } from "@damascus/shared";
import type { FeatureCollection, Point } from "geojson";
import {
  type FilterSpecification,
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  NavigationControl,
  type SymbolLayerSpecification,
} from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatMoney } from "../lib/format";
import {
  loadWhenZoomed,
  loadBasemapStyle,
  REGION_BBOX,
  registerBasemapProtocol,
  START_BBOX,
} from "./basemap";
import MiniCard from "./MiniCard";

export type ResultsMapProps = {
  pins: ListingPin[];
  failed: boolean;
  hovered: string | null;
  selected: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string | null) => void;
  /** Whether the phone view shows the map (it is resized when shown). */
  visible: boolean;
  search: string;
};

const PIN_COLOR = "#ffffff";
const PIN_ACTIVE = "#0f172a";
const CLUSTER_COLOR = "#4f46e5";
const EMPTY: FeatureCollection<Point> = { type: "FeatureCollection", features: [] };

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
  const { pins, failed, hovered, selected, onHover, onSelect, visible, search } = props;
  const { t, i18n } = useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const handlers = useRef({ onHover, onSelect });
  handlers.current = { onHover, onSelect };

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
        style.layers.push(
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
          bounds: START_BBOX,
          maxBounds: REGION_BBOX,
          maxZoom: 19,
          // Phones fold the credits into MapLibre's "i" button, as the back office does.
          attributionControl: { compact: !matchMedia("(min-width: 768px)").matches },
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
        instance.on("load", () => {
          if (disposed || !instance) return;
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
        for (const layer of ["pin-prices", "pin-prices-active"]) {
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
            layers: ["pin-prices", "pin-prices-active", "pin-clusters"],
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

  // New pins (one request per filter change): redraw and fit the map to them.
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const data: FeatureCollection<Point> = {
      type: "FeatureCollection",
      features: pins.map((pin) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: pin.position },
        properties: {
          id: pin.id,
          label: pin.price ? formatMoney(pin.price, t, i18n.language, true) : t("map.onRequest"),
        },
      })),
    };
    instance.getSource<GeoJSONSource>("pins")?.setData(data);
    if (pins.length === 0) return;
    const bounds = new LngLatBounds();
    for (const pin of pins) bounds.extend(pin.position);
    instance.fitBounds(bounds, { padding: 60, maxZoom: 15, duration: 0 });
  }, [pins, ready, t, i18n.language]);

  // The hovered card and the opened pin are drawn dark above the rest.
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const ids = [hovered, selected].filter((id): id is string => id !== null);
    instance.setFilter("pin-prices-active", ["in", ["get", "id"], ["literal", ids]]);
  }, [hovered, selected, ready]);

  // The phone view hides the map pane; it needs a resize when it shows again.
  useEffect(() => {
    if (visible) map.current?.resize();
  }, [visible]);

  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" />
      {(mapFailed || failed) && (
        <p className="absolute inset-x-4 top-4 rounded-lg bg-warn-subtle p-3 text-sm text-warn shadow">
          {t(mapFailed ? "map.failed" : "search.busy")}
        </p>
      )}
      {selected && <MiniCard id={selected} search={search} onClose={() => onSelect(null)} />}
    </div>
  );
}
