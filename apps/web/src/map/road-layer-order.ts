import type {
  FillLayerSpecification,
  ExpressionSpecification,
  LineLayerSpecification,
  Map,
} from "maplibre-gl";

/** Draw reviewed planning features below the original road strokes, with normal styling and picking. */
export function addRoadAwareLayer(
  map: Map,
  layer: (Omit<FillLayerSpecification, "filter"> | Omit<LineLayerSpecification, "filter">) & {
    filter: ExpressionSpecification;
  },
  before?: string,
): void {
  const road = map
    .getStyle()
    .layers.find(
      (entry) =>
        "source" in entry &&
        entry.source === "openmaptiles" &&
        "source-layer" in entry &&
        entry["source-layer"] === "transportation",
    );
  const below: ExpressionSpecification = ["has", "belowBasemapRoads"];
  const lowerFilter: ExpressionSpecification = ["all", layer.filter, below];
  const upperFilter: ExpressionSpecification = ["all", layer.filter, ["!", below]];
  map.addLayer({ ...layer, id: "marota-" + layer.id, filter: lowerFilter }, road?.id ?? before);
  map.addLayer({ ...layer, filter: upperFilter }, before);
}
