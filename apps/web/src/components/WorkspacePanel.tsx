import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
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
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Undo2,
  Redo2,
  Printer,
  X,
  MapPinned,
  Users,
  Table2,
  Eraser,
  Ghost,
  RotateCcw,
  Globe,
  Palette,
  PencilLine,
  ExternalLink,
  Compass,
  Scissors,
  Route,
  FileUp,
} from "lucide-react";
import {
  BUILDING_MAX_FLOORS,
  BUILDING_USES,
  buildingFloors,
  foldName,
  type BasemapOverride,
  type Layer,
  type LayerGroup,
  type MapData,
  type MapFeature,
  type Geometry,
  type Project,
} from "@damascus/shared";
import { formatGisNumber, gisNumberLocale } from "@damascus/ui";
import { browserDrawings, markBrowserDrawingsMoved } from "../lib/local-map";
import { useMapStore } from "../lib/map-store";
import { layerName } from "../lib/names";
import { validateDraftAgainstSchema } from "../lib/field-schema";
import { ImportError, downloadFile, exportGeoJSON, parseImport } from "../map/spatial";
import type { DrawKind, MapHandle } from "../map/MapCanvas";
import {
  BASEMAP_GROUP_IDS,
  type BasemapGroupId,
  type BasemapGroupState,
} from "../map/basemap-groups";
import type { ExportScope } from "./ExportModal";
import FeatureInspector from "./FeatureInspector";
import LayerTree from "./LayerTree";
import MeasurementSummary from "./MeasurementSummary";
import SchemaFieldsForm from "./SchemaFieldsForm";

/** Draft state for creating or reshaping a Clear Zone demolition mask override (GP-05). */
export interface ClearZoneDraft {
  id: string;
  version: number;
  geometry: Geometry | null;
  reason: string;
  published: boolean;
}

/** One individual Named Area item shown inside the /admin/map Named Areas section (GP-06). */
export interface ReferenceAreaControlItem {
  id: string;
  name: string;
  kind: string;
  color: string;
  visible: boolean;
  muted?: boolean;
  canEdit?: boolean;
  canEditOutline?: boolean;
}

/** Active inline outline reshape draft for a Named Area inside /admin/map (GP-06). */
export interface NamedAreaOutlineDraft {
  id: string;
  name: string;
  geometry: Geometry | null;
}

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
  layerOpacities?: Record<string, number>;
  onChangeLayerOpacity?: (layerId: string, opacity: number) => void;
  tableOpen?: boolean;
  canvas: React.RefObject<MapHandle | null>;
  /** Named areas reference layer with optional per-area toggle/focus and inline edit links. */
  referenceLayer?: {
    count: number;
    visible: boolean;
    opacity: number;
    onChange: (view: { visible: boolean; opacity: number }) => void;
    items?: ReferenceAreaControlItem[];
    focusedId?: string | null;
    manageHref?: string;
    onToggleItem?: (id: string) => void;
    onFocusItem?: (id: string) => void;
    onEditItemStyle?: (id: string) => void;
    onEditItemOutline?: (id: string) => void;
  };
  namedAreaOutlineDraft?: NamedAreaOutlineDraft | null;
  onSaveNamedAreaOutline?: (e: React.FormEvent) => void;
  onCancelNamedAreaOutline?: () => void;
  projects?: Project[];
  onSelectFeature: (id: string | null) => void;
  onToggleLayerHidden: (layerId: string) => void;
  onToggleGroupHidden?: (groupId: string, hide: boolean) => void;
  onChangeActiveLayer: (layerId: string) => void;
  onUpdateData: (data: MapData) => void;
  onOpenTable: () => void;
  onOpenStyleEditor?: (layer: Layer) => void;
  onEditLayer: (layer: Layer) => void;
  onStartNewLayer: () => void;
  onCreateGroup?: (input: { name: string; projectId: string | null }) => Promise<void> | void;
  onUpdateGroup?: (
    group: LayerGroup,
    patch: { name?: string; projectId?: string | null; published?: boolean },
  ) => Promise<void> | void;
  onDeleteGroup?: (group: LayerGroup, cascade: boolean) => Promise<void> | void;
  onReorderGroups?: (orderedIds: string[]) => Promise<void> | void;
  onMoveLayer?: (
    layerId: string,
    targetGroupId: string | null,
    targetIndex: number,
  ) => Promise<void> | void;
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
  /** GP-05 Basemap Control & Overrides */
  overrides?: BasemapOverride[];
  ghostPreview?: boolean;
  onToggleGhostPreview?: () => void;
  basemapGroups?: BasemapGroupState;
  onToggleBasemapGroup?: (group: BasemapGroupId, visible: boolean) => void;
  clearZoneDraft?: ClearZoneDraft | null;
  onStartClearZone?: () => void;
  onChangeClearZoneDraft?: (draft: ClearZoneDraft) => void;
  onSaveClearZone?: (e: React.FormEvent) => void;
  onCancelClearZone?: () => void;
  onEditClearZone?: (override: BasemapOverride) => void;
  onRestoreOverride?: (override: BasemapOverride) => void;
  onToggleOverridePublished?: (override: BasemapOverride, published: boolean) => void;
  onZoomToOverride?: (override: BasemapOverride) => void;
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
  /** GP-08 Survey CAD/COGO panel toggle */
  cogoOpen?: boolean;
  onToggleCogo?: () => void;
  /** GP-09 Multi-select & CAD Geometry Operations */
  selectedIds?: string[];
  onToggleSelectFeature?: (id: string) => void;
  onClearSelection?: () => void;
  cadOpen?: boolean;
  onToggleCad?: () => void;
  onOpenCadTools?: () => void;
  /** GP-11 Snap-to-Road Route Picker & Corridors */
  routeOpen?: boolean;
  onToggleRoute?: () => void;
  /** GP-13 Master Plan Import Wizard & Multi-Format Export */
  onOpenMasterPlanImport?: () => void;
  onOpenExport?: (scope?: ExportScope) => void;
  /** The panel element, so the map can keep its framing clear of it. */
  ref?: React.Ref<HTMLElement>;
}

export default function WorkspacePanel({
  ref,
  data,
  selectedId,
  selectedIds = [],
  onToggleSelectFeature,
  onClearSelection,
  busy,
  canEdit,
  hiddenLayers,
  activeLayer,
  layerOpacities = {},
  onChangeLayerOpacity,
  tableOpen = false,
  cogoOpen = false,
  onToggleCogo,
  cadOpen = false,
  onToggleCad,
  onOpenCadTools,
  routeOpen = false,
  onToggleRoute,
  onOpenMasterPlanImport,
  onOpenExport,
  canvas,
  referenceLayer,
  namedAreaOutlineDraft,
  onSaveNamedAreaOutline,
  onCancelNamedAreaOutline,
  projects = [],
  onSelectFeature,
  onToggleLayerHidden,
  onToggleGroupHidden,
  onChangeActiveLayer,
  onUpdateData,
  onOpenTable,
  onOpenStyleEditor,
  onEditLayer,
  onStartNewLayer,
  onCreateGroup,
  onUpdateGroup,
  onDeleteGroup,
  onReorderGroups,
  onMoveLayer,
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
  overrides = [],
  ghostPreview = false,
  onToggleGhostPreview,
  basemapGroups,
  onToggleBasemapGroup,
  clearZoneDraft,
  onStartClearZone,
  onChangeClearZoneDraft,
  onSaveClearZone,
  onCancelClearZone,
  onEditClearZone,
  onRestoreOverride,
  onToggleOverridePublished,
  onZoomToOverride,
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
  const [basemapOpen, setBasemapOpen] = useState(false);
  const [referenceListOpen, setReferenceListOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<PanelError | null>(null);
  const [pendingImport, setPendingImport] = useState<{ data: MapData; base: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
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

  const groups: LayerGroup[] = [...(data.groups ?? [])].sort(
    (a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id),
  );
  const layers = [...data.layers].sort(
    (a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0) || a.id.localeCompare(b.id),
  );
  const features = data.features;
  const draftLayer = draft ? layers.find((l) => l.id === draft.layerId) : undefined;
  const draftValidation = draftLayer
    ? validateDraftAgainstSchema(
        draft?.properties ?? {},
        draftLayer.fieldSchema ?? [],
        Boolean(draftLayer.strictSchema),
      )
    : null;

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
  const numberLocale = gisNumberLocale(i18n.language);
  const errorText =
    error &&
    t(`map.errors.${error.code}`, {
      defaultValue: t("map.errors.storage_unavailable"),
      ...Object.fromEntries(
        Object.entries(error.values ?? {}).map(([key, value]) => [
          key,
          new Intl.NumberFormat(numberLocale).format(value),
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
      className={`gis-tools-sheet gis-no-print solid-panel pointer-events-auto relative w-full border-t border-line-strong md:border md:border-line-strong md:absolute md:start-4 md:top-3 md:bottom-4 md:z-20 flex flex-col md:rounded-[4px] transition-[width] duration-300 ${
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
        <span className="h-1 w-10 rounded-[2px] bg-line" aria-hidden="true" />
      </button>
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-line/60 px-3 py-2.5">
        {!collapsed && (
          <div className="flex items-center gap-2 overflow-hidden">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-[2px] bg-primary-subtle text-primary-strong">
              <LayersIcon className="size-4" />
            </div>
            <h2 className="text-sm font-bold text-ink">
              {t("tools.workspace")}
            </h2>
          </div>
        )}

        {/* Collapse / Expand rail toggle */}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={t(collapsed ? "tools.expandPanel" : "tools.collapsePanel")}
          className="hidden md:flex size-7 items-center justify-center rounded-[2px] text-ink-muted hover:bg-surface hover:text-ink transition-colors ms-auto"
        >
          {collapsed ? (
            <ChevronRight className="size-4 gis-icon-rtl" />
          ) : (
            <ChevronLeft className="size-4 gis-icon-rtl" />
          )}
        </button>
      </div>

      {/* Main Panel Content */}
      {!collapsed &&
        (namedAreaOutlineDraft ? (
          <form
            data-testid="named-area-outline-form"
            onSubmit={onSaveNamedAreaOutline}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-line/60 pb-2">
              <h2 className="truncate text-base font-bold text-ink">
                {t("map.reference.editingOutlineTitle", { name: namedAreaOutlineDraft.name })}
              </h2>
              <button
                type="button"
                onClick={onCancelNamedAreaOutline}
                className="text-sm text-ink-muted hover:text-ink font-bold shrink-0"
              >
                {t("map.cancel")}
              </button>
            </div>
            {namedAreaOutlineDraft.geometry && namedAreaOutlineDraft.geometry.type !== "Point" && (
              <div className="gis-measurements rounded-[4px] bg-surface border border-line p-2.5 text-sm">
                <MeasurementSummary geometry={namedAreaOutlineDraft.geometry} />
              </div>
            )}
            <p className="gis-footnote">{t("admin.areas.reshapeHint")}</p>
            <div className="flex gap-2 pt-2 border-t border-line/60">
              <button
                type="submit"
                data-testid="named-area-outline-save"
                disabled={saving || !namedAreaOutlineDraft.geometry}
                className="flex-1 rounded-[4px] bg-primary py-2 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
              >
                {t(saving ? "map.saving" : "map.reference.saveOutline")}
              </button>
              <button
                type="button"
                onClick={onCancelNamedAreaOutline}
                disabled={saving}
                className="rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface"
              >
                {t("map.cancel")}
              </button>
            </div>
          </form>
        ) : clearZoneDraft ? (
          <form
            data-testid="clear-zone-form"
            onSubmit={onSaveClearZone}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-line/60 pb-2">
              <h2 className="text-base font-bold text-ink">
                {t(
                  clearZoneDraft.version
                    ? "overrides.clearZone.editTitle"
                    : "overrides.clearZone.newTitle",
                )}
              </h2>
              <button
                type="button"
                onClick={onCancelClearZone}
                className="text-sm text-ink-muted hover:text-ink font-bold"
              >
                {t("map.cancel")}
              </button>
            </div>

            {clearZoneDraft.geometry && clearZoneDraft.geometry.type !== "Point" && (
              <div className="gis-measurements rounded-[4px] bg-surface border border-line p-2.5 text-sm">
                <MeasurementSummary geometry={clearZoneDraft.geometry} />
              </div>
            )}

            <p className="gis-footnote">
              {t(clearZoneDraft.geometry ? "map.adjustShape" : "overrides.clearZone.drawHint")}
            </p>

            <div>
              <label
                htmlFor="clear-zone-reason"
                className="block text-sm font-bold text-ink-muted mb-1"
              >
                {t("overrides.reason")}
              </label>
              <input
                id="clear-zone-reason"
                data-testid="clear-zone-reason"
                type="text"
                maxLength={300}
                value={clearZoneDraft.reason}
                onChange={(e) =>
                  onChangeClearZoneDraft?.({ ...clearZoneDraft, reason: e.target.value })
                }
                disabled={saving}
                placeholder={t("overrides.reasonPlaceholder")}
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
              />
            </div>

            {store.shared && (
              <label className="flex items-start gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  data-testid="clear-zone-published"
                  checked={clearZoneDraft.published}
                  onChange={(e) =>
                    onChangeClearZoneDraft?.({ ...clearZoneDraft, published: e.target.checked })
                  }
                  disabled={saving || !canPublish}
                  className="mt-1 accent-primary"
                />
                <span>
                  <span className="font-bold">{t("map.published")}</span>
                  <span className="block text-sm text-ink-muted">
                    {t(canPublish ? "overrides.publishedHint" : "map.publishNeedsSupervisor")}
                  </span>
                </span>
              </label>
            )}

            <div className="flex gap-2 pt-2 border-t border-line/60">
              <button
                type="submit"
                data-testid="clear-zone-save"
                disabled={saving || !clearZoneDraft.geometry}
                className="flex-1 rounded-[4px] bg-primary py-2 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
              >
                {t(saving ? "map.saving" : "map.save")}
              </button>
              <button
                type="button"
                onClick={onCancelClearZone}
                disabled={saving}
                className="rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface"
              >
                {t("map.cancel")}
              </button>
            </div>
          </form>
        ) : draft && measuring ? (
          <div
            data-testid="measure-panel"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-line/60 pb-2">
              <h2 className="text-base font-bold text-ink">
                {t(drawingKind === "Polygon" ? "tools.measureArea" : "tools.measureDistance")}
              </h2>
              <button
                type="button"
                onClick={onCancelDraft}
                className="text-sm text-ink-muted hover:text-ink font-bold"
              >
                {t("map.cancel")}
              </button>
            </div>

            {draft.geometry && draft.geometry.type !== "Point" && (
              <div className="gis-measurements rounded-[4px] bg-surface border border-line p-2.5 text-sm">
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
                className="flex-1 rounded-[4px] bg-primary py-2 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
              >
                {t("tools.keepMeasurement")}
              </button>
              <button
                type="button"
                onClick={onCancelDraft}
                className="rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface"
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
              <h2 className="text-base font-bold text-ink">
                {t(draft.version ? "map.editFeature" : "map.newFeature")}
              </h2>
              <button
                type="button"
                onClick={onCancelDraft}
                className="text-sm text-ink-muted hover:text-ink font-bold"
              >
                {t("map.cancel")}
              </button>
            </div>

            {draft.geometry && (
              <div className="gis-measurements rounded-[4px] bg-surface border border-line p-2.5 text-sm">
                <span className="font-bold text-primary block mb-1">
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
              <label className="block text-sm font-bold text-ink-muted mb-1">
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
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-ink-muted mb-1">
                {t("map.layer")}
              </label>
              <select
                value={draft.layerId}
                onChange={(e) => onChangeDraft?.({ ...draft, layerId: e.target.value })}
                disabled={saving}
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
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
                    className="block text-sm font-bold text-ink-muted mb-1"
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
                    className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="building-use"
                    className="block text-sm font-bold text-ink-muted mb-1"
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
                    className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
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
              <label className="block text-sm font-bold text-ink-muted mb-1">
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
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
              />
            </div>

            {/* Shown to clients on its own, or with its whole layer; a supervisor's call. */}
            {store.shared &&
              (() => {
                const layerShown = Boolean(layers.find((l) => l.id === draft.layerId)?.published);
                return (
                  <label className="flex items-start gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      data-testid="feature-published"
                      checked={layerShown || Boolean(draft.published)}
                      onChange={(e) => onChangeDraft?.({ ...draft, published: e.target.checked })}
                      disabled={saving || layerShown || !canPublish}
                      className="mt-1 accent-primary"
                    />
                    <span>
                      <span className="font-bold">{t("map.published")}</span>
                      <span className="block text-sm text-ink-muted">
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

            <SchemaFieldsForm
              fieldSchema={draftLayer?.fieldSchema ?? []}
              strictSchema={Boolean(draftLayer?.strictSchema)}
              properties={draft.properties}
              reservedKeys={
                draftLayer?.kind === "buildings"
                  ? ["name", "notes", "floors", "use"]
                  : ["name", "notes"]
              }
              disabled={saving}
              onChange={(nextProps) =>
                onChangeDraft?.({
                  ...draft,
                  properties: nextProps,
                })
              }
            />

            <div className="flex gap-2 pt-2 border-t border-line/60">
              <button
                type="submit"
                disabled={
                  saving || !draft.geometry || (draftValidation !== null && !draftValidation.valid)
                }
                data-testid="feature-save"
                className="flex-1 rounded-[4px] bg-primary py-2 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
              >
                {t(saving ? "map.saving" : "map.save")}
              </button>
              <button
                type="button"
                onClick={onCancelDraft}
                disabled={saving}
                className="rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface"
              >
                {t("map.cancel")}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-5">
            {/* 1. LAYERS SECTION (Collapsible Layer Tree) */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <LayersIcon className="size-4 text-primary" />
                  <span>
                    {t("map.layers")} ({layers.length})
                  </span>
                </h2>
                <div className="flex items-center gap-1.5">
                  <Link
                    to="/admin/layers"
                    title={t("admin.nav.layers")}
                    className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink-muted hover:bg-surface hover:text-ink"
                  >
                    <Table2 className="size-3.5 text-primary" aria-hidden="true" />
                    <span>{t("admin.nav.layers")}</span>
                  </Link>
                  {canEdit && (
                    <button
                      type="button"
                      data-testid="new-layer"
                      disabled={disabled || layers.length >= 500}
                      onClick={onStartNewLayer}
                      className="inline-flex items-center gap-1 rounded-[4px] bg-primary px-2.5 py-1 text-sm font-bold text-on-primary hover:bg-primary-hover active:scale-95 transition-colors disabled:opacity-40"
                    >
                      <Plus className="size-3.5" />
                      <span>{t("map.newLayer")}</span>
                    </button>
                  )}
                </div>
              </div>

              {!layers.length && <p className="text-sm text-ink-muted">{t("map.emptyLayers")}</p>}

              {browserOnly && (
                <div
                  data-testid="browser-drawings"
                  className="rounded-[4px] border border-primary/30 bg-primary-subtle p-3 space-y-2 text-sm"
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
                      className="flex-1 rounded-[4px] bg-primary py-1.5 font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
                    >
                      {t("map.moveBrowserDrawings")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        markBrowserDrawingsMoved();
                        setBrowserOnly(null);
                      }}
                      className="px-2 text-ink-muted hover:text-ink font-bold"
                    >
                      {t("map.keepBrowserDrawings")}
                    </button>
                  </div>
                </div>
              )}

              {/* Hierarchical Layer Tree (Project Folders -> Layers) */}
              <LayerTree
                groups={groups}
                layers={layers}
                features={features}
                featureCounts={data.featureCounts}
                projects={projects}
                hiddenLayers={hiddenLayers}
                activeLayer={activeLayer}
                layerOpacities={layerOpacities}
                canEdit={canEdit}
                canPublish={canPublish}
                shared={store.shared}
                disabled={disabled}
                onToggleLayerHidden={onToggleLayerHidden}
                onToggleGroupHidden={
                  onToggleGroupHidden ??
                  ((groupId, hide) => {
                    const childIds = layers
                      .filter((l) => l.groupId === groupId)
                      .map((l) => l.id);
                    for (const id of childIds) {
                      const isCurrentlyHidden = hiddenLayers.includes(id);
                      if (hide && !isCurrentlyHidden) onToggleLayerHidden(id);
                      if (!hide && isCurrentlyHidden) onToggleLayerHidden(id);
                    }
                  })
                }
                onChangeActiveLayer={onChangeActiveLayer}
                onChangeLayerOpacity={onChangeLayerOpacity}
                onOpenStyleEditor={onOpenStyleEditor ?? onEditLayer}
                onEditLayer={onEditLayer}
                onCreateGroup={onCreateGroup ?? (() => {})}
                onUpdateGroup={onUpdateGroup ?? (() => {})}
                onDeleteGroup={onDeleteGroup ?? (() => {})}
                onReorderGroups={onReorderGroups ?? (() => {})}
                onMoveLayer={onMoveLayer ?? (() => {})}
                onExportLayer={
                  onOpenExport
                    ? (layer) => onOpenExport({ kind: "layer", layerId: layer.id })
                    : undefined
                }
                onExportGroup={
                  onOpenExport
                    ? (group) => onOpenExport({ kind: "folder", groupId: group.id })
                    : undefined
                }
              />

              {referenceLayer && (
                <div
                  data-testid="reference-layer"
                  className="space-y-2 rounded-[4px] border border-line bg-surface p-2.5"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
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
                      className="p-0.5 text-ink-muted hover:text-ink shrink-0"
                    >
                      {referenceLayer.visible ? (
                        <Eye className="size-3.5 text-primary" />
                      ) : (
                        <EyeOff className="size-3.5 text-ink-faint" />
                      )}
                    </button>
                    <MapPinned className="size-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                    <span className="truncate text-sm font-bold text-ink">
                      {t("map.reference.layer")}
                    </span>
                    <span className="rounded-[2px] border border-line bg-surface-elevated px-1.5 py-0.5 font-mono text-sm text-ink-muted shrink-0">
                      {referenceLayer.count}
                    </span>
                    <div className="ms-auto flex items-center gap-1 shrink-0">
                      {referenceLayer.manageHref ? (
                        <Link
                          to={referenceLayer.manageHref}
                          data-testid="reference-manage-link"
                          className="inline-flex items-center gap-0.5 rounded-[2px] px-1.5 py-0.5 text-sm font-bold text-link hover:bg-primary-subtle"
                        >
                          <span>{t("map.reference.manage")}</span>
                          <ExternalLink className="size-3" aria-hidden="true" />
                        </Link>
                      ) : (
                        <span className="text-sm text-ink-muted">
                          {t("map.reference.readOnly")}
                        </span>
                      )}
                      {referenceLayer.items && referenceLayer.items.length > 0 && (
                        <button
                          type="button"
                          data-testid="reference-list-toggle"
                          aria-expanded={referenceListOpen}
                          aria-label={t("map.reference.toggleList")}
                          onClick={() => setReferenceListOpen((v) => !v)}
                          className="rounded-[2px] p-0.5 text-ink-muted hover:bg-surface-elevated hover:text-ink"
                        >
                          {referenceListOpen ? (
                            <ChevronDown className="size-4" />
                          ) : (
                            <ChevronRight className="size-4 gis-icon-rtl" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-sm font-medium text-ink-muted">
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
                      {new Intl.NumberFormat(numberLocale, { style: "percent" }).format(
                        referenceLayer.opacity,
                      )}
                    </span>
                  </label>

                  {referenceListOpen && referenceLayer.items && referenceLayer.items.length > 0 && (
                    <div
                      data-testid="named-areas-list"
                      className="space-y-1 max-h-40 overflow-y-auto border-t border-line/50 pt-1.5"
                    >
                      {referenceLayer.items.map((item) => {
                        const focused = referenceLayer.focusedId === item.id;
                        return (
                          <div
                            key={item.id}
                            data-testid="named-area-row"
                            className={`flex items-center justify-between gap-1 rounded-[4px] border px-2 py-1 text-sm ${
                              focused
                                ? "border-primary/50 bg-primary-subtle"
                                : "border-line bg-surface-elevated"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              {referenceLayer.onToggleItem && (
                                <button
                                  type="button"
                                  data-testid="named-area-visibility"
                                  disabled={!referenceLayer.visible}
                                  onClick={() => referenceLayer.onToggleItem?.(item.id)}
                                  title={t(
                                    item.visible
                                      ? "map.reference.hideArea"
                                      : "map.reference.showArea",
                                    { name: item.name },
                                  )}
                                  aria-label={t(
                                    item.visible
                                      ? "map.reference.hideArea"
                                      : "map.reference.showArea",
                                    { name: item.name },
                                  )}
                                  aria-pressed={item.visible}
                                  className="p-0.5 text-ink-muted hover:text-ink disabled:opacity-40 shrink-0"
                                >
                                  {item.visible ? (
                                    <Eye className="size-3.5 text-primary" />
                                  ) : (
                                    <EyeOff className="size-3.5 text-ink-faint" />
                                  )}
                                </button>
                              )}
                              <span
                                className="size-2.5 shrink-0 rounded-[2px] border border-black/15"
                                style={{ backgroundColor: item.muted ? "#94a3b8" : item.color }}
                                aria-hidden="true"
                              />
                              <button
                                type="button"
                                data-testid="named-area-focus"
                                onClick={() => referenceLayer.onFocusItem?.(item.id)}
                                title={t("map.reference.focusArea", { name: item.name })}
                                className="truncate text-start font-medium text-ink hover:underline flex-1"
                              >
                                {item.name}
                              </button>
                              {item.muted && (
                                <span className="shrink-0 rounded-[2px] bg-surface px-1 py-0.5 text-sm text-ink-faint border border-line">
                                  {t("admin.areas.hiddenBadge")}
                                </span>
                              )}
                            </div>

                            {item.canEdit && (
                              <div className="flex items-center gap-0.5 shrink-0">
                                {referenceLayer.onEditItemStyle && (
                                  <button
                                    type="button"
                                    data-testid="named-area-edit-style"
                                    disabled={disabled}
                                    onClick={() => referenceLayer.onEditItemStyle?.(item.id)}
                                    title={t("map.reference.editStyle")}
                                    aria-label={`${t("map.reference.editStyle")}: ${item.name}`}
                                    className="rounded p-1 text-ink-muted hover:bg-surface hover:text-primary disabled:opacity-40"
                                  >
                                    <Palette className="size-3.5" aria-hidden="true" />
                                  </button>
                                )}
                                {item.canEditOutline && referenceLayer.onEditItemOutline && (
                                  <button
                                    type="button"
                                    data-testid="named-area-edit-outline"
                                    disabled={disabled}
                                    onClick={() => referenceLayer.onEditItemOutline?.(item.id)}
                                    title={t("map.reference.editOutline")}
                                    aria-label={`${t("map.reference.editOutline")}: ${item.name}`}
                                    className="rounded p-1 text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-40"
                                  >
                                    <PencilLine className="size-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Drawing layer selector */}
              {layers.length > 0 && (
                <div className="rounded-[4px] border border-line bg-surface p-2.5 space-y-1">
                  <label className="block text-sm font-bold text-ink-muted">
                    {t("map.drawingLayer")}
                  </label>
                  <select
                    value={activeLayer || layers[0]?.id || ""}
                    onChange={(e) => onChangeActiveLayer(e.target.value)}
                    disabled={!canEdit || disabled || !layers.length}
                    className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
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
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <ListFilter className="size-4 text-primary" />
                  <span>
                    {t("map.features")} ({features.length})
                  </span>
                </h2>
                {selectedIds.length > 1 && (
                  <div className="flex items-center gap-1">
                    <span
                      data-testid="panel-multiselect-pill"
                      className="rounded-[2px] border border-primary/30 bg-primary-subtle px-2 py-0.5 text-sm font-bold text-primary-strong tabular-nums"
                    >
                      {t("cad.selectionCount", {
                        count: formatGisNumber(selectedIds.length, i18n.language),
                      })}
                    </span>
                    {onClearSelection && (
                      <button
                        type="button"
                        data-testid="panel-clear-selection"
                        onClick={onClearSelection}
                        className="rounded-[2px] border border-line-strong bg-surface-elevated px-1.5 py-0.5 text-sm font-bold text-ink-muted hover:bg-surface hover:text-ink"
                      >
                        {t("cad.clearSelection")}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Search */}
              <div className="relative">
                <Search className="size-4 absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  placeholder={t("map.search")}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full rounded-[4px] border border-line-strong bg-surface-sunken ps-9 pe-3 py-1.5 text-base font-medium text-ink placeholder:text-ink-faint focus:border-primary focus:outline-none md:text-sm"
                />
              </div>

              {!features.length && (
                <p className="text-sm text-ink-muted">{t("map.emptyFeatures")}</p>
              )}

              {/* Feature List */}
              <div className="space-y-1 max-h-44 overflow-y-auto">
                {filteredFeatures.map((f) => {
                  const layer = layers.find((l) => l.id === f.layerId);
                  const isMultiSelected = selectedIds.includes(f.id);
                  const isSelected = selectedId === f.id || isMultiSelected;
                  const isLockedForUser = Boolean(layer?.locked && !canPublish);
                  const fName = String(f.properties.name || t("map.unnamed"));
                  return (
                    <div
                      key={f.id}
                      className={`flex items-center justify-between gap-1.5 rounded-[4px] border p-2 transition-colors ${
                        isSelected
                          ? "border-primary bg-primary-subtle"
                          : "border-line bg-surface hover:bg-surface-elevated"
                      }`}
                    >
                      {onToggleSelectFeature && (
                        <input
                          type="checkbox"
                          data-testid={`feature-checkbox-${f.id}`}
                          checked={isMultiSelected}
                          disabled={disabled || isLockedForUser}
                          title={
                            isLockedForUser
                              ? t("cad.multiSelect.lockedTooltip")
                              : t("cad.multiSelect.toggleCheckbox", { name: fName })
                          }
                          aria-label={t("cad.multiSelect.toggleCheckbox", { name: fName })}
                          onChange={() => onToggleSelectFeature(f.id)}
                          className="size-4 shrink-0 accent-primary disabled:opacity-40 cursor-pointer"
                        />
                      )}
                      <button
                        type="button"
                        data-testid="feature-item"
                        onClick={() => onSelectFeature(f.id)}
                        className="truncate text-start flex-1 flex items-center gap-2"
                      >
                        <span
                          className="size-2.5 rounded-[2px] shrink-0"
                          style={{ background: layer?.color || "#037E87" }}
                          aria-hidden="true"
                        />
                        <span className="truncate text-sm font-medium text-ink">{fName}</span>
                      </button>
                      <span className="text-sm text-ink-muted font-mono bg-surface-elevated px-1.5 py-0.5 rounded-[2px] border border-line shrink-0">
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
                    layer={selectedLayer}
                    layerName={selectedLayer ? layerName(selectedLayer.name, t) : undefined}
                    layerColor={selectedLayer?.color}
                    canEdit={canEdit}
                    canPublish={canPublish}
                    disabled={busy}
                    bufferRadius={bufferRadius}
                    onClose={onCloseInspector || (() => onSelectFeature(null))}
                    onEditGeometry={onEditGeometry || (() => {})}
                    onOpenCadTools={onOpenCadTools}
                    onDuplicate={onDuplicateFeature || (() => {})}
                    onDelete={onDeleteFeature || (() => {})}
                    onUpdateProperties={onUpdateProperties || (() => {})}
                    onZoomTo={onZoomToFeature || (() => {})}
                  />
                </div>
              )}
            </section>

            {/* 2.5. BASEMAP CONTROL & OVERRIDES (GP-05) */}
            {(basemapGroups || onStartClearZone || onToggleGhostPreview) && (
              <section
                data-testid="basemap-control-section"
                className="space-y-3 pt-2 border-t border-line/60"
              >
                <button
                  type="button"
                  data-testid="basemap-control-toggle"
                  aria-expanded={basemapOpen}
                  onClick={() => setBasemapOpen((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-start"
                >
                  <span className="text-sm font-bold text-ink flex items-center gap-1.5">
                    <Globe className="size-4 text-primary" aria-hidden="true" />
                    <span>{t("overrides.title")}</span>
                    {overrides.length > 0 && (
                      <span className="rounded-[2px] bg-primary-subtle px-2 py-0.5 font-mono text-sm font-bold text-primary-strong">
                        {overrides.length}
                      </span>
                    )}
                  </span>
                  {basemapOpen ? (
                    <ChevronDown className="size-4 text-ink-muted" />
                  ) : (
                    <ChevronRight className="size-4 text-ink-muted gis-icon-rtl" />
                  )}
                </button>

                {basemapOpen && (
                  <div className="space-y-3">
                    {/* Compact 10-group runtime Basemap Layer-Group Switches */}
                    {basemapGroups && onToggleBasemapGroup && (
                      <div className="space-y-1.5">
                        <span className="block text-sm font-bold text-ink-muted">
                          {t("overrides.layerGroups.title")}
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {BASEMAP_GROUP_IDS.map((group) => {
                            const active = basemapGroups[group];
                            return (
                              <button
                                key={group}
                                type="button"
                                data-testid={`basemap-group-${group}`}
                                aria-pressed={active}
                                disabled={disabled}
                                onClick={() => onToggleBasemapGroup(group, !active)}
                                className={`flex items-center gap-1.5 rounded-[4px] border px-2 py-1.5 text-sm font-bold transition-colors ${
                                  active
                                    ? "border-primary/40 bg-primary-subtle text-primary-strong"
                                    : "border-line bg-surface text-ink-muted hover:bg-surface-elevated"
                                }`}
                              >
                                {active ? (
                                  <Eye className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                                ) : (
                                  <EyeOff
                                    className="size-3.5 shrink-0 text-ink-faint"
                                    aria-hidden="true"
                                  />
                                )}
                                <span className="truncate">
                                  {t(`overrides.layerGroups.${group}`)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Clear Zone & Ghost Preview Actions */}
                    <div className="grid grid-cols-2 gap-2">
                      {onStartClearZone && (
                        <button
                          type="button"
                          data-testid="draw-clear-zone"
                          disabled={!canEdit || disabled}
                          onClick={onStartClearZone}
                          className="flex items-center justify-center gap-1.5 rounded-[4px] border border-warn/40 bg-warn-subtle px-2.5 py-1.5 text-sm font-bold text-warn hover:bg-warn/15 disabled:opacity-40"
                        >
                          <Eraser className="size-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{t("overrides.clearZone.draw")}</span>
                        </button>
                      )}
                      {onToggleGhostPreview && (
                        <button
                          type="button"
                          data-testid="ghost-preview-toggle"
                          aria-pressed={ghostPreview}
                          disabled={disabled}
                          onClick={onToggleGhostPreview}
                          className={`flex items-center justify-center gap-1.5 rounded-[4px] border px-2.5 py-1.5 text-sm font-bold transition-colors ${
                            ghostPreview
                              ? "border-primary bg-primary-subtle text-primary-strong"
                              : "border-line-strong bg-surface-elevated text-ink hover:bg-surface"
                          }`}
                        >
                          <Ghost className="size-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{t("overrides.ghostPreview")}</span>
                        </button>
                      )}
                    </div>

                    <p className="text-sm text-ink-muted">{t("overrides.pickHint")}</p>

                    {/* Active Overrides List */}
                    {overrides.length === 0 ? (
                      <p className="text-sm text-ink-faint">{t("overrides.empty")}</p>
                    ) : (
                      <div className="space-y-1.5 max-h-44 overflow-y-auto">
                        {overrides.map((ov) => {
                          const actionKey =
                            ov.kind === "clear_zone"
                              ? "clear_zone"
                              : ov.replacedByFeatureId
                                ? "replace"
                                : "hide";
                          const badgeTone =
                            actionKey === "clear_zone"
                              ? "bg-warn-subtle text-warn"
                              : actionKey === "replace"
                                ? "bg-gold-subtle text-gold-ink"
                                : "bg-danger-subtle text-danger";
                          const label =
                            ov.reason?.trim() ||
                            ov.sourceId ||
                            t("overrides.clearZone.label");
                          const canMutateThis = canEdit && (!ov.published || canPublish);
                          return (
                            <div
                              key={ov.id}
                              data-testid="override-item"
                              className="rounded-[4px] border border-line bg-surface p-2 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => onZoomToOverride?.(ov)}
                                  className="flex min-w-0 flex-1 items-center gap-1.5 text-start"
                                >
                                  <span
                                    className={`shrink-0 rounded-[2px] px-1.5 py-0.5 text-sm font-bold ${badgeTone}`}
                                  >
                                    {t(`overrides.actions.${actionKey}`)}
                                  </span>
                                  <span className="truncate text-sm font-medium text-ink">
                                    {label}
                                  </span>
                                </button>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  {ov.kind === "clear_zone" && canMutateThis && onEditClearZone && (
                                    <button
                                      type="button"
                                      onClick={() => onEditClearZone(ov)}
                                      title={t("map.edit")}
                                      aria-label={t("map.edit")}
                                      className="rounded-[2px] p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
                                    >
                                      <Edit2 className="size-3.5" />
                                    </button>
                                  )}
                                  {canMutateThis && onRestoreOverride && (
                                    <button
                                      type="button"
                                      data-testid="override-restore"
                                      onClick={() => onRestoreOverride(ov)}
                                      title={t("overrides.restore")}
                                      aria-label={t("overrides.restore")}
                                      className="rounded-[2px] p-1 text-danger hover:bg-danger-subtle"
                                    >
                                      <RotateCcw className="size-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              {store.shared && onToggleOverridePublished && (
                                <label className="flex items-center gap-1.5 text-sm text-ink-muted">
                                  <input
                                    type="checkbox"
                                    checked={ov.published}
                                    disabled={disabled || !canPublish}
                                    onChange={(e) =>
                                      onToggleOverridePublished(ov, e.target.checked)
                                    }
                                    className="accent-primary"
                                  />
                                  <span>{t("map.published")}</span>
                                </label>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* 3. TOOLS & DATA SECTION */}
            <section className="space-y-3 pt-2 border-t border-line/60">
              <h2 className="text-sm font-bold text-ink flex items-center gap-1.5">
                <Wrench className="size-4 text-primary" />
                <span>{t("tools.workspace")}</span>
              </h2>

              {/* Navigation & History Grid */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => canvas.current?.fitRegion()}
                  className="flex items-center justify-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface active:scale-95 transition-colors"
                >
                  <Navigation className="size-4 text-primary" />
                  <span>{t("tools.home")}</span>
                </button>

                <button
                  type="button"
                  disabled={disabled || !features.length}
                  onClick={() => canvas.current?.fitFeatures()}
                  className="flex items-center justify-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface active:scale-95 transition-colors disabled:opacity-40"
                >
                  <Maximize2 className="size-4 text-primary" />
                  <span>{t("tools.fit")}</span>
                </button>

                <button
                  type="button"
                  disabled={disabled || !store.canUndo}
                  onClick={() => void perform(() => store.history("undo"))}
                  className="flex items-center justify-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface active:scale-95 transition-colors disabled:opacity-40"
                >
                  <Undo2 className="size-4 text-ink-muted gis-icon-rtl" />
                  <span>{t("tools.undo")}</span>
                </button>

                <button
                  type="button"
                  disabled={disabled || !store.canRedo}
                  onClick={() => void perform(() => store.history("redo"))}
                  className="flex items-center justify-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface active:scale-95 transition-colors disabled:opacity-40"
                >
                  <Redo2 className="size-4 text-ink-muted gis-icon-rtl" />
                  <span>{t("tools.redo")}</span>
                </button>

                {/* The printed page is laid out by the print styles in workspace.css. */}
                <button
                  type="button"
                  data-testid="print-map"
                  disabled={disabled}
                  onClick={() => window.print()}
                  className="col-span-2 flex items-center justify-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface active:scale-95 transition-colors disabled:opacity-40"
                >
                  <Printer className="size-4 text-primary" />
                  <span>{t("tools.print")}</span>
                </button>
              </div>

              {/* Dockable Attribute Table, COGO, CAD & Route Triggers */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="open-attribute-table"
                  disabled={disabled}
                  onClick={onOpenTable}
                  aria-expanded={tableOpen}
                  className="w-full flex items-center justify-center gap-2 rounded-[4px] bg-primary-subtle border border-primary/25 px-3 py-2 text-sm font-bold text-primary-strong hover:bg-primary/15 transition-colors"
                >
                  <Table className="size-4 shrink-0" />
                  <span className="truncate">{t("tools.table")}</span>
                </button>
                {onToggleCogo && (
                  <button
                    type="button"
                    data-testid="workspace-open-cogo"
                    disabled={disabled}
                    onClick={onToggleCogo}
                    aria-expanded={cogoOpen}
                    className={`w-full flex items-center justify-center gap-2 rounded-[4px] border px-3 py-2 text-sm font-bold transition-colors ${
                      cogoOpen
                        ? "border-primary bg-primary text-on-primary"
                        : "border-primary/25 bg-primary-subtle text-primary-strong hover:bg-primary/15"
                    }`}
                  >
                    <Compass className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t("cogo.title")}</span>
                  </button>
                )}
                {onToggleCad && (
                  <button
                    type="button"
                    data-testid="workspace-open-cad"
                    disabled={disabled}
                    onClick={onToggleCad}
                    aria-expanded={cadOpen}
                    className={`w-full flex items-center justify-center gap-2 rounded-[4px] border px-3 py-2 text-sm font-bold transition-colors ${
                      cadOpen
                        ? "border-primary bg-primary text-on-primary"
                        : "border-primary/25 bg-primary-subtle text-primary-strong hover:bg-primary/15"
                    }`}
                  >
                    <Scissors className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t("cad.openButton")}</span>
                  </button>
                )}
                {onToggleRoute && (
                  <button
                    type="button"
                    data-testid="workspace-open-routes"
                    disabled={disabled}
                    onClick={onToggleRoute}
                    aria-expanded={routeOpen}
                    className={`w-full flex items-center justify-center gap-2 rounded-[4px] border px-3 py-2 text-sm font-bold transition-colors ${
                      routeOpen
                        ? "border-primary bg-primary text-on-primary"
                        : "border-primary/25 bg-primary-subtle text-primary-strong hover:bg-primary/15"
                    }`}
                  >
                    <Route className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t("routes.openButton")}</span>
                  </button>
                )}
              </div>

              {/* Buffer radius slider, used by the selected feature's buffer button */}
              <label className="block rounded-[4px] border border-line bg-surface p-3 space-y-2">
                <span className="block text-sm font-bold text-ink-muted">
                  {t("tools.bufferMeters")} (
                  {new Intl.NumberFormat(numberLocale).format(bufferRadius)} {t("tools.meters")})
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
                {onOpenMasterPlanImport && (
                  <button
                    type="button"
                    data-testid="open-master-plan-import-btn"
                    disabled={!canEdit || disabled}
                    onClick={onOpenMasterPlanImport}
                    className="flex w-full items-center justify-center gap-2 rounded-[4px] bg-primary px-3 py-2.5 text-[15px] font-bold text-on-primary hover:bg-primary-hover active:scale-95 transition-colors disabled:opacity-40"
                  >
                    <FileUp className="size-4 shrink-0" aria-hidden="true" />
                    <span>{t("masterImport.triggerButton")}</span>
                  </button>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="open-export-modal-btn"
                    onClick={() => {
                      if (onOpenExport) {
                        onOpenExport({ kind: "visible" });
                      } else {
                        const geojson = JSON.stringify(exportGeoJSON(data), null, 2);
                        downloadFile("damascus-gis.geojson", geojson, "application/geo+json");
                      }
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface active:scale-95 transition-colors"
                  >
                    <Download className="size-4 text-primary" aria-hidden="true" />
                    <span>{t(onOpenExport ? "exportModal.triggerButton" : "map.export")}</span>
                  </button>

                  <label
                    className={`flex items-center justify-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3 py-2 text-sm font-bold text-ink hover:bg-surface active:scale-95 transition-colors ${
                      !canEdit || disabled ? "opacity-40 pointer-events-none" : "cursor-pointer"
                    }`}
                  >
                    <Upload className="size-4 text-primary" aria-hidden="true" />
                    <span>{t("tools.import")}</span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".geojson,.json"
                      disabled={!canEdit || disabled}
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
                    className="flex items-start gap-2 rounded-[4px] border border-danger/30 bg-danger-subtle p-3 text-sm font-medium text-danger"
                  >
                    <p className="flex-1">{errorText}</p>
                    <button
                      type="button"
                      onClick={() => setError(null)}
                      aria-label={t("tools.dismiss")}
                      title={t("tools.dismiss")}
                      className="shrink-0 rounded-[2px] p-0.5 hover:bg-danger/15"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                )}

                {/* Import Preview Banner */}
                {pendingImport && (
                  <div className="rounded-[4px] border border-primary/30 bg-primary-subtle p-3 space-y-2 text-sm">
                    <p className="font-bold text-ink">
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
                        className="flex-1 rounded-[4px] bg-primary py-1.5 font-bold text-on-primary hover:bg-primary-hover"
                      >
                        {t("tools.confirmImport")}
                      </button>

                      <button
                        type="button"
                        onClick={() => setPendingImport(null)}
                        className="px-2 font-bold text-ink-muted hover:text-ink"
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
