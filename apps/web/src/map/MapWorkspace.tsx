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
  MAP_LAYER_KINDS,
  buildingFloors,
  buildingUse,
  featureInputSchema,
  inLanguage,
  placeZoom,
  type BatchFeatureMutation,
  type Geometry,
  type Layer,
  type MapData,
  type MapFeature,
  type MapLayerKind,
  type Place,
} from "@damascus/shared";
import { localMapError as mapError } from "../lib/local-map";
import { useMapStore } from "../lib/map-store";
import { copyName, layerName } from "../lib/names";
import { validateDraftAgainstSchema } from "../lib/field-schema";
import { createGisLayersClient, GisLayersError } from "../admin/data/gis-layers";
import MapCanvas, {
  type AreaLevel,
  type MapHandle,
  type DrawKind,
  type PlaceView,
  type ReferenceArea,
} from "./MapCanvas";
import ActionDock from "../components/ActionDock";
import MapControls from "../components/MapControls";
import WorkspacePanel, { type SheetState } from "../components/WorkspacePanel";
import FeatureInspector from "../components/FeatureInspector";
import AttributeTableDrawer from "../components/AttributeTableDrawer";
import ConflictResolverModal, {
  buildConflictDiff,
  type ConflictDiffRow,
} from "../components/ConflictResolverModal";
import PlaceSearch from "../components/PlaceSearch";
import ToastContainer, { type ToastMessage } from "../components/Toast";
import { HeaderSlot } from "../components/header-slot";
import { requireRegion, type Padding } from "./spatial";
import { getMapLayerState, subscribeMapLayers } from "./map-layers";
import { marotaSupplement } from "./marota-supplement";
import { getZoningPlans, subscribeZoning } from "./zoning";
import "./workspace.css";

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
    published: boolean;
    version: number;
    existing?: Layer;
  } | null>(null);
  const deepLinkApplied = useRef<string | null>(null);

  // A measurement is not work to lose: it closes without asking, until it is kept as a feature.
  const dirty = (draft !== null && !measuring) || layerForm !== null;
  const canEdit = data?.role === "editor";
  const [activeLayer, setActiveLayer] = useState("");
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
  const drawn = Boolean(draft?.geometry);
  const drawing = draft !== null && !drawn;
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
    const format = new Intl.NumberFormat(i18n.language, {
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
        setSelected(targetFeature.id);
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
        ...(existing?.groupId !== undefined && { groupId: existing.groupId }),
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

  // The printed legend: layers shown on the map that have something on it.
  const printedLayers = layers.filter(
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
              // Syrian month names (تشرين الأول) and the British English of the interface.
              date: new Intl.DateTimeFormat(i18n.language === "ar" ? "ar-SY" : "en-GB", {
                dateStyle: "long",
                timeStyle: "short",
              }).format(printedAt),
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
          reference={reference}
          referenceOpacity={referenceView.visible ? referenceView.opacity : 0}
          layers={layers}
          groups={data?.groups}
          layerOpacities={layerOpacities}
          selected={selected}
          editing={draft?.version ? draft.id : null}
          inset={inset}
          onSelect={(id) => {
            if (!dirty && !saving) setSelected(id);
          }}
          onCreated={(geometry) => setDraft((d) => (d ? { ...d, geometry } : null))}
          onReady={setReady}
          onCreditsResize={setCredits}
          onError={(err) => {
            setError(err);
            addToast("error", errorText(err));
          }}
        />

        {/* 2. Floating Top Action Dock */}
        <div className="gis-dock gis-no-print">
          <ActionDock
            activeKind={draft ? drawingKind : null}
            measuring={measuring}
            canEdit={Boolean(canEdit)}
            canUndo={mapApi.canUndo}
            canRedo={mapApi.canRedo}
            disabled={busy || !ready || !layers.length}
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

        {/* 3. Floating Bottom Navigation Controls; on phones only beside the closed sheet, since
            above an open one they would run under the drawing toolbar (pinch still zooms). */}
        <div
          className={`gis-no-print gis-above-sheet absolute bottom-4 end-4 md:bottom-[calc(var(--gis-credits)+0.75rem)] md:end-6 z-20 ${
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
            onToggleBoundaries={(v) => canvas.current?.boundaries(v)}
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
            }
          }
          data={data}
          selectedId={selected}
          busy={busy || !ready}
          canEdit={Boolean(canEdit)}
          hiddenLayers={hidden}
          activeLayer={activeLayer}
          layerOpacities={layerOpacities}
          onChangeLayerOpacity={(layerId, opacity) =>
            setLayerOpacities((prev) => ({ ...prev, [layerId]: opacity }))
          }
          tableOpen={tableOpen}
          canvas={canvas}
          onSelectFeature={(id) => {
            setSelected(id);
            if (id) {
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
          onChangeActiveLayer={setActiveLayer}
          onUpdateData={(next) => {
            setData(next);
            addToast("success", savedText);
            if (!next.features.some((f) => f.id === selected)) setSelected(null);
          }}
          onOpenTable={() => setTableOpen((open) => !open)}
          onEditLayer={(l: Layer) =>
            setLayerForm({
              id: l.id,
              name: layerName(l.name, t),
              color: l.color,
              kind: l.kind,
              published: l.published,
              version: l.version,
              existing: l,
            })
          }
          onStartNewLayer={() =>
            setLayerForm({
              id: crypto.randomUUID(),
              name: "",
              color: "#1C6B4C",
              kind: "general",
              published: false,
              version: 0,
            })
          }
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
          selectedFeature={selectedFeature}
          selectedLayer={selectedLayer}
          onCloseInspector={() => setSelected(null)}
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
              canvas.current?.fitFeatures();
            }
          }}
          sheet={sheet}
          onSheetChange={changeSheet}
        />
      )}

      {/* 4. Floating Feature Inspector (Desktop only, mobile renders inline in WorkspacePanel).
          It sits below the drawing toolbar, which can reach this corner, and on wider screens
          beside the map controls rather than over them. */}
      {selectedFeature && !draft && !layerForm && (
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
            onClose={() => setSelected(null)}
            onEditGeometry={() => {
              if (
                selectedFeature.geometry.type === "Point" ||
                selectedFeature.geometry.type === "LineString" ||
                selectedFeature.geometry.type === "Polygon"
              ) {
                begin(selectedFeature.geometry.type, selectedFeature);
              }
            }}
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
            setSelected(id);
            const feat = features.find((f) => f.id === id);
            if (feat?.geometry.type === "Point") {
              canvas.current?.goTo(feat.geometry.coordinates as [number, number]);
            }
          }}
          onBatchMutate={handleBatchMutate}
        />
      )}

      {/* 6. Layer Creation / Edit Modal */}
      {layerForm && (
        <div className="gis-no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="glass-panel w-full max-w-sm rounded-2xl p-5 shadow-2xl space-y-4">
            <h2 className="text-base font-semibold text-ink">
              {t(layerForm.version ? "map.editLayer" : "map.newLayer")}
            </h2>
            <form onSubmit={saveLayer} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1">
                  {t("map.name")}
                </label>
                <input
                  type="text"
                  required
                  maxLength={50}
                  value={layerForm.name}
                  onChange={(e) => setLayerForm({ ...layerForm, name: e.target.value })}
                  disabled={saving}
                  className="w-full rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1">
                  {t("map.color")}
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={layerForm.color}
                    onChange={(e) => setLayerForm({ ...layerForm, color: e.target.value })}
                    disabled={saving}
                    className="size-10 cursor-pointer rounded-lg border border-line p-1 bg-surface-elevated"
                  />
                  <span className="font-mono text-xs text-ink uppercase">{layerForm.color}</span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="layer-kind"
                  className="block text-xs font-semibold text-ink-muted mb-1"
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
                  className="w-full rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/40"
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
                <p className="mt-1 text-[11px] text-ink-muted">
                  {t(`map.layerKind.hint.${layerForm.kind}`, { defaultValue: "" })}
                </p>
              </div>

              {/* Only the shared map reaches the clients' map; switching it is a supervisor's call. */}
              {mapApi.shared && (
                <label className="flex items-start gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    data-testid="layer-published"
                    checked={layerForm.published}
                    onChange={(e) => setLayerForm({ ...layerForm, published: e.target.checked })}
                    disabled={saving || !data?.canPublish}
                    className="mt-0.5 accent-primary"
                  />
                  <span>
                    <span className="font-semibold">{t("map.published")}</span>
                    <span className="block text-[11px] text-ink-muted">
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
                    className="me-auto rounded-xl px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-500/10 disabled:opacity-40"
                  >
                    {t("map.deleteLayer")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={cancel}
                  disabled={saving}
                  className="rounded-xl border border-line bg-surface-elevated px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface"
                >
                  {t("map.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-primary px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-primary-strong"
                >
                  {t("map.save")}
                </button>
              </div>
            </form>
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

      {/* 9. Floating Feedback Toasts */}
      <div className="gis-no-print">
        <ToastContainer toasts={toasts} onDismiss={removeToast} />
      </div>
    </section>
  );
}
