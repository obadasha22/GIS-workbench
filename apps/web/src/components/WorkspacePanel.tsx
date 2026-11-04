import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Layers as LayersIcon,
  ListFilter,
  Wrench,
  Plus,
  Search,
  Eye,
  EyeOff,
  Edit2,
  Table,
  Upload,
  Download,
  Navigation,
  Globe,
  Sun,
  Moon,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Undo2,
  Redo2,
  Printer,
  X,
  MapPinned,
  Building2,
  Shapes,
  Users,
} from "lucide-react";
import {
  BUILDING_MAX_FLOORS,
  BUILDING_USES,
  buildingFloors,
  foldName,
  type Layer,
  type MapData,
  type MapFeature,
  type Geometry,
} from "@damascus/shared";
import { browserDrawings, markBrowserDrawingsMoved } from "../lib/local-map";
import { useMapStore } from "../lib/map-store";
import { layerName } from "../lib/names";
import {
  ImportError,
  downloadFile,
  exportGeoJSON,
  parseImport,
  requireRegion,
} from "../map/spatial";
import type { DrawKind, MapHandle } from "../map/MapCanvas";
import { applyLocale, storedLocale, type Locale } from "../i18n";
import FeatureInspector from "./FeatureInspector";
import MeasurementSummary from "./MeasurementSummary";

/** A message under `map.errors`, with the numbers it names. */
type PanelError = { code: string; values?: Record<string, number> };

/** The three heights of the phone bottom sheet: handle row only, half screen, full screen. */
export type SheetState = "peek" | "half" | "full";

/** The sheet heights in pixels, for the tap cycle and the snap after a drag. */
function sheetHeights() {
  const viewport = window.innerHeight;
  return { peek: 72, half: viewport / 2, full: viewport - 48 - 16 };
}

/** The message for a file that could not be imported; anything unexplained is a rejected import. */
function importError(error: unknown, explained: (code: string) => boolean): PanelError {
  if (error instanceof ImportError) return { code: error.message, values: error.values };
  if (error instanceof Error && error.name !== "ZodError" && explained(error.message))
    return { code: error.message };
  return { code: "invalid_backup" };
}

interface WorkspacePanelProps {
  data: MapData;
  selectedId: string | null;
  busy: boolean;
  canEdit: boolean;
  hiddenLayers: string[];
  activeLayer: string;
  canvas: React.RefObject<MapHandle | null>;
  /** A read-only layer from elsewhere, such as the team's named areas: shown or not, and how
   *  strongly. Its style is set where it is edited. */
  referenceLayer?: {
    count: number;
    visible: boolean;
    opacity: number;
    onChange: (view: { visible: boolean; opacity: number }) => void;
  };
  onSelectFeature: (id: string | null) => void;
  onToggleLayerHidden: (layerId: string) => void;
  onChangeActiveLayer: (layerId: string) => void;
  onUpdateData: (data: MapData) => void;
  onOpenTable: () => void;
  onEditLayer: (layer: Layer) => void;
  onStartNewLayer: () => void;
  /** The shared map only: whether this user may show a shape on the clients' map. */
  canPublish?: boolean;
  draft?: {
    id: string;
    version: number;
    layerId: string;
    geometry: Geometry | null;
    properties: MapFeature["properties"];
    published?: boolean;
  } | null;
  /** The tool that made the draft, for its drawing hint. */
  drawingKind?: DrawKind;
  /** The draft is a measurement: no form until it is kept as a feature. */
  measuring?: boolean;
  onKeepMeasurement?: () => void;
  bufferRadius: number;
  onChangeBufferRadius: (radius: number) => void;
  saving?: boolean;
  onSaveDraft?: (e: React.FormEvent) => void;
  onCancelDraft?: () => void;
  onChangeDraft?: (draft: {
    id: string;
    version: number;
    layerId: string;
    geometry: Geometry | null;
    properties: MapFeature["properties"];
    published?: boolean;
  }) => void;
  fields?: string;
  onChangeFields?: (fields: string) => void;
  selectedFeature?: MapFeature | null;
  selectedLayer?: Layer | null;
  onCloseInspector?: () => void;
  onEditGeometry?: () => void;
  onDuplicateFeature?: (withBuffer: boolean) => void;
  onDeleteFeature?: () => void;
  onUpdateProperties?: (properties: Record<string, unknown>) => void;
  onZoomToFeature?: () => void;
  /** How far the phone bottom sheet is open; ignored on wider screens. */
  sheet?: SheetState;
  onSheetChange?: (next: SheetState) => void;
  /** The panel element, so the map can keep its framing clear of it. */
  ref?: React.Ref<HTMLElement>;
}

export default function WorkspacePanel({
  ref,
  data,
  selectedId,
  busy,
  canEdit,
  hiddenLayers,
  activeLayer,
  canvas,
  referenceLayer,
  onSelectFeature,
  onToggleLayerHidden,
  onChangeActiveLayer,
  onUpdateData,
  onOpenTable,
  onEditLayer,
  onStartNewLayer,
  canPublish = false,
  draft,
  drawingKind,
  measuring,
  onKeepMeasurement,
  bufferRadius,
  onChangeBufferRadius,
  saving,
  onSaveDraft,
  onCancelDraft,
  onChangeDraft,
  fields = "{}",
  onChangeFields,
  selectedFeature,
  selectedLayer,
  onCloseInspector,
  onEditGeometry,
  onDuplicateFeature,
  onDeleteFeature,
  onUpdateProperties,
  onZoomToFeature,
  sheet = "peek",
  onSheetChange,
}: WorkspacePanelProps) {
  const { t, i18n } = useTranslation();
  const store = useMapStore();
  // Shapes from before the map was shared, still only in this browser: offered once to move.
  const [browserOnly, setBrowserOnly] = useState(() =>
    store.shared && canEdit ? browserDrawings() : null,
  );
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<PanelError | null>(null);
  const [pendingImport, setPendingImport] = useState<{ data: MapData; base: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showTable, setShowTable] = useState(false);
  const [tablePage, setTablePage] = useState(0);
  // When the handle was last dragged, so the click that ends a drag does not also step.
  const draggedAt = useRef(0);
  // Effects that open the sheet read the current height without re-running when it changes.
  const sheetNow = useRef(sheet);
  sheetNow.current = sheet;

  const disabled = busy || working;
  const sheetOpen = sheet !== "peek";

  // An import preview or an error is a result the user must see: open the sheet for it.
  useEffect(() => {
    if (!pendingImport && !error) return;
    onSheetChange?.(sheetNow.current === "peek" ? "half" : sheetNow.current);
  }, [pendingImport, error, onSheetChange]);

  /** A tap on the handle steps peek → half → full → peek. */
  function handleClick() {
    if (Date.now() - draggedAt.current < 400) return;
    onSheetChange?.(sheet === "peek" ? "half" : sheet === "half" ? "full" : "peek");
  }

  /** Dragging the handle moves the sheet; on release it snaps to the nearest height. */
  function startDrag(event: React.PointerEvent<HTMLButtonElement>) {
    const element = event.currentTarget.closest(".gis-tools-sheet");
    if (!(element instanceof HTMLElement)) return;
    const { peek, half, full } = sheetHeights();
    const startY = event.clientY;
    const startHeight = element.getBoundingClientRect().height;
    let height = startHeight;
    let moved = false;
    element.setAttribute("data-dragging", "true");
    const move = (moveEvent: PointerEvent) => {
      // A finger that barely moves is a tap, not a drag.
      if (!moved && Math.abs(moveEvent.clientY - startY) < 4) return;
      moved = true;
      height = Math.min(full, Math.max(peek, startHeight + startY - moveEvent.clientY));
      element.style.height = `${height}px`;
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      element.removeAttribute("data-dragging");
      element.style.removeProperty("height");
      if (!moved) return;
      draggedAt.current = Date.now();
      const nearest = (
        [
          ["peek", peek],
          ["half", half],
          ["full", full],
        ] as [SheetState, number][]
      ).reduce((best, candidate) =>
        Math.abs(candidate[1] - height) < Math.abs(best[1] - height) ? candidate : best,
      );
      onSheetChange?.(nearest[0]);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  const layers = data.layers;
  const features = data.features;

  function toggleTheme() {
    const nextDark = !isDark;
    setIsDark(nextDark);
    if (nextDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }

  function toggleLocale() {
    const next: Locale = storedLocale() === "ar" ? "en" : "ar";
    applyLocale(next);
  }

  async function perform(action: () => Promise<MapData>) {
    setWorking(true);
    setError(null);
    try {
      onUpdateData(await action());
    } catch (err) {
      setError({
        code:
          err instanceof Error && err.name !== "ZodError" && err.name !== "SyntaxError"
            ? err.message
            : "invalid_backup",
      });
    } finally {
      setWorking(false);
    }
  }

  const filteredFeatures = features.filter((f) =>
    foldName(
      Object.values(f.properties)
        .map((value) => String(value ?? ""))
        .join(" "),
    ).includes(foldName(query)),
  );

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setWorking(true);
    setError(null);
    setPendingImport(null);
    try {
      if (file.size > 2_000_000) throw new Error("payload_too_large");
      const parsed = await parseImport(await file.text(), data, t("tools.imported"));
      setPendingImport({ data: parsed, base: JSON.stringify(data) });
    } catch (err) {
      setError(importError(err, (code) => i18n.exists(`map.errors.${code}`)));
    } finally {
      setWorking(false);
    }
  }

  /** How to go on with the shape being drawn, or with the finished one. */
  function drawHint(geometry: Geometry | null) {
    if (geometry) return t("map.adjustShape");
    if (drawingKind === "Rectangle" || drawingKind === "Circle") return t("tools.shapeHelp");
    if (drawingKind === "Freehand") return t("tools.freehandHelp");
    return t("map.drawHelp");
  }

  // Numbers in a message are written the way the interface language writes them.
  const errorText =
    error &&
    t(`map.errors.${error.code}`, {
      defaultValue: t("map.errors.storage_unavailable"),
      ...Object.fromEntries(
        Object.entries(error.values ?? {}).map(([key, value]) => [
          key,
          new Intl.NumberFormat(i18n.language).format(value),
        ]),
      ),
    });

  return (
    <aside
      ref={ref}
      aria-label={t("map.tools")}
      /* Phones: a bottom sheet over the map, at one of three heights (see workspace.css).
         Not `gis-sheet`: packages/ui styles that class for the members app and makes it static
         on wide screens, which left this panel unpositioned and under the map. */
      data-sheet={sheet}
      className={`gis-tools-sheet gis-no-print solid-panel pointer-events-auto relative w-full border-t border-line md:border-0 md:absolute md:start-4 md:top-3 md:bottom-4 md:z-20 flex flex-col md:rounded-2xl shadow-lg md:shadow-2xl transition-[width] duration-300 ${
        collapsed ? "md:w-16" : "md:w-80 md:sm:w-96"
      }`}
    >
      {/* The sheet handle; wider screens use the rail toggle in the title row instead. */}
      <button
        type="button"
        data-testid="sheet-handle"
        aria-expanded={sheetOpen}
        aria-label={t(sheetOpen ? "tools.collapsePanel" : "tools.expandPanel")}
        onClick={handleClick}
        onPointerDown={startDrag}
        className="gis-sheet-handle flex h-6 w-full shrink-0 cursor-grab items-center justify-center md:hidden"
      >
        <span className="h-1 w-10 rounded-full bg-line" aria-hidden="true" />
      </button>
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-line/60 px-3 py-2.5">
        {!collapsed && (
          <div className="flex items-center gap-2 overflow-hidden">
            <div className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <LayersIcon className="size-3.5" />
            </div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
              {t("tools.workspace")}
            </h2>
          </div>
        )}

        {/* Collapse / Expand rail toggle */}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={t(collapsed ? "tools.expandPanel" : "tools.collapsePanel")}
          className="hidden md:flex size-7 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-elevated hover:text-ink transition-colors ms-auto"
        >
          {collapsed ? (
            <ChevronRight className="size-4 rtl:rotate-180" />
          ) : (
            <ChevronLeft className="size-4 rtl:rotate-180" />
          )}
        </button>
      </div>

      {/* Main Panel Content */}
      {!collapsed &&
        (draft && measuring ? (
          <div
            data-testid="measure-panel"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-line/60 pb-2">
              <h2 className="text-sm font-bold text-ink">
                {t(drawingKind === "Polygon" ? "tools.measureArea" : "tools.measureDistance")}
              </h2>
              <button
                type="button"
                onClick={onCancelDraft}
                className="text-xs text-ink-muted hover:text-ink font-medium"
              >
                {t("map.cancel")}
              </button>
            </div>

            {draft.geometry && draft.geometry.type !== "Point" && (
              <div className="gis-measurements rounded-xl bg-surface/70 border border-line/60 p-2.5 text-xs">
                <MeasurementSummary geometry={draft.geometry} />
              </div>
            )}

            <p className="gis-footnote">
              {t(draft.geometry ? "tools.measureDone" : "tools.measureHelp")}
            </p>

            <div className="flex gap-2 pt-2 border-t border-line/60">
              <button
                type="button"
                data-testid="keep-measurement"
                disabled={!draft.geometry}
                onClick={onKeepMeasurement}
                className="flex-1 rounded-xl bg-primary py-2 text-xs font-semibold text-white shadow-sm hover:bg-primary-strong disabled:opacity-40"
              >
                {t("tools.keepMeasurement")}
              </button>
              <button
                type="button"
                onClick={onCancelDraft}
                className="rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface"
              >
                {t("map.cancel")}
              </button>
            </div>
          </div>
        ) : draft ? (
          <form
            onSubmit={onSaveDraft}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-line/60 pb-2">
              <h2 className="text-sm font-bold text-ink">
                {t(draft.version ? "map.editFeature" : "map.newFeature")}
              </h2>
              <button
                type="button"
                onClick={onCancelDraft}
                className="text-xs text-ink-muted hover:text-ink font-medium"
              >
                {t("map.cancel")}
              </button>
            </div>

            {draft.geometry && (
              <div className="gis-measurements rounded-xl bg-surface/70 border border-line/60 p-2.5 text-xs">
                <span className="font-semibold text-primary block mb-1">
                  {t(`map.kinds.${draft.geometry.type}`)}
                </span>
                {draft.geometry.type !== "Point" && (
                  <MeasurementSummary geometry={draft.geometry} />
                )}
              </div>
            )}

            <p className="gis-footnote" data-testid="draw-hint">
              {drawHint(draft.geometry)}
            </p>

            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                {t("map.name")} *
              </label>
              <input
                data-testid="feature-name"
                type="text"
                required
                maxLength={80}
                value={String(draft.properties.name ?? "")}
                onChange={(e) =>
                  onChangeDraft?.({
                    ...draft,
                    properties: { ...draft.properties, name: e.target.value },
                  })
                }
                disabled={saving}
                className="w-full rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                {t("map.layer")}
              </label>
              <select
                value={draft.layerId}
                onChange={(e) => onChangeDraft?.({ ...draft, layerId: e.target.value })}
                disabled={saving}
                className="w-full rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
              >
                {layers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {layerName(l.name, t)}
                  </option>
                ))}
              </select>
            </div>

            {/* A building: its floors set its 3D height on the map, and its use. */}
            {layers.find((l) => l.id === draft.layerId)?.kind === "buildings" && (
              <div className="grid grid-cols-2 gap-2" data-testid="building-fields">
                <div>
                  <label
                    htmlFor="building-floors"
                    className="block text-xs font-semibold text-ink-muted mb-1"
                  >
                    {t("map.floors")}
                  </label>
                  <input
                    id="building-floors"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={BUILDING_MAX_FLOORS}
                    step={1}
                    value={buildingFloors(draft.properties) ?? ""}
                    onChange={(e) =>
                      onChangeDraft?.({
                        ...draft,
                        properties: {
                          ...draft.properties,
                          floors: e.target.value === "" ? null : Number(e.target.value),
                        },
                      })
                    }
                    disabled={saving}
                    className="w-full rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
                <div>
                  <label
                    htmlFor="building-use"
                    className="block text-xs font-semibold text-ink-muted mb-1"
                  >
                    {t("map.use")}
                  </label>
                  <select
                    id="building-use"
                    value={String(draft.properties.use ?? "")}
                    onChange={(e) =>
                      onChangeDraft?.({
                        ...draft,
                        properties: { ...draft.properties, use: e.target.value || null },
                      })
                    }
                    disabled={saving}
                    className="w-full rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
                  >
                    <option value="">{t("map.useUnset")}</option>
                    {BUILDING_USES.map((use) => (
                      <option key={use} value={use}>
                        {t(`map.uses.${use}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-ink-muted mb-1">
                {t("map.notes")}
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={String(draft.properties.notes ?? "")}
                onChange={(e) =>
                  onChangeDraft?.({
                    ...draft,
                    properties: { ...draft.properties, notes: e.target.value },
                  })
                }
                disabled={saving}
                className="w-full rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            {/* Shown to clients on its own, or with its whole layer; a supervisor's call. */}
            {store.shared &&
              (() => {
                const layerShown = Boolean(layers.find((l) => l.id === draft.layerId)?.published);
                return (
                  <label className="flex items-start gap-2 text-xs text-ink">
                    <input
                      type="checkbox"
                      data-testid="feature-published"
                      checked={layerShown || Boolean(draft.published)}
                      onChange={(e) => onChangeDraft?.({ ...draft, published: e.target.checked })}
                      disabled={saving || layerShown || !canPublish}
                      className="mt-0.5 accent-primary"
                    />
                    <span>
                      <span className="font-semibold">{t("map.published")}</span>
                      <span className="block text-[11px] text-ink-muted">
                        {t(
                          layerShown
                            ? "map.layerShown"
                            : canPublish
                              ? "map.shapePublishedHint"
                              : "map.publishNeedsSupervisor",
                        )}
                      </span>
                    </span>
                  </label>
                );
              })()}

            <details className="rounded-xl border border-line/60 bg-surface/30 p-2 text-xs">
              <summary className="cursor-pointer font-medium text-ink-muted">
                {t("tools.properties")} (JSON)
              </summary>
              <textarea
                dir="ltr"
                rows={3}
                value={fields}
                maxLength={10000}
                onChange={(e) => onChangeFields?.(e.target.value)}
                disabled={saving}
                className="mt-2 w-full font-mono text-[11px] rounded-lg border border-line bg-surface-elevated p-2 text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </details>

            <div className="flex gap-2 pt-2 border-t border-line/60">
              <button
                type="submit"
                disabled={saving || !draft.geometry}
                data-testid="feature-save"
                className="flex-1 rounded-xl bg-primary py-2 text-xs font-semibold text-white shadow-sm hover:bg-primary-strong disabled:opacity-40"
              >
                {t(saving ? "map.saving" : "map.save")}
              </button>
              <button
                type="button"
                onClick={onCancelDraft}
                disabled={saving}
                className="rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface"
              >
                {t("map.cancel")}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-5">
            {/* 1. LAYERS SECTION */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
                  <LayersIcon className="size-3.5 text-primary" />
                  <span>
                    {t("map.layers")} ({layers.length})
                  </span>
                </h2>
                {canEdit && (
                  <button
                    type="button"
                    data-testid="new-layer"
                    disabled={disabled || layers.length >= 100}
                    onClick={onStartNewLayer}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-xs font-medium text-white shadow-sm hover:bg-primary-strong active:scale-95 transition-all disabled:opacity-40"
                  >
                    <Plus className="size-3" />
                    <span>{t("map.newLayer")}</span>
                  </button>
                )}
              </div>

              {!layers.length && <p className="text-xs text-ink-muted">{t("map.emptyLayers")}</p>}

              {browserOnly && (
                <div
                  data-testid="browser-drawings"
                  className="rounded-xl border border-primary/30 bg-primary/10 p-3 space-y-2 text-xs"
                >
                  <p className="text-ink">
                    {t("map.browserDrawings", { count: browserOnly.features.length })}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        void perform(async () => {
                          // Only what the shared map lacks; moving twice adds nothing.
                          const layerIds = new Set(data.layers.map((l) => l.id));
                          const featureIds = new Set(data.features.map((f) => f.id));
                          const moved = await store.replace({
                            layers: [
                              ...data.layers,
                              ...browserOnly.layers.filter((l) => !layerIds.has(l.id)),
                            ],
                            features: [
                              ...data.features,
                              ...browserOnly.features.filter((f) => !featureIds.has(f.id)),
                            ],
                          });
                          markBrowserDrawingsMoved();
                          setBrowserOnly(null);
                          return moved;
                        })
                      }
                      className="flex-1 rounded-lg bg-primary py-1.5 font-medium text-white hover:bg-primary-strong disabled:opacity-40"
                    >
                      {t("map.moveBrowserDrawings")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        markBrowserDrawingsMoved();
                        setBrowserOnly(null);
                      }}
                      className="px-2 text-ink-muted hover:text-ink"
                    >
                      {t("map.keepBrowserDrawings")}
                    </button>
                  </div>
                </div>
              )}

              {/* Layer list */}
              <div className="space-y-1.5">
                {layers.map((l: Layer) => {
                  const isHidden = hiddenLayers.includes(l.id);
                  const isSelectedForDraw = activeLayer === l.id;
                  const count = features.filter((f) => f.layerId === l.id).length;
                  return (
                    <div
                      key={l.id}
                      className={`group flex items-center justify-between rounded-xl border p-2 transition-all ${
                        isSelectedForDraw
                          ? "border-primary/50 bg-primary/5 shadow-xs"
                          : "border-line/60 bg-surface/50 hover:bg-surface-elevated"
                      }`}
                    >
                      <div className="flex items-center gap-2 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => onToggleLayerHidden(l.id)}
                          title={t(isHidden ? "map.showLayer" : "map.hideLayer")}
                          aria-label={t(isHidden ? "map.showLayer" : "map.hideLayer")}
                          className="text-ink-muted hover:text-ink p-0.5"
                        >
                          {isHidden ? (
                            <EyeOff className="size-3.5 text-ink-faint" />
                          ) : (
                            <Eye className="size-3.5 text-primary" />
                          )}
                        </button>
                        {l.kind === "general" ? (
                          <span
                            className="size-3 shrink-0 rounded-full shadow-sm"
                            style={{ background: l.color }}
                            aria-hidden="true"
                          />
                        ) : (
                          <span
                            className="shrink-0"
                            style={{ color: l.color }}
                            title={t(`map.layerKind.${l.kind}`)}
                          >
                            {l.kind === "buildings" ? (
                              <Building2 className="size-3.5" aria-hidden="true" />
                            ) : (
                              <Shapes className="size-3.5" aria-hidden="true" />
                            )}
                            <span className="sr-only">{t(`map.layerKind.${l.kind}`)}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onChangeActiveLayer(l.id)}
                          className="truncate text-start text-xs font-medium text-ink hover:underline"
                        >
                          {layerName(l.name, t)}
                        </button>
                        <span className="text-[10px] text-ink-muted font-mono bg-surface-elevated px-1.5 py-0.5 rounded-full border border-line/40">
                          {count}
                        </span>
                        {l.published && (
                          <span
                            className="shrink-0 text-primary"
                            title={t("map.published")}
                            data-testid="layer-published-badge"
                          >
                            <Users className="size-3.5" aria-hidden="true" />
                            <span className="sr-only">{t("map.published")}</span>
                          </span>
                        )}
                      </div>

                      {canEdit && (
                        <button
                          type="button"
                          aria-label={`${t("map.editLayer")}: ${layerName(l.name, t)}`}
                          onClick={() => onEditLayer(l)}
                          className="opacity-0 group-hover:opacity-100 p-1 text-ink-muted hover:text-ink transition-opacity"
                        >
                          <Edit2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {referenceLayer && (
                <div
                  data-testid="reference-layer"
                  className="space-y-2 rounded-xl border border-line/60 bg-surface/50 p-2"
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        referenceLayer.onChange({
                          ...referenceLayer,
                          visible: !referenceLayer.visible,
                        })
                      }
                      title={t(referenceLayer.visible ? "map.hideLayer" : "map.showLayer")}
                      aria-label={t(referenceLayer.visible ? "map.hideLayer" : "map.showLayer")}
                      aria-pressed={referenceLayer.visible}
                      className="p-0.5 text-ink-muted hover:text-ink"
                    >
                      {referenceLayer.visible ? (
                        <Eye className="size-3.5 text-primary" />
                      ) : (
                        <EyeOff className="size-3.5 text-ink-faint" />
                      )}
                    </button>
                    <MapPinned className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                    <span className="truncate text-xs font-medium text-ink">
                      {t("map.reference.layer")}
                    </span>
                    <span className="rounded-full border border-line/40 bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                      {referenceLayer.count}
                    </span>
                    <span className="ms-auto shrink-0 text-[10px] text-ink-muted">
                      {t("map.reference.readOnly")}
                    </span>
                  </div>
                  <label className="flex items-center gap-2 text-[11px] text-ink-muted">
                    <span className="shrink-0">{t("map.reference.opacity")}</span>
                    <input
                      type="range"
                      min="10"
                      max="100"
                      step="5"
                      disabled={!referenceLayer.visible}
                      value={Math.round(referenceLayer.opacity * 100)}
                      onChange={(e) =>
                        referenceLayer.onChange({
                          ...referenceLayer,
                          opacity: Number(e.target.value) / 100,
                        })
                      }
                      className="min-w-0 flex-1 accent-primary disabled:opacity-40"
                    />
                    <span className="w-9 shrink-0 text-end tabular-nums">
                      {new Intl.NumberFormat(i18n.language, { style: "percent" }).format(
                        referenceLayer.opacity,
                      )}
                    </span>
                  </label>
                </div>
              )}

              {/* Drawing layer selector */}
              {layers.length > 0 && (
                <div className="rounded-xl border border-line/60 bg-surface/40 p-2.5 space-y-1">
                  <label className="block text-[11px] font-semibold text-ink-muted">
                    {t("map.drawingLayer")}
                  </label>
                  <select
                    value={activeLayer || layers[0]?.id || ""}
                    onChange={(e) => onChangeActiveLayer(e.target.value)}
                    disabled={!canEdit || disabled || !layers.length}
                    className="w-full rounded-lg border border-line bg-surface-elevated px-2 py-1 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
                  >
                    {layers.map((l) => (
                      <option key={l.id} value={l.id}>
                        {layerName(l.name, t)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </section>

            {/* 2. FEATURES SECTION */}
            <section className="space-y-3 pt-2 border-t border-line/60">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
                  <ListFilter className="size-3.5 text-primary" />
                  <span>
                    {t("map.features")} ({features.length})
                  </span>
                </h2>
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="size-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  placeholder={t("map.search")}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full rounded-xl border border-line bg-surface-elevated ps-8 pe-3 py-1.5 text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              {!features.length && (
                <p className="text-xs text-ink-muted">{t("map.emptyFeatures")}</p>
              )}

              {/* Feature List */}
              <div className="space-y-1 max-h-44 overflow-y-auto">
                {filteredFeatures.map((f) => {
                  const layer = layers.find((l) => l.id === f.layerId);
                  const isSelected = selectedId === f.id;
                  const fName = String(f.properties.name || t("map.unnamed"));
                  return (
                    <div
                      key={f.id}
                      className={`flex items-center justify-between rounded-xl border p-2 transition-all ${
                        isSelected
                          ? "border-primary bg-primary/10 shadow-sm"
                          : "border-line/40 bg-surface/40 hover:bg-surface-elevated"
                      }`}
                    >
                      <button
                        type="button"
                        data-testid="feature-item"
                        onClick={() => onSelectFeature(f.id)}
                        className="truncate text-start flex-1 flex items-center gap-2"
                      >
                        <span
                          className="size-2 rounded-full shrink-0"
                          style={{ background: layer?.color || "#1C6B4C" }}
                          aria-hidden="true"
                        />
                        <span className="truncate text-xs font-medium text-ink">{fName}</span>
                      </button>
                      <span className="text-[10px] text-ink-muted font-mono bg-surface-elevated px-1.5 py-0.5 rounded border border-line/40 shrink-0">
                        {t(`map.kinds.${f.geometry.type}`)}
                      </span>
                      {f.published && (
                        <span
                          className="shrink-0 text-primary"
                          title={t("map.published")}
                          data-testid="feature-published-badge"
                        >
                          <Users className="size-3.5" aria-hidden="true" />
                          <span className="sr-only">{t("map.published")}</span>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Mobile Feature Inspector (Inline in normal flow) */}
              {selectedFeature && (
                <div className="md:hidden mt-3">
                  <FeatureInspector
                    feature={selectedFeature}
                    layerName={selectedLayer ? layerName(selectedLayer.name, t) : undefined}
                    layerColor={selectedLayer?.color}
                    canEdit={canEdit}
                    disabled={busy}
                    bufferRadius={bufferRadius}
                    onClose={onCloseInspector || (() => onSelectFeature(null))}
                    onEditGeometry={onEditGeometry || (() => {})}
                    onDuplicate={onDuplicateFeature || (() => {})}
                    onDelete={onDeleteFeature || (() => {})}
                    onUpdateProperties={onUpdateProperties || (() => {})}
                    onZoomTo={onZoomToFeature || (() => {})}
                  />
                </div>
              )}
            </section>

            {/* 3. TOOLS & DATA SECTION */}
            <section className="space-y-3 pt-2 border-t border-line/60">
              <h2 className="text-xs font-bold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
                <Wrench className="size-3.5 text-primary" />
                <span>{t("tools.workspace")}</span>
              </h2>

              {/* Navigation & History Grid */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => canvas.current?.fitRegion()}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface active:scale-95 transition-all"
                >
                  <Navigation className="size-3.5 text-primary" />
                  <span>{t("tools.home")}</span>
                </button>

                <button
                  type="button"
                  disabled={disabled || !features.length}
                  onClick={() => canvas.current?.fitFeatures()}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface active:scale-95 transition-all disabled:opacity-40"
                >
                  <Maximize2 className="size-3.5 text-primary" />
                  <span>{t("tools.fit")}</span>
                </button>

                <button
                  type="button"
                  disabled={disabled || !store.canUndo}
                  onClick={() => void perform(() => store.history("undo"))}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface active:scale-95 transition-all disabled:opacity-40"
                >
                  <Undo2 className="size-3.5 text-ink-muted rtl:scale-x-[-1]" />
                  <span>{t("tools.undo")}</span>
                </button>

                <button
                  type="button"
                  disabled={disabled || !store.canRedo}
                  onClick={() => void perform(() => store.history("redo"))}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface active:scale-95 transition-all disabled:opacity-40"
                >
                  <Redo2 className="size-3.5 text-ink-muted rtl:scale-x-[-1]" />
                  <span>{t("tools.redo")}</span>
                </button>

                {/* The printed page is laid out by the print styles in workspace.css. */}
                <button
                  type="button"
                  data-testid="print-map"
                  disabled={disabled}
                  onClick={() => window.print()}
                  className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface active:scale-95 transition-all disabled:opacity-40"
                >
                  <Printer className="size-3.5 text-primary" />
                  <span>{t("tools.print")}</span>
                </button>
              </div>

              {/* Data Table Trigger */}
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setShowTable(!showTable);
                  setTablePage(0);
                }}
                aria-expanded={showTable}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-primary/10 border border-primary/20 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/15 transition-all"
              >
                <Table className="size-4" />
                <span>{t("tools.table")}</span>
              </button>

              {/* Inline Data Table */}
              {showTable && (
                <div className="gis-table-panel space-y-2 rounded-xl border border-line/60 bg-surface/60 p-2.5 overflow-hidden animate-in fade-in duration-200">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-ink">{t("tools.table")}</h3>
                    <button
                      type="button"
                      onClick={() => setShowTable(false)}
                      className="p-1 text-ink-muted hover:text-ink text-xs rounded hover:bg-surface-elevated"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                  <div className="gis-table-scroll max-h-60 overflow-auto rounded-lg border border-line bg-surface-elevated">
                    <table className="w-full border-collapse text-left text-xs rtl:text-right">
                      <thead className="sticky top-0 bg-surface border-b border-line text-ink-muted font-semibold z-10">
                        <tr>
                          <th className="p-2 w-8">#</th>
                          <th className="p-2">{t("map.name")}</th>
                          <th className="p-2">{t("map.layer")}</th>
                          <th className="p-2">{t("tools.properties")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line/40">
                        {features.slice(tablePage * 20, tablePage * 20 + 20).map((f, idx) => (
                          <tr key={f.id} className="hover:bg-primary/5 transition-colors">
                            <td className="p-2 text-ink-faint font-mono text-[11px]">
                              {tablePage * 20 + idx + 1}
                            </td>
                            <td className="p-2 font-medium text-ink">
                              <button
                                type="button"
                                onClick={() => onSelectFeature(f.id)}
                                className="hover:underline text-start text-xs font-medium text-ink"
                              >
                                {String(f.properties.name ?? t("map.unnamed"))}
                              </button>
                            </td>
                            <td className="p-2 text-ink-muted">
                              {layerName(layers.find((l) => l.id === f.layerId)?.name ?? "", t) ||
                                "—"}
                            </td>
                            <td className="p-2 font-mono text-[11px]">
                              {/* Attributes are read left to right, coordinates included. */}
                              <pre
                                dir="ltr"
                                className="whitespace-pre-wrap max-h-20 overflow-auto rounded bg-surface/50 p-1 border border-line/40"
                              >
                                {JSON.stringify(f.properties, null, 2)}
                              </pre>
                            </td>
                          </tr>
                        ))}
                        {!features.length && (
                          <tr>
                            <td colSpan={4} className="p-4 text-center text-ink-muted">
                              {t("map.emptyFeatures")}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  {features.length > 20 && (
                    <div className="flex items-center justify-between text-xs text-ink-muted pt-1">
                      <button
                        type="button"
                        disabled={tablePage === 0}
                        onClick={() => setTablePage((p) => Math.max(0, p - 1))}
                        className="px-2 py-0.5 rounded border border-line hover:bg-surface disabled:opacity-40"
                      >
                        {t("tools.previous")}
                      </button>
                      <span>
                        {tablePage + 1} / {Math.ceil(features.length / 20)}
                      </span>
                      <button
                        type="button"
                        disabled={tablePage >= Math.ceil(features.length / 20) - 1}
                        onClick={() => setTablePage((p) => p + 1)}
                        className="px-2 py-0.5 rounded border border-line hover:bg-surface disabled:opacity-40"
                      >
                        {t("tools.next")}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Buffer radius slider, used by the selected feature's buffer button */}
              <label className="block rounded-xl border border-line/60 bg-surface/40 p-3 space-y-2">
                <span className="block text-xs font-semibold text-ink-muted">
                  {t("tools.bufferMeters")} (
                  {new Intl.NumberFormat(i18n.language).format(bufferRadius)} {t("tools.meters")})
                </span>
                <input
                  type="range"
                  data-testid="buffer-radius"
                  min="5"
                  max="1000"
                  step="5"
                  value={bufferRadius}
                  onChange={(e) => onChangeBufferRadius(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </label>

              {/* Import & Export */}
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const geojson = JSON.stringify(exportGeoJSON(data), null, 2);
                      downloadFile("damascus-gis.geojson", geojson, "application/geo+json");
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface active:scale-95 transition-all"
                  >
                    <Download className="size-3.5 text-primary" />
                    <span>{t("map.export")}</span>
                  </button>

                  <label className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface active:scale-95 transition-all cursor-pointer">
                    <Upload className="size-3.5 text-primary" />
                    <span>{t("tools.import")}</span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".geojson,.json"
                      onChange={handleFile}
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Why the last import or change failed; it stays until dismissed or retried. */}
                {errorText && (
                  <div
                    role="alert"
                    data-testid="panel-error"
                    className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400"
                  >
                    <p className="flex-1">{errorText}</p>
                    <button
                      type="button"
                      onClick={() => setError(null)}
                      aria-label={t("tools.dismiss")}
                      title={t("tools.dismiss")}
                      className="shrink-0 rounded p-0.5 hover:bg-rose-500/15"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                )}

                {/* Import Preview Banner */}
                {pendingImport && (
                  <div className="rounded-xl border border-primary/30 bg-primary/10 p-3 space-y-2 text-xs">
                    <p className="font-medium text-ink">
                      {t("tools.importPreview", {
                        count:
                          pendingImport.data.features.length -
                          (JSON.parse(pendingImport.base) as MapData).features.length,
                      })}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void perform(async () => {
                            if (JSON.stringify(data) !== pendingImport.base)
                              throw new Error("conflict");
                            const res = await store.replace(pendingImport.data);
                            setPendingImport(null);
                            return res;
                          })
                        }
                        className="flex-1 rounded-lg bg-primary py-1.5 font-medium text-white hover:bg-primary-strong"
                      >
                        {t("tools.confirmImport")}
                      </button>

                      <button
                        type="button"
                        onClick={() => setPendingImport(null)}
                        className="px-2 text-ink-muted hover:text-ink"
                      >
                        {t("map.cancel")}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <p className="gis-footnote">{t("map.limits")}</p>
            </section>
          </div>
        ))}
    </aside>
  );
}
