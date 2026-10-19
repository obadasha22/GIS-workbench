import React, { useRef, useState } from "react";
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
  X,
} from "lucide-react";
import type { Layer, MapData, MapFeature, Geometry } from "@damascus/shared";
import { localMap } from "../lib/local-map";
import {
  downloadFile,
  exportGeoJSON,
  parseImport,
  requireRegion,
  measurement,
} from "../map/spatial";
import type { MapHandle } from "../map/MapCanvas";
import { applyLocale, storedLocale, type Locale } from "../i18n";
import FeatureInspector from "./FeatureInspector";

interface WorkspacePanelProps {
  data: MapData;
  selectedId: string | null;
  busy: boolean;
  canEdit: boolean;
  hiddenLayers: string[];
  activeLayer: string;
  canvas: React.RefObject<MapHandle | null>;
  onSelectFeature: (id: string | null) => void;
  onToggleLayerHidden: (layerId: string) => void;
  onChangeActiveLayer: (layerId: string) => void;
  onUpdateData: (data: MapData) => void;
  onOpenTable: () => void;
  onEditLayer: (layer: { id: string; name: string; color: string; version: number }) => void;
  onStartNewLayer: () => void;
  draft?: {
    id: string;
    version: number;
    layerId: string;
    geometry: Geometry | null;
    properties: MapFeature["properties"];
  } | null;
  saving?: boolean;
  onSaveDraft?: (e: React.FormEvent) => void;
  onCancelDraft?: () => void;
  onChangeDraft?: (draft: {
    id: string;
    version: number;
    layerId: string;
    geometry: Geometry | null;
    properties: MapFeature["properties"];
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
}

export default function WorkspacePanel({
  data,
  selectedId,
  busy,
  canEdit,
  hiddenLayers,
  activeLayer,
  canvas,
  onSelectFeature,
  onToggleLayerHidden,
  onChangeActiveLayer,
  onUpdateData,
  onOpenTable,
  onEditLayer,
  onStartNewLayer,
  draft,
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
}: WorkspacePanelProps) {
  const { t, i18n } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [coordinates, setCoordinates] = useState("36.298, 33.5138");
  const [radius, setRadius] = useState(100);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [pendingImport, setPendingImport] = useState<{ data: MapData; base: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showTable, setShowTable] = useState(false);
  const [tablePage, setTablePage] = useState(0);

  const disabled = busy || working;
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
    setError("");
    try {
      onUpdateData(await action());
    } catch (err) {
      setError(
        err instanceof Error && err.name !== "ZodError" && err.name !== "SyntaxError"
          ? err.message
          : "invalid_backup",
      );
    } finally {
      setWorking(false);
    }
  }

  function normalize(value: string) {
    return value
      .normalize("NFKD")
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .toLowerCase();
  }

  const filteredFeatures = features.filter((f) =>
    normalize(
      Object.values(f.properties)
        .map((value) => String(value ?? ""))
        .join(" "),
    ).includes(normalize(query)),
  );

  function handleGoTo() {
    const parts = coordinates.split(",").map((p) => Number(p.trim()));
    const lon = parts[0];
    const lat = parts[1];
    if (
      parts.length === 2 &&
      lon !== undefined &&
      lat !== undefined &&
      !Number.isNaN(lon) &&
      !Number.isNaN(lat)
    ) {
      canvas.current?.goTo([lon, lat]);
    }
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setWorking(true);
    setError("");
    setPendingImport(null);
    try {
      if (file.size > 2_000_000) throw new Error("payload_too_large");
      const parsed = await parseImport(await file.text(), data, t("tools.imported"));
      setPendingImport({ data: parsed, base: JSON.stringify(data) });
    } catch (err) {
      setError(
        err instanceof Error &&
          ["outside_region", "payload_too_large", "map_limit", "boundary_failed"].includes(
            err.message,
          )
          ? err.message
          : "invalid_backup",
      );
    } finally {
      setWorking(false);
    }
  }

  return (
    <aside
      aria-label={t("map.tools")}
      className={`glass-panel pointer-events-auto relative w-full border-t border-line md:border-0 md:fixed md:start-4 md:top-15 md:bottom-4 md:z-20 flex flex-col md:rounded-2xl max-md:rounded-none shadow-lg md:shadow-2xl transition-all duration-300 ${
        collapsed ? "md:w-16" : "md:w-80 md:sm:w-96"
      }`}
    >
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
        (draft ? (
          <form
            onSubmit={onSaveDraft}
            className="flex-1 md:overflow-y-auto p-4 pb-32 md:pb-4 space-y-4"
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
                {draft.geometry.type === "Polygon" && (
                  <p>
                    Area:{" "}
                    {new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(
                      measurement(draft.geometry).area,
                    )}{" "}
                    m²
                  </p>
                )}
              </div>
            )}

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
                    {l.name}
                  </option>
                ))}
              </select>
            </div>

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
          <div className="flex-1 md:overflow-y-auto p-4 pb-32 md:pb-4 space-y-5">
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400"
              >
                {t(`map.errors.${error}`, { defaultValue: t("map.errors.storage_unavailable") })}
              </div>
            )}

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
                        <span
                          className="size-3 shrink-0 rounded-full shadow-sm"
                          style={{ background: l.color }}
                          aria-hidden="true"
                        />
                        <button
                          type="button"
                          onClick={() => onChangeActiveLayer(l.id)}
                          className="truncate text-start text-xs font-medium text-ink hover:underline"
                        >
                          {l.name}
                        </button>
                        <span className="text-[10px] text-ink-muted font-mono bg-surface-elevated px-1.5 py-0.5 rounded-full border border-line/40">
                          {count}
                        </span>
                      </div>

                      {canEdit && (
                        <button
                          type="button"
                          aria-label={`${t("map.editLayer")}: ${l.name}`}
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
                        {l.name}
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
                          style={{ background: layer?.color || "#4f46e5" }}
                          aria-hidden="true"
                        />
                        <span className="truncate text-xs font-medium text-ink">{fName}</span>
                      </button>
                      <span className="text-[10px] text-ink-muted font-mono bg-surface-elevated px-1.5 py-0.5 rounded border border-line/40 shrink-0">
                        {t(`map.kinds.${f.geometry.type}`)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Mobile Feature Inspector (Inline in normal flow) */}
              {selectedFeature && (
                <div className="md:hidden mt-3">
                  <FeatureInspector
                    feature={selectedFeature}
                    layerName={selectedLayer?.name}
                    layerColor={selectedLayer?.color}
                    canEdit={canEdit}
                    disabled={busy}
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
                  onClick={() => canvas.current?.home()}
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
                  disabled={disabled || !localMap.canUndo}
                  onClick={() => void perform(() => localMap.history("undo"))}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface active:scale-95 transition-all disabled:opacity-40"
                >
                  <Undo2 className="size-3.5 text-ink-muted rtl:scale-x-[-1]" />
                  <span>{t("tools.undo")}</span>
                </button>

                <button
                  type="button"
                  disabled={disabled || !localMap.canRedo}
                  onClick={() => void perform(() => localMap.history("redo"))}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface active:scale-95 transition-all disabled:opacity-40"
                >
                  <Redo2 className="size-3.5 text-ink-muted rtl:scale-x-[-1]" />
                  <span>{t("tools.redo")}</span>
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
                              {layers.find((l) => l.id === f.layerId)?.name || "—"}
                            </td>
                            <td className="p-2 font-mono text-[11px]">
                              <pre className="whitespace-pre-wrap max-h-20 overflow-auto rounded bg-surface/50 p-1 border border-line/40">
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

              {/* Jump to coordinates */}
              <div className="rounded-xl border border-line/60 bg-surface/40 p-3 space-y-2">
                <label className="block text-xs font-semibold text-ink-muted">
                  {t("tools.coordinates")}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={coordinates}
                    onChange={(e) => setCoordinates(e.target.value)}
                    className="flex-1 rounded-lg border border-line bg-surface-elevated px-2.5 py-1.5 text-xs text-ink font-mono focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                  <button
                    type="button"
                    onClick={handleGoTo}
                    className="rounded-lg bg-surface-elevated border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface active:scale-95 transition-all"
                  >
                    {t("tools.go")}
                  </button>
                </div>
              </div>

              {/* Buffer radius slider */}
              <div className="rounded-xl border border-line/60 bg-surface/40 p-3 space-y-2">
                <label className="block text-xs font-semibold text-ink-muted">
                  {t("tools.bufferMeters")} ({radius} {t("tools.meters")})
                </label>
                <input
                  type="range"
                  min="5"
                  max="1000"
                  step="5"
                  value={radius}
                  onChange={(e) => setRadius(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>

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
                            const res = await localMap.replace(pendingImport.data);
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
