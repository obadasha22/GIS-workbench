import React, { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crosshair,
  FileUp,
  FolderPlus,
  Layers,
  Loader2,
  Plus,
  Search,
  SkipForward,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  featureInputSchema,
  geometryPositions,
  MAP_LAYER_KINDS,
  type CrsSource,
  type Geometry,
  type LayerGroup,
  type MapLayerKind,
  type Project,
  type SupportedCrs,
} from "@damascus/shared";
import { formatGisNumber } from "@damascus/ui";
import {
  chunkImportBatch,
  type ImportBatchFeature,
  type ImportBatchLayer,
  type ImportBatchPayload,
  type ImportProgressCallback,
} from "../lib/map-store";
import {
  solveAffine2D,
  solveHelmert2D,
  type AlignmentTransform,
  type ControlPointPair,
} from "../map/helmert";
import {
  detectImportFormat,
  parseSpatialFile,
  postprocessDocument,
  type CadDocument,
  type ImportedFeature,
  type ImportedGeometry,
  type ParseSpatialOptions,
} from "../map/importers";

export type WizardStep = 1 | 2 | 3 | 4 | 5;
export type FolderTargetMode = "new" | "existing" | "none";
export type LayerMappingMode = "per_layer" | "merge";
export type GcpMode = "helmert" | "affine";

export interface GcpDraftRow {
  id: string;
  sourceX: string;
  sourceY: string;
  targetLng: string;
  targetLat: string;
}

export interface MasterPlanImportSummary {
  importedCount: number;
  layersCount: number;
  skippedInvalidCount: number;
  groupName: string | null;
  bounds: [number, number, number, number] | null;
  firstLayerId: string | null;
}

export interface MasterPlanImportModalProps {
  open: boolean;
  existingGroups: LayerGroup[];
  projects?: Pick<Project, "id" | "name">[];
  onClose: () => void;
  onExecuteImport: (
    payload: ImportBatchPayload,
    onProgress: ImportProgressCallback,
  ) => Promise<void>;
  onImported?: (summary: MasterPlanImportSummary) => void;
  /** Optional parser override (useful for tests or custom DWG workers). */
  parseOptions?: ParseSpatialOptions;
  /** Optional preloaded parsed document (used by tests to inspect steps 2–5). */
  initialDoc?: CadDocument | null;
  /** Optional initial wizard step (defaults to 1, or 2 when `initialDoc` is given without `initialStep`). */
  initialStep?: WizardStep;
}

const ACCEPTED_EXTENSIONS = ".dwg,.dxf,.zip,.kml,.kmz,.geojson,.json,.csv";
const FORMAT_CHIPS = [".DWG", ".DXF", ".ZIP (SHP)", ".KML", ".KMZ", ".GeoJSON", ".CSV"] as const;
const SUPPORTED_CRS_LIST: readonly SupportedCrs[] = [
  "EPSG:22780",
  "EPSG:22770",
  "EPSG:32637",
  "EPSG:4326",
];

/** Brandkit-aligned fallback colors cycled when CAD layers lack a valid hex color. */
const LAYER_FALLBACK_PALETTE = [
  "#037E87",
  "#4A7BB7",
  "#4B6113",
  "#8A5A0B",
  "#14305E",
  "#0E98A3",
  "#607927",
  "#3C67A0",
] as const;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function stripExtension(fileName: string): string {
  const cleaned = fileName.trim().replace(/\.[^.]+$/, "");
  return cleaned || fileName.trim() || "Master Plan";
}

function normalizeLayerColor(raw: string | undefined, index: number): string {
  if (raw && HEX_COLOR_RE.test(raw)) {
    const upper = raw.toUpperCase();
    // Avoid invisible pure white or near-black defaults on light/dark basemaps
    if (upper !== "#FFFFFF" && upper !== "#000000") return upper;
  }
  return LAYER_FALLBACK_PALETTE[index % LAYER_FALLBACK_PALETTE.length]!;
}

function clamp2DPosition(pos: readonly number[]): [number, number] | null {
  const lng = pos[0];
  const lat = pos[1];
  if (
    typeof lng !== "number" ||
    typeof lat !== "number" ||
    !Number.isFinite(lng) ||
    !Number.isFinite(lat)
  ) {
    return null;
  }
  if (lng < -180 || lng > 180 || lat < -85 || lat > 85) return null;
  return [lng, lat];
}

function sanitizeRing(rawRing: readonly (readonly number[])[]): [number, number][] | null {
  const pts: [number, number][] = [];
  for (const raw of rawRing) {
    const pt = clamp2DPosition(raw);
    if (!pt) return null;
    const prev = pts[pts.length - 1];
    if (prev && prev[0] === pt[0] && prev[1] === pt[1]) continue;
    pts.push(pt);
  }
  if (pts.length < 3) return null;
  // Remove closing duplicate before checking interior uniqueness
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  const open =
    first[0] === last[0] && first[1] === last[1] ? pts.slice(0, -1) : pts;
  if (open.length < 3) return null;
  // Deduplicate repeated interior vertices while preserving order
  const seen = new Set<string>();
  const unique: [number, number][] = [];
  for (const pt of open) {
    const k = `${pt[0]},${pt[1]}`;
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(pt);
    }
  }
  if (unique.length < 3) return null;
  unique.push([unique[0]![0], unique[0]![1]]);
  return unique;
}

/**
 * Converts an importer geometry (which may be `MultiPoint` or carry 3D `Z` coords) into one or
 * more `@damascus/shared` `Geometry` objects ready for `featureInputSchema` validation.
 */
export function normalizeImportedGeometries(geometry: ImportedGeometry): Geometry[] {
  switch (geometry.type) {
    case "Point": {
      const pt = clamp2DPosition(geometry.coordinates);
      return pt ? [{ type: "Point", coordinates: pt }] : [];
    }
    case "MultiPoint": {
      const out: Geometry[] = [];
      for (const c of geometry.coordinates) {
        const pt = clamp2DPosition(c);
        if (pt) out.push({ type: "Point", coordinates: pt });
      }
      return out;
    }
    case "LineString": {
      const coords: [number, number][] = [];
      for (const c of geometry.coordinates) {
        const pt = clamp2DPosition(c);
        if (!pt) continue;
        const prev = coords[coords.length - 1];
        if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) coords.push(pt);
      }
      return coords.length >= 2 ? [{ type: "LineString", coordinates: coords }] : [];
    }
    case "MultiLineString": {
      const lines: [number, number][][] = [];
      for (const line of geometry.coordinates) {
        const coords: [number, number][] = [];
        for (const c of line) {
          const pt = clamp2DPosition(c);
          if (!pt) continue;
          const prev = coords[coords.length - 1];
          if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) coords.push(pt);
        }
        if (coords.length >= 2) lines.push(coords);
      }
      return lines.length > 0 ? [{ type: "MultiLineString", coordinates: lines }] : [];
    }
    case "Polygon": {
      const rings: [number, number][][] = [];
      for (const ring of geometry.coordinates) {
        const clean = sanitizeRing(ring);
        if (clean) rings.push(clean);
      }
      return rings.length > 0 ? [{ type: "Polygon", coordinates: rings }] : [];
    }
    case "MultiPolygon": {
      const polys: [number, number][][][] = [];
      for (const poly of geometry.coordinates) {
        const rings: [number, number][][] = [];
        for (const ring of poly) {
          const clean = sanitizeRing(ring);
          if (clean) rings.push(clean);
        }
        if (rings.length > 0) polys.push(rings);
      }
      return polys.length > 0 ? [{ type: "MultiPolygon", coordinates: polys }] : [];
    }
  }
}

/**
 * Sanitizes arbitrary imported properties into scalar key/value pairs accepted by `featureInputSchema`
 * (max 100 keys, key <= 100 chars, string <= 10,000 chars, finite numbers, booleans, null).
 */
export function sanitizeImportedProperties(
  feature: ImportedFeature,
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  const entries = Object.entries(feature.properties ?? {});
  for (const [rawKey, rawVal] of entries) {
    if (Object.keys(out).length >= 98) break;
    const key = rawKey.trim().slice(0, 100);
    if (!key) continue;
    if (rawVal === undefined) continue;
    if (rawVal === null || typeof rawVal === "boolean") {
      out[key] = rawVal;
    } else if (typeof rawVal === "number") {
      if (Number.isFinite(rawVal)) out[key] = rawVal;
    } else if (typeof rawVal === "string") {
      out[key] = rawVal.slice(0, 10000);
    } else {
      try {
        out[key] = JSON.stringify(rawVal).slice(0, 10000);
      } catch {
        // Skip non-serializable values
      }
    }
  }

  if (out.name === undefined || out.name === null || out.name === "") {
    const preferred =
      (typeof out.parcelCode === "string" && out.parcelCode.trim()) ||
      feature.textLabel?.trim() ||
      feature.sourceLayer?.trim() ||
      "";
    if (preferred) out.name = preferred.slice(0, 10000);
  }
  if (!("sourceLayer" in out) && feature.sourceLayer?.trim() && Object.keys(out).length < 100) {
    out.sourceLayer = feature.sourceLayer.trim().slice(0, 10000);
  }
  return out;
}

/** Computes `[minLng, minLat, maxLng, maxLat]` across a set of features, or `null` if empty. */
export function computeFeaturesBounds(
  features: readonly Pick<ImportBatchFeature, "geometry">[],
): [number, number, number, number] | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const f of features) {
    for (const [lng, lat] of geometryPositions(f.geometry)) {
      if (lng < minLng) minLng = lng;
      if (lat < minLat) minLat = lat;
      if (lng > maxLng) maxLng = lng;
      if (lat > maxLat) maxLat = lat;
    }
  }
  if (!Number.isFinite(minLng) || !Number.isFinite(minLat)) return null;
  return [minLng, minLat, maxLng, maxLat];
}

export interface PrepareImportPayloadOptions {
  doc: CadDocument;
  folderMode: FolderTargetMode;
  newFolderName: string;
  newFolderProjectId: string | null;
  existingGroupId: string | null;
  existingGroupCount: number;
  mappingMode: LayerMappingMode;
  mergedLayerName: string;
  defaultLayerKind: MapLayerKind;
  effectiveCrs: CrsSource;
}

export interface PreparedImportBundle {
  payload: ImportBatchPayload;
  skippedInvalidCount: number;
  parcelCodesJoinedCount: number;
  bounds: [number, number, number, number] | null;
  groupName: string | null;
  chunkCount: number;
}

/**
 * Converts a post-processed `CadDocument` into a schema-validated `ImportBatchPayload` ready for
 * chunked `POST /manage/map/import` execution, counting and safely skipping degenerate CAD shapes.
 */
export function prepareImportPayload(options: PrepareImportPayloadOptions): PreparedImportBundle {
  const {
    doc,
    folderMode,
    newFolderName,
    newFolderProjectId,
    existingGroupId,
    existingGroupCount,
    mappingMode,
    mergedLayerName,
    defaultLayerKind,
    effectiveCrs,
  } = options;

  const groupId =
    folderMode === "new"
      ? crypto.randomUUID()
      : folderMode === "existing" && existingGroupId
        ? existingGroupId
        : null;

  const trimmedFolder = newFolderName.trim().slice(0, 120);
  const group =
    folderMode === "new" && groupId && trimmedFolder
      ? {
          id: groupId,
          name: trimmedFolder,
          projectId: newFolderProjectId || null,
          zIndex: existingGroupCount,
          published: false,
          version: 0,
        }
      : undefined;

  const cadLayerColorMap = new Map(doc.layers.map((l) => [l.name, l.color]));
  const layerIdsBySource = new Map<string, string>();
  const layers: ImportBatchLayer[] = [];

  const sourceMetadata = { source: doc.fileName.slice(0, 240) };

  const ensureLayer = (sourceName: string): string => {
    const key = mappingMode === "merge" ? "__merged__" : sourceName || "0";
    const existing = layerIdsBySource.get(key);
    if (existing) return existing;

    const id = crypto.randomUUID();
    const index = layers.length;
    const rawName =
      mappingMode === "merge"
        ? mergedLayerName.trim() || stripExtension(doc.fileName)
        : sourceName.trim() || `Layer ${index + 1}`;
    const color =
      mappingMode === "merge"
        ? LAYER_FALLBACK_PALETTE[0]
        : normalizeLayerColor(cadLayerColorMap.get(sourceName), index);

    layers.push({
      id,
      name: rawName.slice(0, 100),
      color,
      kind: defaultLayerKind,
      published: false,
      groupId,
      zIndex: index,
      style: {},
      crsSource: effectiveCrs,
      fieldSchema: [],
      metadata: sourceMetadata,
      locked: false,
      strictSchema: false,
      reviewStatus: "draft",
      version: 0,
    });
    layerIdsBySource.set(key, id);
    return id;
  };

  const features: ImportBatchFeature[] = [];
  let skippedInvalidCount = 0;
  let parcelCodesJoinedCount = 0;

  for (const item of doc.features) {
    const geometries = normalizeImportedGeometries(item.geometry);
    if (geometries.length === 0) {
      skippedInvalidCount += 1;
      continue;
    }

    const props = sanitizeImportedProperties(item);
    let anyValidForItem = false;

    for (const geom of geometries) {
      const layerId = ensureLayer(item.sourceLayer);
      const candidate = {
        layerId,
        geometry: geom,
        properties: props,
        version: 0,
      };
      const parsed = featureInputSchema.safeParse(candidate);
      if (parsed.success) {
        features.push({ ...parsed.data, id: crypto.randomUUID() });
        anyValidForItem = true;
      } else {
        skippedInvalidCount += 1;
      }
    }

    if (
      anyValidForItem &&
      typeof props.parcelCode === "string" &&
      props.parcelCode.trim().length > 0
    ) {
      parcelCodesJoinedCount += 1;
    }
  }

  // Keep only layers that ended up with at least one valid feature
  const usedLayerIds = new Set(features.map((f) => f.layerId));
  const usedLayers = layers.filter((l) => usedLayerIds.has(l.id));

  const payload: ImportBatchPayload = {
    ...(group && usedLayers.length > 0 ? { group } : {}),
    layers: usedLayers,
    features,
  };

  const chunkCount = features.length > 0 ? chunkImportBatch(payload).length : 0;

  return {
    payload,
    skippedInvalidCount,
    parcelCodesJoinedCount,
    bounds: computeFeaturesBounds(features),
    groupName: group?.name ?? null,
    chunkCount,
  };
}

/** Parses and solves GCP rows using `solveHelmert2D` or `solveAffine2D`. */
export function solveGcpDraftRows(
  rows: readonly GcpDraftRow[],
  mode: GcpMode,
  sourceCrs: SupportedCrs | "local",
): { transform: AlignmentTransform | null; errorCode: string | null; validPairs: ControlPointPair[] } {
  const validPairs: ControlPointPair[] = [];
  for (const row of rows) {
    const sx = Number(row.sourceX.trim());
    const sy = Number(row.sourceY.trim());
    const tx = Number(row.targetLng.trim());
    const ty = Number(row.targetLat.trim());
    const anyFilled =
      row.sourceX.trim() !== "" ||
      row.sourceY.trim() !== "" ||
      row.targetLng.trim() !== "" ||
      row.targetLat.trim() !== "";
    if (!anyFilled) continue;
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(tx) || !Number.isFinite(ty)) {
      return { transform: null, errorCode: "invalid_number", validPairs };
    }
    validPairs.push({ source: [sx, sy], target: [tx, ty] });
  }

  const minPoints = mode === "affine" ? 3 : 2;
  if (validPairs.length < minPoints) {
    return { transform: null, errorCode: "need_more_points", validPairs };
  }

  try {
    const transform =
      mode === "affine"
        ? solveAffine2D(validPairs, { sourceCrs, targetCrs: "EPSG:4326" })
        : solveHelmert2D(validPairs, { sourceCrs, targetCrs: "EPSG:4326" });
    return { transform, errorCode: null, validPairs };
  } catch {
    return { transform: null, errorCode: "degenerate_points", validPairs };
  }
}

function makeEmptyGcpRow(index: number): GcpDraftRow {
  return {
    id: `gcp-${index}-${Math.random().toString(36).slice(2, 7)}`,
    sourceX: "",
    sourceY: "",
    targetLng: "",
    targetLat: "",
  };
}

function formatFileSize(bytes: number, lang: string): string {
  if (bytes < 1024) return `${formatGisNumber(bytes, lang)} B`;
  if (bytes < 1024 * 1024) {
    return `${formatGisNumber(bytes / 1024, lang, { maximumFractionDigits: 1 })} KB`;
  }
  return `${formatGisNumber(bytes / (1024 * 1024), lang, { maximumFractionDigits: 2 })} MB`;
}

export default function MasterPlanImportModal({
  open,
  existingGroups,
  projects = [],
  onClose,
  onExecuteImport,
  onImported,
  parseOptions,
  initialDoc = null,
  initialStep,
}: MasterPlanImportModalProps) {
  const { t, i18n } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<WizardStep>(initialStep ?? (initialDoc ? 2 : 1));
  const [dragging, setDragging] = useState(false);
  const [selectedFileMeta, setSelectedFileMeta] = useState<{
    name: string;
    size: number;
    isDwg: boolean;
  } | null>(
    initialDoc
      ? { name: initialDoc.fileName, size: 0, isDwg: initialDoc.format === "dwg" }
      : null,
  );
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [rawDoc, setRawDoc] = useState<CadDocument | null>(initialDoc);

  // Step 2: CRS & Outlier Preview
  const [crsOverride, setCrsOverride] = useState<SupportedCrs | "auto">("auto");
  const [skipOutOfRegion, setSkipOutOfRegion] = useState(true);

  // Step 3: Layers & Parcel-Code Join
  const [layerSearch, setLayerSearch] = useState("");
  const [selectedLayers, setSelectedLayers] = useState<Set<string>>(
    () => new Set((initialDoc?.layers ?? []).filter((l) => l.defaultSelected).map((l) => l.name)),
  );
  const [skipInserts, setSkipInserts] = useState(true);
  const [joinTextToPolygons, setJoinTextToPolygons] = useState(true);

  // Step 4: Optional GCP Alignment
  const [gcpEnabled, setGcpEnabled] = useState(false);
  const [gcpMode, setGcpMode] = useState<GcpMode>("helmert");
  const [gcpRows, setGcpRows] = useState<GcpDraftRow[]>(() => [
    makeEmptyGcpRow(1),
    makeEmptyGcpRow(2),
  ]);

  // Step 5: Target Project Folder & Chunked Import
  const [folderMode, setFolderMode] = useState<FolderTargetMode>("new");
  const [newFolderName, setNewFolderName] = useState(() =>
    initialDoc ? stripExtension(initialDoc.fileName) : "",
  );
  const [newFolderProjectId, setNewFolderProjectId] = useState<string>("");
  const [existingGroupId, setExistingGroupId] = useState<string>(
    () => existingGroups[0]?.id ?? "",
  );
  const [mappingMode, setMappingMode] = useState<LayerMappingMode>("per_layer");
  const [mergedLayerName, setMergedLayerName] = useState(() =>
    initialDoc ? stripExtension(initialDoc.fileName) : "",
  );
  const [defaultLayerKind, setDefaultLayerKind] = useState<MapLayerKind>(() =>
    initialDoc && (initialDoc.format === "dwg" || initialDoc.format === "dxf")
      ? "zoning"
      : "general",
  );
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [importError, setImportError] = useState<string | null>(null);

  const effectiveSourceCrs: CrsSource = useMemo(() => {
    if (crsOverride !== "auto") return crsOverride;
    return rawDoc?.detectedCrs.crs ?? "local";
  }, [crsOverride, rawDoc]);

  const gcpSolution = useMemo(() => {
    if (!gcpEnabled) return { transform: null, errorCode: null, validPairs: [] };
    return solveGcpDraftRows(gcpRows, gcpMode, effectiveSourceCrs);
  }, [gcpEnabled, gcpRows, gcpMode, effectiveSourceCrs]);

  // Step 2 diagnostic preview (keeps out-of-region items flagged so both counts are accurate)
  const regionPreview = useMemo(() => {
    if (!rawDoc) return null;
    const diagnostic = postprocessDocument(rawDoc, {
      sourceCrs: crsOverride,
      skipOutOfRegion: false,
      skipInserts: false,
      joinTextToPolygons: false,
    });
    const totalEntities = diagnostic.features.length;
    const outOfRegionCount = diagnostic.outOfRegionCount;
    const inRegionCount = diagnostic.features.filter((f) => !f.isOutOfRegion).length;
    const insertCount = rawDoc.features.filter(
      (f) => f.entityType.toUpperCase() === "INSERT",
    ).length;
    return {
      totalEntities,
      inRegionCount,
      outOfRegionCount,
      insertCount,
      textCount: rawDoc.textEntities.length,
    };
  }, [rawDoc, crsOverride]);

  // Step 5 final post-processed document and chunked payload preview
  const finalPreview = useMemo(() => {
    if (!rawDoc || step < 5) return null;
    const processed = postprocessDocument(rawDoc, {
      sourceCrs: crsOverride,
      skipOutOfRegion,
      skipInserts,
      selectedLayers: rawDoc.layers.length > 0 ? selectedLayers : undefined,
      joinTextToPolygons,
      alignmentTransform: gcpEnabled && gcpSolution.transform ? gcpSolution.transform : undefined,
    });
    return prepareImportPayload({
      doc: processed,
      folderMode,
      newFolderName,
      newFolderProjectId: newFolderProjectId || null,
      existingGroupId: existingGroupId || null,
      existingGroupCount: existingGroups.length,
      mappingMode,
      mergedLayerName,
      defaultLayerKind,
      effectiveCrs: effectiveSourceCrs,
    });
  }, [
    rawDoc,
    step,
    crsOverride,
    skipOutOfRegion,
    skipInserts,
    selectedLayers,
    joinTextToPolygons,
    gcpEnabled,
    gcpSolution.transform,
    folderMode,
    newFolderName,
    newFolderProjectId,
    existingGroupId,
    existingGroups.length,
    mappingMode,
    mergedLayerName,
    defaultLayerKind,
    effectiveSourceCrs,
  ]);

  const filteredLayers = useMemo(() => {
    if (!rawDoc) return [];
    const q = layerSearch.trim().toLowerCase();
    if (!q) return rawDoc.layers;
    return rawDoc.layers.filter((l) => l.name.toLowerCase().includes(q));
  }, [rawDoc, layerSearch]);

  if (!open) return null;

  const projectLabel = (project: Pick<Project, "id" | "name">) =>
    i18n.language.startsWith("en") ? project.name.en || project.name.ar : project.name.ar;

  const crsLabel = (crs: CrsSource) => {
    switch (crs) {
      case "EPSG:22780":
        return t("masterImport.crs.epsg22780");
      case "EPSG:22770":
        return t("masterImport.crs.epsg22770");
      case "EPSG:32637":
        return t("masterImport.crs.epsg32637");
      case "EPSG:4326":
        return t("masterImport.crs.epsg4326");
      default:
        return t("masterImport.crs.local");
    }
  };

  async function handleFileSelected(file: File | null | undefined) {
    if (!file) return;
    const format = detectImportFormat(file.name);
    setParseError(null);
    setImportError(null);
    setSelectedFileMeta({ name: file.name, size: file.size, isDwg: format === "dwg" });

    if (!format) {
      setParseError(t("masterImport.errors.unsupportedFormat"));
      return;
    }

    setParsing(true);
    try {
      const parsed = await parseSpatialFile(file, file.name, {
        includeInserts: true,
        ...parseOptions,
      });
      if (parsed.features.length === 0 && parsed.textEntities.length === 0) {
        setParseError(t("masterImport.errors.emptyFile"));
        setRawDoc(null);
        return;
      }
      setRawDoc(parsed);
      setCrsOverride("auto");
      setSkipOutOfRegion(true);
      setSkipInserts(true);
      setJoinTextToPolygons(true);
      setSelectedLayers(
        new Set(parsed.layers.filter((l) => l.defaultSelected).map((l) => l.name)),
      );
      setGcpEnabled(false);
      setNewFolderName(stripExtension(parsed.fileName));
      setMergedLayerName(stripExtension(parsed.fileName));
      setDefaultLayerKind(
        parsed.format === "dwg" || parsed.format === "dxf" ? "zoning" : "general",
      );
      setStep(2);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (format === "dwg" && /wasm|worker|libredwg/i.test(msg)) {
        setParseError(t("masterImport.errors.dwgWorkerFailed"));
      } else {
        setParseError(t("masterImport.errors.parseFailed"));
      }
      setRawDoc(null);
    } finally {
      setParsing(false);
    }
  }

  function handleToggleLayer(name: string) {
    setSelectedLayers((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function handleSelectAllLayers() {
    if (!rawDoc) return;
    setSelectedLayers(new Set(rawDoc.layers.map((l) => l.name)));
  }

  function handleSelectActiveLayers() {
    if (!rawDoc) return;
    setSelectedLayers(new Set(rawDoc.layers.filter((l) => l.defaultSelected).map((l) => l.name)));
  }

  function handleSelectNoLayers() {
    setSelectedLayers(new Set());
  }

  function handleSwitchGcpMode(nextMode: GcpMode) {
    setGcpMode(nextMode);
    const minNeeded = nextMode === "affine" ? 3 : 2;
    setGcpRows((prev) => {
      if (prev.length >= minNeeded) return prev;
      const copy = [...prev];
      while (copy.length < minNeeded) copy.push(makeEmptyGcpRow(copy.length + 1));
      return copy;
    });
  }

  function handleUpdateGcpRow(
    id: string,
    field: keyof Omit<GcpDraftRow, "id">,
    value: string,
  ) {
    setGcpRows((prev) => prev.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  }

  async function handleRunImport() {
    if (!finalPreview || finalPreview.payload.features.length === 0 || importing) return;
    setImporting(true);
    setImportError(null);
    setImportProgress({ done: 0, total: finalPreview.payload.features.length });

    try {
      await onExecuteImport(finalPreview.payload, (done, total) => {
        setImportProgress({ done, total });
      });
      onImported?.({
        importedCount: finalPreview.payload.features.length,
        layersCount: finalPreview.payload.layers.length,
        skippedInvalidCount: finalPreview.skippedInvalidCount,
        groupName: finalPreview.groupName,
        bounds: finalPreview.bounds,
        firstLayerId: finalPreview.payload.layers[0]?.id ?? null,
      });
      onClose();
    } catch {
      setImportError(t("masterImport.errors.importFailed"));
    } finally {
      setImporting(false);
    }
  }

  const steps: Array<{ id: WizardStep; label: string }> = [
    { id: 1, label: t("masterImport.steps.file") },
    { id: 2, label: t("masterImport.steps.crs") },
    { id: 3, label: t("masterImport.steps.layers") },
    { id: 4, label: t("masterImport.steps.gcp") },
    { id: 5, label: t("masterImport.steps.import") },
  ];

  const canProceedFromStep2 = Boolean(rawDoc);
  const canProceedFromStep3 =
    Boolean(rawDoc) && (rawDoc!.layers.length === 0 || selectedLayers.size > 0);
  const canProceedFromStep4 = !gcpEnabled || Boolean(gcpSolution.transform);
  const folderValid =
    folderMode === "none" ||
    (folderMode === "new" && newFolderName.trim().length > 0) ||
    (folderMode === "existing" && existingGroupId.length > 0);
  const layerMappingValid = mappingMode === "per_layer" || mergedLayerName.trim().length > 0;
  const canImport =
    Boolean(finalPreview) &&
    finalPreview!.payload.features.length > 0 &&
    folderValid &&
    layerMappingValid &&
    !importing;

  const progressPct =
    importProgress && importProgress.total > 0
      ? Math.min(100, Math.round((importProgress.done / importProgress.total) * 100))
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("masterImport.title")}
      data-testid="master-plan-import-modal"
      className="gis-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
    >
      <div className="solid-panel flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-[4px] border border-line-strong bg-surface-raised shadow-md dark:shadow-none">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[2px] bg-primary-subtle text-primary">
              <FileUp className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-ink">{t("masterImport.title")}</h2>
              <p className="mt-0.5 text-sm text-ink-muted">{t("masterImport.subtitle")}</p>
            </div>
          </div>
          <button
            type="button"
            data-testid="master-import-close"
            onClick={onClose}
            disabled={importing || parsing}
            aria-label={t("admin.close")}
            className="flex size-8 shrink-0 items-center justify-center rounded-[2px] text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-40"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* 5-Step Stepper */}
        <nav
          aria-label={t("masterImport.stepperLabel")}
          data-testid="master-plan-stepper"
          className="flex items-center gap-1.5 overflow-x-auto border-b border-line bg-surface px-4 py-2.5 sm:px-5"
        >
          {steps.map((s) => {
            const isActive = step === s.id;
            const isCompleted = step > s.id;
            const clickable = !importing && !parsing && (s.id === 1 || (rawDoc !== null && s.id < step));
            return (
              <button
                key={s.id}
                type="button"
                disabled={!clickable}
                onClick={() => clickable && setStep(s.id)}
                data-testid={`import-stepper-${s.id}`}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-[4px] px-2.5 py-1.5 text-sm font-bold transition-colors ${
                  isActive
                    ? "bg-primary text-on-primary"
                    : isCompleted
                      ? "bg-ok-subtle text-ok hover:bg-surface-elevated"
                      : "bg-surface-elevated text-ink-muted border border-line"
                } disabled:cursor-default`}
              >
                <span className="inline-flex size-5 items-center justify-center rounded-[2px] bg-black/10 font-mono text-sm tabular-nums">
                  {isCompleted ? (
                    <Check className="size-3.5" aria-hidden="true" />
                  ) : (
                    formatGisNumber(s.id, i18n.language)
                  )}
                </span>
                <span>{s.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* STEP 1 — SELECT FILE */}
          {step === 1 && (
            <div data-testid="import-step-1" className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  void handleFileSelected(file);
                }}
                className={`flex flex-col items-center justify-center rounded-[4px] border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
                  dragging
                    ? "border-primary bg-primary-subtle"
                    : "border-line-strong bg-surface hover:border-primary/60"
                }`}
              >
                {parsing ? (
                  <div data-testid="import-parse-spinner" className="space-y-3">
                    <Loader2 className="mx-auto size-10 animate-spin text-primary" aria-hidden="true" />
                    <p className="text-base font-bold text-ink">
                      {selectedFileMeta?.isDwg
                        ? t("masterImport.step1.parsingDwg")
                        : t("masterImport.step1.parsing")}
                    </p>
                    {selectedFileMeta && (
                      <p className="text-sm text-ink-muted tabular-nums">
                        {selectedFileMeta.name}
                        {selectedFileMeta.size > 0
                          ? ` · ${formatFileSize(selectedFileMeta.size, i18n.language)}`
                          : ""}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="mx-auto flex size-12 items-center justify-center rounded-[4px] bg-primary-subtle text-primary">
                      <Upload className="size-6" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-base font-bold text-ink">
                        {t("masterImport.step1.dropTitle")}
                      </p>
                      <p className="text-sm text-ink-muted">
                        {t("masterImport.step1.dropHint")}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="master-import-choose-file"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-[4px] bg-primary px-4 py-2.5 text-[15px] font-bold text-on-primary hover:bg-primary-hover"
                    >
                      <FileUp className="size-4" aria-hidden="true" />
                      <span>{t("masterImport.step1.chooseFile")}</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      data-testid="master-import-file-input"
                      type="file"
                      accept={ACCEPTED_EXTENSIONS}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        void handleFileSelected(f);
                      }}
                      className="hidden"
                    />
                  </div>
                )}
              </div>

              {/* Format chips */}
              <div className="space-y-2">
                <p className="text-sm font-bold text-ink-muted">
                  {t("masterImport.step1.supportedFormats")}
                </p>
                <div className="flex flex-wrap gap-2" data-testid="import-format-chips">
                  {FORMAT_CHIPS.map((chip) => (
                    <span
                      key={chip}
                      dir="ltr"
                      className="rounded-[2px] border border-line bg-surface-elevated px-2.5 py-1 font-mono text-sm font-bold text-ink"
                    >
                      {chip}
                    </span>
                  ))}
                </div>
              </div>

              {selectedFileMeta && !parsing && !parseError && rawDoc && (
                <div className="flex items-center justify-between gap-2 rounded-[4px] border border-line bg-surface-elevated px-3.5 py-2.5 text-sm">
                  <span className="truncate font-bold text-ink">{selectedFileMeta.name}</span>
                  {selectedFileMeta.size > 0 && (
                    <span className="shrink-0 font-mono text-ink-muted tabular-nums">
                      {formatFileSize(selectedFileMeta.size, i18n.language)}
                    </span>
                  )}
                </div>
              )}

              {parseError && (
                <div
                  role="alert"
                  data-testid="import-parse-error"
                  className="flex items-start gap-2.5 rounded-[4px] border border-danger/40 bg-danger-subtle p-3.5 text-sm font-medium text-danger"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p className="flex-1">{parseError}</p>
                </div>
              )}
            </div>
          )}

          {/* STEP 2 — CRS & REGION PREVIEW */}
          {step === 2 && rawDoc && regionPreview && (
            <div data-testid="import-step-2" className="space-y-4">
              <div className="rounded-[4px] border border-line bg-surface-elevated p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Compass className="size-5 text-primary" aria-hidden="true" />
                    <h3 className="text-base font-bold text-ink">
                      {t("masterImport.step2.detectedTitle")}
                    </h3>
                  </div>
                  <span
                    data-testid="detected-crs-badge"
                    dir="ltr"
                    className="rounded-[2px] bg-primary-subtle px-2.5 py-1 font-mono text-sm font-bold text-primary"
                  >
                    {rawDoc.detectedCrs.crs} ·{" "}
                    {t(`masterImport.confidence.${rawDoc.detectedCrs.confidence}`)}
                  </span>
                </div>

                <label className="block space-y-1.5">
                  <span className="block text-sm font-bold text-ink-muted">
                    {t("masterImport.step2.crsOverride")}
                  </span>
                  <select
                    data-testid="import-crs-select"
                    value={crsOverride}
                    onChange={(e) => setCrsOverride(e.target.value as SupportedCrs | "auto")}
                    className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2.5 text-base font-medium text-ink focus:border-primary focus:outline-none"
                  >
                    <option value="auto">
                      {t("masterImport.step2.autoOption", {
                        crs: crsLabel(rawDoc.detectedCrs.crs),
                      })}
                    </option>
                    {SUPPORTED_CRS_LIST.map((crs) => (
                      <option key={crs} value={crs}>
                        {crsLabel(crs)}
                      </option>
                    ))}
                  </select>
                </label>

                {effectiveSourceCrs === "local" && (
                  <div className="flex items-start gap-2 rounded-[4px] border border-warn/40 bg-warn-subtle p-3 text-sm text-warn">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <p>{t("masterImport.step2.localCrsHint")}</p>
                  </div>
                )}
              </div>

              {/* Region summary KPI cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-[4px] border border-line bg-surface-elevated p-3.5">
                  <p className="text-sm font-medium text-ink-muted">
                    {t("masterImport.step2.totalEntities")}
                  </p>
                  <p
                    data-testid="preview-total-count"
                    className="mt-1 text-xl font-bold text-ink tabular-nums"
                  >
                    {formatGisNumber(regionPreview.totalEntities, i18n.language)}
                  </p>
                </div>

                <div className="rounded-[4px] border border-line bg-surface-elevated p-3.5">
                  <p className="text-sm font-medium text-ink-muted">
                    {t("masterImport.step2.inRegionCount")}
                  </p>
                  <p
                    data-testid="preview-in-region-count"
                    className="mt-1 text-xl font-bold text-ok tabular-nums"
                  >
                    {formatGisNumber(regionPreview.inRegionCount, i18n.language)}
                  </p>
                </div>

                <div className="rounded-[4px] border border-line bg-surface-elevated p-3.5">
                  <p className="text-sm font-medium text-ink-muted">
                    {t("masterImport.step2.outOfRegionCount")}
                  </p>
                  <p
                    data-testid="preview-out-of-region-count"
                    className={`mt-1 text-xl font-bold tabular-nums ${
                      regionPreview.outOfRegionCount > 0 ? "text-warn" : "text-ink"
                    }`}
                  >
                    {formatGisNumber(regionPreview.outOfRegionCount, i18n.language)}
                  </p>
                </div>
              </div>

              {regionPreview.outOfRegionCount > 0 && (
                <div
                  data-testid="outlier-warning-banner"
                  className="flex items-start gap-2.5 rounded-[4px] border border-warn/40 bg-warn-subtle p-3.5 text-sm text-warn"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p>
                    {t("masterImport.step2.outlierExplanation", {
                      count: formatGisNumber(regionPreview.outOfRegionCount, i18n.language),
                    })}
                  </p>
                </div>
              )}

              <label className="flex items-start gap-3 rounded-[4px] border border-line bg-surface-elevated p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="toggle-skip-out-of-region"
                  checked={skipOutOfRegion}
                  onChange={(e) => setSkipOutOfRegion(e.target.checked)}
                  className="mt-1 size-4 accent-primary"
                />
                <span className="space-y-0.5">
                  <span className="block text-sm font-bold text-ink">
                    {t("masterImport.step2.skipOutOfRegion")}
                  </span>
                  <span className="block text-sm text-ink-muted">
                    {t("masterImport.step2.skipOutOfRegionHint")}
                  </span>
                </span>
              </label>
            </div>
          )}

          {/* STEP 3 — CAD LAYERS & PARCEL-CODE JOIN */}
          {step === 3 && rawDoc && regionPreview && (
            <div data-testid="import-step-3" className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-ink-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    data-testid="layer-search-input"
                    value={layerSearch}
                    onChange={(e) => setLayerSearch(e.target.value)}
                    placeholder={t("masterImport.step3.searchPlaceholder")}
                    className="w-full rounded-[4px] border border-line-strong bg-surface-sunken py-2 ps-9 pe-3 text-base text-ink focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="layers-select-all"
                    onClick={handleSelectAllLayers}
                    className="rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface"
                  >
                    {t("masterImport.step3.selectAll")}
                  </button>
                  <button
                    type="button"
                    data-testid="layers-select-active"
                    onClick={handleSelectActiveLayers}
                    className="rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-primary hover:bg-surface"
                  >
                    {t("masterImport.step3.activeOnly")}
                  </button>
                  <button
                    type="button"
                    data-testid="layers-select-none"
                    onClick={handleSelectNoLayers}
                    className="rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink-muted hover:bg-surface"
                  >
                    {t("masterImport.step3.selectNone")}
                  </button>
                </div>
              </div>

              {/* Scrollable layer checklist */}
              <div
                data-testid="cad-layer-checklist"
                className="max-h-60 overflow-y-auto divide-y divide-line rounded-[4px] border border-line bg-surface-elevated"
              >
                {filteredLayers.length === 0 ? (
                  <p className="p-4 text-center text-sm text-ink-muted">
                    {t("masterImport.step3.noLayersMatch")}
                  </p>
                ) : (
                  filteredLayers.map((layer) => {
                    const checked = selectedLayers.has(layer.name);
                    return (
                      <label
                        key={layer.name}
                        data-testid="cad-layer-row"
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-surface cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleLayer(layer.name)}
                            className="size-4 shrink-0 accent-primary"
                          />
                          <span
                            className="size-4 shrink-0 rounded-[2px] border border-line-strong"
                            style={{ backgroundColor: layer.color }}
                            aria-hidden="true"
                          />
                          <span className="truncate text-sm font-bold text-ink">{layer.name}</span>
                          {layer.frozen && (
                            <span
                              data-testid="cad-layer-frozen-badge"
                              className="shrink-0 rounded-[2px] bg-warn-subtle px-2 py-0.5 text-sm font-bold text-warn"
                            >
                              {t("masterImport.step3.frozenBadge")}
                            </span>
                          )}
                          {layer.off && (
                            <span
                              data-testid="cad-layer-off-badge"
                              className="shrink-0 rounded-[2px] bg-surface-sunken px-2 py-0.5 text-sm font-bold text-ink-muted border border-line"
                            >
                              {t("masterImport.step3.offBadge")}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 rounded-[2px] border border-line bg-surface px-2.5 py-0.5 font-mono text-sm font-bold text-ink-muted tabular-nums">
                          {formatGisNumber(layer.entityCount, i18n.language)}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              {/* Post-processing toggles */}
              <div className="space-y-2.5">
                <label className="flex items-start gap-3 rounded-[4px] border border-line bg-surface-elevated p-3.5 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="toggle-skip-inserts"
                    checked={skipInserts}
                    onChange={(e) => setSkipInserts(e.target.checked)}
                    className="mt-1 size-4 accent-primary"
                  />
                  <span className="space-y-0.5">
                    <span className="block text-sm font-bold text-ink">
                      {t("masterImport.step3.skipInserts")}
                    </span>
                    <span className="block text-sm text-ink-muted">
                      {t("masterImport.step3.skipInsertsHint", {
                        count: formatGisNumber(regionPreview.insertCount, i18n.language),
                      })}
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-3 rounded-[4px] border border-line bg-surface-elevated p-3.5 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="toggle-join-parcel-codes"
                    checked={joinTextToPolygons}
                    onChange={(e) => setJoinTextToPolygons(e.target.checked)}
                    className="mt-1 size-4 accent-primary"
                  />
                  <span className="space-y-0.5">
                    <span className="block text-sm font-bold text-ink">
                      {t("masterImport.step3.joinParcelCodes")}
                    </span>
                    <span className="block text-sm text-ink-muted">
                      {t("masterImport.step3.joinParcelCodesHint", {
                        count: formatGisNumber(regionPreview.textCount, i18n.language),
                      })}
                    </span>
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* STEP 4 — OPTIONAL GCP ALIGNMENT */}
          {step === 4 && rawDoc && (
            <div data-testid="import-step-4" className="space-y-4">
              <div className="flex flex-col gap-3 rounded-[4px] border border-line bg-surface-elevated p-4 sm:flex-row sm:items-center sm:justify-between">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="toggle-gcp-enabled"
                    checked={gcpEnabled}
                    onChange={(e) => setGcpEnabled(e.target.checked)}
                    className="mt-1 size-4 accent-primary"
                  />
                  <span className="space-y-0.5">
                    <span className="flex items-center gap-1.5 text-base font-bold text-ink">
                      <Crosshair className="size-4 text-primary" aria-hidden="true" />
                      <span>{t("masterImport.step4.enableTitle")}</span>
                    </span>
                    <span className="block text-sm text-ink-muted">
                      {t("masterImport.step4.enableHint")}
                    </span>
                  </span>
                </label>

                <button
                  type="button"
                  data-testid="gcp-skip-btn"
                  onClick={() => {
                    setGcpEnabled(false);
                    setStep(5);
                  }}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[4px] border border-line-strong bg-surface px-3.5 py-2 text-[15px] font-bold text-ink hover:bg-surface-sunken"
                >
                  <SkipForward className="size-4 gis-icon-rtl" aria-hidden="true" />
                  <span>{t("masterImport.step4.skipButton")}</span>
                </button>
              </div>

              {gcpEnabled && (
                <div className="space-y-4 rounded-[4px] border border-line bg-surface-elevated p-4">
                  {/* Transform mode toggle */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      data-testid="gcp-mode-helmert"
                      onClick={() => handleSwitchGcpMode("helmert")}
                      className={`rounded-[4px] border p-3 text-start transition-colors ${
                        gcpMode === "helmert"
                          ? "border-primary bg-primary-subtle text-ink"
                          : "border-line bg-surface text-ink-muted hover:text-ink"
                      }`}
                    >
                      <span className="block text-sm font-bold text-ink">
                        {t("masterImport.step4.helmertTitle")}
                      </span>
                      <span className="block text-sm text-ink-muted">
                        {t("masterImport.step4.helmertHint")}
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="gcp-mode-affine"
                      onClick={() => handleSwitchGcpMode("affine")}
                      className={`rounded-[4px] border p-3 text-start transition-colors ${
                        gcpMode === "affine"
                          ? "border-primary bg-primary-subtle text-ink"
                          : "border-line bg-surface text-ink-muted hover:text-ink"
                      }`}
                    >
                      <span className="block text-sm font-bold text-ink">
                        {t("masterImport.step4.affineTitle")}
                      </span>
                      <span className="block text-sm text-ink-muted">
                        {t("masterImport.step4.affineHint")}
                      </span>
                    </button>
                  </div>

                  {/* Control Point Rows */}
                  <div className="space-y-2.5">
                    {gcpRows.map((row, idx) => {
                      const residual = gcpSolution.transform?.residuals[idx];
                      return (
                        <div
                          key={row.id}
                          data-testid="gcp-pair-row"
                          className="rounded-[4px] border border-line bg-surface p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-ink tabular-nums">
                              {t("masterImport.step4.pointLabel", {
                                index: formatGisNumber(idx + 1, i18n.language),
                              })}
                            </span>
                            <div className="flex items-center gap-2">
                              {residual && (
                                <span className="rounded-[2px] bg-surface-elevated px-2 py-0.5 font-mono text-sm text-ink-muted tabular-nums">
                                  {formatGisNumber(residual.errorMeters, i18n.language, {
                                    maximumFractionDigits: 2,
                                  })}{" "}
                                  {t("map.basemapLayers.metres")}
                                </span>
                              )}
                              {gcpRows.length > (gcpMode === "affine" ? 3 : 2) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setGcpRows((prev) => prev.filter((r) => r.id !== row.id))
                                  }
                                  aria-label={t("masterImport.step4.removePoint")}
                                  className="rounded-[2px] p-1 text-danger hover:bg-danger-subtle"
                                >
                                  <Trash2 className="size-4" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <label className="space-y-1">
                              <span className="block text-sm text-ink-muted">
                                {t("masterImport.step4.sourceX")}
                              </span>
                              <input
                                type="number"
                                step="any"
                                dir="ltr"
                                value={row.sourceX}
                                onChange={(e) =>
                                  handleUpdateGcpRow(row.id, "sourceX", e.target.value)
                                }
                                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-2 text-base font-mono text-ink"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-sm text-ink-muted">
                                {t("masterImport.step4.sourceY")}
                              </span>
                              <input
                                type="number"
                                step="any"
                                dir="ltr"
                                value={row.sourceY}
                                onChange={(e) =>
                                  handleUpdateGcpRow(row.id, "sourceY", e.target.value)
                                }
                                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-2 text-base font-mono text-ink"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-sm text-ink-muted">
                                {t("masterImport.step4.targetLng")}
                              </span>
                              <input
                                type="number"
                                step="any"
                                dir="ltr"
                                value={row.targetLng}
                                onChange={(e) =>
                                  handleUpdateGcpRow(row.id, "targetLng", e.target.value)
                                }
                                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-2 text-base font-mono text-ink"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-sm text-ink-muted">
                                {t("masterImport.step4.targetLat")}
                              </span>
                              <input
                                type="number"
                                step="any"
                                dir="ltr"
                                value={row.targetLat}
                                onChange={(e) =>
                                  handleUpdateGcpRow(row.id, "targetLat", e.target.value)
                                }
                                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-2 text-base font-mono text-ink"
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    data-testid="gcp-add-point"
                    onClick={() =>
                      setGcpRows((prev) => [...prev, makeEmptyGcpRow(prev.length + 1)])
                    }
                    className="inline-flex items-center gap-1.5 rounded-[4px] border border-line-strong bg-surface px-3.5 py-2 text-sm font-bold text-ink hover:bg-surface-sunken"
                  >
                    <Plus className="size-4 text-primary" aria-hidden="true" />
                    <span>{t("masterImport.step4.addPoint")}</span>
                  </button>

                  {/* Live RMS Readout */}
                  {gcpSolution.transform ? (
                    <div
                      data-testid="gcp-rms-readout"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-ok/40 bg-ok-subtle px-4 py-3 text-sm text-ok"
                    >
                      <span className="flex items-center gap-2 font-bold">
                        <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                        <span>{t("masterImport.step4.rmsLabel")}</span>
                      </span>
                      <span className="font-mono text-base font-bold tabular-nums">
                        {formatGisNumber(gcpSolution.transform.rmsErrorMeters, i18n.language, {
                          maximumFractionDigits: 2,
                        })}{" "}
                        {t("map.basemapLayers.metres")}
                      </span>
                    </div>
                  ) : (
                    <div
                      data-testid="gcp-status-hint"
                      className="flex items-start gap-2 rounded-[4px] border border-warn/40 bg-warn-subtle px-3.5 py-2.5 text-sm text-warn"
                    >
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      <span>
                        {gcpSolution.errorCode === "degenerate_points"
                          ? t("masterImport.step4.degenerateError")
                          : gcpSolution.errorCode === "invalid_number"
                            ? t("masterImport.step4.invalidNumberError")
                            : t("masterImport.step4.needPointsHint", {
                                count: formatGisNumber(
                                  gcpMode === "affine" ? 3 : 2,
                                  i18n.language,
                                ),
                              })}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STEP 5 — TARGET PROJECT FOLDER & CHUNKED IMPORT */}
          {step === 5 && rawDoc && finalPreview && (
            <div data-testid="import-step-5" className="space-y-4">
              {/* Target folder */}
              <div className="rounded-[4px] border border-line bg-surface-elevated p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <FolderPlus className="size-5 text-primary" aria-hidden="true" />
                  <h3 className="text-base font-bold text-ink">
                    {t("masterImport.step5.folderSection")}
                  </h3>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="folder-mode-new"
                    onClick={() => setFolderMode("new")}
                    disabled={importing}
                    className={`rounded-[4px] border px-3.5 py-2 text-sm font-bold ${
                      folderMode === "new"
                        ? "border-primary bg-primary-subtle text-primary"
                        : "border-line-strong bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    {t("masterImport.step5.newFolder")}
                  </button>
                  {existingGroups.length > 0 && (
                    <button
                      type="button"
                      data-testid="folder-mode-existing"
                      onClick={() => {
                        setFolderMode("existing");
                        if (!existingGroupId && existingGroups[0]) {
                          setExistingGroupId(existingGroups[0].id);
                        }
                      }}
                      disabled={importing}
                      className={`rounded-[4px] border px-3.5 py-2 text-sm font-bold ${
                        folderMode === "existing"
                          ? "border-primary bg-primary-subtle text-primary"
                          : "border-line-strong bg-surface text-ink-muted hover:text-ink"
                      }`}
                    >
                      {t("masterImport.step5.existingFolder")}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="folder-mode-none"
                    onClick={() => setFolderMode("none")}
                    disabled={importing}
                    className={`rounded-[4px] border px-3.5 py-2 text-sm font-bold ${
                      folderMode === "none"
                        ? "border-primary bg-primary-subtle text-primary"
                        : "border-line-strong bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    {t("masterImport.step5.noFolder")}
                  </button>
                </div>

                {folderMode === "new" && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block space-y-1">
                      <span className="block text-sm font-bold text-ink-muted">
                        {t("masterImport.step5.folderName")}
                      </span>
                      <input
                        type="text"
                        data-testid="import-folder-name"
                        maxLength={120}
                        disabled={importing}
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        placeholder={t("layers.folders.namePlaceholder")}
                        className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base text-ink focus:border-primary focus:outline-none"
                      />
                    </label>
                    {projects.length > 0 && (
                      <label className="block space-y-1">
                        <span className="block text-sm font-bold text-ink-muted">
                          {t("layers.folders.project")}
                        </span>
                        <select
                          data-testid="import-folder-project"
                          disabled={importing}
                          value={newFolderProjectId}
                          onChange={(e) => setNewFolderProjectId(e.target.value)}
                          className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base text-ink focus:border-primary focus:outline-none"
                        >
                          <option value="">{t("layers.folders.noProject")}</option>
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {projectLabel(p)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}

                {folderMode === "existing" && existingGroups.length > 0 && (
                  <label className="block space-y-1">
                    <span className="block text-sm font-bold text-ink-muted">
                      {t("masterImport.step5.chooseExistingFolder")}
                    </span>
                    <select
                      data-testid="import-existing-folder-select"
                      disabled={importing}
                      value={existingGroupId}
                      onChange={(e) => setExistingGroupId(e.target.value)}
                      className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base text-ink focus:border-primary focus:outline-none"
                    >
                      {existingGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {/* Layer Mapping */}
              <div className="rounded-[4px] border border-line bg-surface-elevated p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Layers className="size-5 text-primary" aria-hidden="true" />
                  <h3 className="text-base font-bold text-ink">
                    {t("masterImport.step5.layerMappingSection")}
                  </h3>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    data-testid="mapping-mode-per-layer"
                    disabled={importing}
                    onClick={() => setMappingMode("per_layer")}
                    className={`rounded-[4px] border p-3 text-start ${
                      mappingMode === "per_layer"
                        ? "border-primary bg-primary-subtle text-ink"
                        : "border-line bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    <span className="block text-sm font-bold text-ink">
                      {t("masterImport.step5.perLayerTitle")}
                    </span>
                    <span className="block text-sm text-ink-muted">
                      {t("masterImport.step5.perLayerHint")}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="mapping-mode-merge"
                    disabled={importing}
                    onClick={() => setMappingMode("merge")}
                    className={`rounded-[4px] border p-3 text-start ${
                      mappingMode === "merge"
                        ? "border-primary bg-primary-subtle text-ink"
                        : "border-line bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    <span className="block text-sm font-bold text-ink">
                      {t("masterImport.step5.mergeLayerTitle")}
                    </span>
                    <span className="block text-sm text-ink-muted">
                      {t("masterImport.step5.mergeLayerHint")}
                    </span>
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {mappingMode === "merge" && (
                    <label className="block space-y-1">
                      <span className="block text-sm font-bold text-ink-muted">
                        {t("masterImport.step5.mergedLayerName")}
                      </span>
                      <input
                        type="text"
                        data-testid="import-merged-layer-name"
                        maxLength={100}
                        disabled={importing}
                        value={mergedLayerName}
                        onChange={(e) => setMergedLayerName(e.target.value)}
                        className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base text-ink focus:border-primary focus:outline-none"
                      />
                    </label>
                  )}

                  <label className="block space-y-1">
                    <span className="block text-sm font-bold text-ink-muted">
                      {t("masterImport.step5.layerKind")}
                    </span>
                    <select
                      data-testid="import-layer-kind"
                      disabled={importing}
                      value={defaultLayerKind}
                      onChange={(e) => setDefaultLayerKind(e.target.value as MapLayerKind)}
                      className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base text-ink focus:border-primary focus:outline-none"
                    >
                      {MAP_LAYER_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {t(`map.layerKind.${k}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              {/* Pre-import Summary */}
              <div
                data-testid="import-summary-box"
                className="grid grid-cols-2 gap-3 sm:grid-cols-4"
              >
                <div className="rounded-[4px] border border-line bg-surface-elevated p-3">
                  <p className="text-sm text-ink-muted">{t("masterImport.step5.readyFeatures")}</p>
                  <p
                    data-testid="summary-ready-features"
                    className="mt-0.5 text-lg font-bold text-primary tabular-nums"
                  >
                    {formatGisNumber(finalPreview.payload.features.length, i18n.language)}
                  </p>
                </div>
                <div className="rounded-[4px] border border-line bg-surface-elevated p-3">
                  <p className="text-sm text-ink-muted">{t("masterImport.step5.targetLayers")}</p>
                  <p
                    data-testid="summary-target-layers"
                    className="mt-0.5 text-lg font-bold text-ink tabular-nums"
                  >
                    {formatGisNumber(finalPreview.payload.layers.length, i18n.language)}
                  </p>
                </div>
                <div className="rounded-[4px] border border-line bg-surface-elevated p-3">
                  <p className="text-sm text-ink-muted">{t("masterImport.step5.chunkCount")}</p>
                  <p className="mt-0.5 text-lg font-bold text-ink tabular-nums">
                    {formatGisNumber(finalPreview.chunkCount, i18n.language)}
                  </p>
                </div>
                <div className="rounded-[4px] border border-line bg-surface-elevated p-3">
                  <p className="text-sm text-ink-muted">{t("masterImport.step5.joinedCodes")}</p>
                  <p className="mt-0.5 text-lg font-bold text-ok tabular-nums">
                    {formatGisNumber(finalPreview.parcelCodesJoinedCount, i18n.language)}
                  </p>
                </div>
              </div>

              {finalPreview.skippedInvalidCount > 0 && (
                <div className="flex items-start gap-2 rounded-[4px] border border-warn/40 bg-warn-subtle p-3 text-sm text-warn">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p>
                    {t("masterImport.step5.skippedInvalidNotice", {
                      count: formatGisNumber(finalPreview.skippedInvalidCount, i18n.language),
                    })}
                  </p>
                </div>
              )}

              {finalPreview.payload.features.length === 0 && (
                <div className="flex items-start gap-2 rounded-[4px] border border-danger/40 bg-danger-subtle p-3 text-sm text-danger">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p>{t("masterImport.step5.noValidFeatures")}</p>
                </div>
              )}

              {/* Live Chunked Progress Bar */}
              {importing && importProgress && (
                <div
                  data-testid="import-progress-bar"
                  className="rounded-[4px] border border-primary/40 bg-primary-subtle p-4 space-y-2"
                >
                  <div className="flex items-center justify-between text-sm font-bold text-ink tabular-nums">
                    <span>{t("masterImport.step5.importingProgress")}</span>
                    <span>
                      {formatGisNumber(importProgress.done, i18n.language)} /{" "}
                      {formatGisNumber(importProgress.total, i18n.language)} ({progressPct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-[2px] bg-surface-sunken">
                    <div
                      className="h-full rounded-[2px] bg-primary transition-all duration-200"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}

              {importError && (
                <div
                  role="alert"
                  data-testid="import-execute-error"
                  className="flex items-start gap-2 rounded-[4px] border border-danger/40 bg-danger-subtle p-3 text-sm font-medium text-danger"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p>{importError}</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse gap-2 border-t border-line bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            {step > 1 && (
              <button
                type="button"
                data-testid="master-import-back"
                disabled={importing || parsing}
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as WizardStep) : 1))}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-4 py-2 text-[15px] font-bold text-ink hover:bg-surface disabled:opacity-40"
              >
                <ChevronLeft className="size-4 gis-icon-rtl" aria-hidden="true" />
                <span>{t("masterImport.actions.back")}</span>
              </button>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onClose}
              disabled={importing}
              className="rounded-[4px] border border-line-strong bg-surface-elevated px-4 py-2 text-[15px] font-bold text-ink hover:bg-surface disabled:opacity-40"
            >
              {t("map.cancel")}
            </button>

            {step < 5 ? (
              <button
                type="button"
                data-testid="master-import-next"
                disabled={
                  parsing ||
                  (step === 1 && !rawDoc) ||
                  (step === 2 && !canProceedFromStep2) ||
                  (step === 3 && !canProceedFromStep3) ||
                  (step === 4 && !canProceedFromStep4)
                }
                onClick={() => setStep((s) => (s < 5 ? ((s + 1) as WizardStep) : 5))}
                className="inline-flex items-center justify-center gap-1.5 rounded-[4px] bg-primary px-4 py-2 text-[15px] font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
              >
                <span>{t("masterImport.actions.next")}</span>
                <ChevronRight className="size-4 gis-icon-rtl" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                data-testid="master-import-submit"
                disabled={!canImport}
                onClick={() => void handleRunImport()}
                className="inline-flex items-center justify-center gap-2 rounded-[4px] bg-primary px-5 py-2 text-[15px] font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
              >
                {importing ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="size-4" aria-hidden="true" />
                )}
                <span>
                  {importing
                    ? t("masterImport.actions.importing")
                    : t("masterImport.actions.importNow")}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
