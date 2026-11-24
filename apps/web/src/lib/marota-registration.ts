import { geometryPositions, type Geometry, type MapFeature } from "@damascus/shared";

const source = "المخطط التنظيمي الكامل (DWG)";
const registration = "حالة المطابقة";
const previousRegistrations = new Set([
  "مطابقة على صور الأقمار الصناعية Esri World Imagery (z19) عبر 4 نقاط ضبط أرضية (RMS = 0.52 م)",
  "إسقاط المخطط بتحويل Esri المعاير في الكتل الثلاث التجريبية",
  "إحداثيات المخطط بإسقاط Esri المعاير في الكتل التجريبية",
]);
const plan101 = "مطابقة تسجيل المخطط التنظيمي 101 (EPSG:22780، غرب 33.5 م، شمال 27.5 م)";

export function isMarotaImport(properties: MapFeature["properties"]): boolean {
  return (
    properties["المصدر"] === source &&
    typeof properties["مرجع CAD"] === "string" &&
    (properties[registration] === plan101 ||
      previousRegistrations.has(String(properties[registration])))
  );
}

function toPlan101([lon, lat]: [number, number]): [number, number] {
  // Inverse of the Esri pilot transform followed by plan 101's official
  // datum conversion and CAD shift. The local affine form reproduces the
  // projection within 0.6 mm over the imported district's vertices.
  const x = lon - 36.26208185821749;
  const y = lat - 33.496145822150105;
  return [
    lon - 0.000047077033299 - 0.003461676991 * x + 0.003838089124 * y,
    lat - 0.000049700921837 - 0.00269410028 * x - 0.00346113099 * y,
  ];
}

function alignGeometry(geometry: Geometry): Geometry {
  switch (geometry.type) {
    case "Point":
      return { ...geometry, coordinates: toPlan101(geometry.coordinates) };
    case "LineString":
      return { ...geometry, coordinates: geometry.coordinates.map(toPlan101) };
    case "Polygon":
      return { ...geometry, coordinates: geometry.coordinates.map((ring) => ring.map(toPlan101)) };
    case "MultiLineString":
      return { ...geometry, coordinates: geometry.coordinates.map((line) => line.map(toPlan101)) };
    case "MultiPolygon":
      return {
        ...geometry,
        coordinates: geometry.coordinates.map((polygon) =>
          polygon.map((ring) => ring.map(toPlan101)),
        ),
      };
  }
}

/** Normalize the historical import at the team map's read/write boundary. */
export function alignMarotaImport<T extends Pick<MapFeature, "geometry" | "properties">>(
  feature: T,
): T {
  const properties = feature.properties;
  if (!isMarotaImport(properties) || !previousRegistrations.has(String(properties[registration])))
    return feature;
  const positions = geometryPositions(feature.geometry);
  if (!positions.every(([x, y]) => x >= 36.246 && x <= 36.275 && y >= 33.489 && y <= 33.506))
    return feature;

  const {
    "إزاحة المطابقة شرقاً (م)": _east,
    "إزاحة المطابقة شمالاً (م)": _north,
    "زاوية الدوران (درجة)": _rotation,
    "معامل المقياس": _scale,
    ...retained
  } = properties;
  return {
    ...feature,
    geometry: alignGeometry(feature.geometry),
    properties: { ...retained, "CRS المصدر": "EPSG:22780", [registration]: plan101 },
  };
}
