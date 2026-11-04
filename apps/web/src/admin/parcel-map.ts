import type {
  AreaGeometry,
  Layer,
  MapFeature,
  Parcel,
  ParcelInput,
  ParcelStatus,
} from "@damascus/shared";

// Parcels drawn on the editor's map: one map layer per status, so the colour tells the status.

const STATUS_LAYERS: Record<ParcelStatus, Layer> = {
  draft: layer("00000000-0000-4000-8000-00000000a001", "#64748b"),
  in_review: layer("00000000-0000-4000-8000-00000000a002", "#d97706"),
  published: layer("00000000-0000-4000-8000-00000000a003", "#16a34a"),
  retired: layer("00000000-0000-4000-8000-00000000a004", "#94a3b8"),
};
function layer(id: string, color: string): Layer {
  return {
    id,
    name: id,
    color,
    kind: "general",
    published: false,
    version: 1,
    updatedAt: "2026-10-29T00:00:00Z",
  };
}
export const parcelLayers = Object.values(STATUS_LAYERS);

/** Map features of the parcels; a multipolygon is drawn as one feature per part. */
export function parcelFeatures(parcels: Parcel[], label: (p: Parcel) => string): MapFeature[] {
  return parcels.flatMap((parcel) => {
    const parts =
      parcel.geometry.type === "Polygon"
        ? [parcel.geometry.coordinates]
        : parcel.geometry.coordinates;
    return parts.map((rings) => ({
      id: parcel.id,
      layerId: STATUS_LAYERS[parcel.status].id,
      // The editor's map draws outer rings only; holes are kept in the record.
      geometry: { type: "Polygon" as const, coordinates: [rings[0]!] },
      properties: { name: label(parcel) },
      version: parcel.version,
      updatedAt: parcel.updatedAt,
    }));
  });
}

/** Only a polygon without holes can be reshaped on the map. */
export function editableShape(geometry: AreaGeometry): boolean {
  return geometry.type === "Polygon" && geometry.coordinates.length === 1;
}

/** The input to send back for a stored parcel: every field, unchanged. */
export function parcelInput(parcel: Parcel): ParcelInput {
  return {
    geometry: parcel.geometry,
    cadastralZone: parcel.cadastralZone,
    parcelNumber: parcel.parcelNumber,
    areaDeclaredM2: parcel.areaDeclaredM2,
    approximate: parcel.approximate,
    source: parcel.source,
    confidence: parcel.confidence,
    sourceNote: parcel.sourceNote,
    legalClass: parcel.legalClass,
    landUse: parcel.landUse,
    zoning: parcel.zoning,
    insideMasterPlan: parcel.insideMasterPlan,
    maxFloors: parcel.maxFloors,
    notes: parcel.notes,
    version: parcel.version,
  };
}
