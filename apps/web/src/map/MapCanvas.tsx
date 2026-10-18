import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  Map,
  NavigationControl,
  ScaleControl,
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
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import { geometrySchema, type Geometry, type MapFeature, type Layer } from "@damascus/shared";
import { useTranslation } from "react-i18next";
import "maplibre-gl/dist/maplibre-gl.css";

setWorkerUrl(workerUrl);
export interface MapHandle {
  begin(kind: Geometry["type"], feature?: MapFeature): void;
  geometry(): Geometry;
  cancel(): void;
}
type Props = {
  features: MapFeature[];
  layers: Layer[];
  selected: string | null;
  editing: string | null;
  onSelect(id: string): void;
  onCreated(geometry: Geometry): void;
  onReady(ready: boolean): void;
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
          d.setMode(kind === "Point" ? "point" : kind === "LineString" ? "linestring" : "polygon");
        }
      },
      geometry() {
        if (draftId.current === null) throw new Error("finish_drawing");
        return geometrySchema.parse(draw.current?.getSnapshotFeature(draftId.current)?.geometry);
      },
      cancel() {
        drawing.current = false;
        draftId.current = null;
        draw.current?.setMode("static");
        draw.current?.clear();
      },
    }),
    [ready],
  );

  useEffect(() => {
    let disposed = false;
    let instance: Map | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let fetchTimeout: ReturnType<typeof setTimeout> | undefined;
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
          const response = await fetch("https://tiles.openfreemap.org/styles/positron", {
            signal: controller.signal,
          });
          if (!response.ok) throw new Error("map_source_failed");
          style = (await response.json()) as StyleSpecification;
          clearTimeout(fetchTimeout);
          for (const layer of style.layers)
            if (layer.type === "symbol" && layer.layout?.["text-field"]) {
              layer.layout["text-field"] = [
                "coalesce",
                ["get", document.documentElement.lang === "ar" ? "name:ar" : "name:en"],
                ["get", "name"],
              ];
            }
        }
        if (disposed || !container.current) return;
        instance = new Map({
          container: container.current,
          style,
          center: [36.298, 33.5138],
          zoom: 11.5,
          maxZoom: 19,
          dragRotate: false,
          pitchWithRotate: false,
          renderWorldCopies: false,
        });
        map.current = instance;
        instance.addControl(new NavigationControl({ showCompass: false }), "top-left");
        instance.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
        timeout = setTimeout(() => {
          if (!disposed) setFailed(true);
        }, 25000);
        instance.on("error", () => {
          if (!disposed) setFailed(true);
        });
        instance.on("load", () => {
          if (disposed || !instance) return;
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
            const parsed = geometrySchema.safeParse(d.getSnapshotFeature(id)?.geometry);
            if (!parsed.success) {
              d.removeFeatures([id]);
              return;
            }
            draftId.current = id;
            drawing.current = false;
            queueMicrotask(() => {
              if (!disposed) {
                d.setMode("select");
                d.selectFeature(id);
                current.current.onCreated(parsed.data);
              }
            });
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
      if (layer.type === "symbol" && layer.layout?.["text-field"]) {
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
    <div className="gis-map" data-testid="map-canvas">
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
