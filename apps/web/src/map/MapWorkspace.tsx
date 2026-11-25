import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import buffer from "@turf/buffer";
import {
  basemapOverrideInputSchema,
  MAP_LAYER_KINDS,
  NAMED_AREA_MAX_FILL,
  NAMED_AREA_OUTLINES,
  buildingFloors,
  buildingUse,
  featureInputSchema,
  geometrySchema,
  hasAccess,
  inLanguage,
  namedAreaStyle,
  placeZoom,
  type AreaGeometry,
  type BasemapOverride,
  type BatchFeatureMutation,
  type CoordPair,
  type DisplayCrs,
  type Geometry,
  type Layer,
  type LayerGroup,
  type LayerInput,
  type LayerStyle,
  type MapData,
  type MapFeature,
  type MapLayerKind,
  type NamedArea,
  type NamedAreaOutline,
  type NamedAreaStyle,
  type Place,
  type Project,
} from "@damascus/shared";
import { formatGisNumber, gisNumberLocale } from "@damascus/ui";
import type { MultiPolygon, Polygon } from "geojson";
import { Building2, EyeOff, Layers2, Palette, PencilLine, RotateCcw, Scissors, X } from "lucide-react";
import { localMapError as mapError } from "../lib/local-map";
import {
  useMapStore,
  type ImportBatchPayload,
  type ImportProgressCallback,
} from "../lib/map-store";
import { copyName, layerName } from "../lib/names";
import { validateDraftAgainstSchema } from "../lib/field-schema";
import { createGisLayersClient, GisLayersError } from "../admin/data/gis-layers";
import { errorCode as backOfficeErrorCode, useSession } from "../admin/session";
import MapCanvas, {
  type AreaLevel,
  type MapHandle,
  type DrawKind,
  type PlaceView,
  type ReferenceArea,
} from "./MapCanvas";
import ActionDock from "../components/ActionDock";
import CoordStatusBar, { loadDisplayCrs, saveDisplayCrs } from "../components/CoordStatusBar";
import MapControls from "../components/MapControls";
import WorkspacePanel, {
  type ClearZoneDraft,
  type SheetState,
} from "../components/WorkspacePanel";
import { computeGroupZIndexUpdates, computeLayerMoveUpdates } from "../components/LayerTree";
import StyleEditor from "../components/StyleEditor";
import FeatureInspector from "../components/FeatureInspector";
import AttributeTableDrawer from "../components/AttributeTableDrawer";
import { CogoPanel } from "../components/CogoPanel";
import {
  CadToolsPanel,
  isFeatureLayerLocked,
  type CadInteractiveMode,
} from "../components/CadToolsPanel";
import {
  RoutePickerPanel,
  type PickedBasemapRoad,
  type RoutePickerMode,
  type RoutePreviewData,
  type RouteWaypoint,
  type SaveRoutePayload,
} from "../components/RoutePickerPanel";
import ConflictResolverModal, {
  buildConflictDiff,
  type ConflictDiffRow,
} from "../components/ConflictResolverModal";
import MasterPlanImportModal, {
  type MasterPlanImportSummary,
} from "../components/MasterPlanImportModal";
import ExportModal, { type ExportScope } from "../components/ExportModal";
import PlaceSearch from "../components/PlaceSearch";
import ToastContainer, { type ToastMessage } from "../components/Toast";
import { HeaderSlot } from "../components/header-slot";
import { requireRegion, type Padding } from "./spatial";
import {
  DEFAULT_ORTHO_CONFIG,
  DEFAULT_SNAP_CONFIG,
  type OrthoConfig,
  type SnapConfig,
} from "./snapping";
import { clipOrErasePolygon, cutCourtyardHole, splitPolygonByLine } from "./geo-ops";
import type { RoadInputFeature } from "./road-router";
import { getMapLayerState, subscribeMapLayers } from "./map-layers";
import {
  loadBasemapGroupState,
  saveBasemapGroupState,
  type BasemapGroupId,
  type BasemapGroupState,
} from "./basemap-groups";
import type { PickedBasemapBuilding } from "./basemap-overrides";
import { marotaSupplement } from "./marota-supplement";
import { getZoningPlans, subscribeZoning } from "./zoning";
import "./workspace.css";

/** Reads the BackOffice session when rendered inside `/admin/map`, or `null` on standalone `/`. */
function useOptionalSession() {
  try {
    return useSession();
  } catch {
    return null;
  }
}

/** Single-ring polygon extractor for inline Named Area outline reshaping with Terra Draw. */
function editableNamedAreaPolygon(geometry: AreaGeometry): Geometry | null {
  const parts = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return parts.length === 1 && parts[0]!.length === 1
    ? { type: "Polygon", coordinates: parts[0]! }
    : null;
}

/** Serializes all persisted Layer fields into a LayerInput payload. */
function layerToInput(
  layer: Layer,
  overrides: Partial<LayerInput> = {},
): LayerInput {
  return {
    name: layer.name,
    color: layer.color,
    kind: layer.kind,
    published: layer.published,
    ...(layer.groupId !== undefined && { groupId: layer.groupId }),
    ...(layer.zIndex !== undefined && { zIndex: layer.zIndex }),
    ...(layer.style !== undefined && { style: layer.style }),
    ...(layer.crsSource !== undefined && { crsSource: layer.crsSource }),
    ...(layer.description !== undefined && { description: layer.description }),
    ...(layer.fieldSchema !== undefined && { fieldSchema: layer.fieldSchema }),
    ...(layer.metadata !== undefined && { metadata: layer.metadata }),
    ...(layer.locked !== undefined && { locked: layer.locked }),
    ...(layer.strictSchema !== undefined && { strictSchema: layer.strictSchema }),
    ...(layer.minZoom !== undefined && { minZoom: layer.minZoom }),
    ...(layer.maxZoom !== undefined && { maxZoom: layer.maxZoom }),
    ...(layer.reviewStatus !== undefined && { reviewStatus: layer.reviewStatus }),
    ...(layer.reviewNote !== undefined && { reviewNote: layer.reviewNote }),
    version: layer.version,
    ...overrides,
  };
}

const AREA_LEVELS = new Set<string>(["governorate", "district", "subdistrict", "neighbourhood"]);
const LAYER_FORM_KINDS: readonly MapLayerKind[] = MAP_LAYER_KINDS;
const noInset: Padding = { top: 0, right: 0, bottom: 0, left: 0 };
/** Phones: the map fills the screen and the panel is a bottom sheet over it. */
const phoneLayout = () => matchMedia("(max-width: 767px)").matches;

/**
 * The part of the map a floating panel covers, as padding on its side. On phones the panel
 * sits below the map and covers nothing.
 */
function coveredBy(map: DOMRect, panel: DOMRect | undefined): Padding {
  if (!panel || panel.width === 0 || panel.top >= map.bottom || panel.bottom <= map.top)
    return noInset;
  if (panel.bottom - panel.top < map.height / 2) return noInset;
  return panel.left - map.left < map.right - panel.right
    ? { ...noInset, left: Math.max(0, Math.round(panel.right - map.left)) }
    : { ...noInset, right: Math.max(0, Math.round(map.right - panel.left)) };
}

type Draft = {
  id: string;
  version: number;
  layerId: string;
  geometry: Geometry | null;
  properties: MapFeature["properties"];
  /** Shown on the clients' map on its own (shared map only). */
  published?: boolean;
};

type ConflictState =
  | {
      kind: "feature";
      entityName: string;
      localVersion: number;
      serverFeature: MapFeature;
      rows: ConflictDiffRow[];
      onReload: () => void;
      onForceSave: (serverVersion: number) => Promise<void>;
    }
  | {
      kind: "layer";
      entityName: string;
      localVersion: number;
      serverLayer: Layer;
      rows: ConflictDiffRow[];
      onReload: () => void;
      onForceSave: (serverVersion: number) => Promise<void>;
    };

/** How the reference layer shows in this browser. */
type ReferenceView = { visible: boolean; opacity: number };
const REFERENCE_VIEW_KEY = "gis-reference-layer";
function savedReferenceView(): ReferenceView {
  try {
    const saved = JSON.parse(localStorage.getItem(REFERENCE_VIEW_KEY) ?? "null") as unknown;
    if (
      saved &&
      typeof saved === "object" &&
      typeof (saved as ReferenceView).visible === "boolean" &&
      typeof (saved as ReferenceView).opacity === "number"
    ) {
      const { visible, opacity } = saved as ReferenceView;
      return { visible, opacity: Math.min(1, Math.max(0.1, opacity)) };
    }
  } catch {
    // Blocked or broken storage: the default below.
  }
  return { visible: true, opacity: 1 };
}

/** `reference`: a read-only layer under your drawings, such as the team's named areas. */
export default function MapWorkspace({
  reference,
  initialLayerId,
  initialFeatureId,
}: {
  reference?: ReferenceArea[];
  initialLayerId?: string | null;
  initialFeatureId?: string | null;
}) {
  const [referenceView, setReferenceView] = useState(savedReferenceView);
  function changeReferenceView(next: ReferenceView) {
    setReferenceView(next);
    try {
      localStorage.setItem(REFERENCE_VIEW_KEY, JSON.stringify(next));
    } catch {
      // Kept for this visit only.
    }
  }
  const { t, i18n } = useTranslation();
  const mapApi = useMapStore();
  const savedText = t(mapApi.shared ? "map.savedShared" : "map.saved");
  const canvas = useRef<MapHandle>(null);
  const [data, setData] = useState<MapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const [credits, setCredits] = useState(0);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [layerOpacities, setLayerOpacities] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState<Draft | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [drawingKind, setDrawingKind] = useState<DrawKind>("Point");
  const [tableOpen, setTableOpen] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [bufferRadius, setBufferRadius] = useState(100);
  // When the page was last printed, for the printed header.
  const [printedAt, setPrintedAt] = useState(() => new Date());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [layerForm, setLayerForm] = useState<{
    id: string;
    name: string;
    color: string;
    kind: MapLayerKind;
    groupId: string | null;
    published: boolean;
    version: number;
    existing?: Layer;
  } | null>(null);
  const deepLinkApplied = useRef<string | null>(null);

  // GP-04: Survey coordinates, scale lock, and metric/graticule grid state.
  const [displayCrs, setDisplayCrs] = useState<DisplayCrs>(loadDisplayCrs);
  const [cursorCoord, setCursorCoord] = useState<CoordPair | null>(null);
  const [mapView, setMapView] = useState<{ center: CoordPair; zoom: number }>({
    center: [36.2765, 33.5138],
    zoom: 12,
  });
  const [lockedScale, setLockedScale] = useState<number | null>(null);
  const [gridEnabled, setGridEnabled] = useState(false);

  // GP-05: Non-destructive basemap control, building pick, clear-zone draft, and ghost preview.
  const [ghostPreview, setGhostPreview] = useState(false);
  const [pickedBuilding, setPickedBuilding] = useState<PickedBasemapBuilding | null>(null);
  const [pickedGhostOverride, setPickedGhostOverride] = useState<BasemapOverride | null>(null);
  const [clearZoneDraft, setClearZoneDraft] = useState<ClearZoneDraft | null>(null);
  const [basemapGroups, setBasemapGroups] = useState<BasemapGroupState>(loadBasemapGroupState);

  // GP-06: Project Folders (optional BackOffice projects), StyleEditor live preview, and inline Named Areas.
  const backOfficeSession = useOptionalSession();
  const [projects, setProjects] = useState<Project[]>([]);
  const [namedAreas, setNamedAreas] = useState<NamedArea[]>([]);
  const [stylingLayerId, setStylingLayerId] = useState<string | null>(null);
  const [stylePreview, setStylePreview] = useState<{
    layerId: string;
    color: string;
    style: LayerStyle;
  } | null>(null);
  const [hiddenReferenceIds, setHiddenReferenceIds] = useState<string[]>([]);
  const [focusedReferenceId, setFocusedReferenceId] = useState<string | null>(null);
  const [editingNamedArea, setEditingNamedArea] = useState<{
    area: NamedArea;
    style: NamedAreaStyle | null;
    hidden: boolean;
  } | null>(null);
  const [namedAreaOutlineDraft, setNamedAreaOutlineDraft] = useState<{
    area: NamedArea;
    geometry: AreaGeometry | null;
  } | null>(null);

  // GP-13: Master Plan Import Wizard & Multi-Format Export modal state.
  const [masterImportOpen, setMasterImportOpen] = useState(false);
  const [exportModalState, setExportModalState] = useState<{
    open: boolean;
    scope?: ExportScope;
    nonce: number;
  }>({ open: false, nonce: 0 });

  async function handleExecuteMasterPlanImport(
    payload: ImportBatchPayload,
    onProgress: ImportProgressCallback,
  ) {
    const reloaded = await mapApi.importMapBatch(payload, onProgress);
    setData(reloaded);
    const firstImportedLayerId = payload.layers[0]?.id;
    if (firstImportedLayerId && reloaded.layers.some((l) => l.id === firstImportedLayerId)) {
      setActiveLayer(firstImportedLayerId);
    }
  }

  function handleMasterPlanImported(summary: MasterPlanImportSummary) {
    addToast(
      "success",
      t("masterImport.toastSuccess", {
        count: formatGisNumber(summary.importedCount, i18n.language),
        layers: formatGisNumber(summary.layersCount, i18n.language),
      }),
    );
    if (summary.bounds) {
      const [minLng, minLat, maxLng, maxLat] = summary.bounds;
      if (minLng === maxLng && minLat === maxLat) {
        canvas.current?.goTo([minLng, minLat]);
      } else {
        canvas.current?.fitGeometry({
          type: "Polygon",
          coordinates: [
            [
              [minLng, minLat],
              [maxLng, minLat],
              [maxLng, maxLat],
              [minLng, maxLat],
              [minLng, minLat],
            ],
          ],
        });
      }
    } else if (summary.firstLayerId) {
      canvas.current?.fitLayer(summary.firstLayerId);
    }
  }

  function handleExported(summary: { format: string; count: number; fileName: string }) {
    addToast(
      "success",
      t("exportModal.toastSuccess", {
        count: formatGisNumber(summary.count, i18n.language),
        fileName: summary.fileName,
      }),
    );
  }

  useEffect(() => {
    const back = backOfficeSession?.data;
    if (!back || !backOfficeSession?.user) {
      setProjects([]);
      setNamedAreas([]);
      return;
    }
    let live = true;
    void back
      .projects()
      .then((list) => {
        if (live) setProjects(list);
      })
      .catch(() => undefined);
    void back
      .namedAreas()
      .then((list) => {
        if (live) setNamedAreas(list);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [backOfficeSession?.data, backOfficeSession?.revision, backOfficeSession?.user]);

  const canEditNamedAreas = Boolean(
    backOfficeSession?.user && hasAccess(backOfficeSession.user, "editor"),
  );
  const canHideNamedAreas = Boolean(
    backOfficeSession?.user && hasAccess(backOfficeSession.user, "supervisor"),
  );

  // A measurement is not work to lose: it closes without asking, until it is kept as a feature.
  const dirty =
    (draft !== null && !measuring) ||
    clearZoneDraft !== null ||
    namedAreaOutlineDraft !== null ||
    layerForm !== null;
  const canEdit = data?.role === "editor";
  const [activeLayer, setActiveLayer] = useState("");
  // GP-07 Snapping & Ortho state
  const [snapConfig, setSnapConfig] = useState<SnapConfig>(DEFAULT_SNAP_CONFIG);
  const [orthoConfig, setOrthoConfig] = useState<OrthoConfig>(DEFAULT_ORTHO_CONFIG);
  // GP-08 Survey CAD/COGO panel state
  const [cogoOpen, setCogoOpen] = useState(false);
  const [cogoPreview, setCogoPreview] = useState<Geometry | null>(null);
  const [cogoPickingPoint, setCogoPickingPoint] = useState(false);
  const [cogoPickedPoint, setCogoPickedPoint] = useState<CoordPair | null>(null);
  // GP-09 CAD Geometry Operations & Multi-Select state
  const [cadOpen, setCadOpen] = useState(false);
  const [cadMode, setCadMode] = useState<CadInteractiveMode | null>(null);
  const [cadPreviewGeometries, setCadPreviewGeometries] = useState<Geometry[]>([]);
  // GP-11 Client-Side Snap-to-Road Route Picker & Corridors state
  const [routeOpen, setRouteOpen] = useState(false);
  const [routeMode, setRouteMode] = useState<RoutePickerMode>("route");
  const [viewportRoads, setViewportRoads] = useState<RoadInputFeature[]>([]);
  const [routeWaypoints, setRouteWaypoints] = useState<RouteWaypoint[]>([]);
  const [pickedRoad, setPickedRoad] = useState<PickedBasemapRoad | null>(null);
  const [routePreview, setRoutePreview] = useState<RoutePreviewData | null>(null);
  const headerSlot = useContext(HeaderSlot);
  const mapArea = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [inset, setInset] = useState<Padding>(noInset);
  const hasPanel = data !== null;
  // How far the phone sheet is open, and the height it takes from the map.
  const [sheet, setSheet] = useState<SheetState>("peek");
  const [sheetHeight, setSheetHeight] = useState(0);

  const changeSheet = useCallback((next: SheetState) => {
    if (phoneLayout()) setSheet(next);
  }, []);

  // Frame and centre the map beside the floating panel; it changes width when collapsed and
  // changes side with the language.
  useEffect(() => {
    const area = mapArea.current;
    if (!area) return;
    const measure = () => {
      // Printing hides the panel; the view on paper must stay the one on screen.
      if (matchMedia("print").matches) return;
      // A sheet across the bottom of the map covers no side of it.
      if (phoneLayout()) {
        setInset(noInset);
        return;
      }
      const next = coveredBy(area.getBoundingClientRect(), panel.current?.getBoundingClientRect());
      setInset((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    if (panel.current) observer.observe(panel.current);
    return () => observer.disconnect();
  }, [hasPanel, i18n.language]);

  // The sheet's visible height, published for the map controls, credits and toasts above it.
  useEffect(() => {
    const element = panel.current;
    if (!element || !hasPanel) return;
    const measure = () => setSheetHeight(phoneLayout() ? element.offsetHeight : 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasPanel]);

  // Drawing needs the map, so the sheet steps down to its handle while a shape is drawn; the
  // finished shape's form, a measurement to keep or a layer form opens it at least half way.
  const drawn = Boolean(draft?.geometry || clearZoneDraft?.geometry);
  const drawing =
    (draft !== null && !draft.geometry) || (clearZoneDraft !== null && !clearZoneDraft.geometry);
  useEffect(() => {
    if (!phoneLayout()) return;
    if (drawing) setSheet("peek");
    else if (drawn || layerForm) setSheet((current) => (current === "peek" ? "half" : current));
  }, [drawing, drawn, layerForm]);

  // The search result on the map, kept so that its card follows a language switch.
  const result = useRef<{ place: Place } | { point: [number, number] } | null>(null);

  function placeView(place: Place): PlaceView {
    const level = place.pcode && AREA_LEVELS.has(place.kind) ? (place.kind as AreaLevel) : null;
    return {
      point: place.point,
      ...(place.bbox && { bbox: place.bbox }),
      ...(level && place.pcode && { area: { level, pcode: place.pcode } }),
      zoom: placeZoom(place.kind),
      title: place.name,
      details: [
        place.otherName,
        [t(`search.kinds.${place.kind}`), place.context].filter(Boolean).join(" · "),
        place.source !== "osm" && t(`search.sources.${place.source}`),
      ].filter((line): line is string => Boolean(line)),
    };
  }

  function pointView(point: [number, number]): PlaceView {
    const format = new Intl.NumberFormat(gisNumberLocale(i18n.language), {
      minimumFractionDigits: 5,
      maximumFractionDigits: 5,
      useGrouping: false,
    });
    return {
      point,
      zoom: 16,
      title: `${format.format(point[1])}${i18n.language === "ar" ? "، " : ", "}${format.format(point[0])}`,
      details: [t("search.coordinates")],
    };
  }

  function showPlace(place: Place) {
    result.current = { place };
    canvas.current?.showPlace(placeView(place));
  }

  function showCoordinates(point: [number, number]) {
    requireRegion({ type: "Point", coordinates: point })
      .then(() => {
        result.current = { point };
        canvas.current?.showPlace(pointView(point));
      })
      .catch((e: unknown) => {
        const code =
          e instanceof Error && e.message === "outside_region" ? e.message : "boundary_failed";
        addToast("error", errorText(code));
      });
  }

  function clearPlace() {
    result.current = null;
    canvas.current?.clearPlace();
  }

  useEffect(() => {
    const shown = result.current;
    if (!shown) return;
    if ("point" in shown) canvas.current?.relabelPlace(pointView(shown.point));
    else {
      const place = inLanguage(shown.place, i18n.language);
      result.current = { place };
      canvas.current?.relabelPlace(placeView(place));
    }
  }, [i18n.language]);

  function addToast(type: ToastMessage["type"], message: string) {
    setToasts((prev) => [...prev, { id: crypto.randomUUID(), type, message }]);
  }

  function errorText(code: string) {
    return t(`map.errors.${code}`, { defaultValue: t("map.errors.storage_unavailable") });
  }

  function removeToast(id: string) {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const loaded = await mapApi.load();
      setData(loaded);
      if (loaded.layers.length > 0 && !activeLayer) {
        setActiveLayer(loaded.layers[0]!.id);
      }
    } catch (e) {
      const msg = mapError(e);
      setError(msg);
      addToast("error", errorText(msg));
    } finally {
      setLoading(false);
    }
  }, [activeLayer, t, mapApi]);

  useEffect(() => {
    void load();
  }, [load]);

  // The shared map: a teammate's changes show when you come back to this tab, unless you are
  // in the middle of your own.
  const idle = !dirty && !saving;
  useEffect(() => {
    if (!mapApi.shared || !idle) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      void mapApi.load().then(setData, () => undefined);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [mapApi, idle]);

  /** A failed write; on the shared map a conflict means a teammate changed it, so read again. */
  function failed(code: string) {
    setError(code);
    addToast("error", errorText(code));
    if (code === "conflict" && mapApi.shared) void mapApi.load().then(setData, () => undefined);
  }

  useEffect(() => {
    const protect = (e: BeforeUnloadEvent) => {
      if (dirty || saving) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", protect);
    return () => {
      window.removeEventListener("beforeunload", protect);
    };
  }, [dirty, saving]);

  // The browser lays out the printed page right after this event, so the date must be in place.
  useEffect(() => {
    const stamp = () => flushSync(() => setPrintedAt(new Date()));
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, []);

  const layers = data?.layers ?? [];
  const features = data?.features ?? [];
  const selectedFeature = features.find((f) => f.id === selected);
  const selectedLayer = layers.find((l) => l.id === selectedFeature?.layerId);

  // Keep multi-selection pruned to existing features after deletions, splits, merges, or undo/redo.
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.length === 0) return prev;
      const existing = new Set(features.map((f) => f.id));
      const next = prev.filter((id) => existing.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [features]);

  const selectedFeatures = useMemo(() => {
    const idList = selectedIds.length > 0 ? selectedIds : selected ? [selected] : [];
    const byId = new Map(features.map((f) => [f.id, f]));
    return idList.map((id) => byId.get(id)).filter((f): f is MapFeature => Boolean(f));
  }, [selectedIds, selected, features]);

  function selectSingleFeature(id: string | null) {
    setSelected(id);
    setSelectedIds(id ? [id] : []);
  }

  function clearSelection() {
    setSelected(null);
    setSelectedIds([]);
  }

  function toggleFeatureInSelection(id: string) {
    const feat = features.find((f) => f.id === id);
    if (!feat) return;
    if (isFeatureLayerLocked(feat, layers, Boolean(data?.canPublish))) {
      addToast("warning", t("cad.lockedWarning"));
      return;
    }
    setPickedBuilding(null);
    setPickedGhostOverride(null);
    setSelectedIds((prev) => {
      const base = prev.length > 0 ? prev : selected ? [selected] : [];
      const next = base.includes(id) ? base.filter((item) => item !== id) : [...base, id];
      setSelected(next.length > 0 ? next[next.length - 1]! : null);
      return next;
    });
  }

  const mapLayers = useSyncExternalStore(subscribeMapLayers, getMapLayerState);
  const zoningPlans = useSyncExternalStore(subscribeZoning, getZoningPlans);
  const visible = useMemo(
    () =>
      marotaSupplement(
        (data?.features ?? []).filter((f) => !hidden.includes(f.layerId)),
        zoningPlans,
        mapLayers,
      ),
    [data, hidden, zoningPlans, mapLayers],
  );

  // Deep links from /admin/layers (?layer=<id>&feature=<fid>)
  useEffect(() => {
    if (!data || !ready) return;
    const key = `${initialLayerId ?? ""}|${initialFeatureId ?? ""}`;
    if (!initialLayerId && !initialFeatureId) return;
    if (deepLinkApplied.current === key) return;

    if (initialFeatureId) {
      const targetFeature = data.features.find((f) => f.id === initialFeatureId);
      if (targetFeature) {
        deepLinkApplied.current = key;
        setActiveLayer(targetFeature.layerId);
        setHidden((ids) => ids.filter((id) => id !== targetFeature.layerId));
        selectSingleFeature(targetFeature.id);
        return;
      }
    }

    if (initialLayerId) {
      const targetLayer = data.layers.find((l) => l.id === initialLayerId);
      if (targetLayer) {
        deepLinkApplied.current = key;
        setActiveLayer(targetLayer.id);
        setHidden((ids) => ids.filter((id) => id !== targetLayer.id));
        canvas.current?.fitLayer(targetLayer.id);
      }
    }
  }, [data, ready, initialLayerId, initialFeatureId]);

  const busy = saving || loading;

  function begin(kind: DrawKind, existing?: MapFeature, measure = false) {
    const layerId =
      existing?.layerId ?? (layers.some((l) => l.id === activeLayer) ? activeLayer : layers[0]?.id);
    if (!layerId || !canEdit || dirty || busy) return;
    try {
      setCadMode(null);
      setRouteOpen(false);
      setRoutePreview(null);
      setPickedBuilding(null);
      setPickedGhostOverride(null);
      canvas.current?.begin(kind, existing);
      setMeasuring(measure);
      setDrawingKind(kind);
      setHidden((ids) => ids.filter((id) => id !== layerId));
      setDraft(
        existing
          ? { ...existing, properties: { ...existing.properties } }
          : {
              id: crypto.randomUUID(),
              version: 0,
              layerId,
              geometry: null,
              properties: { name: "", notes: "" },
            },
      );
      setError("");
    } catch {
      setError("map_not_ready");
      addToast("error", t("map.errors.map_not_ready"));
    }
  }

  function cancel() {
    if (saving || (dirty && !window.confirm(t("map.discard")))) return;
    canvas.current?.cancel();
    setDraft(null);
    setClearZoneDraft(null);
    setNamedAreaOutlineDraft(null);
    setCadMode(null);
    setMeasuring(false);
    setLayerForm(null);
    setError("");
  }

  async function submitFeatureDraft(targetDraft: Draft, overrideVersion?: number) {
    setSaving(true);
    setError("");
    try {
      const geometry = canvas.current?.geometry() ?? targetDraft.geometry;
      if (!geometry) throw new Error("finish_drawing");
      await requireRegion(geometry);
      const targetLayer = layers.find((l) => l.id === targetDraft.layerId);
      const validation = targetLayer
        ? validateDraftAgainstSchema(
            targetDraft.properties,
            targetLayer.fieldSchema ?? [],
            Boolean(targetLayer.strictSchema),
          )
        : { valid: true };
      if (!validation.valid) throw new Error("invalid_input");

      // A building keeps its floors and use; in another layer they are left out.
      const { floors: _f, use: _u, ...restProps } = targetDraft.properties;
      const building =
        targetLayer?.kind === "buildings"
          ? {
              floors: buildingFloors(targetDraft.properties) ?? 1,
              use: buildingUse(targetDraft.properties),
            }
          : {};
      const existingFeature = features.find((f) => f.id === targetDraft.id);
      const input = featureInputSchema.parse({
        layerId: targetDraft.layerId,
        geometry,
        properties: {
          ...restProps,
          name: targetDraft.properties.name ?? "",
          notes: targetDraft.properties.notes ?? "",
          ...building,
        },
        ...(targetDraft.published !== undefined && { published: targetDraft.published }),
        ...(existingFeature?.basemapSourceId !== undefined && {
          basemapSourceId: existingFeature.basemapSourceId,
        }),
        ...(existingFeature?.linkedParcelId !== undefined && {
          linkedParcelId: existingFeature.linkedParcelId,
        }),
        ...(existingFeature?.style !== undefined && { style: existingFeature.style }),
        version: overrideVersion ?? targetDraft.version,
      });
      if (!String(targetDraft.properties.name ?? "").trim()) {
        setError("name_required");
        addToast("warning", t("map.errors.name_required"));
        return;
      }
      const saved = await mapApi.saveFeature(targetDraft.id, input);
      setData((current) =>
        current
          ? { ...current, features: [...current.features.filter((f) => f.id !== saved.id), saved] }
          : current,
      );
      canvas.current?.cancel();
      setDraft(null);
      setConflict(null);
      setSelected(saved.id);
      addToast("success", savedText);
    } catch (e) {
      const errCode =
        e instanceof Error && e.message === "finish_drawing"
          ? "finish_drawing"
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : e instanceof Error &&
                ["outside_region", "boundary_failed", "invalid_input"].includes(e.message)
              ? e.message
              : e instanceof SyntaxError
                ? "invalid_input"
                : mapError(e);
      if (errCode === "conflict" && mapApi.shared) {
        try {
          const fresh = await mapApi.load();
          setData(fresh);
          const serverFeature = fresh.features.find((f) => f.id === targetDraft.id);
          if (serverFeature) {
            const rows = buildConflictDiff(targetDraft.properties, serverFeature.properties);
            setConflict({
              kind: "feature",
              entityName: String(targetDraft.properties.name || t("map.unnamed")),
              localVersion: targetDraft.version,
              serverFeature,
              rows,
              onReload: () => {
                canvas.current?.cancel();
                setDraft(null);
                setSelected(serverFeature.id);
                setConflict(null);
              },
              onForceSave: async (serverVersion) => {
                await submitFeatureDraft(targetDraft, serverVersion);
              },
            });
            return;
          }
        } catch {
          // Fall back to standard error toast.
        }
      }
      failed(errCode);
    } finally {
      setSaving(false);
    }
  }

  async function saveFeature(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!draft || !canEdit) return;
    await submitFeatureDraft(draft);
  }

  async function submitLayerForm(form: NonNullable<typeof layerForm>, overrideVersion?: number) {
    setSaving(true);
    setError("");
    try {
      const existing = form.existing;
      const saved = await mapApi.saveLayer(form.id, {
        ...(existing?.zIndex !== undefined && { zIndex: existing.zIndex }),
        ...(existing?.style !== undefined && { style: existing.style }),
        ...(existing?.crsSource !== undefined && { crsSource: existing.crsSource }),
        ...(existing?.description !== undefined && { description: existing.description }),
        ...(existing?.fieldSchema !== undefined && { fieldSchema: existing.fieldSchema }),
        ...(existing?.metadata !== undefined && { metadata: existing.metadata }),
        ...(existing?.locked !== undefined && { locked: existing.locked }),
        ...(existing?.strictSchema !== undefined && { strictSchema: existing.strictSchema }),
        ...(existing?.minZoom !== undefined && { minZoom: existing.minZoom }),
        ...(existing?.maxZoom !== undefined && { maxZoom: existing.maxZoom }),
        ...(existing?.reviewStatus !== undefined && { reviewStatus: existing.reviewStatus }),
        ...(existing?.reviewNote !== undefined && { reviewNote: existing.reviewNote }),
        groupId: form.groupId,
        name: form.name,
        color: form.color,
        kind: form.kind,
        published: form.published,
        version: overrideVersion ?? form.version,
      });
      setData((current) =>
        current
          ? { ...current, layers: [...current.layers.filter((l) => l.id !== saved.id), saved] }
          : current,
      );
      setActiveLayer(saved.id);
      setLayerForm(null);
      setConflict(null);
      addToast("success", savedText);
    } catch (e) {
      const errCode = mapError(e);
      if (errCode === "conflict" && mapApi.shared) {
        try {
          const fresh = await mapApi.load();
          setData(fresh);
          const serverLayer = fresh.layers.find((l) => l.id === form.id);
          if (serverLayer) {
            const rows = buildConflictDiff(
              {
                name: form.name,
                color: form.color,
                kind: form.kind,
                published: form.published,
              },
              {
                name: serverLayer.name,
                color: serverLayer.color,
                kind: serverLayer.kind,
                published: serverLayer.published,
              },
            );
            setConflict({
              kind: "layer",
              entityName: serverLayer.name,
              localVersion: form.version,
              serverLayer,
              rows,
              onReload: () => {
                setLayerForm({
                  id: serverLayer.id,
                  name: layerName(serverLayer.name, t),
                  color: serverLayer.color,
                  kind: serverLayer.kind,
                  groupId: serverLayer.groupId ?? null,
                  published: serverLayer.published,
                  version: serverLayer.version,
                  existing: serverLayer,
                });
                setConflict(null);
              },
              onForceSave: async (serverVersion) => {
                await submitLayerForm({ ...form, existing: serverLayer }, serverVersion);
              },
            });
            return;
          }
        } catch {
          // Fall through to standard error handling.
        }
      }
      failed(errCode);
    } finally {
      setSaving(false);
    }
  }

  async function saveLayer(e: React.FormEvent) {
    e.preventDefault();
    if (!layerForm || !canEdit) return;
    await submitLayerForm(layerForm);
  }

  // A layer goes with its shapes; undo brings both back.
  async function deleteLayer() {
    if (!layerForm || !data || !canEdit) return;
    const count = data.features.filter((f) => f.layerId === layerForm.id).length;
    if (!window.confirm(t("map.deleteLayerConfirm", { count }))) return;
    setSaving(true);
    try {
      const updated = await mapApi.replace({
        layers: data.layers.filter((l) => l.id !== layerForm.id),
        features: data.features.filter((f) => f.layerId !== layerForm.id),
      });
      setData(updated);
      setLayerForm(null);
      if (activeLayer === layerForm.id) setActiveLayer(updated.layers[0]?.id ?? "");
      if (!updated.features.some((f) => f.id === selected)) setSelected(null);
      addToast("info", t("map.deleted"));
    } catch (e) {
      failed(mapError(e));
    } finally {
      setSaving(false);
    }
  }

  // A copy stays where the original is, as in other GIS tools; a buffer uses the panel's radius.
  async function duplicateFeature(withBuffer: boolean) {
    if (!selectedFeature) return;
    try {
      const result = withBuffer
        ? buffer(selectedFeature.geometry, bufferRadius, { units: "meters", steps: 16 })
        : undefined;
      const geometry = result?.geometry ?? selectedFeature.geometry;
      if (withBuffer && (!result || geometry.type !== "Polygon"))
        throw new Error("invalid_geometry");
      const clean = featureInputSchema.parse({
        layerId: selectedFeature.layerId,
        geometry,
        version: 0,
        properties: {
          ...selectedFeature.properties,
          name: copyName(
            selectedFeature.properties.name,
            t,
            i18n.language,
            withBuffer ? bufferRadius : undefined,
          ),
        },
      });
      await requireRegion(clean.geometry);
      const id = crypto.randomUUID();
      await mapApi.saveFeature(id, clean);
      const updated = await mapApi.load();
      setData(updated);
      setSelected(id);
      addToast("success", savedText);
    } catch (e) {
      const errCode = e instanceof Error ? e.message : "invalid_geometry";
      addToast("error", errorText(errCode));
    }
  }

  async function deleteFeature(id: string) {
    if (!data) return;
    try {
      const updated = await mapApi.replace({
        ...data,
        features: data.features.filter((f) => f.id !== id),
      });
      setData(updated);
      setSelected(null);
      addToast("info", t("map.deleted"));
    } catch (e) {
      failed(mapError(e));
    }
  }

  async function saveFeatureProperties(
    targetFeature: MapFeature,
    properties: Record<string, unknown>,
    overrideVersion?: number,
  ) {
    try {
      const clean = featureInputSchema.parse({
        layerId: targetFeature.layerId,
        geometry: targetFeature.geometry,
        ...(targetFeature.published !== undefined && { published: targetFeature.published }),
        ...(targetFeature.style !== undefined && { style: targetFeature.style }),
        ...(targetFeature.basemapSourceId !== undefined && {
          basemapSourceId: targetFeature.basemapSourceId,
        }),
        ...(targetFeature.linkedParcelId !== undefined && {
          linkedParcelId: targetFeature.linkedParcelId,
        }),
        version: overrideVersion ?? targetFeature.version,
        properties,
      });
      const saved = await mapApi.saveFeature(targetFeature.id, clean);
      setData((current) =>
        current
          ? { ...current, features: [...current.features.filter((f) => f.id !== saved.id), saved] }
          : current,
      );
      setConflict(null);
      addToast("success", savedText);
    } catch (e) {
      const errCode = mapError(e);
      if (errCode === "conflict" && mapApi.shared) {
        try {
          const fresh = await mapApi.load();
          setData(fresh);
          const serverFeature = fresh.features.find((f) => f.id === targetFeature.id);
          if (serverFeature) {
            const rows = buildConflictDiff(properties, serverFeature.properties);
            setConflict({
              kind: "feature",
              entityName: String(
                properties.name || serverFeature.properties.name || t("map.unnamed"),
              ),
              localVersion: targetFeature.version,
              serverFeature,
              rows,
              onReload: () => {
                setConflict(null);
              },
              onForceSave: async (serverVersion) => {
                await saveFeatureProperties(serverFeature, properties, serverVersion);
              },
            });
            return;
          }
        } catch {
          // Fall through to standard conflict notice.
        }
      }
      failed(errCode);
    }
  }

  function updateProperties(properties: Record<string, unknown>) {
    if (!selectedFeature) return;
    void saveFeatureProperties(selectedFeature, properties);
  }

  async function handleCreateCogoFeature(geometry: Geometry, name: string) {
    if (!canEdit || saving) return;
    const destinationLayerId = activeLayer || layers[0]?.id;
    if (!destinationLayerId) return;
    setSaving(true);
    try {
      const clean = featureInputSchema.parse({
        layerId: destinationLayerId,
        geometry,
        version: 0,
        properties: { name: name.trim(), notes: "" },
      });
      await requireRegion(clean.geometry);
      const id = crypto.randomUUID();
      await mapApi.saveFeature(id, clean);
      const updated = await mapApi.load();
      setData(updated);
      setHidden((ids) => ids.filter((l) => l !== destinationLayerId));
      setSelected(id);
      setCogoPreview(null);
      canvas.current?.fitGeometry(clean.geometry);
      addToast("success", t("cogo.createdToast"));
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateCogoGeometry(targetFeature: MapFeature, geometry: Geometry) {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const clean = featureInputSchema.parse({
        layerId: targetFeature.layerId,
        geometry,
        ...(targetFeature.published !== undefined && { published: targetFeature.published }),
        ...(targetFeature.style !== undefined && { style: targetFeature.style }),
        ...(targetFeature.basemapSourceId !== undefined && {
          basemapSourceId: targetFeature.basemapSourceId,
        }),
        ...(targetFeature.linkedParcelId !== undefined && {
          linkedParcelId: targetFeature.linkedParcelId,
        }),
        version: targetFeature.version,
        properties: targetFeature.properties,
      });
      await requireRegion(clean.geometry);
      const saved = await mapApi.saveFeature(targetFeature.id, clean);
      setData((current) =>
        current
          ? { ...current, features: [...current.features.filter((f) => f.id !== saved.id), saved] }
          : current,
      );
      setCogoPreview(null);
      addToast("success", t("cogo.updatedToast"));
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  // Panel coordination helpers (COGO / CAD / Route Picker share the floating end-side slot cleanly)
  function closeCadPanel() {
    if (cadMode?.kind === "split" || cadMode?.kind === "courtyard") {
      canvas.current?.cancel();
    }
    setCadMode(null);
    setCadPreviewGeometries([]);
    setCadOpen(false);
  }

  function closeRoutePanel() {
    setRouteOpen(false);
    setRoutePreview(null);
    setPickedRoad(null);
  }

  function toggleCogoPanel() {
    setCogoOpen((open) => {
      if (open) {
        setCogoPickingPoint(false);
        setCogoPreview(null);
      } else {
        closeCadPanel();
        closeRoutePanel();
      }
      return !open;
    });
  }

  function toggleCadPanel() {
    if (cadOpen) {
      closeCadPanel();
      return;
    }
    setCogoOpen(false);
    setCogoPickingPoint(false);
    setCogoPreview(null);
    closeRoutePanel();
    setCadOpen(true);
  }

  function openCadToolsForSelection() {
    setCogoOpen(false);
    setCogoPickingPoint(false);
    setCogoPreview(null);
    closeRoutePanel();
    setCadOpen(true);
  }

  function toggleRoutePanel() {
    if (routeOpen) {
      closeRoutePanel();
      return;
    }
    setCogoOpen(false);
    setCogoPickingPoint(false);
    setCogoPreview(null);
    closeCadPanel();
    setPickedBuilding(null);
    setPickedGhostOverride(null);
    setRouteOpen(true);
    const roads = canvas.current?.queryViewportRoads() ?? [];
    setViewportRoads(roads);
  }

  // GP-09: Interactive CAD geometry operations (all undoable via mapApi.replace / mapApi.saveFeature)
  function handleStartCadSplit(target: MapFeature) {
    if (!canEdit || saving || dirty) return;
    if (isFeatureLayerLocked(target, layers, Boolean(data?.canPublish))) {
      addToast("warning", t("cad.lockedWarning"));
      return;
    }
    try {
      canvas.current?.begin("LineString");
      setCadMode({ kind: "split", targetId: target.id });
    } catch {
      addToast("error", t("map.errors.map_not_ready"));
    }
  }

  function handleStartCadCourtyard(target: MapFeature) {
    if (!canEdit || saving || dirty) return;
    if (isFeatureLayerLocked(target, layers, Boolean(data?.canPublish))) {
      addToast("warning", t("cad.lockedWarning"));
      return;
    }
    try {
      canvas.current?.begin("Polygon");
      setCadMode({ kind: "courtyard", targetId: target.id });
    } catch {
      addToast("error", t("map.errors.map_not_ready"));
    }
  }

  function handleStartCadPickCutter(target: MapFeature, mode: "clip" | "erase") {
    if (!canEdit || saving || dirty) return;
    if (isFeatureLayerLocked(target, layers, Boolean(data?.canPublish))) {
      addToast("warning", t("cad.lockedWarning"));
      return;
    }
    setCadMode({ kind: "pick_cutter", targetId: target.id, mode });
  }

  function handleCancelCadMode() {
    if (cadMode?.kind === "split" || cadMode?.kind === "courtyard") {
      canvas.current?.cancel();
    }
    setCadMode(null);
  }

  async function handleCompleteCadSplit(targetId: string, cutLine: Extract<Geometry, { type: "LineString" }>) {
    if (!data || !canEdit || saving) return;
    const target = data.features.find((f) => f.id === targetId);
    if (!target || (target.geometry.type !== "Polygon" && target.geometry.type !== "MultiPolygon")) {
      return;
    }
    if (isFeatureLayerLocked(target, layers, Boolean(data.canPublish))) {
      addToast("warning", t("cad.lockedWarning"));
      return;
    }
    const parts = splitPolygonByLine(target.geometry, cutLine);
    if (parts.length < 2) {
      addToast("warning", t("cad.split.noParts"));
      return;
    }
    setSaving(true);
    try {
      const baseName = String(target.properties.name || t("map.unnamed"));
      const now = new Date().toISOString();
      const createdParts: MapFeature[] = [];
      for (let i = 0; i < parts.length; i++) {
        const partGeom = parts[i]!;
        const validated = featureInputSchema.parse({
          layerId: target.layerId,
          geometry: partGeom,
          properties: {
            ...target.properties,
            name: `${baseName} (${formatGisNumber(i + 1, i18n.language)})`,
          },
          ...(target.published !== undefined && { published: target.published }),
          ...(target.style !== undefined && { style: target.style }),
          version: 0,
        });
        await requireRegion(validated.geometry);
        createdParts.push({
          ...validated,
          id: crypto.randomUUID(),
          updatedAt: now,
        });
      }
      const updated = await mapApi.replace({
        layers: data.layers,
        features: [...data.features.filter((f) => f.id !== target.id), ...createdParts],
      });
      setData(updated);
      const newIds = createdParts.map((p) => p.id);
      setSelectedIds(newIds);
      setSelected(newIds[0] ?? null);
      addToast("success", t("cad.split.success", { count: createdParts.length }));
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  async function handleCompleteCadCourtyard(
    targetId: string,
    holePolygon: Extract<Geometry, { type: "Polygon" }>,
  ) {
    if (!data || !canEdit || saving) return;
    const target = data.features.find((f) => f.id === targetId);
    if (!target || (target.geometry.type !== "Polygon" && target.geometry.type !== "MultiPolygon")) {
      return;
    }
    if (isFeatureLayerLocked(target, layers, Boolean(data.canPublish))) {
      addToast("warning", t("cad.lockedWarning"));
      return;
    }
    const resultGeom = cutCourtyardHole(target.geometry, holePolygon);
    if (!resultGeom) {
      addToast("warning", t("cad.clipErase.emptyResult"));
      return;
    }
    setSaving(true);
    try {
      const clean = featureInputSchema.parse({
        layerId: target.layerId,
        geometry: resultGeom,
        properties: target.properties,
        ...(target.published !== undefined && { published: target.published }),
        ...(target.style !== undefined && { style: target.style }),
        ...(target.basemapSourceId !== undefined && { basemapSourceId: target.basemapSourceId }),
        ...(target.linkedParcelId !== undefined && { linkedParcelId: target.linkedParcelId }),
        version: target.version,
      });
      await requireRegion(clean.geometry);
      const saved = await mapApi.saveFeature(target.id, clean);
      setData((current) =>
        current
          ? { ...current, features: [...current.features.filter((f) => f.id !== saved.id), saved] }
          : current,
      );
      selectSingleFeature(saved.id);
      addToast("success", t("cad.courtyard.success"));
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  async function handleMergePolygons(
    targets: MapFeature[],
    mergedGeometry: Polygon | MultiPolygon,
  ) {
    if (!data || !canEdit || saving || targets.length < 2) return;
    if (targets.some((f) => isFeatureLayerLocked(f, layers, Boolean(data.canPublish)))) {
      addToast("warning", t("cad.lockedWarning"));
      return;
    }
    setSaving(true);
    try {
      const primary = targets[0]!;
      const validated = featureInputSchema.parse({
        layerId: primary.layerId,
        geometry: mergedGeometry,
        properties: primary.properties,
        ...(primary.published !== undefined && { published: primary.published }),
        ...(primary.style !== undefined && { style: primary.style }),
        ...(primary.basemapSourceId !== undefined && { basemapSourceId: primary.basemapSourceId }),
        ...(primary.linkedParcelId !== undefined && { linkedParcelId: primary.linkedParcelId }),
        version: primary.version,
      });
      await requireRegion(validated.geometry);
      const dropIds = new Set(targets.slice(1).map((f) => f.id));
      const mergedFeature: MapFeature = {
        ...primary,
        geometry: validated.geometry,
      };
      const updated = await mapApi.replace({
        layers: data.layers,
        features: data.features
          .filter((f) => !dropIds.has(f.id))
          .map((f) => (f.id === primary.id ? mergedFeature : f)),
      });
      setData(updated);
      selectSingleFeature(primary.id);
      addToast("success", t("cad.merge.success", { count: targets.length }));
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  async function handleApplyClipOrErase(
    target: MapFeature,
    _cutter: MapFeature,
    mode: "clip" | "erase",
    resultGeometry: Polygon | MultiPolygon,
  ) {
    if (!data || !canEdit || saving) return;
    if (isFeatureLayerLocked(target, layers, Boolean(data.canPublish))) {
      addToast("warning", t("cad.lockedWarning"));
      return;
    }
    setSaving(true);
    try {
      const clean = featureInputSchema.parse({
        layerId: target.layerId,
        geometry: resultGeometry,
        properties: target.properties,
        ...(target.published !== undefined && { published: target.published }),
        ...(target.style !== undefined && { style: target.style }),
        ...(target.basemapSourceId !== undefined && { basemapSourceId: target.basemapSourceId }),
        ...(target.linkedParcelId !== undefined && { linkedParcelId: target.linkedParcelId }),
        version: target.version,
      });
      await requireRegion(clean.geometry);
      const saved = await mapApi.saveFeature(target.id, clean);
      setData((current) =>
        current
          ? { ...current, features: [...current.features.filter((f) => f.id !== saved.id), saved] }
          : current,
      );
      selectSingleFeature(saved.id);
      addToast(
        "success",
        t(mode === "clip" ? "cad.clipErase.clipSuccess" : "cad.clipErase.eraseSuccess"),
      );
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  function handlePickCadFeature(cutterId: string) {
    if (!data || cadMode?.kind !== "pick_cutter") return;
    const target = data.features.find((f) => f.id === cadMode.targetId);
    const cutter = data.features.find((f) => f.id === cutterId);
    if (
      !target ||
      !cutter ||
      cutter.id === target.id ||
      (target.geometry.type !== "Polygon" && target.geometry.type !== "MultiPolygon") ||
      (cutter.geometry.type !== "Polygon" && cutter.geometry.type !== "MultiPolygon")
    ) {
      return;
    }
    const mode = cadMode.mode;
    setCadMode(null);
    const result = clipOrErasePolygon(target.geometry, cutter.geometry, mode);
    if (!result) {
      addToast("warning", t("cad.clipErase.emptyResult"));
      return;
    }
    void handleApplyClipOrErase(target, cutter, mode, result);
  }

  async function handleApplyCadTransform(
    updates: Array<{ feature: MapFeature; geometry: Geometry }>,
  ) {
    if (!data || !canEdit || saving || updates.length === 0) return;
    if (updates.some((u) => isFeatureLayerLocked(u.feature, layers, Boolean(data.canPublish)))) {
      addToast("warning", t("cad.lockedWarning"));
      return;
    }
    setSaving(true);
    try {
      const validatedMap = new Map<string, Geometry>();
      for (const item of updates) {
        const clean = featureInputSchema.parse({
          layerId: item.feature.layerId,
          geometry: item.geometry,
          properties: item.feature.properties,
          ...(item.feature.published !== undefined && { published: item.feature.published }),
          ...(item.feature.style !== undefined && { style: item.feature.style }),
          ...(item.feature.basemapSourceId !== undefined && {
            basemapSourceId: item.feature.basemapSourceId,
          }),
          ...(item.feature.linkedParcelId !== undefined && {
            linkedParcelId: item.feature.linkedParcelId,
          }),
          version: item.feature.version,
        });
        await requireRegion(clean.geometry);
        validatedMap.set(item.feature.id, clean.geometry);
      }

      if (updates.length === 1) {
        const only = updates[0]!;
        const cleanGeom = validatedMap.get(only.feature.id)!;
        const saved = await mapApi.saveFeature(only.feature.id, {
          layerId: only.feature.layerId,
          geometry: cleanGeom,
          properties: only.feature.properties,
          ...(only.feature.published !== undefined && { published: only.feature.published }),
          ...(only.feature.style !== undefined && { style: only.feature.style }),
          ...(only.feature.basemapSourceId !== undefined && {
            basemapSourceId: only.feature.basemapSourceId,
          }),
          ...(only.feature.linkedParcelId !== undefined && {
            linkedParcelId: only.feature.linkedParcelId,
          }),
          version: only.feature.version,
        });
        setData((current) =>
          current
            ? { ...current, features: [...current.features.filter((f) => f.id !== saved.id), saved] }
            : current,
        );
        setCadPreviewGeometries([]);
        addToast("success", t("cad.transform.successSingle"));
      } else {
        const updated = await mapApi.replace({
          layers: data.layers,
          features: data.features.map((f) => {
            const nextGeom = validatedMap.get(f.id);
            return nextGeom ? { ...f, geometry: nextGeom } : f;
          }),
        });
        setData(updated);
        setCadPreviewGeometries([]);
        addToast("success", t("cad.transform.successBatch", { count: updates.length }));
      }
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  // GP-11: Save snapped A* route & planned street corridor, or adopt / hide single basemap road segment.
  async function ensureRoutesLayer(preferredLayerId: string | null): Promise<Layer> {
    if (preferredLayerId) {
      const found = layers.find((l) => l.id === preferredLayerId);
      if (found) return found;
    }
    const existingRoutes = layers.find(
      (l) => l.kind === "routes" && (!l.locked || Boolean(data?.canPublish)),
    );
    if (existingRoutes && preferredLayerId !== null) return existingRoutes;
    const newLayerId = crypto.randomUUID();
    return mapApi.saveLayer(newLayerId, {
      name: t("map.layerKind.routes"),
      color: "#037E87",
      kind: "routes",
      published: false,
      version: 0,
    });
  }

  async function handleSaveRoute(payload: SaveRoutePayload) {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const validGeometry = geometrySchema.parse(payload.geometry);
      await requireRegion(validGeometry);
      const targetLayer = await ensureRoutesLayer(payload.layerId);
      if (targetLayer.locked && !data?.canPublish) {
        addToast("warning", t("cad.lockedWarning"));
        return;
      }
      const props: Record<string, string | number | boolean | null> = {
        name: payload.name,
        notes: "",
        distanceMeters: Math.round(payload.distanceMeters * 10) / 10,
      };
      if (payload.roadNames.length > 0) {
        props.roadNames = payload.roadNames.join(" · ");
      }
      if (payload.roadWidthMeters && payload.roadWidthMeters > 0) {
        props.roadWidthMeters = payload.roadWidthMeters;
        props.oneway = payload.oneway;
        if (payload.corridorAreaSqM !== null) {
          props.corridorAreaSqM = payload.corridorAreaSqM;
        }
      }

      const featureInput = featureInputSchema.parse({
        layerId: targetLayer.id,
        geometry: validGeometry,
        properties: props,
        ...(payload.roadWidthMeters && payload.roadWidthMeters > 0
          ? {
              style: {
                roadWidthMeters: payload.roadWidthMeters,
                direction: payload.oneway ? "oneway" : "twoway",
              },
            }
          : {}),
        version: 0,
      });
      const featureId = crypto.randomUUID();
      const saved = await mapApi.saveFeature(featureId, featureInput);
      const reloaded = await mapApi.load();
      setData(reloaded);
      setActiveLayer(targetLayer.id);
      setHidden((ids) => ids.filter((id) => id !== targetLayer.id));
      selectSingleFeature(saved.id);
      setRouteWaypoints([]);
      setRoutePreview(null);
      addToast("success", t("routes.save.savedToast"));
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  async function handleAdoptBasemapRoad(
    road: PickedBasemapRoad,
    roadWidthMeters: number | null,
    oneway: boolean,
  ) {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const validGeometry = geometrySchema.parse(road.geometry);
      await requireRegion(validGeometry);
      const preferredLayer =
        layers.find((l) => l.kind === "routes" && (!l.locked || Boolean(data?.canPublish))) ??
        layers.find((l) => l.id === activeLayer && (!l.locked || Boolean(data?.canPublish)));
      const targetLayer = await ensureRoutesLayer(preferredLayer?.id ?? null);
      const featureId = crypto.randomUUID();
      const featureInput = featureInputSchema.parse({
        layerId: targetLayer.id,
        geometry: validGeometry,
        properties: {
          name: road.name || t("routes.segment.unnamedRoad"),
          notes: "",
          roadClass: road.roadClass,
          ...(roadWidthMeters && roadWidthMeters > 0
            ? { roadWidthMeters, oneway }
            : {}),
        },
        ...(roadWidthMeters && roadWidthMeters > 0
          ? {
              style: {
                roadWidthMeters,
                direction: oneway ? "oneway" : "twoway",
              },
            }
          : {}),
        ...(road.sourceId ? { basemapSourceId: road.sourceId } : {}),
        version: 0,
      });
      const savedFeature = await mapApi.saveFeature(featureId, featureInput);
      const reloaded = await mapApi.load();
      setData(reloaded);
      setActiveLayer(targetLayer.id);
      setHidden((ids) => ids.filter((id) => id !== targetLayer.id));
      setPickedRoad(null);
      closeRoutePanel();
      selectSingleFeature(savedFeature.id);
      addToast("success", t("routes.segment.adoptedToast"));
      try {
        canvas.current?.begin("LineString", savedFeature);
        setMeasuring(false);
        setDrawingKind("LineString");
        setDraft({ ...savedFeature, properties: { ...savedFeature.properties } });
      } catch {
        // Feature is already saved & selected even if TerraDraw could not activate immediately.
      }
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  async function handleHideBasemapRoad(road: PickedBasemapRoad) {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const validGeometry = geometrySchema.parse(road.geometry);
      await requireRegion(validGeometry);
      const id = crypto.randomUUID();
      const input = basemapOverrideInputSchema.parse({
        kind: "hide_road",
        sourceId: road.sourceId ?? null,
        targetLayer: "transportation",
        geometry: validGeometry,
        replacedByFeatureId: null,
        published: false,
        reason: road.name ?? road.roadClass,
        version: 0,
      });
      const saved = await mapApi.saveOverride(id, input);
      setData((current) =>
        current
          ? {
              ...current,
              overrides: [...(current.overrides ?? []).filter((o) => o.id !== saved.id), saved],
            }
          : current,
      );
      setPickedRoad(null);
      addToast("success", t("routes.segment.hiddenToast"));
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : e instanceof Error && e.name === "ZodError"
            ? "invalid_geometry"
            : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  async function handleBatchMutate(mutation: BatchFeatureMutation) {
    try {
      const client = createGisLayersClient({
        role: canEdit ? "editor" : "viewer",
        canPublish: Boolean(data?.canPublish),
      });
      const res = await client.batchMutateFeatures(mutation);
      const reloaded = await mapApi.load();
      setData(reloaded);
      if (!reloaded.features.some((f) => f.id === selected)) setSelected(null);
      addToast("success", t("layers.bulk.done", { count: res.updated }));
    } catch (e) {
      const code = e instanceof GisLayersError ? e.code : mapError(e);
      failed(code);
    }
  }

  // Keep basemap group switches synchronized with map-layers.ts (terrain, contours, drone).
  const effectiveBasemapGroups = useMemo<BasemapGroupState>(
    () => ({
      ...basemapGroups,
      terrain: mapLayers.terrain,
      contours: mapLayers.contours,
      drone: mapLayers.drone,
    }),
    [basemapGroups, mapLayers.terrain, mapLayers.contours, mapLayers.drone],
  );

  const overrides = data?.overrides ?? [];

  function handleChangeDisplayCrs(next: DisplayCrs) {
    setDisplayCrs(next);
    saveDisplayCrs(next);
  }

  function handleSelectScale(denominator: number | null) {
    setLockedScale(denominator);
    if (denominator !== null) {
      canvas.current?.setScaleRatio(denominator);
    }
  }

  function handleJumpToCoord(point: CoordPair) {
    void requireRegion({ type: "Point", coordinates: point })
      .then(() => {
        setLockedScale(null);
        canvas.current?.jumpToCoord(point);
      })
      .catch((e: unknown) => {
        const code =
          e instanceof Error && e.message === "outside_region" ? e.message : "boundary_failed";
        addToast("error", errorText(code));
      });
  }

  function handleToggleBasemapGroup(group: BasemapGroupId, visible: boolean) {
    canvas.current?.setBasemapGroup(group, visible);
    if (group !== "terrain" && group !== "contours" && group !== "drone") {
      setBasemapGroups((prev) => {
        const next = { ...prev, [group]: visible };
        saveBasemapGroupState(next);
        return next;
      });
    }
  }

  async function handleHideBuilding(picked: PickedBasemapBuilding) {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      await requireRegion(picked.geometry);
      const id = crypto.randomUUID();
      const input = basemapOverrideInputSchema.parse({
        kind: "hide_building",
        sourceId: picked.sourceId,
        targetLayer: "building",
        geometry: picked.geometry,
        replacedByFeatureId: null,
        published: false,
        reason: null,
        version: 0,
      });
      const saved = await mapApi.saveOverride(id, input);
      setData((current) =>
        current
          ? {
              ...current,
              overrides: [...(current.overrides ?? []).filter((o) => o.id !== saved.id), saved],
            }
          : current,
      );
      setPickedBuilding(null);
      addToast("success", t("overrides.hiddenToast"));
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  async function handleAdoptBuilding(picked: PickedBasemapBuilding) {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      // Terra Draw edits single Polygons; if stitching yielded a MultiPolygon, take its largest outer polygon.
      const editableGeometry =
        picked.geometry.type === "Polygon"
          ? picked.geometry
          : {
              type: "Polygon" as const,
              coordinates: picked.geometry.coordinates[0]!,
            };
      await requireRegion(editableGeometry);

      // Use active buildings layer, else first existing buildings layer, else auto-create one.
      const activeObj = layers.find((l) => l.id === activeLayer);
      let targetLayer =
        activeObj?.kind === "buildings"
          ? activeObj
          : layers.find((l) => l.kind === "buildings");
      if (!targetLayer) {
        const newLayerId = crypto.randomUUID();
        targetLayer = await mapApi.saveLayer(newLayerId, {
          name: t("map.layerKind.buildings"),
          color: "#0f766e",
          kind: "buildings",
          published: false,
          version: 0,
        });
      }

      const featureId = crypto.randomUUID();
      const suffix = picked.sourceId.slice(-6);
      const featureInput = featureInputSchema.parse({
        layerId: targetLayer.id,
        geometry: editableGeometry,
        properties: {
          name: t("overrides.adoptedBuildingName", { id: suffix }),
          notes: "",
          floors: picked.estimatedFloors,
          use: null,
        },
        basemapSourceId: picked.sourceId,
        version: 0,
      });
      const savedFeature = await mapApi.saveFeature(featureId, featureInput);

      const overrideId = crypto.randomUUID();
      const overrideInput = basemapOverrideInputSchema.parse({
        kind: "hide_building",
        sourceId: picked.sourceId,
        targetLayer: "building",
        geometry: picked.geometry,
        replacedByFeatureId: savedFeature.id,
        published: false,
        reason: null,
        version: 0,
      });
      const savedOverride = await mapApi.saveOverride(overrideId, overrideInput);

      setData((current) =>
        current
          ? {
              ...current,
              layers: [
                ...current.layers.filter((l) => l.id !== targetLayer!.id),
                targetLayer!,
              ],
              features: [
                ...current.features.filter((f) => f.id !== savedFeature.id),
                savedFeature,
              ],
              overrides: [
                ...(current.overrides ?? []).filter((o) => o.id !== savedOverride.id),
                savedOverride,
              ],
            }
          : current,
      );
      setActiveLayer(targetLayer.id);
      setHidden((ids) => ids.filter((id) => id !== targetLayer!.id));
      setPickedBuilding(null);
      setSelected(savedFeature.id);
      addToast("success", t("overrides.adoptedToast"));

      // Enter geometry edit mode directly on the newly adopted building footprint.
      try {
        canvas.current?.begin("Polygon", savedFeature);
        setMeasuring(false);
        setDrawingKind("Polygon");
        setDraft({ ...savedFeature, properties: { ...savedFeature.properties } });
      } catch {
        // Feature is already saved & selected even if TerraDraw couldn't activate immediately.
      }
    } catch (e) {
      const code =
        e instanceof Error && ["outside_region", "boundary_failed"].includes(e.message)
          ? e.message
          : mapError(e);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  function handleStartClearZone() {
    if (!canEdit || dirty || busy) return;
    try {
      setPickedBuilding(null);
      setPickedGhostOverride(null);
      setSelected(null);
      canvas.current?.begin("Polygon");
      setClearZoneDraft({
        id: crypto.randomUUID(),
        version: 0,
        geometry: null,
        reason: "",
        published: false,
      });
      setError("");
    } catch {
      setError("map_not_ready");
      addToast("error", t("map.errors.map_not_ready"));
    }
  }

  function handleEditClearZone(override: BasemapOverride) {
    if (!canEdit || dirty || busy || override.kind !== "clear_zone") return;
    if (override.geometry.type !== "Polygon") return;
    try {
      setPickedBuilding(null);
      setPickedGhostOverride(null);
      setSelected(null);
      canvas.current?.begin("Polygon", { id: override.id, geometry: override.geometry });
      setClearZoneDraft({
        id: override.id,
        version: override.version,
        geometry: override.geometry,
        reason: override.reason ?? "",
        published: override.published,
      });
      setError("");
    } catch {
      setError("map_not_ready");
      addToast("error", t("map.errors.map_not_ready"));
    }
  }

  async function handleSaveClearZone(e: React.FormEvent) {
    e.preventDefault();
    if (!clearZoneDraft || !canEdit || saving) return;
    setSaving(true);
    setError("");
    try {
      const geometry = canvas.current?.geometry() ?? clearZoneDraft.geometry;
      if (!geometry || (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon")) {
        throw new Error("finish_drawing");
      }
      await requireRegion(geometry);
      const input = basemapOverrideInputSchema.parse({
        kind: "clear_zone",
        sourceId: null,
        targetLayer: "building",
        geometry,
        replacedByFeatureId: null,
        published: clearZoneDraft.published,
        reason: clearZoneDraft.reason.trim() || null,
        version: clearZoneDraft.version,
      });
      const saved = await mapApi.saveOverride(clearZoneDraft.id, input);
      setData((current) =>
        current
          ? {
              ...current,
              overrides: [...(current.overrides ?? []).filter((o) => o.id !== saved.id), saved],
            }
          : current,
      );
      canvas.current?.cancel();
      setClearZoneDraft(null);
      addToast("success", savedText);
    } catch (err) {
      const code =
        err instanceof Error &&
        ["finish_drawing", "outside_region", "boundary_failed"].includes(err.message)
          ? err.message
          : err instanceof Error && err.name === "ZodError"
            ? "invalid_geometry"
            : mapError(err);
      failed(code);
    } finally {
      setSaving(false);
    }
  }

  async function handleRestoreOverride(override: BasemapOverride) {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      await mapApi.deleteOverride(override.id, override.version);
      setData((current) =>
        current
          ? {
              ...current,
              overrides: (current.overrides ?? []).filter((o) => o.id !== override.id),
            }
          : current,
      );
      setPickedGhostOverride((prev) => (prev?.id === override.id ? null : prev));
      addToast("info", t("overrides.restoredToast"));
    } catch (err) {
      failed(mapError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleOverridePublished(override: BasemapOverride, published: boolean) {
    if (!canEdit || !data?.canPublish || saving) return;
    setSaving(true);
    try {
      const input = basemapOverrideInputSchema.parse({
        kind: override.kind,
        sourceId: override.sourceId ?? null,
        targetLayer: override.targetLayer,
        geometry: override.geometry,
        replacedByFeatureId: override.replacedByFeatureId ?? null,
        published,
        reason: override.reason ?? null,
        version: override.version,
      });
      const saved = await mapApi.saveOverride(override.id, input);
      setData((current) =>
        current
          ? {
              ...current,
              overrides: [...(current.overrides ?? []).filter((o) => o.id !== saved.id), saved],
            }
          : current,
      );
      addToast("success", savedText);
    } catch (err) {
      failed(mapError(err));
    } finally {
      setSaving(false);
    }
  }

  // GP-06: Project Folder CRUD, zIndex reordering, layer folder assignment, StyleEditor, and inline Named Areas.
  const groups = data?.groups ?? [];

  async function handleCreateGroup(input: { name: string; projectId: string | null }) {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const id = crypto.randomUUID();
      const saved = await mapApi.saveGroup(id, {
        name: input.name,
        projectId: input.projectId,
        zIndex: groups.length,
        published: false,
        version: 0,
      });
      setData((current) =>
        current
          ? {
              ...current,
              groups: [...(current.groups ?? []).filter((g) => g.id !== saved.id), saved].sort(
                (a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id),
              ),
            }
          : current,
      );
      addToast("success", t("layers.folders.saved"));
    } catch (err) {
      failed(mapError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateGroup(
    group: LayerGroup,
    patch: { name?: string; projectId?: string | null; published?: boolean },
  ) {
    if (!canEdit || saving) return;
    if (patch.published !== undefined && patch.published !== group.published && !data?.canPublish) {
      failed("access_denied");
      return;
    }
    setSaving(true);
    try {
      const saved = await mapApi.saveGroup(group.id, {
        name: patch.name ?? group.name,
        projectId: patch.projectId !== undefined ? patch.projectId : (group.projectId ?? null),
        zIndex: group.zIndex,
        published: patch.published ?? group.published,
        version: group.version,
      });
      setData((current) =>
        current
          ? {
              ...current,
              groups: [...(current.groups ?? []).filter((g) => g.id !== saved.id), saved].sort(
                (a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id),
              ),
            }
          : current,
      );
      addToast("success", t("layers.folders.saved"));
    } catch (err) {
      failed(mapError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteGroup(group: LayerGroup, cascade: boolean) {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      await mapApi.deleteGroup(group.id, group.version, cascade);
      const fresh = await mapApi.load();
      setData(fresh);
      if (activeLayer && !fresh.layers.some((l) => l.id === activeLayer)) {
        setActiveLayer(fresh.layers[0]?.id ?? "");
      }
      if (selected && !fresh.features.some((f) => f.id === selected)) {
        setSelected(null);
      }
      addToast("info", t("layers.folders.deleted"));
    } catch (err) {
      failed(mapError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleReorderGroups(orderedIds: string[]) {
    if (!canEdit || saving) return;
    const updates = computeGroupZIndexUpdates(groups, orderedIds);
    if (updates.length === 0) return;
    setSaving(true);
    try {
      const savedById = new Map<string, LayerGroup>();
      for (const { group, nextZIndex } of updates) {
        const saved = await mapApi.saveGroup(group.id, {
          name: group.name,
          projectId: group.projectId ?? null,
          zIndex: nextZIndex,
          published: group.published,
          version: group.version,
        });
        savedById.set(saved.id, saved);
      }
      setData((current) =>
        current
          ? {
              ...current,
              groups: (current.groups ?? [])
                .map((g) => savedById.get(g.id) ?? g)
                .sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id)),
            }
          : current,
      );
      addToast("success", t("layers.symbology.reordered"));
    } catch (err) {
      failed(mapError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleMoveLayer(
    layerId: string,
    targetGroupId: string | null,
    targetIndex: number,
  ) {
    if (!canEdit || saving) return;
    const updates = computeLayerMoveUpdates(layers, layerId, targetGroupId, targetIndex);
    if (updates.length === 0) return;
    setSaving(true);
    try {
      const savedById = new Map<string, Layer>();
      for (const { layer, nextGroupId, nextZIndex } of updates) {
        const saved = await mapApi.saveLayer(
          layer.id,
          layerToInput(layer, { groupId: nextGroupId, zIndex: nextZIndex }),
        );
        savedById.set(saved.id, saved);
      }
      setData((current) =>
        current
          ? {
              ...current,
              layers: current.layers.map((l) => savedById.get(l.id) ?? l),
            }
          : current,
      );
      addToast("success", t("layers.symbology.reordered"));
    } catch (err) {
      failed(mapError(err));
    } finally {
      setSaving(false);
    }
  }

  function handleToggleGroupHidden(groupId: string, hide: boolean) {
    const childIds = layers.filter((l) => l.groupId === groupId).map((l) => l.id);
    if (childIds.length === 0) return;
    const childSet = new Set(childIds);
    setHidden((prev) =>
      hide ? [...new Set([...prev, ...childIds])] : prev.filter((id) => !childSet.has(id)),
    );
  }

  async function handleSaveLayerStyle(layer: Layer, color: string, style: LayerStyle) {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const saved = await mapApi.saveLayer(layer.id, layerToInput(layer, { color, style }));
      setData((current) =>
        current
          ? {
              ...current,
              layers: [...current.layers.filter((l) => l.id !== saved.id), saved],
            }
          : current,
      );
      setStylePreview(null);
      setStylingLayerId(null);
      addToast("success", t("layers.symbology.saved"));
    } catch (err) {
      failed(mapError(err));
    } finally {
      setSaving(false);
    }
  }

  const effectiveLayers = useMemo(() => {
    if (!stylePreview) return layers;
    return layers.map((l) =>
      l.id === stylePreview.layerId
        ? { ...l, color: stylePreview.color, style: stylePreview.style }
        : l,
    );
  }, [layers, stylePreview]);

  const stylingLayer = stylingLayerId
    ? layers.find((l) => l.id === stylingLayerId) ?? null
    : null;

  const namedAreaById = useMemo(
    () => new Map(namedAreas.map((area) => [area.id, area])),
    [namedAreas],
  );

  const visibleReference = useMemo(() => {
    if (!reference) return undefined;
    const hiddenRefs = new Set(hiddenReferenceIds);
    return reference
      .filter((area) => !hiddenRefs.has(area.id) && area.id !== namedAreaOutlineDraft?.area.id)
      .map((area) => {
        if (editingNamedArea && editingNamedArea.area.id === area.id) {
          return {
            ...area,
            style: namedAreaStyle({
              kind: editingNamedArea.area.kind,
              style: editingNamedArea.style,
            }),
            muted: editingNamedArea.hidden,
          };
        }
        return area;
      });
  }, [reference, hiddenReferenceIds, namedAreaOutlineDraft, editingNamedArea]);

  const referenceControlItems = useMemo(() => {
    if (!reference) return undefined;
    const hiddenRefs = new Set(hiddenReferenceIds);
    return reference.map((item) => {
      const full = namedAreaById.get(item.id);
      return {
        id: item.id,
        name: item.name,
        kind: item.kind,
        color: item.style.color,
        visible: !hiddenRefs.has(item.id),
        muted: item.muted,
        canEdit: Boolean(canEditNamedAreas && full),
        canEditOutline: Boolean(canEditNamedAreas && full && editableNamedAreaPolygon(full.geometry)),
      };
    });
  }, [reference, hiddenReferenceIds, namedAreaById, canEditNamedAreas]);

  function handleOpenNamedAreaStyle(id: string) {
    const area = namedAreaById.get(id);
    if (!area || !canEditNamedAreas) return;
    setEditingNamedArea({
      area,
      style: area.style ? { ...area.style } : null,
      hidden: area.hidden,
    });
  }

  async function handleSaveNamedAreaStyle(e: React.FormEvent) {
    e.preventDefault();
    if (!editingNamedArea || !backOfficeSession?.data || saving) return;
    setSaving(true);
    try {
      const { area, style, hidden: nextHidden } = editingNamedArea;
      const saved = await backOfficeSession.data.updateNamedArea(area.id, {
        name: area.name,
        kind: area.kind,
        geometry: area.geometry,
        style,
        hidden: canHideNamedAreas ? nextHidden : area.hidden,
        version: area.version,
      });
      setNamedAreas((prev) => prev.map((a) => (a.id === saved.id ? saved : a)));
      backOfficeSession.changed();
      setEditingNamedArea(null);
      addToast("success", t("map.reference.saved"));
    } catch (err) {
      const code = backOfficeErrorCode(err);
      addToast("error", t(`admin.errors.${code}`, { defaultValue: errorText(code) }));
    } finally {
      setSaving(false);
    }
  }

  function handleStartReshapeNamedArea(id: string) {
    const area = namedAreaById.get(id);
    if (!area || !canEditNamedAreas || dirty || busy) return;
    const poly = editableNamedAreaPolygon(area.geometry);
    if (!poly) return;
    try {
      setPickedBuilding(null);
      setPickedGhostOverride(null);
      setSelected(null);
      setFocusedReferenceId(null);
      setHiddenReferenceIds((prev) => prev.filter((refId) => refId !== id));
      canvas.current?.begin("Polygon", { id: area.id, geometry: poly });
      setNamedAreaOutlineDraft({ area, geometry: area.geometry });
      setError("");
    } catch {
      setError("map_not_ready");
      addToast("error", t("map.errors.map_not_ready"));
    }
  }

  async function handleSaveNamedAreaOutline(e: React.FormEvent) {
    e.preventDefault();
    if (!namedAreaOutlineDraft || !backOfficeSession?.data || saving) return;
    setSaving(true);
    try {
      const rawGeometry = canvas.current?.geometry() ?? namedAreaOutlineDraft.geometry;
      if (
        !rawGeometry ||
        (rawGeometry.type !== "Polygon" && rawGeometry.type !== "MultiPolygon")
      ) {
        throw new Error("finish_drawing");
      }
      await requireRegion(rawGeometry);
      const { area } = namedAreaOutlineDraft;
      const saved = await backOfficeSession.data.updateNamedArea(area.id, {
        name: area.name,
        kind: area.kind,
        geometry: rawGeometry as AreaGeometry,
        style: area.style,
        hidden: area.hidden,
        version: area.version,
      });
      setNamedAreas((prev) => prev.map((a) => (a.id === saved.id ? saved : a)));
      backOfficeSession.changed();
      canvas.current?.cancel();
      setNamedAreaOutlineDraft(null);
      addToast("success", t("map.reference.saved"));
    } catch (err) {
      const code =
        err instanceof Error &&
        ["finish_drawing", "outside_region", "boundary_failed"].includes(err.message)
          ? err.message
          : backOfficeErrorCode(err);
      addToast("error", t(`admin.errors.${code}`, { defaultValue: errorText(code) }));
    } finally {
      setSaving(false);
    }
  }

  // The printed legend: layers shown on the map that have something on it.
  const printedLayers = effectiveLayers.filter(
    (l) => !hidden.includes(l.id) && features.some((f) => f.layerId === l.id),
  );

  return (
    <section
      className="gis-workspace"
      data-testid="map-workspace"
      /* Phones: the sheet's visible height, which keeps the overlays above it. */
      style={{ "--gis-sheet": `${sheetHeight}px` } as CSSProperties}
    >
      {/* 0. Printed page only: title, date, legend and the boundary note */}
      <header className="gis-print-header" data-testid="print-header">
        <div className="gis-print-title">
          <strong>{t("appName")}</strong>
          <span>
            {t("print.printed", {
              // Syrian month names (تشرين الأول) with Western digits, and British English.
              date: new Intl.DateTimeFormat(
                i18n.language === "ar" ? "ar-SY-u-nu-latn" : "en-GB",
                {
                  dateStyle: "long",
                  timeStyle: "short",
                },
              ).format(printedAt),
            })}
          </span>
        </div>
        {printedLayers.length > 0 && (
          <ul className="gis-print-legend" aria-label={t("map.layers")}>
            {printedLayers.map((l) => (
              <li key={l.id}>
                <span className="gis-print-swatch" style={{ background: l.color }} />
                {layerName(l.name, t)}
              </li>
            ))}
          </ul>
        )}
        <p className="gis-print-note">{t("print.disclaimer")}</p>
      </header>

      {/* 1. Map Canvas, Top Action Dock, and Map Controls container */}
      {headerSlot &&
        createPortal(
          <PlaceSearch
            disabled={!ready}
            near={() => canvas.current?.center()}
            onPlace={showPlace}
            onCoordinates={showCoordinates}
            onClear={clearPlace}
          />,
          headerSlot,
        )}
      <div
        ref={mapArea}
        className="gis-map-area relative w-full min-h-[380px] md:h-full md:w-full md:absolute md:inset-0 shrink-0"
      >
        <MapCanvas
          ref={canvas}
          features={visible}
          reference={visibleReference}
          referenceOpacity={referenceView.visible ? referenceView.opacity : 0}
          referenceSelected={focusedReferenceId}
          layers={effectiveLayers}
          groups={data?.groups}
          hiddenLayers={hidden}
          layerOpacities={layerOpacities}
          selected={selected}
          selectedIds={selectedIds}
          editing={draft?.version ? draft.id : null}
          inset={inset}
          displayCrs={displayCrs}
          gridEnabled={gridEnabled}
          overrides={overrides}
          ghostPreview={ghostPreview}
          pickedBuilding={pickedBuilding}
          basemapGroups={effectiveBasemapGroups}
          snapConfig={snapConfig}
          orthoConfig={orthoConfig}
          cogoPreview={cogoPreview}
          pickPointMode={cogoPickingPoint}
          onPickPoint={(coord) => {
            setCogoPickedPoint(coord);
            setCogoPickingPoint(false);
          }}
          cadPreviewGeometries={cadPreviewGeometries}
          cadPickFeatureMode={cadMode?.kind === "pick_cutter"}
          onPickCadFeature={handlePickCadFeature}
          routeMode={routeOpen ? routeMode : null}
          routePreview={routePreview}
          onViewportRoads={setViewportRoads}
          onPickRouteWaypoint={(coord) => {
            setRouteWaypoints((prev) => [
              ...prev,
              { id: crypto.randomUUID(), rawLngLat: coord },
            ]);
          }}
          onPickBasemapRoad={(road) => {
            setPickedRoad(road);
          }}
          onSelect={(id, options) => {
            if (!dirty && !saving) {
              setPickedBuilding(null);
              setPickedGhostOverride(null);
              if (options?.shiftKey) {
                toggleFeatureInSelection(id);
              } else {
                selectSingleFeature(id);
              }
            }
          }}
          onCreated={(geometry) => {
            if (cadMode?.kind === "split" && geometry.type === "LineString") {
              const targetId = cadMode.targetId;
              canvas.current?.cancel();
              setCadMode(null);
              void handleCompleteCadSplit(targetId, geometry);
              return;
            }
            if (cadMode?.kind === "courtyard" && geometry.type === "Polygon") {
              const targetId = cadMode.targetId;
              canvas.current?.cancel();
              setCadMode(null);
              void handleCompleteCadCourtyard(targetId, geometry);
              return;
            }
            if (namedAreaOutlineDraft) {
              if (geometry.type === "Polygon" || geometry.type === "MultiPolygon") {
                setNamedAreaOutlineDraft((d) =>
                  d ? { ...d, geometry: geometry as AreaGeometry } : null,
                );
              }
            } else if (clearZoneDraft) {
              setClearZoneDraft((d) => (d ? { ...d, geometry } : null));
            } else {
              setDraft((d) => (d ? { ...d, geometry } : null));
            }
          }}
          onReady={setReady}
          onCreditsResize={setCredits}
          onCursorMove={setCursorCoord}
          onViewChange={setMapView}
          onManualZoom={() => setLockedScale(null)}
          onPickBasemapBuilding={(building) => {
            if (dirty || saving) return;
            clearSelection();
            setPickedGhostOverride(null);
            setPickedBuilding(building);
          }}
          onPickGhostOverride={(overrideId) => {
            if (dirty || saving) return;
            const found = overrides.find((o) => o.id === overrideId);
            if (!found) return;
            clearSelection();
            setPickedBuilding(null);
            setPickedGhostOverride(found);
          }}
          onError={(err) => {
            setError(err);
            addToast("error", errorText(err));
          }}
        />

        {/* 2. Floating Top Action Dock */}
        <div className="gis-dock gis-no-print">
          <ActionDock
            activeKind={
              draft
                ? drawingKind
                : cadMode?.kind === "split"
                  ? "LineString"
                  : cadMode?.kind === "courtyard" || clearZoneDraft || namedAreaOutlineDraft
                    ? "Polygon"
                    : null
            }
            measuring={measuring}
            canEdit={Boolean(canEdit)}
            canUndo={mapApi.canUndo}
            canRedo={mapApi.canRedo}
            disabled={busy || !ready || !layers.length}
            snapConfig={snapConfig}
            orthoConfig={orthoConfig}
            cogoOpen={cogoOpen}
            cadOpen={cadOpen}
            routeOpen={routeOpen}
            onChangeSnapConfig={setSnapConfig}
            onChangeOrthoConfig={setOrthoConfig}
            onToggleCogo={toggleCogoPanel}
            onToggleCad={toggleCadPanel}
            onToggleRoute={toggleRoutePanel}
            onBeginDraw={(kind, measure) => begin(kind, undefined, measure)}
            onCancelDraw={cancel}
            onUndo={() =>
              void mapApi
                .history("undo")
                .then((updated) => {
                  setData(updated);
                  addToast("info", t("map.undone"));
                })
                .catch((e) => addToast("error", errorText(mapError(e))))
            }
            onRedo={() =>
              void mapApi
                .history("redo")
                .then((updated) => {
                  setData(updated);
                  addToast("info", t("map.redone"));
                })
                .catch((e) => addToast("error", errorText(mapError(e))))
            }
          />
        </div>

        {/* 2.25. GP-09 Multi-Select Floating Pill */}
        {selectedIds.length >= 2 && !draft && !clearZoneDraft && !layerForm && (
          <div
            data-testid="map-multiselect-pill"
            role="status"
            className="gis-multiselect-pill gis-no-print pointer-events-auto flex items-center gap-2 rounded-full border border-primary/40 bg-surface-raised/95 px-3 py-1.5 text-xs font-bold text-ink shadow-lg dark:shadow-none"
          >
            <Layers2 className="size-3.5 text-primary shrink-0" aria-hidden="true" />
            <span className="tabular-nums text-primary-strong">
              {t("cad.selectionCount", {
                count: formatGisNumber(selectedIds.length, i18n.language),
              })}
            </span>
            <button
              type="button"
              data-testid="multiselect-open-cad"
              onClick={openCadToolsForSelection}
              className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-on-primary hover:bg-primary-hover"
            >
              <Scissors className="size-3" aria-hidden="true" />
              <span>{t("cad.openButton")}</span>
            </button>
            <button
              type="button"
              data-testid="multiselect-clear"
              onClick={clearSelection}
              className="rounded-full border border-line bg-surface-elevated px-2 py-0.5 text-xs font-bold text-ink-muted hover:bg-surface hover:text-ink"
            >
              {t("cad.clearSelection")}
            </button>
          </div>
        )}

        {/* 2.5. GP-04 Live Survey Coordinates, Exact Scale Lock & Metric Grid Bar */}
        <div
          className={`gis-coord-bar-wrap gis-no-print ${sheet === "peek" ? "" : "max-md:hidden"}`}
        >
          <CoordStatusBar
            coord={cursorCoord ?? mapView.center}
            centerLat={mapView.center[1]}
            zoom={mapView.zoom}
            crs={displayCrs}
            onChangeCrs={handleChangeDisplayCrs}
            lockedScale={lockedScale}
            onSelectScale={handleSelectScale}
            gridEnabled={gridEnabled}
            onToggleGrid={() => setGridEnabled((v) => !v)}
            onJumpToCoord={handleJumpToCoord}
            disabled={!ready}
          />
        </div>

        {/* 3. Floating Bottom Navigation Controls; on phones only beside the closed sheet, since
            above an open one they would run under the drawing toolbar (pinch still zooms). */}
        <div
          className={`gis-no-print gis-above-sheet absolute bottom-4 end-4 z-40 md:bottom-[calc(var(--gis-credits)+0.75rem)] md:end-6 md:z-20 ${
            sheet === "peek" ? "" : "max-md:hidden"
          }`}
          style={{ "--gis-credits": `${Math.round(credits)}px` } as CSSProperties}
        >
          <MapControls
            onZoomIn={() => canvas.current?.zoomIn()}
            onZoomOut={() => canvas.current?.zoomOut()}
            onResetBearing={() => canvas.current?.resetBearing()}
            onLocateMe={() => canvas.current?.locate()}
            onFitFeatures={() => canvas.current?.fitFeatures()}
            onHome={() => canvas.current?.home()}
            onToggleBoundaries={(v) => handleToggleBasemapGroup("boundaries", v)}
            hasFeatures={features.length > 0}
            disabled={!ready}
          />
        </div>
      </div>

      {/* 3. Floating Start Workspace Panel */}
      {data && (
        <WorkspacePanel
          ref={panel}
          referenceLayer={
            reference && {
              count: reference.length,
              ...referenceView,
              onChange: changeReferenceView,
              items: referenceControlItems,
              focusedId: focusedReferenceId,
              manageHref: backOfficeSession?.user ? "/admin/areas" : undefined,
              onToggleItem: (id) =>
                setHiddenReferenceIds((prev) =>
                  prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
                ),
              onFocusItem: (id) => {
                setHiddenReferenceIds((prev) => prev.filter((item) => item !== id));
                if (!referenceView.visible) changeReferenceView({ ...referenceView, visible: true });
                setFocusedReferenceId((prev) => (prev === id ? null : id));
              },
              onEditItemStyle: handleOpenNamedAreaStyle,
              onEditItemOutline: handleStartReshapeNamedArea,
            }
          }
          namedAreaOutlineDraft={
            namedAreaOutlineDraft
              ? {
                  id: namedAreaOutlineDraft.area.id,
                  name: i18n.language.startsWith("en")
                    ? namedAreaOutlineDraft.area.name.en
                    : namedAreaOutlineDraft.area.name.ar,
                  geometry: namedAreaOutlineDraft.geometry,
                }
              : null
          }
          onSaveNamedAreaOutline={(e) => void handleSaveNamedAreaOutline(e)}
          onCancelNamedAreaOutline={cancel}
          projects={projects}
          data={data}
          selectedId={selected}
          selectedIds={selectedIds}
          onToggleSelectFeature={toggleFeatureInSelection}
          onClearSelection={clearSelection}
          busy={busy || !ready}
          canEdit={Boolean(canEdit)}
          hiddenLayers={hidden}
          activeLayer={activeLayer}
          layerOpacities={layerOpacities}
          onChangeLayerOpacity={(layerId, opacity) =>
            setLayerOpacities((prev) => ({ ...prev, [layerId]: opacity }))
          }
          tableOpen={tableOpen}
          cogoOpen={cogoOpen}
          onToggleCogo={toggleCogoPanel}
          cadOpen={cadOpen}
          onToggleCad={toggleCadPanel}
          onOpenCadTools={openCadToolsForSelection}
          routeOpen={routeOpen}
          onToggleRoute={toggleRoutePanel}
          onOpenMasterPlanImport={() => setMasterImportOpen(true)}
          onOpenExport={(scope) =>
            setExportModalState((prev) => ({
              open: true,
              scope,
              nonce: prev.nonce + 1,
            }))
          }
          canvas={canvas}
          onSelectFeature={(id) => {
            selectSingleFeature(id);
            if (id) {
              setPickedBuilding(null);
              setPickedGhostOverride(null);
              const feat = features.find((f) => f.id === id);
              if (feat?.geometry.type === "Point") {
                canvas.current?.goTo(feat.geometry.coordinates as [number, number]);
              }
            }
          }}
          onToggleLayerHidden={(layerId) =>
            setHidden((ids) =>
              ids.includes(layerId) ? ids.filter((id) => id !== layerId) : [...ids, layerId],
            )
          }
          onToggleGroupHidden={handleToggleGroupHidden}
          onChangeActiveLayer={setActiveLayer}
          onUpdateData={(next) => {
            setData(next);
            addToast("success", savedText);
            if (!next.features.some((f) => f.id === selected)) clearSelection();
          }}
          onOpenTable={() => setTableOpen((open) => !open)}
          onOpenStyleEditor={(layer) => {
            setStylePreview(null);
            setStylingLayerId(layer.id);
          }}
          onEditLayer={(l: Layer) =>
            setLayerForm({
              id: l.id,
              name: layerName(l.name, t),
              color: l.color,
              kind: l.kind,
              groupId: l.groupId ?? null,
              published: l.published,
              version: l.version,
              existing: l,
            })
          }
          onStartNewLayer={() =>
            setLayerForm({
              id: crypto.randomUUID(),
              name: "",
              color: "#037E87",
              kind: "general",
              groupId: null,
              published: false,
              version: 0,
            })
          }
          onCreateGroup={handleCreateGroup}
          onUpdateGroup={handleUpdateGroup}
          onDeleteGroup={handleDeleteGroup}
          onReorderGroups={handleReorderGroups}
          onMoveLayer={handleMoveLayer}
          draft={draft}
          drawingKind={drawingKind}
          measuring={measuring}
          onKeepMeasurement={() => setMeasuring(false)}
          bufferRadius={bufferRadius}
          onChangeBufferRadius={setBufferRadius}
          saving={saving}
          onSaveDraft={saveFeature}
          onCancelDraft={cancel}
          onChangeDraft={setDraft}
          canPublish={Boolean(data?.canPublish)}
          overrides={overrides}
          ghostPreview={ghostPreview}
          onToggleGhostPreview={() => setGhostPreview((v) => !v)}
          basemapGroups={effectiveBasemapGroups}
          onToggleBasemapGroup={handleToggleBasemapGroup}
          clearZoneDraft={clearZoneDraft}
          onStartClearZone={handleStartClearZone}
          onChangeClearZoneDraft={setClearZoneDraft}
          onSaveClearZone={handleSaveClearZone}
          onCancelClearZone={cancel}
          onEditClearZone={handleEditClearZone}
          onRestoreOverride={(ov) => void handleRestoreOverride(ov)}
          onToggleOverridePublished={(ov, pub) => void handleToggleOverridePublished(ov, pub)}
          onZoomToOverride={(ov) => canvas.current?.fitGeometry(ov.geometry)}
          selectedFeature={selectedFeature}
          selectedLayer={selectedLayer}
          onCloseInspector={clearSelection}
          onEditGeometry={() => {
            if (
              selectedFeature &&
              (selectedFeature.geometry.type === "Point" ||
                selectedFeature.geometry.type === "LineString" ||
                selectedFeature.geometry.type === "Polygon")
            ) {
              begin(selectedFeature.geometry.type, selectedFeature);
            }
          }}
          onDuplicateFeature={(buf) => selectedFeature && void duplicateFeature(buf)}
          onDeleteFeature={() => selectedFeature && void deleteFeature(selectedFeature.id)}
          onUpdateProperties={updateProperties}
          onZoomToFeature={() => {
            if (!selectedFeature) return;
            if (selectedFeature.geometry.type === "Point") {
              canvas.current?.goTo(selectedFeature.geometry.coordinates as [number, number]);
            } else {
              canvas.current?.fitGeometry(selectedFeature.geometry);
            }
          }}
          sheet={sheet}
          onSheetChange={changeSheet}
        />
      )}

      {/* 3.5. GP-05 Picked Basemap Building Action Card (Hide / Adopt & Edit) */}
      {pickedBuilding && !draft && !clearZoneDraft && !layerForm && (
        <div
          data-testid="basemap-building-card"
          role="dialog"
          aria-label={t("overrides.buildingCard.title")}
          className="gis-no-print solid-panel absolute top-16 end-3 sm:end-4 md:top-20 md:end-20 z-40 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-line bg-surface-raised p-3.5 shadow-2xl dark:shadow-none space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-gold-subtle text-gold-ink">
                <Building2 className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-ink">
                  {t("overrides.buildingCard.title")}
                </h3>
                <p className="truncate text-xs text-ink-muted">
                  {t(
                    pickedBuilding.source === "ai"
                      ? "identify.sources.ai"
                      : "overrides.buildingCard.osmSource",
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPickedBuilding(null)}
              aria-label={t("tools.dismiss")}
              className="rounded-lg p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
            >
              <X className="size-4" />
            </button>
          </div>

          <dl className="grid grid-cols-2 gap-2 rounded-xl border border-line/60 bg-surface/60 p-2.5 text-xs">
            <div>
              <dt className="text-ink-muted">{t("tools.area")}</dt>
              <dd className="font-bold text-ink tabular-nums">
                {new Intl.NumberFormat(gisNumberLocale(i18n.language), {
                  maximumFractionDigits: 0,
                }).format(pickedBuilding.areaSqM)}{" "}
                {t("tools.squareMeters")}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">{t("map.floors")}</dt>
              <dd className="font-bold text-ink tabular-nums">
                {pickedBuilding.estimatedFloors}
                {pickedBuilding.heightMeters
                  ? ` (${pickedBuilding.heightMeters} ${t("tools.meters")})`
                  : ""}
              </dd>
            </div>
            <div className="col-span-2 flex items-center justify-between gap-2 border-t border-line/40 pt-1.5">
              <dt className="text-ink-muted">{t("overrides.buildingCard.sourceId")}</dt>
              <dd dir="ltr" className="truncate font-mono text-xs text-ink">
                {pickedBuilding.sourceId}
              </dd>
            </div>
          </dl>

          {pickedBuilding.fragmentCount > 1 && (
            <p className="text-xs text-primary font-bold">
              {t("overrides.buildingCard.stitched", { count: pickedBuilding.fragmentCount })}
            </p>
          )}

          {canEdit && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="basemap-hide-building"
                disabled={saving}
                onClick={() => void handleHideBuilding(pickedBuilding)}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-danger/40 bg-danger-subtle px-2.5 py-2 text-sm font-bold text-danger hover:bg-danger/15 disabled:opacity-40"
              >
                <EyeOff className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t("overrides.buildingCard.hide")}</span>
              </button>
              <button
                type="button"
                data-testid="basemap-adopt-building"
                disabled={saving}
                onClick={() => void handleAdoptBuilding(pickedBuilding)}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-primary px-2.5 py-2 text-sm font-bold text-on-primary shadow-sm dark:shadow-none hover:bg-primary-hover disabled:opacity-40"
              >
                <PencilLine className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t("overrides.buildingCard.adopt")}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3.6. GP-05 Ghost Override 1-Click Restore Popover */}
      {pickedGhostOverride && ghostPreview && !draft && !clearZoneDraft && !layerForm && (
        <div
          data-testid="ghost-override-card"
          role="dialog"
          aria-label={t("overrides.ghostCard.title")}
          className="gis-no-print solid-panel absolute top-16 end-3 sm:end-4 md:top-20 md:end-20 z-40 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-line bg-surface-raised p-3.5 shadow-2xl dark:shadow-none space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink">{t("overrides.ghostCard.title")}</h3>
            <button
              type="button"
              onClick={() => setPickedGhostOverride(null)}
              aria-label={t("tools.dismiss")}
              className="rounded-lg p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
            >
              <X className="size-4" />
            </button>
          </div>
          <p className="text-sm text-ink-muted">
            {pickedGhostOverride.reason?.trim() ||
              pickedGhostOverride.sourceId ||
              t("overrides.clearZone.label")}
          </p>
          {canEdit && (!pickedGhostOverride.published || Boolean(data?.canPublish)) && (
            <button
              type="button"
              data-testid="ghost-restore-override"
              disabled={saving}
              onClick={() => void handleRestoreOverride(pickedGhostOverride)}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-danger bg-danger-subtle px-3 py-2 text-sm font-bold text-danger hover:bg-danger/15 disabled:opacity-40"
            >
              <RotateCcw className="size-4" aria-hidden="true" />
              <span>{t("overrides.restore")}</span>
            </button>
          )}
        </div>
      )}

      {/* 4. Floating Feature Inspector (Desktop only, mobile renders inline in WorkspacePanel).
          It sits below the drawing toolbar, which can reach this corner, and on wider screens
          beside the map controls rather than over them. */}
      {selectedFeature && !cogoOpen && !cadOpen && !routeOpen && !draft && !clearZoneDraft && !layerForm && (
        <div className="gis-no-print hidden md:block absolute md:top-20 md:end-4 lg:end-20 md:w-96 z-40">
          <FeatureInspector
            feature={selectedFeature}
            layer={selectedLayer}
            layerName={selectedLayer && layerName(selectedLayer.name, t)}
            layerColor={selectedLayer?.color}
            canEdit={Boolean(canEdit)}
            canPublish={Boolean(data?.canPublish)}
            disabled={busy}
            bufferRadius={bufferRadius}
            onClose={clearSelection}
            onEditGeometry={() => {
              if (
                selectedFeature.geometry.type === "Point" ||
                selectedFeature.geometry.type === "LineString" ||
                selectedFeature.geometry.type === "Polygon"
              ) {
                begin(selectedFeature.geometry.type, selectedFeature);
              }
            }}
            onOpenCadTools={openCadToolsForSelection}
            onDuplicate={(buf) => void duplicateFeature(buf)}
            onDelete={() => void deleteFeature(selectedFeature.id)}
            onUpdateProperties={updateProperties}
            onZoomTo={() => {
              if (selectedFeature.geometry.type === "Point") {
                canvas.current?.goTo(selectedFeature.geometry.coordinates as [number, number]);
              } else {
                canvas.current?.fitFeatures();
              }
            }}
          />
        </div>
      )}

      {/* 4.5. GP-08 Survey CAD/COGO Numeric Drafting & Vertex Editor Panel */}
      {data && (
        <CogoPanel
          open={cogoOpen}
          canEdit={Boolean(canEdit)}
          busy={busy || saving}
          mapCenter={mapView.center}
          pickedPoint={cogoPickedPoint}
          pickingPoint={cogoPickingPoint}
          selectedFeature={selectedFeature ?? null}
          selectedLayerLocked={Boolean(selectedLayer?.locked)}
          onClose={() => {
            setCogoOpen(false);
            setCogoPickingPoint(false);
            setCogoPreview(null);
          }}
          onStartPickPoint={() => setCogoPickingPoint(true)}
          onCancelPickPoint={() => setCogoPickingPoint(false)}
          onPreviewChange={setCogoPreview}
          onCreateFeature={handleCreateCogoFeature}
          onUpdateFeatureGeometry={handleUpdateCogoGeometry}
        />
      )}

      {/* 4.6. GP-09 CAD Geometry Operations & Multi-Select Batch Transform Panel */}
      {data && (
        <CadToolsPanel
          open={cadOpen}
          canEdit={Boolean(canEdit)}
          canPublish={Boolean(data.canPublish)}
          busy={busy || saving}
          layers={layers}
          selectedFeatures={selectedFeatures}
          interactiveMode={cadMode}
          onClose={closeCadPanel}
          onClearSelection={clearSelection}
          onCancelInteractiveMode={handleCancelCadMode}
          onStartSplit={handleStartCadSplit}
          onStartCourtyardHole={handleStartCadCourtyard}
          onStartPickCutter={handleStartCadPickCutter}
          onMergePolygons={handleMergePolygons}
          onClipOrErase={handleApplyClipOrErase}
          onPreviewChange={setCadPreviewGeometries}
          onApplyTransform={handleApplyCadTransform}
        />
      )}

      {/* 4.7. GP-11 Client-Side Snap-to-Road Route Picker & Planned Street Corridors Panel */}
      {data && (
        <RoutePickerPanel
          open={routeOpen}
          mode={routeMode}
          onModeChange={(nextMode) => {
            setRouteMode(nextMode);
            if (nextMode === "route") setPickedRoad(null);
          }}
          canEdit={Boolean(canEdit)}
          canPublish={Boolean(data.canPublish)}
          busy={busy || saving}
          layers={layers}
          activeLayerId={activeLayer}
          viewportRoads={viewportRoads}
          waypoints={routeWaypoints}
          pickedRoad={pickedRoad}
          onChangeWaypoints={setRouteWaypoints}
          onClearPickedRoad={() => setPickedRoad(null)}
          onRefreshRoads={() => {
            setViewportRoads(canvas.current?.queryViewportRoads() ?? []);
          }}
          onPreviewChange={setRoutePreview}
          onSaveRoute={handleSaveRoute}
          onAdoptRoad={handleAdoptBasemapRoad}
          onHideRoad={handleHideBasemapRoad}
          onClose={closeRoutePanel}
        />
      )}

      {/* 5. Dockable Bottom Attribute Table Drawer */}
      {data && (
        <AttributeTableDrawer
          open={tableOpen}
          layers={layers}
          features={features}
          selectedId={selected}
          activeLayerId={activeLayer}
          canEdit={Boolean(canEdit)}
          canPublish={Boolean(data.canPublish)}
          busy={busy}
          onClose={() => setTableOpen(false)}
          onSelectFeature={(id) => {
            selectSingleFeature(id);
            const feat = features.find((f) => f.id === id);
            if (feat?.geometry.type === "Point") {
              canvas.current?.goTo(feat.geometry.coordinates as [number, number]);
            }
          }}
          onBatchMutate={handleBatchMutate}
          onUpdateFeature={saveFeatureProperties}
        />
      )}

      {/* 6. Layer Creation / Edit Modal */}
      {layerForm && (
        <div className="gis-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-sm rounded-2xl border border-line bg-surface-raised p-5 shadow-2xl dark:shadow-none space-y-4">
            <h2 className="text-lg font-bold text-ink">
              {t(layerForm.version ? "map.editLayer" : "map.newLayer")}
            </h2>
            <form onSubmit={saveLayer} className="space-y-3">
              <div>
                <label className="block text-sm font-bold text-ink-muted mb-1">
                  {t("map.name")}
                </label>
                <input
                  type="text"
                  required
                  maxLength={50}
                  value={layerForm.name}
                  onChange={(e) => setLayerForm({ ...layerForm, name: e.target.value })}
                  disabled={saving}
                  className="w-full rounded-xl border border-line bg-surface-sunken px-3 py-2 text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-ink-muted mb-1">
                  {t("map.color")}
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={layerForm.color}
                    onChange={(e) => setLayerForm({ ...layerForm, color: e.target.value })}
                    disabled={saving}
                    className="size-10 cursor-pointer rounded-lg border border-line p-1 bg-surface-sunken"
                  />
                  <span className="font-mono text-sm text-ink uppercase">{layerForm.color}</span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="layer-kind"
                  className="block text-sm font-bold text-ink-muted mb-1"
                >
                  {t("map.layerKind.label")}
                </label>
                <select
                  id="layer-kind"
                  data-testid="layer-kind"
                  value={layerForm.kind}
                  onChange={(e) =>
                    setLayerForm({ ...layerForm, kind: e.target.value as MapLayerKind })
                  }
                  disabled={saving}
                  className="w-full rounded-xl border border-line bg-surface-sunken px-3 py-2 text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  {(LAYER_FORM_KINDS.includes(layerForm.kind)
                    ? LAYER_FORM_KINDS
                    : [...LAYER_FORM_KINDS, layerForm.kind]
                  ).map((kind) => (
                    <option key={kind} value={kind}>
                      {t(`map.layerKind.${kind}`, { defaultValue: kind })}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-ink-muted">
                  {t(`map.layerKind.hint.${layerForm.kind}`, { defaultValue: "" })}
                </p>
              </div>

              {groups.length > 0 && (
                <div>
                  <label
                    htmlFor="layer-group-select"
                    className="block text-sm font-bold text-ink-muted mb-1"
                  >
                    {t("layers.settings.folder")}
                  </label>
                  <select
                    id="layer-group-select"
                    data-testid="layer-group-select"
                    value={layerForm.groupId ?? ""}
                    onChange={(e) =>
                      setLayerForm({ ...layerForm, groupId: e.target.value || null })
                    }
                    disabled={saving}
                    className="w-full rounded-xl border border-line bg-surface-sunken px-3 py-2 text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
                  >
                    <option value="">{t("layers.ungrouped")}</option>
                    {[...groups]
                      .sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id))
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {/* Only the shared map reaches the clients' map; switching it is a supervisor's call. */}
              {mapApi.shared && (
                <label className="flex items-start gap-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    data-testid="layer-published"
                    checked={layerForm.published}
                    onChange={(e) => setLayerForm({ ...layerForm, published: e.target.checked })}
                    disabled={saving || !data?.canPublish}
                    className="mt-1 accent-primary"
                  />
                  <span>
                    <span className="font-bold">{t("map.published")}</span>
                    <span className="block text-xs text-ink-muted">
                      {t(data?.canPublish ? "map.publishedHint" : "map.publishNeedsSupervisor")}
                    </span>
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-line/60">
                {layerForm.version > 0 && (
                  <button
                    type="button"
                    data-testid="delete-layer"
                    onClick={() => void deleteLayer()}
                    disabled={saving || (layerForm.published && !data?.canPublish)}
                    className="me-auto rounded-xl px-3 py-1.5 text-sm font-bold text-danger hover:bg-danger-subtle disabled:opacity-40"
                  >
                    {t("map.deleteLayer")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={cancel}
                  disabled={saving}
                  className="rounded-xl border border-line bg-surface-elevated px-3.5 py-1.5 text-sm font-bold text-ink hover:bg-surface"
                >
                  {t("map.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-primary px-4 py-1.5 text-sm font-bold text-on-primary shadow-sm dark:shadow-none hover:bg-primary-hover"
                >
                  {t("map.save")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 6.5. GP-06 Symbology & Thematic Rule-Based Style Editor */}
      {stylingLayer && (
        <StyleEditor
          layer={stylingLayer}
          features={features}
          canEdit={Boolean(canEdit)}
          canPublish={Boolean(data?.canPublish)}
          saving={saving}
          onPreview={(layerId, color, style) => setStylePreview({ layerId, color, style })}
          onSave={handleSaveLayerStyle}
          onClose={() => {
            setStylePreview(null);
            setStylingLayerId(null);
          }}
        />
      )}

      {/* 6.6. GP-06 Inline Named Area Style Modal (uses existing BackOffice named-area API & RBAC) */}
      {editingNamedArea && (
        <div
          data-testid="named-area-style-modal"
          role="dialog"
          aria-modal="true"
          aria-label={t("map.reference.styleTitle", {
            name: i18n.language.startsWith("en")
              ? editingNamedArea.area.name.en
              : editingNamedArea.area.name.ar,
          })}
          className="gis-no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-2 sm:p-4"
        >
          <div className="solid-panel w-full max-w-sm rounded-2xl border border-line bg-surface-raised p-4 shadow-2xl dark:shadow-none space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-line/60 pb-2">
              <div className="flex items-center gap-2 min-w-0">
                <Palette className="size-4 text-primary shrink-0" aria-hidden="true" />
                <h2 className="truncate text-base font-bold text-ink">
                  {t("map.reference.styleTitle", {
                    name: i18n.language.startsWith("en")
                      ? editingNamedArea.area.name.en
                      : editingNamedArea.area.name.ar,
                  })}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingNamedArea(null)}
                aria-label={t("map.cancel")}
                className="rounded-lg p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
              >
                <X className="size-4" />
              </button>
            </div>

            {(() => {
              const effectiveStyle = namedAreaStyle({
                kind: editingNamedArea.area.kind,
                style: editingNamedArea.style,
              });
              const setAreaStyle = (patch: Partial<NamedAreaStyle>) =>
                setEditingNamedArea((prev) =>
                  prev
                    ? {
                        ...prev,
                        style: { ...effectiveStyle, ...patch },
                      }
                    : null,
                );
              return (
                <form onSubmit={(e) => void handleSaveNamedAreaStyle(e)} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-sm text-ink">
                      <input
                        type="color"
                        data-testid="named-area-color"
                        value={effectiveStyle.color}
                        disabled={saving}
                        onChange={(e) => setAreaStyle({ color: e.target.value })}
                        className="size-8 cursor-pointer rounded-lg border border-line bg-surface-sunken p-0.5"
                      />
                      <span className="font-bold text-ink-muted">
                        {t("admin.areas.style.color")}
                      </span>
                    </label>
                    {editingNamedArea.style !== null && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          setEditingNamedArea((prev) => (prev ? { ...prev, style: null } : null))
                        }
                        className="text-sm font-bold text-link hover:underline"
                      >
                        {t("admin.areas.style.kindDefault")}
                      </button>
                    )}
                  </div>

                  <label className="block space-y-1">
                    <span className="flex items-center justify-between text-sm font-bold text-ink-muted">
                      <span>{t("admin.areas.style.fill")}</span>
                      <span className="font-mono tabular-nums text-ink">
                        {Math.round(effectiveStyle.fill * 100)}%
                      </span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={Math.round(NAMED_AREA_MAX_FILL * 100)}
                      step={5}
                      disabled={saving}
                      value={Math.round(effectiveStyle.fill * 100)}
                      onChange={(e) => setAreaStyle({ fill: Number(e.target.value) / 100 })}
                      className="w-full accent-primary"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="block text-sm font-bold text-ink-muted">
                        {t("admin.areas.style.outline")}
                      </span>
                      <select
                        value={effectiveStyle.outline}
                        disabled={saving}
                        onChange={(e) =>
                          setAreaStyle({ outline: e.target.value as NamedAreaOutline })
                        }
                        className="w-full rounded-xl border border-line bg-surface-sunken px-2.5 py-1.5 text-sm font-medium text-ink"
                      >
                        {NAMED_AREA_OUTLINES.map((o) => (
                          <option key={o} value={o}>
                            {t(`admin.areas.style.outlines.${o}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="flex items-center justify-between text-sm font-bold text-ink-muted">
                        <span>{t("admin.areas.style.width")}</span>
                        <span className="font-mono tabular-nums text-ink">
                          {effectiveStyle.width}
                        </span>
                      </span>
                      <input
                        type="range"
                        min={1}
                        max={6}
                        step={1}
                        disabled={saving || effectiveStyle.outline === "none"}
                        value={effectiveStyle.width}
                        onChange={(e) => setAreaStyle({ width: Number(e.target.value) })}
                        className="w-full accent-primary disabled:opacity-40"
                      />
                    </label>
                  </div>

                  <label className="flex items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={effectiveStyle.label}
                      disabled={saving}
                      onChange={(e) => setAreaStyle({ label: e.target.checked })}
                      className="accent-primary"
                    />
                    <span>{t("admin.areas.style.label")}</span>
                  </label>

                  <label className="flex items-start gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      data-testid="named-area-hidden-toggle"
                      checked={editingNamedArea.hidden}
                      disabled={saving || !canHideNamedAreas}
                      onChange={(e) =>
                        setEditingNamedArea((prev) =>
                          prev ? { ...prev, hidden: e.target.checked } : null,
                        )
                      }
                      className="mt-1 accent-primary"
                    />
                    <span>
                      <span className="font-bold">{t("admin.areas.hidden")}</span>
                      {!canHideNamedAreas && (
                        <span className="block text-xs text-ink-muted">
                          {t("admin.areas.hiddenHint")}
                        </span>
                      )}
                    </span>
                  </label>

                  <div className="flex justify-end gap-2 border-t border-line/60 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingNamedArea(null)}
                      disabled={saving}
                      className="rounded-xl border border-line bg-surface-elevated px-3.5 py-1.5 text-sm font-bold text-ink hover:bg-surface"
                    >
                      {t("map.cancel")}
                    </button>
                    <button
                      type="submit"
                      data-testid="named-area-style-save"
                      disabled={saving}
                      className="rounded-xl bg-primary px-4 py-1.5 text-sm font-bold text-on-primary shadow-sm dark:shadow-none hover:bg-primary-hover disabled:opacity-40"
                    >
                      {t(saving ? "map.saving" : "map.save")}
                    </button>
                  </div>
                </form>
              );
            })()}
          </div>
        </div>
      )}

      {/* 7. HTTP 409 Conflict Resolver Modal */}
      {conflict && (
        <ConflictResolverModal
          title={t(
            conflict.kind === "layer"
              ? "layers.conflict.layerTitle"
              : "layers.conflict.featureTitle",
          )}
          entityName={conflict.entityName}
          localVersion={conflict.localVersion}
          serverVersion={
            conflict.kind === "layer"
              ? conflict.serverLayer.version
              : conflict.serverFeature.version
          }
          rows={conflict.rows}
          busy={saving}
          onReloadServer={conflict.onReload}
          onForceSave={() =>
            void conflict.onForceSave(
              conflict.kind === "layer"
                ? conflict.serverLayer.version
                : conflict.serverFeature.version,
            )
          }
          onClose={() => setConflict(null)}
        />
      )}

      {/* 8. GP-13 Master Plan Import Wizard & Multi-Format Export Modals */}
      {data && masterImportOpen && canEdit && (
        <MasterPlanImportModal
          open={masterImportOpen}
          existingGroups={data.groups ?? []}
          projects={projects}
          onClose={() => setMasterImportOpen(false)}
          onExecuteImport={handleExecuteMasterPlanImport}
          onImported={handleMasterPlanImported}
        />
      )}

      {data && exportModalState.open && (
        <ExportModal
          key={exportModalState.nonce}
          open={exportModalState.open}
          groups={data.groups ?? []}
          layers={data.layers}
          features={data.features}
          hiddenLayers={hidden}
          activeLayerId={activeLayer}
          initialScope={exportModalState.scope}
          onClose={() => setExportModalState((prev) => ({ ...prev, open: false }))}
          onExported={handleExported}
        />
      )}

      {/* 9. Floating Feedback Toasts */}
      <div className="gis-no-print">
        <ToastContainer toasts={toasts} onDismiss={removeToast} />
      </div>
    </section>
  );
}
