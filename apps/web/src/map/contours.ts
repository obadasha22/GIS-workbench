import {
  addProtocol,
  type ExpressionSpecification,
  type LayerSpecification,
  type Map as MapLibreMap,
} from "maplibre-gl";
import maplibreContour from "maplibre-contour";
import { refreshMapTheme } from "./map-theme";

export type ContourLabels = { unit: string; locale: string };

const { DemSource } = maplibreContour;

let demSource: InstanceType<typeof DemSource> | undefined;

// Created on first use so the first view starts no worker and fetches no terrain for contours.
function contourDem() {
  if (!demSource) {
    demSource = new DemSource({
      url: `${location.origin}/basemap/terrain/{z}/{x}/{y}.webp`,
      encoding: "terrarium",
      maxzoom: 11,
      worker: true,
    });
    demSource.setupMaplibre({ addProtocol: addProtocol as never });
  }
  return demSource;
}

function contourText(labels: ContourLabels): ExpressionSpecification {
  return ["concat", ["number-format", ["get", "ele"], { locale: labels.locale }], " ", labels.unit];
}

function layerAfterHillshade(map: MapLibreMap): string | undefined {
  const layers = map.getStyle().layers ?? [];
  const hillshadeIndex = layers.findIndex((layer) => layer.id === "hillshade");
  return hillshadeIndex >= 0 ? layers[hillshadeIndex + 1]?.id : undefined;
}

function addContourLayers(map: MapLibreMap, labels: ContourLabels): void {
  const beforeId = layerAfterHillshade(map);
  if (!map.getLayer("contour-lines")) {
    const lineLayer: LayerSpecification = {
      id: "contour-lines",
      type: "line",
      source: "contours",
      "source-layer": "contours",
      layout: { visibility: "none" },
      paint: {
        "line-color": "#a08a6a",
        "line-width": ["case", [">", ["get", "level"], 0], 1.2, 0.6],
        "line-opacity": 0.7,
      },
    };
    map.addLayer(lineLayer, beforeId);
  }

  if (!map.getLayer("contour-labels")) {
    const labelLayer: LayerSpecification = {
      id: "contour-labels",
      type: "symbol",
      source: "contours",
      "source-layer": "contours",
      filter: [">", ["get", "level"], 0],
      layout: {
        visibility: "none",
        "symbol-placement": "line",
        "text-field": contourText(labels),
        "text-size": 10,
        "text-font": ["Noto Sans Regular"],
      },
      paint: {
        "text-color": "#7a6650",
        "text-halo-color": "#f4f0e8",
        "text-halo-width": 1.2,
      },
    };
    map.addLayer(labelLayer, beforeId);
  }
}

/** Adds the DEM-backed contour source and its hidden map layers once per map. */
export function ensureContours(map: MapLibreMap, labels: ContourLabels): void {
  if (!map.getSource("contours")) {
    map.addSource("contours", {
      type: "vector",
      // A tile template, not a TileJSON url: the protocol answers each z/x/y itself.
      tiles: [
        contourDem().contourProtocolUrl({
          thresholds: {
            11: [200, 1000],
            12: [100, 500],
            13: [50, 250],
            14: [20, 100],
            15: [10, 50],
          },
          elevationKey: "ele",
          levelKey: "level",
          contourLayer: "contours",
        }),
      ],
      maxzoom: 15,
    });
  }

  addContourLayers(map, labels);
  refreshMapTheme(map);
}

/** Updates the contour label expression when the active language changes. */
export function updateContourLabels(map: MapLibreMap, labels: ContourLabels): void {
  if (!map.getLayer("contour-labels")) return;
  map.setLayoutProperty("contour-labels", "text-field", contourText(labels));
  refreshMapTheme(map);
}
