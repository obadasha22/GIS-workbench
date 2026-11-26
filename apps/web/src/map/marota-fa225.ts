import type { MapFeature } from "@damascus/shared";
import drawing from "./marota-fa225-plan.json";

// Projected to WGS84 using Plan 101 registration. The footprint joins DWG
// 603D/6040/606A/606B with band 6079. Divisions come from 607B/607C and
// hatch strokes from the NET/LINE definitions in 6078/6089/608B.
const plan = {
  footprint: { type: "Polygon", coordinates: drawing.footprint },
  divisions: { type: "MultiLineString", coordinates: drawing.divisions },
  hatch: { type: "MultiLineString", coordinates: drawing.hatch },
  landscape: { type: "MultiPolygon", coordinates: drawing.landscape },
  label: { type: "Point", coordinates: drawing.label },
} as const;

/** The commercial drawing is a map view of FA225. Editing uses the saved parcel. */
export function getFa225Plan(feature: Pick<MapFeature, "geometry" | "properties">) {
  const { geometry, properties } = feature;
  if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") return null;
  if (properties["مرجع CAD"] !== "2D5CD7") return null;
  if (properties["رقم المقسم"] !== "FA225" && properties.name !== "FA225") return null;
  return plan;
}
