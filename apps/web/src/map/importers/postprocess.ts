import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import {
  detectDamascusCrs,
  toWgs84,
  UNION_BBOX,
  type CoordPair,
  type SupportedCrs,
} from "@damascus/shared";
import {
  applyTransformToGeometry,
  applyTransformToPoint,
  solveAffine2D,
  solveHelmert2D,
  type AlignmentTransform,
} from "../helmert";
import {
  collectGeometryCoords,
  mapGeometryCoords,
  signedRingArea,
} from "./geometry-utils";
import type {
  CadDocument,
  CadLayerInfo,
  CadTextEntity,
  ImportedFeature,
  ImportedGeometry,
  PostprocessOptions,
} from "./types";

/** Default Damascus + Rif Dimashq WGS84 bounding box `[west, south, east, north]`. */
export const DAMASCUS_REGION_BBOX: [number, number, number, number] = UNION_BBOX;

function isPointInBbox(pt: CoordPair, bbox: readonly [number, number, number, number]): boolean {
  const [lon, lat] = pt;
  return (
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= bbox[0] &&
    lon <= bbox[2] &&
    lat >= bbox[1] &&
    lat <= bbox[3]
  );
}

function computeBbox(coords: readonly CoordPair[]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of coords) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function approxPolygonArea(geometry: ImportedGeometry): number {
  if (geometry.type === "Polygon") {
    const outer = geometry.coordinates[0];
    if (!outer) return Infinity;
    return Math.abs(signedRingArea(outer.map((p) => [p[0]!, p[1]!] as CoordPair)));
  }
  if (geometry.type === "MultiPolygon") {
    let total = 0;
    for (const poly of geometry.coordinates) {
      const outer = poly[0];
      if (outer) {
        total += Math.abs(signedRingArea(outer.map((p) => [p[0]!, p[1]!] as CoordPair)));
      }
    }
    return total;
  }
  return Infinity;
}

function resolveAlignmentTransform(
  options: PostprocessOptions,
  effectiveSourceCrs: SupportedCrs | "local",
): AlignmentTransform | null {
  if (options.alignmentTransform) {
    return options.alignmentTransform;
  }
  const gcps = options.controlPoints;
  if (!gcps || gcps.length < 2) {
    return null;
  }
  const useAffine =
    options.alignmentMode === "affine" ||
    (options.alignmentMode !== "helmert" && gcps.length >= 3);
  if (useAffine) {
    return solveAffine2D(gcps, { sourceCrs: effectiveSourceCrs, targetCrs: "EPSG:4326" });
  }
  return solveHelmert2D(gcps, { sourceCrs: effectiveSourceCrs, targetCrs: "EPSG:4326" });
}

function projectPointToWgs84(
  pt: CoordPair,
  sourceCrs: SupportedCrs | "local",
  transform: AlignmentTransform | null,
): CoordPair {
  if (transform) {
    if (transform.sourceCrs === sourceCrs) {
      const aligned = applyTransformToPoint(pt, transform);
      if (transform.targetCrs !== "EPSG:4326" && transform.targetCrs !== "local") {
        return toWgs84(aligned, transform.targetCrs);
      }
      return aligned;
    }
    // Transform expects WGS84 input after initial CRS projection
    const pre =
      sourceCrs !== "EPSG:4326" && sourceCrs !== "local" ? toWgs84(pt, sourceCrs) : pt;
    const aligned = applyTransformToPoint(pre, transform);
    if (transform.targetCrs !== "EPSG:4326" && transform.targetCrs !== "local") {
      return toWgs84(aligned, transform.targetCrs);
    }
    return aligned;
  }

  if (sourceCrs === "EPSG:4326" || sourceCrs === "local") {
    return [pt[0], pt[1]];
  }
  return toWgs84(pt, sourceCrs);
}

function projectGeometryToWgs84(
  geom: ImportedGeometry,
  sourceCrs: SupportedCrs | "local",
  transform: AlignmentTransform | null,
): ImportedGeometry {
  if (transform) {
    if (transform.sourceCrs === sourceCrs) {
      const aligned = applyTransformToGeometry(geom, transform);
      if (transform.targetCrs !== "EPSG:4326" && transform.targetCrs !== "local") {
        const target = transform.targetCrs;
        return mapGeometryCoords(aligned, (pt) => toWgs84(pt, target));
      }
      return aligned;
    }
    const pre =
      sourceCrs !== "EPSG:4326" && sourceCrs !== "local"
        ? mapGeometryCoords(geom, (pt) => toWgs84(pt, sourceCrs))
        : geom;
    const aligned = applyTransformToGeometry(pre, transform);
    if (transform.targetCrs !== "EPSG:4326" && transform.targetCrs !== "local") {
      const target = transform.targetCrs;
      return mapGeometryCoords(aligned, (pt) => toWgs84(pt, target));
    }
    return aligned;
  }

  if (sourceCrs === "EPSG:4326" || sourceCrs === "local") {
    return geom;
  }
  return mapGeometryCoords(geom, (pt) => toWgs84(pt, sourceCrs));
}

/**
 * Post-process a parsed `CadDocument` into map-ready WGS84 (`EPSG:4326`) features:
 * 1. Filters frozen/off or deselected CAD layers and optional `INSERT` block noise.
 * 2. Auto-detects or applies explicit Damascus CRS (`EPSG:4326`, `EPSG:32637`, `EPSG:22770`, `EPSG:22780`).
 * 3. Applies optional 2-pt Helmert or 3-pt Affine GCP alignment via `helmert.ts`.
 * 4. Flags & optionally filters out-of-region outliers (e.g. CAD Legend near `(0, 0)`).
 * 5. Joins `TEXT`/`MTEXT` parcel codes (`S115`, `B41`, `T11'`, etc.) onto enclosing plot polygons
 *    (`properties.parcelCode`, preferring the smallest enclosing polygon and avoiding duplicate codes).
 */
export function postprocessDocument(
  doc: CadDocument,
  options: PostprocessOptions = {},
): CadDocument {
  const skipOutOfRegion = options.skipOutOfRegion ?? true;
  const skipInserts = options.skipInserts ?? true;
  const joinTextToPolygons = options.joinTextToPolygons ?? true;
  const regionBbox = options.regionBbox ?? DAMASCUS_REGION_BBOX;
  const warnings = [...doc.warnings];

  const layerByName = new Map<string, CadLayerInfo>();
  for (const layer of doc.layers) {
    layerByName.set(layer.name, layer);
  }

  const selectedLayerSet = options.selectedLayers ? new Set(options.selectedLayers) : null;
  const textJoinLayerSet = options.textJoinLayers ? new Set(options.textJoinLayers) : null;

  const isLayerAllowed = (layerName: string): boolean => {
    if (selectedLayerSet) return selectedLayerSet.has(layerName);
    if (options.onlyDefaultSelectedLayers) {
      const meta = layerByName.get(layerName);
      return meta ? meta.defaultSelected : true;
    }
    return true;
  };

  // Step 1: Layer & INSERT filtering
  let filteredFeatures = doc.features.filter((f) => {
    if (skipInserts && f.entityType.toUpperCase() === "INSERT") return false;
    return isLayerAllowed(f.sourceLayer);
  });

  let filteredTexts = doc.textEntities.filter((t) => {
    if (textJoinLayerSet) return textJoinLayerSet.has(t.layer);
    return isLayerAllowed(t.layer);
  });

  // Step 2: Resolve CRS & optional Helmert/Affine GCP alignment
  const currentCrs: SupportedCrs | "local" = doc.currentCrs ?? doc.detectedCrs.crs;
  let effectiveSourceCrs: SupportedCrs | "local";

  if (options.sourceCrs && options.sourceCrs !== "auto") {
    effectiveSourceCrs = options.sourceCrs;
  } else if (currentCrs !== "local") {
    effectiveSourceCrs = currentCrs;
  } else {
    const samples: CoordPair[] = [];
    for (const f of filteredFeatures) {
      const pts = collectGeometryCoords(f.geometry);
      if (pts[0]) samples.push(pts[0]);
      if (samples.length >= 250) break;
    }
    for (const t of filteredTexts) {
      samples.push(t.position);
      if (samples.length >= 300) break;
    }
    effectiveSourceCrs = detectDamascusCrs(samples).crs;
  }

  const alignment = resolveAlignmentTransform(options, effectiveSourceCrs);

  // Project features into WGS84 (saving rawCoords before projection if not already stored)
  const projectedFeatures: ImportedFeature[] = [];
  let outOfRegionCount = 0;
  let projectionErrors = 0;

  for (const feature of filteredFeatures) {
    const rawCoords = feature.rawCoords ?? collectGeometryCoords(feature.geometry);
    let projectedGeom: ImportedGeometry;
    try {
      projectedGeom = projectGeometryToWgs84(feature.geometry, effectiveSourceCrs, alignment);
    } catch {
      projectionErrors += 1;
      outOfRegionCount += 1;
      if (!skipOutOfRegion) {
        projectedFeatures.push({
          ...feature,
          properties: { ...feature.properties },
          rawCoords,
          isOutOfRegion: true,
        });
      }
      continue;
    }

    const projectedCoords = collectGeometryCoords(projectedGeom);
    const inRegion =
      projectedCoords.length > 0 && projectedCoords.every((pt) => isPointInBbox(pt, regionBbox));

    if (!inRegion) {
      outOfRegionCount += 1;
      if (skipOutOfRegion) continue;
    }

    projectedFeatures.push({
      ...feature,
      geometry: projectedGeom,
      properties: { ...feature.properties },
      rawCoords,
      isOutOfRegion: !inRegion,
    });
  }

  if (projectionErrors > 0) {
    warnings.push(`Failed to project ${projectionErrors} features due to out-of-domain coordinates.`);
  }
  if (outOfRegionCount > 0) {
    warnings.push(
      skipOutOfRegion
        ? `Skipped ${outOfRegionCount} out-of-region entities outside Damascus / Rif Dimashq bounds.`
        : `Flagged ${outOfRegionCount} out-of-region entities outside Damascus / Rif Dimashq bounds.`,
    );
  }

  // Project text entities into the same WGS84 frame
  const projectedTexts: CadTextEntity[] = [];
  for (const t of filteredTexts) {
    try {
      const pos = projectPointToWgs84(t.position, effectiveSourceCrs, alignment);
      if (skipOutOfRegion && !isPointInBbox(pos, regionBbox)) {
        continue;
      }
      projectedTexts.push({ ...t, position: pos });
    } catch {
      // Skip unprojectable outlier text
    }
  }

  // Step 3: Join TEXT / MTEXT parcel codes onto enclosing plot polygons
  if (joinTextToPolygons && projectedTexts.length > 0) {
    interface PolyEntry {
      feature: ImportedFeature;
      bbox: [number, number, number, number];
      area: number;
      codes: string[];
      seenLower: Set<string>;
    }

    const polygonEntries: PolyEntry[] = [];
    for (const f of projectedFeatures) {
      if (f.isOutOfRegion) continue;
      if (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon") continue;
      const coords = collectGeometryCoords(f.geometry);
      if (coords.length < 4) continue;
      const existingCode =
        typeof f.properties.parcelCode === "string" && f.properties.parcelCode.trim()
          ? f.properties.parcelCode.trim()
          : null;
      const seenLower = new Set<string>();
      const codes: string[] = [];
      if (existingCode) {
        codes.push(existingCode);
        seenLower.add(existingCode.toLowerCase());
      }
      polygonEntries.push({
        feature: f,
        bbox: computeBbox(coords),
        area: approxPolygonArea(f.geometry),
        codes,
        seenLower,
      });
    }

    // Sort smallest polygon first so nested plot polygons always win over enclosing island/block polygons
    polygonEntries.sort((a, b) => a.area - b.area);

    for (const textEnt of projectedTexts) {
      const label = textEnt.text.trim();
      if (!label) continue;
      const [px, py] = textEnt.position;
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;

      for (const poly of polygonEntries) {
        if (px < poly.bbox[0] || px > poly.bbox[2] || py < poly.bbox[1] || py > poly.bbox[3]) {
          continue;
        }
        const geom = poly.feature.geometry;
        if (geom.type !== "Polygon" && geom.type !== "MultiPolygon") continue;
        if (!booleanPointInPolygon([px, py], geom)) continue;

        const key = label.toLowerCase();
        if (!poly.seenLower.has(key)) {
          poly.seenLower.add(key);
          poly.codes.push(label);
        }
        // Attach to the smallest enclosing polygon only
        break;
      }
    }

    for (const poly of polygonEntries) {
      if (poly.codes.length === 0) continue;
      poly.feature.properties.parcelCode = poly.codes.join(", ");
      if (!poly.feature.textLabel) {
        poly.feature.textLabel = poly.codes[0];
      }
    }
  }

  // Step 4: Recompute layer entity counts accurately
  const postLayerCounts = new Map<string, number>();
  for (const f of projectedFeatures) {
    postLayerCounts.set(f.sourceLayer, (postLayerCounts.get(f.sourceLayer) ?? 0) + 1);
  }
  const layers: CadLayerInfo[] = doc.layers.map((l) => ({
    ...l,
    entityCount: postLayerCounts.get(l.name) ?? 0,
  }));

  const finalCrs: SupportedCrs | "local" =
    alignment?.targetCrs === "EPSG:4326" || effectiveSourceCrs !== "local"
      ? "EPSG:4326"
      : effectiveSourceCrs;

  return {
    ...doc,
    layers,
    features: projectedFeatures,
    textEntities: projectedTexts,
    detectedCrs:
      options.sourceCrs && options.sourceCrs !== "auto"
        ? { crs: options.sourceCrs, confidence: "high" }
        : doc.detectedCrs,
    currentCrs: finalCrs,
    outOfRegionCount,
    warnings,
  };
}
