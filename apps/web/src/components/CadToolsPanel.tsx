import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MultiPolygon, Polygon } from "geojson";
import {
  ArrowLeftRight,
  Combine,
  Crosshair,
  Layers2,
  Lock,
  Move,
  RotateCw,
  Scissors,
  SquareDashedBottom,
  SquareMinus,
  SquareSplitHorizontal,
  X,
} from "lucide-react";
import type { Geometry, Layer, MapFeature } from "@damascus/shared";
import { formatGisNumber } from "@damascus/ui";
import {
  batchTransformGeometries,
  clipOrErasePolygon,
  mergePolygons,
  transformGeometry,
} from "../map/geo-ops";

export type CadTab = "boolean" | "transform";

export type CadInteractiveMode =
  | { kind: "split"; targetId: string }
  | { kind: "courtyard"; targetId: string }
  | { kind: "pick_cutter"; targetId: string; mode: "clip" | "erase" };

export interface CadTransformInputs {
  dxStr: string;
  dyStr: string;
  rotateStr: string;
  scalePctStr: string;
  perFeaturePivot: boolean;
}

export interface CadTransformResult {
  valid: boolean;
  isIdentity: boolean;
  updates: Array<{ feature: MapFeature; geometry: Geometry }>;
}

export interface CadToolsPanelProps {
  open: boolean;
  initialTab?: CadTab;
  canEdit: boolean;
  canPublish?: boolean;
  busy?: boolean;
  layers: Layer[];
  selectedFeatures: MapFeature[];
  interactiveMode: CadInteractiveMode | null;
  onClose: () => void;
  onClearSelection: () => void;
  onCancelInteractiveMode: () => void;
  onStartSplit: (target: MapFeature) => void;
  onStartCourtyardHole: (target: MapFeature) => void;
  onStartPickCutter: (target: MapFeature, mode: "clip" | "erase") => void;
  onMergePolygons: (
    targets: MapFeature[],
    mergedGeometry: Polygon | MultiPolygon,
  ) => Promise<void> | void;
  onClipOrErase: (
    target: MapFeature,
    cutter: MapFeature,
    mode: "clip" | "erase",
    resultGeometry: Polygon | MultiPolygon,
  ) => Promise<void> | void;
  onPreviewChange: (geometries: Geometry[]) => void;
  onApplyTransform: (
    updates: Array<{ feature: MapFeature; geometry: Geometry }>,
  ) => Promise<void> | void;
}

const INPUT_CLASS =
  "w-full rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5 text-base font-mono text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-50";

export function isPolygonFeature(feature: MapFeature): boolean {
  return feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon";
}

export function isFeatureLayerLocked(
  feature: MapFeature,
  layers: readonly Layer[],
  canPublish = false,
): boolean {
  const layer = layers.find((l) => l.id === feature.layerId);
  return Boolean(layer?.locked && !canPublish);
}

/**
 * Computes single or batch metric transform results from raw numeric string inputs.
 * Returns `{ valid: false }` on malformed or non-positive scale inputs.
 */
export function computeCadTransformPreview(
  features: readonly MapFeature[],
  inputs: CadTransformInputs,
): CadTransformResult {
  const dx = inputs.dxStr.trim() === "" ? 0 : Number(inputs.dxStr.trim());
  const dy = inputs.dyStr.trim() === "" ? 0 : Number(inputs.dyStr.trim());
  const rotateDeg = inputs.rotateStr.trim() === "" ? 0 : Number(inputs.rotateStr.trim());
  const scalePct = inputs.scalePctStr.trim() === "" ? 100 : Number(inputs.scalePctStr.trim());

  if (
    !Number.isFinite(dx) ||
    !Number.isFinite(dy) ||
    !Number.isFinite(rotateDeg) ||
    !Number.isFinite(scalePct) ||
    scalePct <= 0
  ) {
    return { valid: false, isIdentity: false, updates: [] };
  }

  const scaleFactor = scalePct / 100;
  const isIdentity = dx === 0 && dy === 0 && rotateDeg === 0 && scaleFactor === 1;
  if (isIdentity || features.length === 0) {
    return { valid: true, isIdentity, updates: [] };
  }

  try {
    if (features.length === 1) {
      const feature = features[0]!;
      const geometry = transformGeometry(feature.geometry, {
        moveDxMeters: dx,
        moveDyMeters: dy,
        rotateDeg,
        scaleFactor,
      });
      return { valid: true, isIdentity: false, updates: [{ feature, geometry }] };
    }

    const transformed = batchTransformGeometries(
      features.map((f) => ({ feature: f, geometry: f.geometry })),
      {
        moveDxMeters: dx,
        moveDyMeters: dy,
        rotateDeg,
        scaleFactor,
        perFeaturePivot: inputs.perFeaturePivot,
      },
    );
    return {
      valid: true,
      isIdentity: false,
      updates: transformed.map((item) => ({
        feature: item.feature,
        geometry: item.geometry as Geometry,
      })),
    };
  } catch {
    return { valid: false, isIdentity: false, updates: [] };
  }
}

export function CadToolsPanel({
  open,
  initialTab = "boolean",
  canEdit,
  canPublish = false,
  busy = false,
  layers,
  selectedFeatures,
  interactiveMode,
  onClose,
  onClearSelection,
  onCancelInteractiveMode,
  onStartSplit,
  onStartCourtyardHole,
  onStartPickCutter,
  onMergePolygons,
  onClipOrErase,
  onPreviewChange,
  onApplyTransform,
}: CadToolsPanelProps) {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState<CadTab>(initialTab);
  const [swapClipPair, setSwapClipPair] = useState(false);
  const [error, setError] = useState("");

  // Exact metric transform inputs
  const [dxStr, setDxStr] = useState("0");
  const [dyStr, setDyStr] = useState("0");
  const [rotateStr, setRotateStr] = useState("0");
  const [scalePctStr, setScalePctStr] = useState("100");
  const [perFeaturePivot, setPerFeaturePivot] = useState(false);

  const selectionKey = selectedFeatures.map((f) => `${f.id}:${f.version}`).join("|");
  useEffect(() => {
    setSwapClipPair(false);
    setError("");
  }, [selectionKey]);

  const hasLockedSelected = useMemo(
    () => selectedFeatures.some((f) => isFeatureLayerLocked(f, layers, canPublish)),
    [selectedFeatures, layers, canPublish],
  );

  const canMutate = canEdit && !busy && selectedFeatures.length > 0 && !hasLockedSelected;

  const selectedPolygons = useMemo(
    () => selectedFeatures.filter(isPolygonFeature),
    [selectedFeatures],
  );
  const allSelectedArePolygons =
    selectedFeatures.length > 0 && selectedPolygons.length === selectedFeatures.length;

  const singlePolygon =
    selectedFeatures.length === 1 && selectedPolygons.length === 1 ? selectedPolygons[0]! : null;

  const clipPair = useMemo(() => {
    if (selectedFeatures.length !== 2 || selectedPolygons.length !== 2) return null;
    const first = selectedPolygons[0]!;
    const second = selectedPolygons[1]!;
    return swapClipPair ? { target: second, cutter: first } : { target: first, cutter: second };
  }, [selectedFeatures.length, selectedPolygons, swapClipPair]);

  const transformResult = useMemo(
    () =>
      open && tab === "transform" && canMutate
        ? computeCadTransformPreview(selectedFeatures, {
            dxStr,
            dyStr,
            rotateStr,
            scalePctStr,
            perFeaturePivot,
          })
        : { valid: true, isIdentity: true, updates: [] },
    [open, tab, canMutate, selectedFeatures, dxStr, dyStr, rotateStr, scalePctStr, perFeaturePivot],
  );

  useEffect(() => {
    if (!open || tab !== "transform" || !transformResult.valid || transformResult.isIdentity) {
      onPreviewChange([]);
      return;
    }
    onPreviewChange(transformResult.updates.map((u) => u.geometry));
  }, [open, tab, transformResult, onPreviewChange]);

  useEffect(() => {
    return () => {
      onPreviewChange([]);
    };
  }, [onPreviewChange]);

  if (!open) return null;

  function featureLabel(feature: MapFeature): string {
    return String(feature.properties.name || t("map.unnamed"));
  }

  async function handleMerge() {
    if (!canMutate || !allSelectedArePolygons || selectedPolygons.length < 2) return;
    setError("");
    const merged = mergePolygons(
      selectedPolygons.map((f) => f.geometry as Polygon | MultiPolygon),
    );
    if (!merged) {
      setError(t("cad.merge.failed"));
      return;
    }
    await onMergePolygons(selectedPolygons, merged);
  }

  async function handleDirectClipOrErase(mode: "clip" | "erase") {
    if (!canMutate || !clipPair) return;
    setError("");
    const result = clipOrErasePolygon(
      clipPair.target.geometry as Polygon | MultiPolygon,
      clipPair.cutter.geometry as Polygon | MultiPolygon,
      mode,
    );
    if (!result) {
      setError(t("cad.clipErase.emptyResult"));
      return;
    }
    await onClipOrErase(clipPair.target, clipPair.cutter, mode, result);
  }

  function handleResetTransform() {
    setDxStr("0");
    setDyStr("0");
    setRotateStr("0");
    setScalePctStr("100");
    setError("");
  }

  async function handleApplyTransform() {
    if (!canMutate) return;
    if (!transformResult.valid) {
      setError(t("cad.transform.invalidInput"));
      return;
    }
    if (transformResult.isIdentity || transformResult.updates.length === 0) {
      setError(t("cad.transform.noChange"));
      return;
    }
    setError("");
    await onApplyTransform(transformResult.updates);
    handleResetTransform();
  }

  const activeModeBannerText = interactiveMode
    ? interactiveMode.kind === "split"
      ? t("cad.split.drawingHint")
      : interactiveMode.kind === "courtyard"
        ? t("cad.courtyard.drawingHint")
        : interactiveMode.mode === "clip"
          ? t("cad.clipErase.pickingHintClip")
          : t("cad.clipErase.pickingHintErase")
    : null;

  return (
    <aside
      data-testid="cad-tools-panel"
      aria-label={t("cad.title")}
      className="gis-no-print fixed bottom-4 end-4 z-30 flex max-h-[78vh] w-[min(94vw,400px)] flex-col overflow-hidden rounded-2xl border border-line bg-surface-raised shadow-2xl dark:shadow-none md:top-[8.75rem] md:bottom-auto md:max-h-[calc(100vh-10rem)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-elevated px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Scissors className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="truncate text-sm font-bold text-ink">{t("cad.title")}</h2>
        </div>
        <button
          type="button"
          data-testid="cad-close"
          onClick={() => {
            if (interactiveMode) onCancelInteractiveMode();
            onPreviewChange([]);
            onClose();
          }}
          aria-label={t("cad.close")}
          title={t("cad.close")}
          className="rounded-lg p-1 text-ink-muted hover:bg-surface hover:text-ink"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Selection Status Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-line bg-surface/60 px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            data-testid="cad-selection-pill"
            className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-subtle px-2.5 py-0.5 text-xs font-bold text-primary-strong tabular-nums"
          >
            <Layers2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {t("cad.selectionCount", {
                count: formatGisNumber(selectedFeatures.length, i18n.language),
              })}
            </span>
          </span>
          {selectedFeatures.length === 1 && (
            <span className="truncate text-xs font-medium text-ink-muted">
              {featureLabel(selectedFeatures[0]!)}
            </span>
          )}
        </div>
        {selectedFeatures.length > 0 && (
          <button
            type="button"
            data-testid="cad-clear-selection"
            onClick={onClearSelection}
            className="shrink-0 rounded-lg border border-line bg-surface-elevated px-2 py-0.5 text-xs font-bold text-ink-muted hover:bg-surface hover:text-ink"
          >
            {t("cad.clearSelection")}
          </button>
        )}
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        className="grid grid-cols-2 gap-1 border-b border-line bg-surface/60 p-1"
      >
        {(["boolean", "transform"] as const).map((tabKey) => {
          const active = tab === tabKey;
          return (
            <button
              key={tabKey}
              type="button"
              role="tab"
              data-testid={`cad-tab-${tabKey}`}
              aria-selected={active}
              onClick={() => {
                setTab(tabKey);
                setError("");
              }}
              className={`rounded-lg px-2 py-1.5 text-sm font-bold transition-colors ${
                active
                  ? "bg-primary text-on-primary"
                  : "text-ink-muted hover:bg-surface-elevated hover:text-ink"
              }`}
            >
              {t(`cad.tabs.${tabKey}`)}
            </button>
          );
        })}
      </div>

      {/* Active Interactive Mode Banner */}
      {activeModeBannerText && (
        <div
          role="status"
          data-testid="cad-mode-banner"
          className="flex items-center justify-between gap-2 border-b border-primary/30 bg-primary-subtle px-3 py-2 text-sm font-medium text-primary-strong"
        >
          <span className="flex items-center gap-1.5">
            <Crosshair className="size-4 shrink-0" aria-hidden="true" />
            <span>{activeModeBannerText}</span>
          </span>
          <button
            type="button"
            data-testid="cad-cancel-mode"
            onClick={onCancelInteractiveMode}
            className="shrink-0 rounded-md border border-primary/40 px-2 py-0.5 text-xs font-bold hover:bg-primary/10"
          >
            {t("cad.cancelMode")}
          </button>
        </div>
      )}

      {/* RBAC / Locked Layer Warnings */}
      {!canEdit && (
        <div
          role="status"
          data-testid="cad-readonly-warning"
          className="mx-3 mt-2.5 flex items-center gap-2 rounded-xl border border-warn/40 bg-warn-subtle px-3 py-2 text-sm font-medium text-warn"
        >
          <Lock className="size-4 shrink-0" aria-hidden="true" />
          <span>{t("cad.readOnlyWarning")}</span>
        </div>
      )}

      {canEdit && hasLockedSelected && (
        <div
          role="status"
          data-testid="cad-locked-warning"
          className="mx-3 mt-2.5 flex items-center gap-2 rounded-xl border border-warn/40 bg-warn-subtle px-3 py-2 text-sm font-medium text-warn"
        >
          <Lock className="size-4 shrink-0" aria-hidden="true" />
          <span>{t("cad.lockedWarning")}</span>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          data-testid="cad-error"
          className="mx-3 mt-2.5 rounded-xl border border-danger/30 bg-danger-subtle px-3 py-2 text-sm font-medium text-danger"
        >
          {error}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {selectedFeatures.length === 0 ? (
          <div
            data-testid="cad-empty-state"
            className="rounded-xl border border-line bg-surface/60 p-4 text-center space-y-2"
          >
            <p className="text-sm font-medium text-ink">{t("cad.noSelection")}</p>
            <p className="text-xs text-ink-muted">{t("cad.selectMultiHint")}</p>
          </div>
        ) : tab === "boolean" ? (
          <div className="space-y-3">
            {/* Split by Line */}
            <div className="rounded-xl border border-line bg-surface/50 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <SquareSplitHorizontal className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>{t("cad.split.title")}</span>
              </div>
              <p className="text-xs text-ink-muted">
                {singlePolygon ? t("cad.split.hint") : t("cad.split.needOnePolygon")}
              </p>
              <button
                type="button"
                data-testid="cad-split-btn"
                disabled={!canMutate || !singlePolygon || interactiveMode !== null}
                onClick={() => singlePolygon && onStartSplit(singlePolygon)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-on-primary shadow-sm dark:shadow-none hover:bg-primary-hover disabled:opacity-40 transition-colors"
              >
                <Scissors className="size-4" aria-hidden="true" />
                <span>{t("cad.split.action")}</span>
              </button>
            </div>

            {/* Cut Courtyard Hole */}
            <div className="rounded-xl border border-line bg-surface/50 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <SquareDashedBottom className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>{t("cad.courtyard.title")}</span>
              </div>
              <p className="text-xs text-ink-muted">
                {singlePolygon ? t("cad.courtyard.hint") : t("cad.courtyard.needOnePolygon")}
              </p>
              <button
                type="button"
                data-testid="cad-courtyard-btn"
                disabled={!canMutate || !singlePolygon || interactiveMode !== null}
                onClick={() => singlePolygon && onStartCourtyardHole(singlePolygon)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40 transition-colors"
              >
                <SquareDashedBottom className="size-4 text-primary" aria-hidden="true" />
                <span>{t("cad.courtyard.action")}</span>
              </button>
            </div>

            {/* Merge / Union */}
            <div className="rounded-xl border border-line bg-surface/50 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <Combine className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>{t("cad.merge.title")}</span>
              </div>
              <p className="text-xs text-ink-muted">
                {allSelectedArePolygons && selectedPolygons.length >= 2
                  ? t("cad.merge.hint")
                  : t("cad.merge.needTwoPolygons")}
              </p>
              <button
                type="button"
                data-testid="cad-merge-btn"
                disabled={
                  !canMutate ||
                  !allSelectedArePolygons ||
                  selectedPolygons.length < 2 ||
                  interactiveMode !== null
                }
                onClick={() => void handleMerge()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-on-primary shadow-sm dark:shadow-none hover:bg-primary-hover disabled:opacity-40 transition-colors"
              >
                <Combine className="size-4" aria-hidden="true" />
                <span>{t("cad.merge.action")}</span>
              </button>
            </div>

            {/* Clip / Erase */}
            <div className="rounded-xl border border-line bg-surface/50 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  <SquareMinus className="size-4 text-primary shrink-0" aria-hidden="true" />
                  <span>{t("cad.clipErase.title")}</span>
                </div>
                {clipPair && (
                  <button
                    type="button"
                    data-testid="cad-swap-clip"
                    onClick={() => setSwapClipPair((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-elevated px-2 py-0.5 text-xs font-bold text-ink hover:bg-surface"
                  >
                    <ArrowLeftRight className="size-3.5 text-primary" aria-hidden="true" />
                    <span>{t("cad.clipErase.swap")}</span>
                  </button>
                )}
              </div>

              {clipPair ? (
                <>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-line/60 bg-surface-elevated px-2 py-1.5">
                      <span className="block font-bold text-ink-muted">
                        {t("cad.clipErase.targetLabel")}
                      </span>
                      <span className="block truncate font-bold text-ink">
                        {featureLabel(clipPair.target)}
                      </span>
                    </div>
                    <div className="rounded-lg border border-line/60 bg-surface-elevated px-2 py-1.5">
                      <span className="block font-bold text-ink-muted">
                        {t("cad.clipErase.cutterLabel")}
                      </span>
                      <span className="block truncate font-bold text-ink">
                        {featureLabel(clipPair.cutter)}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="cad-clip-btn"
                      disabled={!canMutate || interactiveMode !== null}
                      onClick={() => void handleDirectClipOrErase("clip")}
                      className="rounded-xl bg-primary px-2.5 py-2 text-sm font-bold text-on-primary shadow-sm dark:shadow-none hover:bg-primary-hover disabled:opacity-40"
                    >
                      {t("cad.clipErase.clipAction")}
                    </button>
                    <button
                      type="button"
                      data-testid="cad-erase-btn"
                      disabled={!canMutate || interactiveMode !== null}
                      onClick={() => void handleDirectClipOrErase("erase")}
                      className="rounded-xl border border-danger/40 bg-danger-subtle px-2.5 py-2 text-sm font-bold text-danger hover:bg-danger/15 disabled:opacity-40"
                    >
                      {t("cad.clipErase.eraseAction")}
                    </button>
                  </div>
                </>
              ) : singlePolygon ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="cad-pick-clip-btn"
                    disabled={!canMutate || interactiveMode !== null}
                    onClick={() => onStartPickCutter(singlePolygon, "clip")}
                    className="rounded-xl border border-line bg-surface-elevated px-2.5 py-2 text-xs font-bold text-ink hover:bg-surface disabled:opacity-40"
                  >
                    {t("cad.clipErase.pickCutterClip")}
                  </button>
                  <button
                    type="button"
                    data-testid="cad-pick-erase-btn"
                    disabled={!canMutate || interactiveMode !== null}
                    onClick={() => onStartPickCutter(singlePolygon, "erase")}
                    className="rounded-xl border border-danger/40 bg-danger-subtle px-2.5 py-2 text-xs font-bold text-danger hover:bg-danger/15 disabled:opacity-40"
                  >
                    {t("cad.clipErase.pickCutterErase")}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-ink-muted">{t("cad.clipErase.needPolygon")}</p>
              )}
            </div>

            <p className="text-xs text-ink-muted">{t("cad.selectMultiHint")}</p>
          </div>
        ) : (
          /* TAB 2: EXACT METRIC TRANSFORM (SINGLE OR MULTI-SELECT BATCH) */
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <Move className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>{t("cad.transform.title")}</span>
              </span>
              {selectedFeatures.length > 1 && (
                <span
                  data-testid="cad-batch-badge"
                  className="rounded-full bg-gold-subtle px-2 py-0.5 text-xs font-bold text-gold-ink"
                >
                  {t("cad.transform.batchBadge", { count: selectedFeatures.length })}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="block text-xs font-bold text-ink-muted">
                  {t("cad.transform.dxLabel")}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  data-testid="cad-dx-input"
                  value={dxStr}
                  disabled={!canMutate}
                  onChange={(e) => setDxStr(e.target.value)}
                  className={INPUT_CLASS}
                />
              </label>

              <label className="space-y-1">
                <span className="block text-xs font-bold text-ink-muted">
                  {t("cad.transform.dyLabel")}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  data-testid="cad-dy-input"
                  value={dyStr}
                  disabled={!canMutate}
                  onChange={(e) => setDyStr(e.target.value)}
                  className={INPUT_CLASS}
                />
              </label>

              <label className="space-y-1">
                <span className="flex items-center gap-1 text-xs font-bold text-ink-muted">
                  <RotateCw className="size-3.5 text-primary" aria-hidden="true" />
                  <span>{t("cad.transform.rotateLabel")}</span>
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  data-testid="cad-rotate-input"
                  value={rotateStr}
                  disabled={!canMutate}
                  onChange={(e) => setRotateStr(e.target.value)}
                  className={INPUT_CLASS}
                />
              </label>

              <label className="space-y-1">
                <span className="block text-xs font-bold text-ink-muted">
                  {t("cad.transform.scaleLabel")}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  data-testid="cad-scale-input"
                  value={scalePctStr}
                  disabled={!canMutate}
                  onChange={(e) => setScalePctStr(e.target.value)}
                  className={INPUT_CLASS}
                />
              </label>
            </div>

            {selectedFeatures.length > 1 && (
              <label className="flex items-center gap-2 rounded-xl border border-line/60 bg-surface/50 px-3 py-2 text-sm text-ink cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="cad-per-feature-pivot"
                  checked={perFeaturePivot}
                  disabled={!canMutate}
                  onChange={(e) => setPerFeaturePivot(e.target.checked)}
                  className="accent-primary"
                />
                <span>{t("cad.transform.perFeaturePivot")}</span>
              </label>
            )}

            {transformResult.valid && !transformResult.isIdentity && (
              <div
                data-testid="cad-transform-preview-badge"
                className="rounded-xl border border-primary/30 bg-primary-subtle px-3 py-2 text-xs font-bold text-primary-strong"
              >
                {t("cad.transform.previewActive")}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                data-testid="cad-transform-apply"
                disabled={!canMutate || !transformResult.valid || transformResult.isIdentity}
                onClick={() => void handleApplyTransform()}
                className="flex-1 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-on-primary shadow-sm dark:shadow-none hover:bg-primary-hover disabled:opacity-40"
              >
                {t("cad.transform.apply")}
              </button>
              <button
                type="button"
                data-testid="cad-transform-reset"
                disabled={!canMutate}
                onClick={handleResetTransform}
                className="rounded-xl border border-line bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40"
              >
                {t("cad.transform.reset")}
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

export default CadToolsPanel;
