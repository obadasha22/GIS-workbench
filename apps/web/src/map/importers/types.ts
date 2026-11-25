import type {
  LineString,
  MultiLineString,
  MultiPoint,
  MultiPolygon,
  Point,
  Polygon,
} from "geojson";
import type { CoordPair, SupportedCrs } from "@damascus/shared";
import type { AlignmentTransform, ControlPointPair } from "../helmert";

export type ImportFormat = "dwg" | "dxf" | "shp" | "kml" | "kmz" | "geojson" | "csv";

export type ImportedGeometry =
  | Point
  | MultiPoint
  | LineString
  | MultiLineString
  | Polygon
  | MultiPolygon;

export interface CadLayerInfo {
  name: string;
  /** Hex RGB color string (e.g. `#037E87`). */
  color: string;
  frozen: boolean;
  off: boolean;
  entityCount: number;
  /** Default selection state in the import wizard: `!(frozen || off)`. */
  defaultSelected: boolean;
}

export interface ImportedFeature {
  id: string;
  sourceLayer: string;
  geometry: ImportedGeometry;
  properties: Record<string, unknown>;
  textLabel?: string;
  entityType: string;
  isOutOfRegion?: boolean;
  /** Raw source coordinates captured prior to CRS projection (useful for diagnostics or GCP picking). */
  rawCoords?: CoordPair[];
}

export type CadEntity = ImportedFeature;

export interface CadTextEntity {
  text: string;
  position: CoordPair;
  layer: string;
  rotationDeg?: number;
  height?: number;
}

export interface CrsDetection {
  crs: SupportedCrs | "local";
  confidence: "high" | "medium" | "low";
}

export interface CadDocument {
  format: ImportFormat;
  fileName: string;
  layers: CadLayerInfo[];
  features: ImportedFeature[];
  textEntities: CadTextEntity[];
  detectedCrs: CrsDetection;
  /**
   * Coordinate space currently held in `features[].geometry` and `textEntities[].position`.
   * Defaults to `detectedCrs.crs` when omitted; becomes `"EPSG:4326"` once projected to WGS84.
   */
  currentCrs?: SupportedCrs | "local";
  outOfRegionCount: number;
  warnings: string[];
}

export interface PostprocessOptions {
  /** Override detected CRS (`"auto"` uses `doc.detectedCrs`). */
  sourceCrs?: SupportedCrs | "auto";
  /** Filter out features projecting outside Damascus + Rif Dimashq bounds (default `true`). */
  skipOutOfRegion?: boolean;
  /** Optional custom `[west, south, east, north]` WGS84 bounding box for outlier filtering. */
  regionBbox?: [number, number, number, number];
  /** Skip `INSERT` block reference entities (default `true`). */
  skipInserts?: boolean;
  /**
   * Explicit set or list of layer names to include.
   * When omitted and `onlyDefaultSelectedLayers` is true, excludes frozen/off layers.
   */
  selectedLayers?: Iterable<string>;
  /** When `selectedLayers` is omitted, drop layers with `defaultSelected === false` (default `false`). */
  onlyDefaultSelectedLayers?: boolean;
  /** Join `textEntities` inside enclosing polygon/multipolygon features onto `properties.parcelCode` (default `true`). */
  joinTextToPolygons?: boolean;
  /** Optional subset of text layers allowed for polygon parcel-code joining. */
  textJoinLayers?: Iterable<string>;
  /** Optional pre-solved 2D Helmert or Affine alignment transform. */
  alignmentTransform?: AlignmentTransform;
  /** Optional raw GCP pairs (2 pts -> Helmert, 3+ pts -> Affine unless `alignmentMode: "helmert"`). */
  controlPoints?: readonly ControlPointPair[];
  /** Solver choice when `controlPoints` are provided (default: `"affine"` for >=3 pts, `"helmert"` for 2 pts). */
  alignmentMode?: "helmert" | "affine";
}

export interface ParseSpatialOptions {
  /** Explicit source CRS hint (used by CSV/Shapefile/DXF/DWG post-processing). */
  sourceCrs?: SupportedCrs | "auto";
  /** Include CAD `INSERT` block references (default `false`). */
  includeInserts?: boolean;
  /** Segments per full circle for tessellating ARC/CIRCLE/ELLIPSE/SPLINE/bulge curves (default `32`). */
  curveSegments?: number;
  /** Preferred text encoding (`"utf-8"` or `"windows-1256"`). */
  encoding?: string;
  /** Optional post-processing pass to run immediately after parsing. */
  postprocess?: boolean | PostprocessOptions;
  /** Optional custom DWG parser hook (primarily for testing or alternative runtimes). */
  dwgParser?: (buffer: ArrayBuffer, fileName: string, options?: ParseSpatialOptions) => Promise<CadDocument>;
}

export type BinaryInput = File | Blob | ArrayBuffer | Uint8Array | string;

export interface ExportDxfOptions {
  crs: "EPSG:32637" | "EPSG:22770" | "EPSG:22780";
  layerName?: string;
}

export interface ExportFeatureInput {
  id?: string;
  geometry: ImportedGeometry;
  properties?: Record<string, unknown>;
  sourceLayer?: string;
  textLabel?: string;
}
