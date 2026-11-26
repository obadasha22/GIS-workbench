import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDown,
  ArrowUp,
  Circle,
  Compass,
  Crosshair,
  LocateFixed,
  Plus,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { formatGisNumber } from "@damascus/ui";
import type { CoordPair, Geometry, MapFeature, SupportedCrs } from "@damascus/shared";
import {
  applyEditedVertices,
  buildExactCircle,
  buildExactRectangle,
  buildTraverse,
  COGO_CRS_LIST,
  extractEditableVertices,
  formatVertexTable,
  measureOrientedDimensions,
  parseVertexTable,
  resizePolygonDimensions,
  resizePolygonToArea,
  type TraverseLeg,
  type VertexTableRow,
} from "../map/cogo";
import { measurement } from "../map/spatial";

type CogoTab = "traverse" | "shapes" | "vertices";
type ShapeKind = "rectangle" | "circle";
type AreaUnit = "sqm" | "dunum";

interface EditableLeg {
  id: string;
  distance: string;
  bearing: string;
}

export interface CogoPanelProps {
  open: boolean;
  initialTab?: CogoTab;
  canEdit: boolean;
  busy?: boolean;
  mapCenter: CoordPair;
  pickedPoint?: CoordPair | null;
  pickingPoint: boolean;
  selectedFeature: MapFeature | null;
  selectedLayerLocked?: boolean;
  onClose: () => void;
  onStartPickPoint: () => void;
  onCancelPickPoint: () => void;
  onPreviewChange: (geometry: Geometry | null) => void;
  onCreateFeature: (geometry: Geometry, name: string) => Promise<void>;
  onUpdateFeatureGeometry: (feature: MapFeature, geometry: Geometry) => Promise<void>;
}

const INPUT_CLASS =
  "w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-mono text-ink outline-none focus:border-primary";

function parseCoordPairStrings(lonStr: string, latStr: string): CoordPair | null {
  const lon = Number(lonStr.trim());
  const lat = Number(latStr.trim());
  if (
    !Number.isFinite(lon) ||
    !Number.isFinite(lat) ||
    lon < -180 ||
    lon > 180 ||
    lat < -90 ||
    lat > 90
  ) {
    return null;
  }
  return [lon, lat];
}

export function CogoPanel({
  open,
  initialTab = "traverse",
  canEdit,
  busy = false,
  mapCenter,
  pickedPoint,
  pickingPoint,
  selectedFeature,
  selectedLayerLocked = false,
  onClose,
  onStartPickPoint,
  onCancelPickPoint,
  onPreviewChange,
  onCreateFeature,
  onUpdateFeatureGeometry,
}: CogoPanelProps) {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState<CogoTab>(initialTab);
  const [error, setError] = useState<string>("");

  // Tab 1: Traverse state
  const [travLon, setTravLon] = useState<string>(() => mapCenter[0].toFixed(6));
  const [travLat, setTravLat] = useState<string>(() => mapCenter[1].toFixed(6));
  const [travName, setTravName] = useState<string>("");
  const [legs, setLegs] = useState<EditableLeg[]>([
    { id: "leg-1", distance: "30", bearing: "90" },
    { id: "leg-2", distance: "20", bearing: "0" },
    { id: "leg-3", distance: "30", bearing: "270" },
  ]);

  // Tab 2: Exact shapes state
  const [shapeKind, setShapeKind] = useState<ShapeKind>("rectangle");
  const [shapeLon, setShapeLon] = useState<string>(() => mapCenter[0].toFixed(6));
  const [shapeLat, setShapeLat] = useState<string>(() => mapCenter[1].toFixed(6));
  const [rectWidth, setRectWidth] = useState<string>("40");
  const [rectHeight, setRectHeight] = useState<string>("25");
  const [rectRotation, setRectRotation] = useState<string>("0");
  const [rectAnchor, setRectAnchor] = useState<"center" | "corner">("center");
  const [circleRadius, setCircleRadius] = useState<string>("25");
  const [circleSegments, setCircleSegments] = useState<string>("64");
  const [shapeName, setShapeName] = useState<string>("");

  // Tab 3: Selected feature vertices & resize state
  const [vertexCrs, setVertexCrs] = useState<SupportedCrs>("EPSG:4326");
  const [areaUnit, setAreaUnit] = useState<AreaUnit>("sqm");
  const [vertexRows, setVertexRows] = useState<VertexTableRow[]>(() => {
    if (!selectedFeature) return [];
    const extracted = extractEditableVertices(selectedFeature.geometry);
    return extracted.editable ? formatVertexTable(extracted.coords, "EPSG:4326") : [];
  });
  const [targetAreaInput, setTargetAreaInput] = useState<string>(() => {
    if (!selectedFeature || selectedFeature.geometry.type !== "Polygon") return "";
    const m = measurement(selectedFeature.geometry);
    return m.area > 0 ? Math.round(m.area).toString() : "";
  });
  const [resizeWidth, setResizeWidth] = useState<string>(() => {
    if (!selectedFeature || selectedFeature.geometry.type !== "Polygon") return "";
    const dims = measureOrientedDimensions(selectedFeature.geometry);
    return dims ? dims.widthMeters.toFixed(1) : "";
  });
  const [resizeHeight, setResizeHeight] = useState<string>(() => {
    if (!selectedFeature || selectedFeature.geometry.type !== "Polygon") return "";
    const dims = measureOrientedDimensions(selectedFeature.geometry);
    return dims ? dims.heightMeters.toFixed(1) : "";
  });

  // Sync picked point from map into active tab coordinates
  useEffect(() => {
    if (!pickedPoint) return;
    if (tab === "traverse") {
      setTravLon(pickedPoint[0].toFixed(6));
      setTravLat(pickedPoint[1].toFixed(6));
    } else if (tab === "shapes") {
      setShapeLon(pickedPoint[0].toFixed(6));
      setShapeLat(pickedPoint[1].toFixed(6));
    }
  }, [pickedPoint, tab]);

  // Sync selected feature into Tab 3 vertex table & resize controls
  const selectedFeatureKey = selectedFeature
    ? `${selectedFeature.id}:${selectedFeature.version}:${JSON.stringify(selectedFeature.geometry)}`
    : "";
  useEffect(() => {
    if (!selectedFeature) {
      setVertexRows([]);
      setTargetAreaInput("");
      setResizeWidth("");
      setResizeHeight("");
      return;
    }
    const extracted = extractEditableVertices(selectedFeature.geometry);
    if (extracted.editable) {
      setVertexRows(formatVertexTable(extracted.coords, vertexCrs));
    } else {
      setVertexRows([]);
    }
    if (selectedFeature.geometry.type === "Polygon") {
      const m = measurement(selectedFeature.geometry);
      setTargetAreaInput(
        areaUnit === "dunum" ? (m.dunums > 0 ? m.dunums.toFixed(3) : "") : m.area > 0 ? Math.round(m.area).toString() : "",
      );
      const dims = measureOrientedDimensions(selectedFeature.geometry);
      if (dims) {
        setResizeWidth(dims.widthMeters.toFixed(1));
        setResizeHeight(dims.heightMeters.toFixed(1));
      }
    } else {
      setTargetAreaInput("");
      setResizeWidth("");
      setResizeHeight("");
    }
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFeatureKey]);

  const parsedTraverseLegs = useMemo<TraverseLeg[]>(() => {
    const out: TraverseLeg[] = [];
    for (const leg of legs) {
      const distanceMeters = Number(leg.distance.trim());
      const bearingDeg = Number(leg.bearing.trim());
      if (Number.isFinite(distanceMeters) && distanceMeters > 0 && Number.isFinite(bearingDeg)) {
        out.push({ distanceMeters, bearingDeg });
      }
    }
    return out;
  }, [legs]);

  const traverseStart = useMemo(
    () => parseCoordPairStrings(travLon, travLat),
    [travLon, travLat],
  );

  const shapeAnchorCoord = useMemo(
    () => parseCoordPairStrings(shapeLon, shapeLat),
    [shapeLon, shapeLat],
  );

  const livePreview = useMemo<Geometry | null>(() => {
    if (!open) return null;
    try {
      if (tab === "traverse") {
        if (!traverseStart || parsedTraverseLegs.length === 0) return null;
        return buildTraverse(traverseStart, parsedTraverseLegs, parsedTraverseLegs.length >= 2);
      }
      if (tab === "shapes") {
        if (!shapeAnchorCoord) return null;
        if (shapeKind === "rectangle") {
          const w = Number(rectWidth.trim());
          const h = Number(rectHeight.trim());
          const rot = Number(rectRotation.trim() || "0");
          if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) return null;
          return buildExactRectangle(shapeAnchorCoord, w, h, Number.isFinite(rot) ? rot : 0, rectAnchor);
        }
        const r = Number(circleRadius.trim());
        const seg = Number(circleSegments.trim() || "64");
        if (!Number.isFinite(r) || r <= 0) return null;
        return buildExactCircle(shapeAnchorCoord, r, Number.isFinite(seg) ? seg : 64);
      }
      if (tab === "vertices" && selectedFeature && vertexRows.length > 0) {
        const extracted = extractEditableVertices(selectedFeature.geometry);
        if (!extracted.editable || vertexRows.length < extracted.minVertices) return null;
        const coords = parseVertexTable(vertexRows, vertexCrs);
        return applyEditedVertices(selectedFeature.geometry, coords);
      }
    } catch {
      return null;
    }
    return null;
  }, [
    open,
    tab,
    traverseStart,
    parsedTraverseLegs,
    shapeAnchorCoord,
    shapeKind,
    rectWidth,
    rectHeight,
    rectRotation,
    rectAnchor,
    circleRadius,
    circleSegments,
    selectedFeature,
    vertexRows,
    vertexCrs,
  ]);

  useEffect(() => {
    onPreviewChange(open ? livePreview : null);
    return () => {
      onPreviewChange(null);
    };
  }, [open, livePreview, onPreviewChange]);

  if (!open) return null;

  const previewMetrics = livePreview ? measurement(livePreview) : null;
  const featureEditable = selectedFeature
    ? extractEditableVertices(selectedFeature.geometry)
    : null;
  const canMutateSelected = canEdit && !selectedLayerLocked && !busy;

  function handleSwitchVertexCrs(nextCrs: SupportedCrs) {
    setError("");
    try {
      if (vertexRows.length > 0) {
        const coords = parseVertexTable(vertexRows, vertexCrs);
        setVertexRows(formatVertexTable(coords, nextCrs));
      } else if (selectedFeature) {
        const extracted = extractEditableVertices(selectedFeature.geometry);
        if (extracted.editable) {
          setVertexRows(formatVertexTable(extracted.coords, nextCrs));
        }
      }
      setVertexCrs(nextCrs);
    } catch {
      if (selectedFeature) {
        const extracted = extractEditableVertices(selectedFeature.geometry);
        if (extracted.editable) {
          setVertexRows(formatVertexTable(extracted.coords, nextCrs));
        }
      }
      setVertexCrs(nextCrs);
    }
  }

  async function handleFinishTraverse(asPolygon: boolean) {
    if (!canEdit || busy) return;
    setError("");
    if (!traverseStart || parsedTraverseLegs.length === 0) {
      setError(t("cogo.invalidInput"));
      return;
    }
    if (asPolygon && parsedTraverseLegs.length < 2) {
      setError(t("cogo.invalidInput"));
      return;
    }
    try {
      const geom = buildTraverse(traverseStart, parsedTraverseLegs, asPolygon);
      const name = travName.trim() || t("cogo.defaultTraverseName");
      await onCreateFeature(geom, name);
    } catch {
      setError(t("cogo.invalidInput"));
    }
  }

  async function handleCreateShape() {
    if (!canEdit || busy) return;
    setError("");
    if (!shapeAnchorCoord) {
      setError(t("cogo.invalidInput"));
      return;
    }
    try {
      let geom: Geometry;
      let fallbackName: string;
      if (shapeKind === "rectangle") {
        const w = Number(rectWidth.trim());
        const h = Number(rectHeight.trim());
        const rot = Number(rectRotation.trim() || "0");
        geom = buildExactRectangle(shapeAnchorCoord, w, h, Number.isFinite(rot) ? rot : 0, rectAnchor);
        fallbackName = t("cogo.defaultRectName", { w: rectWidth.trim(), h: rectHeight.trim() });
      } else {
        const r = Number(circleRadius.trim());
        const seg = Number(circleSegments.trim() || "64");
        geom = buildExactCircle(shapeAnchorCoord, r, Number.isFinite(seg) ? seg : 64);
        fallbackName = t("cogo.defaultCircleName", { r: circleRadius.trim() });
      }
      await onCreateFeature(geom, shapeName.trim() || fallbackName);
    } catch {
      setError(t("cogo.invalidInput"));
    }
  }

  async function handleApplyVertices() {
    if (!selectedFeature || !canMutateSelected) return;
    setError("");
    try {
      const coords = parseVertexTable(vertexRows, vertexCrs);
      const nextGeom = applyEditedVertices(selectedFeature.geometry, coords);
      if (!nextGeom) {
        setError(t("cogo.invalidInput"));
        return;
      }
      await onUpdateFeatureGeometry(selectedFeature, nextGeom);
    } catch {
      setError(t("cogo.invalidInput"));
    }
  }

  async function handleResizeArea() {
    if (!selectedFeature || selectedFeature.geometry.type !== "Polygon" || !canMutateSelected) return;
    setError("");
    const raw = Number(targetAreaInput.trim());
    if (!Number.isFinite(raw) || raw <= 0) {
      setError(t("cogo.invalidInput"));
      return;
    }
    try {
      const targetSqM = areaUnit === "dunum" ? raw * 1000 : raw;
      const nextGeom = resizePolygonToArea(selectedFeature.geometry, targetSqM);
      await onUpdateFeatureGeometry(selectedFeature, nextGeom);
    } catch {
      setError(t("cogo.invalidInput"));
    }
  }

  async function handleResizeDimensions() {
    if (!selectedFeature || selectedFeature.geometry.type !== "Polygon" || !canMutateSelected) return;
    setError("");
    const w = Number(resizeWidth.trim());
    const h = Number(resizeHeight.trim());
    if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) {
      setError(t("cogo.invalidInput"));
      return;
    }
    try {
      const nextGeom = resizePolygonDimensions(selectedFeature.geometry, w, h);
      await onUpdateFeatureGeometry(selectedFeature, nextGeom);
    } catch {
      setError(t("cogo.invalidInput"));
    }
  }

  function handleMoveVertex(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    if (target < 0 || target >= vertexRows.length) return;
    setVertexRows((prev) => {
      const next = [...prev];
      const temp = next[idx]!;
      next[idx] = next[target]!;
      next[target] = temp;
      return next.map((row, i) => ({ ...row, index: i }));
    });
  }

  function handleAddVertex() {
    setVertexRows((prev) => {
      const last = prev[prev.length - 1];
      if (!last) {
        const [fallback] = formatVertexTable([mapCenter], vertexCrs);
        return fallback ? [{ ...fallback, index: 0 }] : prev;
      }
      return [...prev, { index: prev.length, x: last.x, y: last.y }];
    });
  }

  return (
    <aside
      data-testid="cogo-panel"
      aria-label={t("cogo.title")}
      className="gis-no-print solid-panel fixed bottom-4 end-4 z-30 flex max-h-[78dvh] w-[min(94vw,400px)] flex-col overflow-hidden rounded-[4px] border border-line-strong bg-surface-raised md:top-[8.75rem] md:bottom-auto md:max-h-[calc(100dvh-10rem)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-elevated px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="truncate text-sm font-bold text-ink">{t("cogo.title")}</h2>
        </div>
        <button
          type="button"
          data-testid="cogo-close"
          onClick={() => {
            if (pickingPoint) onCancelPickPoint();
            onClose();
          }}
          aria-label={t("cogo.close")}
          title={t("cogo.close")}
          className="rounded-[2px] p-1 text-ink-muted hover:bg-surface hover:text-ink"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        className="grid grid-cols-3 border-b border-line bg-surface p-1 gap-1"
      >
        {(["traverse", "shapes", "vertices"] as const).map((tabKey) => {
          const active = tab === tabKey;
          return (
            <button
              key={tabKey}
              type="button"
              role="tab"
              data-testid={`cogo-tab-${tabKey}`}
              aria-selected={active}
              onClick={() => {
                setTab(tabKey);
                setError("");
              }}
              className={`rounded-[2px] px-2 py-1.5 text-sm font-bold transition-colors ${
                active
                  ? "bg-primary text-on-primary"
                  : "text-ink-muted hover:bg-surface-elevated hover:text-ink"
              }`}
            >
              {t(`cogo.tabs.${tabKey}`)}
            </button>
          );
        })}
      </div>

      {/* Picking banner */}
      {pickingPoint && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b border-primary/30 bg-primary-subtle px-3 py-2 text-sm font-medium text-primary-strong"
        >
          <span className="flex items-center gap-1.5">
            <Crosshair className="size-4 shrink-0" aria-hidden="true" />
            {t("cogo.pickingHint")}
          </span>
          <button
            type="button"
            onClick={onCancelPickPoint}
            className="rounded-[2px] border border-primary/40 px-2 py-0.5 text-sm font-bold hover:bg-primary/10"
          >
            {t("cogo.cancelPick")}
          </button>
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          data-testid="cogo-error"
          className="mx-3 mt-2.5 rounded-[4px] border border-danger/30 bg-danger-subtle px-3 py-2 text-sm font-medium text-danger"
        >
          {error}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {/* TAB 1: TRAVERSE */}
        {tab === "traverse" && (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-ink">{t("cogo.startPoint")}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setTravLon(mapCenter[0].toFixed(6));
                      setTravLat(mapCenter[1].toFixed(6));
                    }}
                    className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2 py-1 text-sm font-bold text-ink hover:bg-surface"
                  >
                    <LocateFixed className="size-3.5 text-primary" aria-hidden="true" />
                    <span>{t("cogo.useMapCenter")}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="cogo-pick-point"
                    onClick={pickingPoint ? onCancelPickPoint : onStartPickPoint}
                    className={`inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-sm font-bold transition-colors ${
                      pickingPoint
                        ? "border-primary bg-primary text-on-primary"
                        : "border-line-strong bg-surface-elevated text-ink hover:bg-surface"
                    }`}
                  >
                    <Crosshair className="size-3.5" aria-hidden="true" />
                    <span>{t("cogo.pickOnMap")}</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-sm font-bold text-ink-muted">{t("cogo.lon")}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="cogo-trav-lon"
                    value={travLon}
                    onChange={(e) => setTravLon(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-sm font-bold text-ink-muted">{t("cogo.lat")}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="cogo-trav-lat"
                    value={travLat}
                    onChange={(e) => setTravLat(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-ink">{t("cogo.legs")}</span>
                <button
                  type="button"
                  data-testid="cogo-add-leg"
                  onClick={() =>
                    setLegs((prev) => [
                      ...prev,
                      { id: `leg-${Date.now()}-${prev.length}`, distance: "20", bearing: "180" },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2 py-1 text-sm font-bold text-ink hover:bg-surface"
                >
                  <Plus className="size-3.5 text-primary" aria-hidden="true" />
                  <span>{t("cogo.addLeg")}</span>
                </button>
              </div>

              <div className="space-y-1.5">
                {legs.map((leg, idx) => (
                  <div
                    key={leg.id}
                    data-testid="cogo-leg-row"
                    className="grid grid-cols-[1.5rem_1fr_1fr_auto] items-center gap-1.5"
                  >
                    <span className="text-sm font-mono font-bold text-ink-muted text-center">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`${t("cogo.lengthM")} ${idx + 1}`}
                      placeholder={t("cogo.lengthM")}
                      value={leg.distance}
                      onChange={(e) =>
                        setLegs((prev) =>
                          prev.map((row) =>
                            row.id === leg.id ? { ...row, distance: e.target.value } : row,
                          ),
                        )
                      }
                      className={INPUT_CLASS}
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`${t("cogo.bearingDeg")} ${idx + 1}`}
                      placeholder={t("cogo.bearingDeg")}
                      value={leg.bearing}
                      onChange={(e) =>
                        setLegs((prev) =>
                          prev.map((row) =>
                            row.id === leg.id ? { ...row, bearing: e.target.value } : row,
                          ),
                        )
                      }
                      className={INPUT_CLASS}
                    />
                    <button
                      type="button"
                      disabled={legs.length <= 1}
                      onClick={() => setLegs((prev) => prev.filter((row) => row.id !== leg.id))}
                      aria-label={t("cogo.removeLeg")}
                      title={t("cogo.removeLeg")}
                      className="rounded-[2px] p-1.5 text-ink-muted hover:bg-danger-subtle hover:text-danger disabled:opacity-30"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <label className="block space-y-1">
              <span className="block text-sm font-bold text-ink-muted">{t("cogo.featureName")}</span>
              <input
                type="text"
                value={travName}
                onChange={(e) => setTravName(e.target.value)}
                placeholder={t("cogo.defaultTraverseName")}
                className={INPUT_CLASS}
              />
            </label>

            {previewMetrics && (
              <div className="rounded-[4px] border border-line bg-surface-elevated px-3 py-2 text-sm font-mono font-semibold text-ink-body">
                {t("cogo.previewMetrics", {
                  length: `${formatGisNumber(previewMetrics.length, i18n.language, { maximumFractionDigits: 1 })} m`,
                  area: `${formatGisNumber(previewMetrics.area, i18n.language, { maximumFractionDigits: 1 })} m²`,
                })}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="cogo-create-line"
                disabled={!canEdit || busy || parsedTraverseLegs.length < 1 || !traverseStart}
                onClick={() => void handleFinishTraverse(false)}
                className="rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40"
              >
                {t("cogo.finishLine")}
              </button>
              <button
                type="button"
                data-testid="cogo-create-polygon"
                disabled={!canEdit || busy || parsedTraverseLegs.length < 2 || !traverseStart}
                onClick={() => void handleFinishTraverse(true)}
                className="rounded-[4px] bg-primary px-3 py-2 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
              >
                {t("cogo.finishPolygon")}
              </button>
            </div>
          </>
        )}

        {/* TAB 2: EXACT SHAPES */}
        {tab === "shapes" && (
          <>
            <div className="grid grid-cols-2 gap-1.5 rounded-[4px] border border-line bg-surface p-1">
              <button
                type="button"
                data-testid="cogo-shape-rectangle"
                aria-pressed={shapeKind === "rectangle"}
                onClick={() => setShapeKind("rectangle")}
                className={`flex items-center justify-center gap-1.5 rounded-[2px] py-1.5 text-sm font-bold transition-colors ${
                  shapeKind === "rectangle"
                    ? "bg-primary text-on-primary"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <Square className="size-4" aria-hidden="true" />
                <span>{t("cogo.rectangle")}</span>
              </button>
              <button
                type="button"
                data-testid="cogo-shape-circle"
                aria-pressed={shapeKind === "circle"}
                onClick={() => setShapeKind("circle")}
                className={`flex items-center justify-center gap-1.5 rounded-[2px] py-1.5 text-sm font-bold transition-colors ${
                  shapeKind === "circle"
                    ? "bg-primary text-on-primary"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                <Circle className="size-4" aria-hidden="true" />
                <span>{t("cogo.circle")}</span>
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-ink">{t("cogo.anchorPoint")}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShapeLon(mapCenter[0].toFixed(6));
                      setShapeLat(mapCenter[1].toFixed(6));
                    }}
                    className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2 py-1 text-sm font-bold text-ink hover:bg-surface"
                  >
                    <LocateFixed className="size-3.5 text-primary" aria-hidden="true" />
                    <span>{t("cogo.useMapCenter")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={pickingPoint ? onCancelPickPoint : onStartPickPoint}
                    className={`inline-flex items-center gap-1 rounded-[4px] border px-2 py-1 text-sm font-bold transition-colors ${
                      pickingPoint
                        ? "border-primary bg-primary text-on-primary"
                        : "border-line-strong bg-surface-elevated text-ink hover:bg-surface"
                    }`}
                  >
                    <Crosshair className="size-3.5" aria-hidden="true" />
                    <span>{t("cogo.pickOnMap")}</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-sm font-bold text-ink-muted">{t("cogo.lon")}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="cogo-shape-lon"
                    value={shapeLon}
                    onChange={(e) => setShapeLon(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-sm font-bold text-ink-muted">{t("cogo.lat")}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="cogo-shape-lat"
                    value={shapeLat}
                    onChange={(e) => setShapeLat(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </label>
              </div>
            </div>

            {shapeKind === "rectangle" ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="block text-sm font-bold text-ink-muted">{t("cogo.widthM")}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      data-testid="cogo-rect-width"
                      value={rectWidth}
                      onChange={(e) => setRectWidth(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-sm font-bold text-ink-muted">{t("cogo.heightM")}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      data-testid="cogo-rect-height"
                      value={rectHeight}
                      onChange={(e) => setRectHeight(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="block text-sm font-bold text-ink-muted">{t("cogo.rotationDeg")}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      data-testid="cogo-rect-rotation"
                      value={rectRotation}
                      onChange={(e) => setRectRotation(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-sm font-bold text-ink-muted">{t("cogo.anchor")}</span>
                    <select
                      value={rectAnchor}
                      onChange={(e) => setRectAnchor(e.target.value as "center" | "corner")}
                      className={INPUT_CLASS}
                    >
                      <option value="center">{t("cogo.anchorCenter")}</option>
                      <option value="corner">{t("cogo.anchorCorner")}</option>
                    </select>
                  </label>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-sm font-bold text-ink-muted">{t("cogo.radiusM")}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="cogo-circle-radius"
                    value={circleRadius}
                    onChange={(e) => setCircleRadius(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-sm font-bold text-ink-muted">{t("cogo.segments")}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={circleSegments}
                    onChange={(e) => setCircleSegments(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </label>
              </div>
            )}

            <label className="block space-y-1">
              <span className="block text-sm font-bold text-ink-muted">{t("cogo.featureName")}</span>
              <input
                type="text"
                value={shapeName}
                onChange={(e) => setShapeName(e.target.value)}
                className={INPUT_CLASS}
              />
            </label>

            {previewMetrics && (
              <div className="rounded-[4px] border border-line bg-surface-elevated px-3 py-2 text-sm font-mono font-semibold text-ink-body">
                {t("cogo.previewMetrics", {
                  length: `${formatGisNumber(previewMetrics.perimeter || previewMetrics.length, i18n.language, { maximumFractionDigits: 1 })} m`,
                  area: `${formatGisNumber(previewMetrics.area, i18n.language, { maximumFractionDigits: 1 })} m²`,
                })}
              </div>
            )}

            <button
              type="button"
              data-testid="cogo-create-shape"
              disabled={!canEdit || busy || !livePreview}
              onClick={() => void handleCreateShape()}
              className="w-full rounded-[4px] bg-primary px-3 py-2 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
            >
              {t("cogo.createShape")}
            </button>
          </>
        )}

        {/* TAB 3: VERTICES & RESIZE */}
        {tab === "vertices" && (
          <>
            {!selectedFeature ? (
              <p className="rounded-[4px] border border-line bg-surface-elevated p-3 text-sm text-ink-muted">
                {t("cogo.noSelection")}
              </p>
            ) : !featureEditable?.editable ? (
              <p className="rounded-[4px] border border-warn/30 bg-warn-subtle p-3 text-sm text-warn">
                {t("cogo.multiNotSupported")}
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">{t("cogo.vertexTable")}</span>
                    <select
                      aria-label={t("cogo.crs")}
                      data-testid="cogo-vertex-crs"
                      value={vertexCrs}
                      onChange={(e) => handleSwitchVertexCrs(e.target.value as SupportedCrs)}
                      className="rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1 text-base font-mono text-ink md:text-sm"
                    >
                      {COGO_CRS_LIST.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-[1.5rem_1fr_1fr_auto] gap-1 text-sm font-bold text-ink-muted px-0.5">
                    <span>#</span>
                    <span>{vertexCrs === "EPSG:4326" ? t("cogo.lon") : t("cogo.easting")}</span>
                    <span>{vertexCrs === "EPSG:4326" ? t("cogo.lat") : t("cogo.northing")}</span>
                    <span />
                  </div>

                  <div className="max-h-48 space-y-1.5 overflow-y-auto pe-0.5">
                    {vertexRows.map((row, idx) => (
                      <div
                        key={idx}
                        data-testid="cogo-vertex-row"
                        className="grid grid-cols-[1.5rem_1fr_1fr_auto] items-center gap-1"
                      >
                        <span className="text-sm font-mono text-ink-muted text-center">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`X ${idx + 1}`}
                          value={row.x}
                          disabled={!canMutateSelected}
                          onChange={(e) =>
                            setVertexRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, x: e.target.value } : r)),
                            )
                          }
                          className={INPUT_CLASS}
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Y ${idx + 1}`}
                          value={row.y}
                          disabled={!canMutateSelected}
                          onChange={(e) =>
                            setVertexRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, y: e.target.value } : r)),
                            )
                          }
                          className={INPUT_CLASS}
                        />
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={!canMutateSelected || idx === 0}
                            onClick={() => handleMoveVertex(idx, -1)}
                            aria-label={t("cogo.moveUp")}
                            className="rounded-[2px] p-1 text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-30"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={!canMutateSelected || idx === vertexRows.length - 1}
                            onClick={() => handleMoveVertex(idx, 1)}
                            aria-label={t("cogo.moveDown")}
                            className="rounded-[2px] p-1 text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-30"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={
                              !canMutateSelected ||
                              vertexRows.length <= featureEditable.minVertices
                            }
                            onClick={() =>
                              setVertexRows((prev) =>
                                prev
                                  .filter((_, i) => i !== idx)
                                  .map((r, i) => ({ ...r, index: i })),
                              )
                            }
                            aria-label={t("cogo.deleteVertex")}
                            className="rounded-[2px] p-1 text-ink-muted hover:bg-danger-subtle hover:text-danger disabled:opacity-30"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    {selectedFeature.geometry.type !== "Point" && (
                      <button
                        type="button"
                        data-testid="cogo-add-vertex"
                        disabled={!canMutateSelected}
                        onClick={handleAddVertex}
                        className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1.5 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40"
                      >
                        <Plus className="size-4 text-primary" aria-hidden="true" />
                        <span>{t("cogo.addVertex")}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="cogo-apply-vertices"
                      disabled={!canMutateSelected}
                      onClick={() => void handleApplyVertices()}
                      className="flex-1 rounded-[4px] bg-primary px-3 py-1.5 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
                    >
                      {t("cogo.applyVertices")}
                    </button>
                  </div>
                </div>

                {/* Exact Resize (Polygons) */}
                {selectedFeature.geometry.type === "Polygon" && (
                  <div className="space-y-3 border-t border-line pt-3">
                    <h3 className="text-sm font-bold text-ink">{t("cogo.exactResize")}</h3>

                    {/* Target area */}
                    <div className="space-y-1.5">
                      <span className="block text-sm font-bold text-ink-muted">
                        {t("cogo.targetArea")}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          inputMode="decimal"
                          data-testid="cogo-resize-area-input"
                          value={targetAreaInput}
                          disabled={!canMutateSelected}
                          onChange={(e) => setTargetAreaInput(e.target.value)}
                          className={INPUT_CLASS}
                        />
                        <select
                          data-testid="cogo-resize-area-unit"
                          value={areaUnit}
                          onChange={(e) => setAreaUnit(e.target.value as AreaUnit)}
                          className="rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1.5 text-base font-bold text-ink md:text-sm"
                        >
                          <option value="sqm">{t("cogo.unitSqM")}</option>
                          <option value="dunum">{t("cogo.unitDunum")}</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        data-testid="cogo-apply-area-resize"
                        disabled={!canMutateSelected}
                        onClick={() => void handleResizeArea()}
                        className="w-full rounded-[4px] border border-primary/40 bg-primary-subtle px-3 py-1.5 text-sm font-bold text-primary-strong hover:bg-primary/15 disabled:opacity-40"
                      >
                        {t("cogo.applyAreaResize")}
                      </button>
                    </div>

                    {/* Target W × H */}
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="block text-sm font-bold text-ink-muted">
                            {t("cogo.widthM")}
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            data-testid="cogo-resize-width-input"
                            value={resizeWidth}
                            disabled={!canMutateSelected}
                            onChange={(e) => setResizeWidth(e.target.value)}
                            className={INPUT_CLASS}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="block text-sm font-bold text-ink-muted">
                            {t("cogo.heightM")}
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            data-testid="cogo-resize-height-input"
                            value={resizeHeight}
                            disabled={!canMutateSelected}
                            onChange={(e) => setResizeHeight(e.target.value)}
                            className={INPUT_CLASS}
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        data-testid="cogo-apply-dim-resize"
                        disabled={!canMutateSelected}
                        onClick={() => void handleResizeDimensions()}
                        className="w-full rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-1.5 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40"
                      >
                        {t("cogo.applyDimResize")}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
