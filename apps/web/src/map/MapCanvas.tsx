import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  Map,
  NavigationControl,
  ScaleControl,
  FullscreenControl,
  GeolocateControl,
  LngLatBounds,
  setWorkerUrl,
  type GeoJSONSource,
  type StyleSpecification,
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
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import { geometrySchema, type Geometry, type MapFeature, type Layer } from "@damascus/shared";
import { useTranslation } from "react-i18next";
import "maplibre-gl/dist/maplibre-gl.css";
import { countryBoundary, SYRIA_BOUNDS, requireSyria, vertices, normalizeDrawing } from "./spatial";
import type { FeatureCollection, Polygon, MultiPolygon } from "geojson";

setWorkerUrl(workerUrl);
const countryPadding = { top: 24, right: 24, bottom: 105, left: 54 };
export type DrawKind = Geometry["type"] | "Rectangle" | "Circle" | "Freehand";
export interface MapHandle {
  begin(kind: DrawKind, feature?: MapFeature): void;
  geometry(): Geometry;
  cancel(): void;
  home(): void;
  fitFeatures(): void;
  goTo(coordinates: [number, number]): void;
  basemap(source: "vector" | "raster"): void;
  boundaries(visible: boolean): void;
}
type Props = {
  features: MapFeature[];
  layers: Layer[];
  selected: string | null;
  editing: string | null;
  onSelect(id: string): void;
  onCreated(geometry: Geometry): void;
  onReady(ready: boolean): void;
  onError?(message: string): void;
};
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
  const view = useRef<{ center: [number, number]; zoom: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [source, setSource] = useState<"vector" | "raster">("vector");
  const [retry, setRetry] = useState(0);
  const sourceId = "shared-map-features";
  useImperativeHandle(
    ref,
    () => ({
      begin(kind, feature) {
        const d = draw.current;
        if (!d || !ready) throw new Error("map_not_ready");
        d.setMode("static");
        d.clear();
        draftId.current = null;
        if (feature) {
          const result = d.addFeatures([
            {
              type: "Feature",
              id: feature.id,
              geometry: feature.geometry,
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
      },
      home() {
        map.current?.fitBounds(SYRIA_BOUNDS, { padding: countryPadding, duration: 0 });
      },
      fitFeatures() {
        const bounds = new LngLatBounds();
        current.current.features.forEach((feature) =>
          vertices(feature.geometry).forEach((point) => bounds.extend(point)),
        );
        if (!bounds.isEmpty())
          map.current?.fitBounds(bounds, { padding: 60, maxZoom: 17, duration: 0 });
      },
      goTo(coordinates) {
        map.current?.jumpTo({ center: coordinates, zoom: 16 });
      },
      basemap(next) {
        if (map.current) {
          const center = map.current.getCenter();
          view.current = { center: [center.lng, center.lat], zoom: map.current.getZoom() };
        }
        setSource(next);
      },
      boundaries(visible) {
        boundariesVisible.current = visible;
        const m = map.current;
        if (m?.getLayer("syria-governorates"))
          m.setLayoutProperty("syria-governorates", "visibility", visible ? "visible" : "none");
      },
    }),
    [ready],
  );

  useEffect(() => {
    let disposed = false;
    let instance: Map | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let fetchTimeout: ReturnType<typeof setTimeout> | undefined;
    let loaded = false;
    const controller = new AbortController();
    setReady(false);
    setFailed(false);
    current.current.onReady(false);
    async function start() {
      try {
        let style: StyleSpecification;
        if (source === "raster")
          style = {
            version: 8,
            sources: {
              osm: {
                type: "raster",
                tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
                tileSize: 256,
                maxzoom: 19,
                attribution:
                  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
              },
            },
            layers: [{ id: "osm", type: "raster", source: "osm" }],
          };
        else {
          fetchTimeout = setTimeout(() => controller.abort(), 20000);
          const response = await fetch("https://tiles.openfreemap.org/styles/liberty", {
            signal: controller.signal,
          });
          if (!response.ok) throw new Error("map_source_failed");
          style = (await response.json()) as StyleSpecification;
          clearTimeout(fetchTimeout);
          for (const layer of style.layers)
            if (
              layer.type === "symbol" &&
              layer.layout?.["text-field"] &&
              JSON.stringify(layer.layout["text-field"]).includes("name")
            ) {
              layer.layout["text-field"] = [
                "coalesce",
                ["get", document.documentElement.lang === "ar" ? "name:ar" : "name:en"],
                ["get", "name"],
              ];
            }
        }
        fetchTimeout = setTimeout(() => controller.abort(), 20000);
        const country = await countryBoundary();
        const governoratesResponse = await fetch("/data/syria-ADM1.geojson", {
          signal: controller.signal,
        });
        if (!governoratesResponse.ok) throw new Error("boundary_failed");
        const governorates = (await governoratesResponse.json()) as FeatureCollection<
          Polygon | MultiPolygon
        >;
        clearTimeout(fetchTimeout);
        const holes = country.features.flatMap((feature) =>
          feature.geometry.type === "Polygon"
            ? [feature.geometry.coordinates[0]!]
            : feature.geometry.coordinates.map((polygon) => polygon[0]!),
        );
        const mask: FeatureCollection<Polygon> = {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: {},
              geometry: {
                type: "Polygon",
                coordinates: [
                  [
                    [-180, -85],
                    [180, -85],
                    [180, 85],
                    [-180, 85],
                    [-180, -85],
                  ],
                  ...holes,
                ],
              },
            },
          ],
        };
        // Keep all foreign labels and features beneath the opaque country mask.
        style.sources["syria-mask"] = { type: "geojson", data: mask };
        style.sources["syria-country"] = {
          type: "geojson",
          data: country,
          attribution:
            'Boundary: <a href="https://www.geoboundaries.org/">geoBoundaries / OSM</a> (2017); governorates: UNCS / OCHA (2017)',
        };
        style.sources["syria-admin"] = { type: "geojson", data: governorates };
        style.layers.push(
          {
            id: "syria-governorates",
            type: "line",
            source: "syria-admin",
            layout: { visibility: boundariesVisible.current ? "visible" : "none" },
            paint: { "line-color": "#47766d", "line-width": 1.4, "line-dasharray": [4, 3] },
          },
          {
            id: "syria-only-mask",
            type: "fill",
            source: "syria-mask",
            paint: { "fill-color": "#edf0ea", "fill-opacity": 1 },
          },
          {
            id: "syria-outline",
            type: "line",
            source: "syria-country",
            paint: { "line-color": "#27645a", "line-width": 2 },
          },
        );
        if (disposed || !container.current) return;
        instance = new Map({
          container: container.current,
          style,
          ...(view.current
            ? { center: view.current.center, zoom: view.current.zoom }
            : { bounds: SYRIA_BOUNDS, fitBoundsOptions: { padding: countryPadding } }),
          maxBounds: [
            [31, 27],
            [47, 43],
          ],
          minZoom: 5,
          maxZoom: 20,
          canvasContextAttributes: { preserveDrawingBuffer: true },
          dragRotate: false,
          pitchWithRotate: false,
          renderWorldCopies: false,
        });
        map.current = instance;
        instance.addControl(new NavigationControl({ showCompass: false }), "top-left");
        instance.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
        instance.addControl(new FullscreenControl(), "top-left");
        const location = new GeolocateControl({
          trackUserLocation: false,
          positionOptions: { enableHighAccuracy: true, timeout: 10000 },
        });
        instance.addControl(location, "top-left");
        location.on("geolocate", (event) => {
          void requireSyria({
            type: "Point",
            coordinates: [event.coords.longitude, event.coords.latitude],
          }).catch(() => {
            map.current?.fitBounds(SYRIA_BOUNDS, { padding: countryPadding, duration: 0 });
            current.current.onError?.("outside_syria");
          });
        });
        location.on("error", () => current.current.onError?.("location_failed"));
        timeout = setTimeout(() => {
          if (!disposed) setFailed(true);
        }, 25000);
        instance.on("error", () => {
          if (!disposed && !loaded) setFailed(true);
        });
        instance.on("load", () => {
          if (disposed || !instance) return;
          loaded = true;
          clearTimeout(timeout);
          instance.addSource(sourceId, {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          instance.addLayer({
            id: "areas",
            type: "fill",
            source: sourceId,
            filter: ["==", ["geometry-type"], "Polygon"],
            paint: { "fill-color": ["get", "color"], "fill-opacity": 0.25 },
          });
          instance.addLayer({
            id: "lines",
            type: "line",
            source: sourceId,
            filter: ["!=", ["geometry-type"], "Point"],
            paint: {
              "line-color": ["get", "color"],
              "line-width": ["case", ["get", "selected"], 5, 2],
            },
          });
          instance.addLayer({
            id: "points",
            type: "circle",
            source: sourceId,
            filter: ["==", ["geometry-type"], "Point"],
            paint: {
              "circle-color": ["get", "color"],
              "circle-radius": ["case", ["get", "selected"], 9, 6],
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 2,
            },
          });
          const d = new TerraDraw({
            adapter: new TerraDrawMapLibreGLAdapter({ map: instance, coordinatePrecision: 7 }),
            modes: [
              new TerraDrawPointMode(),
              new TerraDrawLineStringMode(),
              new TerraDrawPolygonMode(),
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
          instance.moveLayer("syria-only-mask");
          instance.moveLayer("syria-outline");
          d.setMode("static");
          d.on("finish", (id) => {
            if (!drawing.current) return;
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
                const mode =
                  parsed.data.type === "Point"
                    ? "point"
                    : parsed.data.type === "LineString"
                      ? "linestring"
                      : "polygon";
                if (
                  d.getSnapshotFeature(id)?.properties.mode !== mode ||
                  JSON.stringify(d.getSnapshotFeature(id)?.geometry) !== JSON.stringify(parsed.data)
                ) {
                  d.removeFeatures([id]);
                  d.addFeatures([
                    { type: "Feature", id, geometry: parsed.data, properties: { mode } },
                  ]);
                }
                d.setMode("select");
                d.selectFeature(id);
                current.current.onCreated(parsed.data);
              }
            });
          });
          d.on("change", () => {
            if (drawing.current || draftId.current === null) return;
            const parsed = geometrySchema.safeParse(
              d.getSnapshotFeature(draftId.current)?.geometry,
            );
            if (parsed.success) current.current.onCreated(parsed.data);
          });
          instance.on("click", (event) => {
            if (drawing.current || draftId.current !== null || !instance) return;
            const item = instance.queryRenderedFeatures(event.point, {
              layers: ["points", "lines", "areas"],
            })[0];
            if (typeof item?.properties.id === "string")
              current.current.onSelect(item.properties.id);
          });
          setFailed(false);
          setReady(true);
          current.current.onReady(true);
        });
      } catch {
        if (!disposed) setFailed(true);
      }
    }
    void start();
    return () => {
      disposed = true;
      controller.abort();
      clearTimeout(fetchTimeout);
      clearTimeout(timeout);
      draw.current?.stop();
      draw.current = null;
      map.current = null;
      instance?.remove();
    };
  }, [source, retry]);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    for (const layer of m.getStyle().layers)
      if (
        layer.type === "symbol" &&
        layer.layout?.["text-field"] &&
        JSON.stringify(layer.layout["text-field"]).includes("name")
      ) {
        m.setLayoutProperty(layer.id, "text-field", [
          "coalesce",
          ["get", i18n.language === "ar" ? "name:ar" : "name:en"],
          ["get", "name"],
        ]);
      }
  }, [ready, i18n.language]);
  useEffect(() => {
    const data = map.current?.getSource<GeoJSONSource>(sourceId);
    if (!ready || !data) return;
    data.setData({
      type: "FeatureCollection",
      features: props.features
        .filter((f) => f.id !== props.editing)
        .map((f) => ({
          type: "Feature",
          id: f.id,
          geometry: f.geometry,
          properties: {
            id: f.id,
            color: props.layers.find((l) => l.id === f.layerId)?.color ?? "#33512e",
            selected: props.selected === f.id,
          },
        })),
    });
  }, [props.features, props.layers, props.selected, props.editing, ready]);
  useEffect(() => {
    const feature = current.current.features.find((f) => f.id === props.selected);
    if (!feature || !ready) return;
    const bounds = new LngLatBounds();
    const coords =
      feature.geometry.type === "Point"
        ? [feature.geometry.coordinates]
        : feature.geometry.type === "LineString"
          ? feature.geometry.coordinates
          : feature.geometry.coordinates[0]!;
    coords.forEach((p) => bounds.extend(p));
    map.current?.fitBounds(bounds, {
      padding: 80,
      maxZoom: 16,
      duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 500,
    });
  }, [props.selected, ready]);
  return (
    <div className="gis-map" data-testid="map-canvas" data-ready={ready} data-scope="syria">
      <div ref={container} className="gis-map-inner" aria-label={t("map.canvas")} />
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
          {source === "vector" && (
            <button type="button" onClick={() => setSource("raster")}>
              {t("map.fallback")}
            </button>
          )}
        </div>
      )}
    </div>
  );
});
