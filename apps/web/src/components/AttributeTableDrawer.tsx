import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
  FolderInput,
  Globe,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Pencil,
  Search,
  Table,
  Trash2,
  X,
} from "lucide-react";
import {
  foldName,
  geodesicGeometryMetrics,
  type BatchFeatureMutation,
  type Layer,
  type MapFeature,
} from "@damascus/shared";
import { formatGisDate, formatGisNumber, gisNumberLocale } from "@damascus/ui";
import { featuresToCsv } from "../lib/field-schema";
import { layerName } from "../lib/names";
import { downloadFile } from "../map/spatial";

export interface AttributeTableDrawerProps {
  open: boolean;
  layers: Layer[];
  features: MapFeature[];
  selectedId: string | null;
  activeLayerId?: string;
  canEdit: boolean;
  canPublish: boolean;
  busy?: boolean;
  onClose: () => void;
  onSelectFeature: (id: string) => void;
  onBatchMutate: (mutation: BatchFeatureMutation) => Promise<void>;
  onUpdateFeature?: (feature: MapFeature, properties: Record<string, unknown>) => Promise<void>;
}

export interface GroupedAreaRow {
  key: string;
  label: string;
  color?: string;
  count: number;
  totalSqM: number;
  totalDunums: number;
}

/** Clamps desktop drawer height between 220px and 75vh. */
export function clampDrawerHeight(heightPx: number, viewportHeight: number): number {
  const maxPx = Math.max(220, Math.round(viewportHeight * 0.75));
  return Math.max(220, Math.min(maxPx, Math.round(heightPx)));
}

/** Groups filtered features by layer or by a thematic/schema property field with exact area & dunum totals. */
export function buildGroupedAreaSummary(
  features: MapFeature[],
  layers: Layer[],
  metricsById: Map<string, { areaSqM: number; dunums: number; lengthMeters: number }>,
  groupBy: "layer" | `field:${string}`,
  unassignedLabel: string,
  formatLayerName: (rawName: string) => string = (n) => n,
): GroupedAreaRow[] {
  const layerById = new Map(layers.map((l) => [l.id, l]));
  const buckets = new Map<string, GroupedAreaRow>();

  for (const f of features) {
    const metrics = metricsById.get(f.id);
    const areaSqM = metrics?.areaSqM ?? 0;
    const dunums = metrics?.dunums ?? 0;
    let key: string;
    let label: string;
    let color: string | undefined;

    if (groupBy === "layer") {
      const layer = layerById.get(f.layerId);
      key = f.layerId;
      label = layer ? formatLayerName(layer.name) : unassignedLabel;
      color = layer?.color;
    } else {
      const propKey = groupBy.slice(6);
      const raw = f.properties[propKey];
      const text = raw === undefined || raw === null || String(raw).trim() === "" ? "" : String(raw).trim();
      key = text || "__unassigned__";
      label = text || unassignedLabel;
    }

    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.totalSqM += areaSqM;
      existing.totalDunums += dunums;
    } else {
      buckets.set(key, { key, label, color, count: 1, totalSqM: areaSqM, totalDunums: dunums });
    }
  }

  return [...buckets.values()].sort(
    (a, b) => b.totalSqM - a.totalSqM || b.count - a.count || a.label.localeCompare(b.label),
  );
}

type SortKey = "name" | "layer" | "type" | "area" | "updatedAt" | `prop:${string}`;
type DrawerSize = "compact" | "tall";
type GroupByMode = "layer" | `field:${string}`;

interface EditingCell {
  featureId: string;
  key: string;
  draft: string;
}

export default function AttributeTableDrawer({
  open,
  layers,
  features,
  selectedId,
  activeLayerId,
  canEdit,
  canPublish,
  busy = false,
  onClose,
  onSelectFeature,
  onBatchMutate,
  onUpdateFeature,
}: AttributeTableDrawerProps) {
  const { t, i18n } = useTranslation();
  const isArabic = i18n.language.startsWith("ar");
  const [size, setSize] = useState<DrawerSize>("compact");
  const [customHeight, setCustomHeight] = useState<number | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [layerFilter, setLayerFilter] = useState<string>(activeLayerId || "all");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [batchAction, setBatchAction] = useState<"none" | "move" | "update">("none");
  const [targetLayerId, setTargetLayerId] = useState("");
  const [fieldKey, setFieldKey] = useState("");
  const [fieldValue, setFieldValue] = useState("");
  const [batchBusy, setBatchBusy] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [groupBy, setGroupBy] = useState<GroupByMode>("layer");
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null);
  const [inlineBusy, setInlineBusy] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);

  const layerById = useMemo(() => new Map(layers.map((l) => [l.id, l])), [layers]);
  const selectedLayerObj = layerFilter !== "all" ? layerById.get(layerFilter) : undefined;
  const schemaFields = selectedLayerObj?.fieldSchema ?? [];

  // Available thematic/schema fields for the Grouped Area & Dunum Summary Bar.
  const groupableFields = useMemo(() => {
    const out: Array<{ key: string; label: string }> = [];
    const seen = new Set<string>();
    const relevantLayers = selectedLayerObj ? [selectedLayerObj] : layers;
    for (const l of relevantLayers) {
      const colorBy = l.style?.colorBy?.trim();
      if (colorBy && !seen.has(colorBy)) {
        seen.add(colorBy);
        const schemaMatch = l.fieldSchema?.find((f) => f.key === colorBy);
        out.push({
          key: colorBy,
          label: schemaMatch ? (isArabic ? schemaMatch.labelAr : schemaMatch.labelEn) : colorBy,
        });
      }
      for (const field of l.fieldSchema ?? []) {
        if (!seen.has(field.key)) {
          seen.add(field.key);
          out.push({
            key: field.key,
            label: isArabic ? field.labelAr : field.labelEn,
          });
        }
      }
    }
    return out;
  }, [layers, selectedLayerObj, isArabic]);

  const startResizeDrag = useCallback((event: React.MouseEvent | React.PointerEvent) => {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = drawerRef.current?.getBoundingClientRect().height ?? 300;
    const onMove = (moveEvent: PointerEvent | MouseEvent) => {
      const delta = startY - moveEvent.clientY;
      setCustomHeight(clampDrawerHeight(startHeight + delta, window.innerHeight));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, []);

  useEffect(() => {
    if (groupBy !== "layer") {
      const fieldName = groupBy.slice(6);
      if (!groupableFields.some((f) => f.key === fieldName)) {
        setGroupBy("layer");
      }
    }
  }, [groupBy, groupableFields]);

  const metricsById = useMemo(() => {
    const map = new Map<string, { areaSqM: number; dunums: number; lengthMeters: number }>();
    for (const f of features) {
      try {
        const m = geodesicGeometryMetrics(f.geometry);
        map.set(f.id, { areaSqM: m.areaSqM, dunums: m.dunums, lengthMeters: m.lengthMeters });
      } catch {
        map.set(f.id, { areaSqM: 0, dunums: 0, lengthMeters: 0 });
      }
    }
    return map;
  }, [features]);

  const filtered = useMemo(() => {
    const needle = foldName(query.trim());
    const base = features.filter((f) => {
      if (layerFilter !== "all" && f.layerId !== layerFilter) return false;
      if (!needle) return true;
      const haystack = foldName(
        Object.values(f.properties)
          .map((v) => String(v ?? ""))
          .join(" "),
      );
      return haystack.includes(needle);
    });

    const mult = sortDir === "asc" ? 1 : -1;
    return [...base].sort((a, b) => {
      if (sortKey === "name") {
        return (
          String(a.properties.name ?? "").localeCompare(String(b.properties.name ?? "")) * mult
        );
      }
      if (sortKey === "layer") {
        const la = layerById.get(a.layerId)?.name ?? "";
        const lb = layerById.get(b.layerId)?.name ?? "";
        return la.localeCompare(lb) * mult;
      }
      if (sortKey === "type") {
        return a.geometry.type.localeCompare(b.geometry.type) * mult;
      }
      if (sortKey === "area") {
        const ma = metricsById.get(a.id)?.areaSqM ?? 0;
        const mb = metricsById.get(b.id)?.areaSqM ?? 0;
        return (ma - mb) * mult;
      }
      if (sortKey === "updatedAt") {
        return a.updatedAt.localeCompare(b.updatedAt) * mult;
      }
      if (sortKey.startsWith("prop:")) {
        const prop = sortKey.slice(5);
        return (
          String(a.properties[prop] ?? "").localeCompare(String(b.properties[prop] ?? "")) * mult
        );
      }
      return 0;
    });
  }, [features, layerFilter, query, sortKey, sortDir, layerById, metricsById]);

  const groupedSummary = useMemo(
    () =>
      buildGroupedAreaSummary(
        filtered,
        layers,
        metricsById,
        groupBy,
        t("layers.table.unassigned"),
        (name) => layerName(name, t),
      ),
    [filtered, layers, metricsById, groupBy, t],
  );

  const summary = useMemo(() => {
    let totalSqM = 0;
    let totalLengthM = 0;
    for (const f of filtered) {
      const m = metricsById.get(f.id);
      if (m) {
        totalSqM += m.areaSqM;
        totalLengthM += m.lengthMeters;
      }
    }
    return {
      count: filtered.length,
      totalSqM,
      totalDunums: totalSqM / 1000,
      totalLengthM,
    };
  }, [filtered, metricsById]);

  const activeChecked = useMemo(() => {
    const visibleIds = new Set(filtered.map((f) => f.id));
    return checkedIds.filter((id) => visibleIds.has(id));
  }, [checkedIds, filtered]);

  if (!open) return null;

  const numberLocale = gisNumberLocale(i18n.language);
  const numFmt = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 1 });
  const dunumFmt = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 2 });

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  function toggleOne(id: string) {
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleAll() {
    if (activeChecked.length === filtered.length && filtered.length > 0) {
      setCheckedIds([]);
    } else {
      setCheckedIds(filtered.slice(0, 500).map((f) => f.id));
    }
  }

  async function runBatch(mutation: BatchFeatureMutation) {
    setBatchBusy(true);
    try {
      await onBatchMutate(mutation);
      setCheckedIds([]);
      setBatchAction("none");
      setFieldKey("");
      setFieldValue("");
    } finally {
      setBatchBusy(false);
    }
  }

  async function commitInlineEdit(feature: MapFeature, key: string, rawDraft: string, fieldType?: string) {
    setEditingCell(null);
    if (!onUpdateFeature || !canEdit || inlineBusy || busy) return;
    const layer = layerById.get(feature.layerId);
    if (layer?.locked) return;

    let nextValue: unknown;
    if (key === "name") {
      nextValue = rawDraft.trim();
    } else if (fieldType === "number" || fieldType === "integer") {
      const cleaned = rawDraft.trim();
      if (!cleaned) {
        nextValue = null;
      } else {
        const parsed = Number(cleaned);
        if (!Number.isFinite(parsed)) return;
        nextValue = fieldType === "integer" ? Math.round(parsed) : parsed;
      }
    } else if (fieldType === "boolean") {
      nextValue = rawDraft === "true";
    } else {
      const trimmed = rawDraft.trim();
      nextValue = trimmed === "" ? null : trimmed;
    }

    const prevValue = feature.properties[key] ?? (key === "name" ? "" : null);
    if (prevValue === nextValue) return;

    setInlineBusy(true);
    try {
      await onUpdateFeature(feature, {
        ...feature.properties,
        [key]: nextValue,
      });
    } finally {
      setInlineBusy(false);
    }
  }

  function handleExportCsv() {
    const names = new Map(layers.map((l) => [l.id, layerName(l.name, t)]));
    const csv = featuresToCsv(filtered, schemaFields, names);
    downloadFile("gis-attribute-table.csv", csv, "text/csv;charset=utf-8");
  }

  const SortIcon = ({ col }: { col: SortKey }) =>
    sortKey === col ? (
      sortDir === "asc" ? (
        <ArrowUp className="inline size-3 ms-0.5" aria-hidden="true" />
      ) : (
        <ArrowDown className="inline size-3 ms-0.5" aria-hidden="true" />
      )
    ) : null;

  return (
    <section
      ref={drawerRef}
      aria-label={t("tools.table")}
      data-testid="attribute-table-drawer"
      style={!minimized && customHeight !== null ? { height: `${customHeight}px` } : undefined}
      className={`gis-no-print solid-panel pointer-events-auto fixed bottom-0 start-0 end-0 z-30 flex flex-col border-t border-line-strong bg-surface-elevated md:absolute ${
        minimized
          ? "h-11"
          : customHeight !== null
            ? ""
            : size === "tall"
              ? "h-[60vh] max-h-[560px]"
              : "h-[38vh] min-h-[240px] max-h-[360px]"
      }`}
    >
      {/* Desktop Drag-Resizable Height Handle */}
      {!minimized && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t("layers.table.resizeHandle")}
          data-testid="table-resize-handle"
          onPointerDown={startResizeDrag}
          onMouseDown={startResizeDrag}
          className="hidden md:flex h-2.5 w-full cursor-ns-resize items-center justify-center bg-surface hover:bg-primary-subtle/60 transition-colors select-none touch-none"
        >
          <GripHorizontal className="size-4 text-ink-faint" aria-hidden="true" />
        </div>
      )}

      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 bg-surface">
        <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
          <Table className="size-4 text-primary" aria-hidden="true" />
          <span>{t("tools.table")}</span>
          <span className="rounded-[2px] border border-line bg-surface-elevated px-2 py-0.5 font-mono text-sm font-bold text-ink-muted">
            {summary.count}
          </span>
        </div>

        {/* Summary metrics */}
        <div className="hidden sm:flex items-center gap-2 text-sm text-ink-muted">
          <span>
            {t("layers.table.totalArea", {
              sqm: numFmt.format(summary.totalSqM),
              dunums: dunumFmt.format(summary.totalDunums),
            })}
          </span>
          {summary.totalLengthM > 0 && (
            <span>
              · {t("tools.distance")}: {numFmt.format(summary.totalLengthM)} {t("tools.meters")}
            </span>
          )}
        </div>

        <div className="ms-auto flex items-center gap-1.5">
          {!minimized && (
            <>
              <button
                type="button"
                data-testid="table-summary-toggle"
                aria-pressed={summaryOpen}
                onClick={() => setSummaryOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-[4px] border px-2.5 py-1 text-sm font-bold transition-colors ${
                  summaryOpen
                    ? "border-primary bg-primary text-on-primary"
                    : "border-line-strong bg-surface-elevated text-ink hover:bg-surface"
                }`}
              >
                <BarChart3 className="size-3.5" aria-hidden="true" />
                <span className="hidden md:inline">{t("layers.table.summaryToggle")}</span>
              </button>

              <select
                aria-label={t("map.layer")}
                value={layerFilter}
                onChange={(e) => {
                  setLayerFilter(e.target.value);
                  setCheckedIds([]);
                }}
                className="max-w-36 rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1 text-base font-medium text-ink md:text-sm"
              >
                <option value="all">{t("layers.table.allLayers")}</option>
                {layers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {layerName(l.name, t)}
                  </option>
                ))}
              </select>

              <div className="relative hidden sm:block">
                <Search className="size-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("map.search")}
                  className="w-40 rounded-[4px] border border-line-strong bg-surface-sunken ps-8 pe-2 py-1 text-base font-medium text-ink placeholder:text-ink-faint focus:border-primary focus:outline-none md:text-sm"
                />
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filtered.length === 0}
                title={t("layers.exportCsv")}
                className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40"
              >
                <Download className="size-3.5 text-primary" aria-hidden="true" />
                <span className="hidden md:inline">{t("layers.exportCsv")}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCustomHeight(null);
                  setSize((s) => (s === "compact" ? "tall" : "compact"));
                }}
                title={t(
                  size === "compact" ? "layers.table.expandHeight" : "layers.table.compactHeight",
                )}
                aria-label={t(
                  size === "compact" ? "layers.table.expandHeight" : "layers.table.compactHeight",
                )}
                className="rounded-[2px] p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
              >
                {size === "compact" ? (
                  <Maximize2 className="size-4" aria-hidden="true" />
                ) : (
                  <Minimize2 className="size-4" aria-hidden="true" />
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setMinimized((m) => !m)}
            aria-label={t(minimized ? "tools.expandPanel" : "tools.collapsePanel")}
            className="rounded-[2px] p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
          >
            {minimized ? (
              <ChevronUp className="size-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("admin.close")}
            className="rounded-[2px] p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* GP-10 Grouped Area & Dunum Summary Bar */}
          {summaryOpen && (
            <div
              data-testid="table-grouped-summary"
              className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-raised px-3 py-2"
            >
              <label className="flex items-center gap-1.5 text-sm font-bold text-ink-muted shrink-0">
                <span>{t("layers.table.groupBy")}</span>
                <select
                  data-testid="table-groupby-select"
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
                  className="rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1 text-base font-medium text-ink md:text-sm"
                >
                  <option value="layer">{t("layers.table.groupByLayer")}</option>
                  {groupableFields.map((field) => (
                    <option key={field.key} value={`field:${field.key}`}>
                      {t("layers.table.groupByField", { field: field.label })}
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex flex-1 items-center gap-2 overflow-x-auto py-0.5 [scrollbar-width:none]">
                {groupedSummary.map((row) => (
                  <div
                    key={row.key}
                    data-testid="table-summary-chip"
                    className="flex shrink-0 items-center gap-2 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1 text-sm"
                  >
                    {row.color && (
                      <span
                        className="size-2.5 shrink-0 rounded-[2px]"
                        style={{ backgroundColor: row.color }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="font-bold text-ink">{row.label}</span>
                    <span className="rounded-[2px] bg-surface px-1.5 py-0.5 font-mono font-bold text-ink-muted">
                      {formatGisNumber(row.count, i18n.language)}
                    </span>
                    <span className="font-mono text-ink-body tabular-nums">
                      {t("layers.table.groupAreaSqm", {
                        sqm: formatGisNumber(row.totalSqM, i18n.language, {
                          maximumFractionDigits: 1,
                        }),
                      })}
                    </span>
                    <span className="font-mono text-primary-strong font-bold tabular-nums">
                      {t("layers.table.groupDunums", {
                        dunums: formatGisNumber(row.totalDunums, i18n.language, {
                          maximumFractionDigits: 2,
                        }),
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Mobile search + summary row */}
          <div className="flex sm:hidden items-center justify-between gap-2 border-b border-line/60 px-3 py-1.5 bg-surface/60">
            <div className="relative flex-1">
              <Search className="size-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("map.search")}
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken ps-8 pe-2 py-1 text-base font-medium text-ink"
              />
            </div>
            <span className="shrink-0 text-sm text-ink-muted">
              {dunumFmt.format(summary.totalDunums)} {t("map.reference.dunums")}
            </span>
          </div>

          {/* Multi-select Batch Action Bar */}
          {canEdit && activeChecked.length > 0 && (
            <div
              data-testid="table-batch-bar"
              className="flex flex-wrap items-center gap-2 border-b border-primary/30 bg-primary-subtle/40 px-3 py-1.5 text-sm"
            >
              <span className="font-bold text-primary-strong">
                {t("layers.bulk.selected", { count: activeChecked.length })}
              </span>

              <button
                type="button"
                disabled={busy || batchBusy}
                onClick={() => setBatchAction((a) => (a === "move" ? "none" : "move"))}
                className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface"
              >
                <FolderInput className="size-3.5" aria-hidden="true" />
                {t("layers.bulk.moveToLayer")}
              </button>

              <button
                type="button"
                disabled={busy || batchBusy}
                onClick={() => setBatchAction((a) => (a === "update" ? "none" : "update"))}
                className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                {t("layers.bulk.updateField")}
              </button>

              {canPublish && (
                <>
                  <button
                    type="button"
                    disabled={busy || batchBusy}
                    onClick={() =>
                      void runBatch({
                        action: "set_published",
                        ids: activeChecked,
                        published: true,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface"
                  >
                    <Globe className="size-3.5 text-primary" aria-hidden="true" />
                    {t("layers.bulk.publish")}
                  </button>
                  <button
                    type="button"
                    disabled={busy || batchBusy}
                    onClick={() =>
                      void runBatch({
                        action: "set_published",
                        ids: activeChecked,
                        published: false,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface"
                  >
                    {t("layers.bulk.unpublish")}
                  </button>
                </>
              )}

              <button
                type="button"
                disabled={busy || batchBusy}
                onClick={() => {
                  if (
                    !window.confirm(t("layers.bulk.deleteConfirm", { count: activeChecked.length }))
                  )
                    return;
                  void runBatch({ action: "delete", ids: activeChecked });
                }}
                className="inline-flex items-center gap-1 rounded-[4px] border border-danger bg-surface-elevated px-2.5 py-1 text-sm font-bold text-danger hover:bg-danger-subtle"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                {t("layers.bulk.delete")}
              </button>

              {batchAction === "move" && (
                <div className="flex items-center gap-1.5 w-full sm:w-auto sm:ms-auto">
                  <select
                    value={targetLayerId}
                    onChange={(e) => setTargetLayerId(e.target.value)}
                    className="rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1 text-base font-medium text-ink md:text-sm"
                  >
                    <option value="">{t("layers.bulk.chooseLayer")}</option>
                    {layers.map((l) => (
                      <option key={l.id} value={l.id}>
                        {layerName(l.name, t)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!targetLayerId || batchBusy}
                    onClick={() =>
                      void runBatch({
                        action: "move_layer",
                        ids: activeChecked,
                        layerId: targetLayerId,
                      })
                    }
                    className="rounded-[4px] bg-primary px-3 py-1 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
                  >
                    {t("layers.bulk.apply")}
                  </button>
                </div>
              )}

              {batchAction === "update" && (
                <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:ms-auto">
                  <input
                    type="text"
                    value={fieldKey}
                    onChange={(e) => setFieldKey(e.target.value)}
                    placeholder={t("tools.propertyKey")}
                    className="w-28 rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1 text-base text-ink md:text-sm"
                  />
                  <input
                    type="text"
                    value={fieldValue}
                    onChange={(e) => setFieldValue(e.target.value)}
                    placeholder={t("tools.propertyValue")}
                    className="w-28 rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1 text-base text-ink md:text-sm"
                  />
                  <button
                    type="button"
                    disabled={!fieldKey.trim() || batchBusy}
                    onClick={() =>
                      void runBatch({
                        action: "update_properties",
                        ids: activeChecked,
                        set: { [fieldKey.trim()]: fieldValue },
                      })
                    }
                    className="rounded-[4px] bg-primary px-3 py-1 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
                  >
                    {t("layers.bulk.apply")}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Table content */}
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full border-collapse text-start text-sm">
              <thead className="sticky top-0 z-10 border-b border-line bg-surface text-ink-muted">
                <tr>
                  {canEdit && (
                    <th className="w-9 px-2.5 py-2 text-center">
                      <input
                        type="checkbox"
                        aria-label={t("layers.bulk.selectAll")}
                        checked={filtered.length > 0 && activeChecked.length === filtered.length}
                        onChange={toggleAll}
                        className="accent-primary"
                      />
                    </th>
                  )}
                  <th className="px-2.5 py-2 font-bold">
                    <button
                      type="button"
                      onClick={() => toggleSort("name")}
                      className="hover:text-ink"
                    >
                      {t("map.name")}
                      <SortIcon col="name" />
                    </button>
                  </th>
                  <th className="px-2.5 py-2 font-bold">
                    <button
                      type="button"
                      onClick={() => toggleSort("layer")}
                      className="hover:text-ink"
                    >
                      {t("map.layer")}
                      <SortIcon col="layer" />
                    </button>
                  </th>
                  <th className="px-2.5 py-2 font-bold">
                    <button
                      type="button"
                      onClick={() => toggleSort("type")}
                      className="hover:text-ink"
                    >
                      {t("layers.table.geometry")}
                      <SortIcon col="type" />
                    </button>
                  </th>
                  <th className="px-2.5 py-2 font-bold">
                    <button
                      type="button"
                      onClick={() => toggleSort("area")}
                      className="hover:text-ink"
                    >
                      {t("tools.area")}
                      <SortIcon col="area" />
                    </button>
                  </th>
                  {schemaFields.slice(0, 6).map((field) => (
                    <th key={field.key} className="px-2.5 py-2 font-bold">
                      <button
                        type="button"
                        onClick={() => toggleSort(`prop:${field.key}`)}
                        className="hover:text-ink"
                      >
                        {isArabic ? field.labelAr : field.labelEn}
                        <SortIcon col={`prop:${field.key}`} />
                      </button>
                    </th>
                  ))}
                  <th className="px-2.5 py-2 font-bold">
                    <button
                      type="button"
                      onClick={() => toggleSort("updatedAt")}
                      className="hover:text-ink"
                    >
                      {t("layers.updatedAt")}
                      <SortIcon col="updatedAt" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {filtered.slice(0, 500).map((f) => {
                  const layer = layerById.get(f.layerId);
                  const isSelected = selectedId === f.id;
                  const isChecked = activeChecked.includes(f.id);
                  const metrics = metricsById.get(f.id);
                  return (
                    <tr
                      key={f.id}
                      onClick={() => onSelectFeature(f.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? "bg-primary-subtle/60" : "hover:bg-surface"
                      }`}
                    >
                      {canEdit && (
                        <td
                          className="px-2.5 py-2 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleOne(f.id)}
                            aria-label={String(f.properties.name ?? f.id)}
                            className="accent-primary"
                          />
                        </td>
                      )}
                      <td
                        className="px-2.5 py-2 font-bold text-ink"
                        onClick={(e) => {
                          if (!canEdit || !onUpdateFeature || layer?.locked || inlineBusy) return;
                          e.stopPropagation();
                          if (editingCell?.featureId === f.id && editingCell.key === "name") return;
                          setEditingCell({
                            featureId: f.id,
                            key: "name",
                            draft: String(f.properties.name ?? ""),
                          });
                        }}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="size-2.5 shrink-0 rounded-[2px]"
                            style={{ background: layer?.color ?? "#037E87" }}
                            aria-hidden="true"
                          />
                          {editingCell?.featureId === f.id && editingCell.key === "name" ? (
                            <input
                              type="text"
                              autoFocus
                              data-testid={`inline-edit-name-${f.id}`}
                              value={editingCell.draft}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setEditingCell((prev) =>
                                  prev ? { ...prev, draft: e.target.value } : null,
                                )
                              }
                              onBlur={() => void commitInlineEdit(f, "name", editingCell.draft)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void commitInlineEdit(f, "name", editingCell.draft);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setEditingCell(null);
                                }
                              }}
                              className="w-40 rounded-[2px] border border-primary bg-surface-sunken px-1.5 py-0.5 text-base font-medium text-ink focus:outline-none"
                            />
                          ) : (
                            <span
                              title={
                                canEdit && onUpdateFeature && !layer?.locked
                                  ? t("layers.table.inlineEditHint")
                                  : undefined
                              }
                              className={`truncate max-w-44 ${
                                canEdit && onUpdateFeature && !layer?.locked
                                  ? "rounded-[2px] px-1 -mx-1 hover:bg-surface-sunken hover:ring-1 hover:ring-primary/40"
                                  : ""
                              }`}
                            >
                              {String(f.properties.name || t("map.unnamed"))}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-ink-muted">
                        {layer ? layerName(layer.name, t) : "—"}
                      </td>
                      <td className="px-2.5 py-2 text-ink-muted">
                        {t(`map.kinds.${f.geometry.type}`, { defaultValue: f.geometry.type })}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-sm text-ink-muted tabular-nums">
                        {metrics && metrics.areaSqM > 0
                          ? `${numFmt.format(metrics.areaSqM)} ${t("tools.squareMeters")}`
                          : metrics && metrics.lengthMeters > 0
                            ? `${numFmt.format(metrics.lengthMeters)} ${t("tools.meters")}`
                            : "—"}
                      </td>
                      {schemaFields.slice(0, 6).map((field) => {
                        const cellEditable = Boolean(canEdit && onUpdateFeature && !layer?.locked);
                        const isEditingThis =
                          editingCell?.featureId === f.id && editingCell.key === field.key;
                        const rawVal = f.properties[field.key];
                        return (
                          <td
                            key={field.key}
                            className="px-2.5 py-2 text-ink"
                            onClick={(e) => {
                              if (!cellEditable || inlineBusy) return;
                              e.stopPropagation();
                              if (isEditingThis) return;
                              setEditingCell({
                                featureId: f.id,
                                key: field.key,
                                draft:
                                  rawVal === undefined || rawVal === null ? "" : String(rawVal),
                              });
                            }}
                          >
                            {isEditingThis ? (
                              field.type === "select" && field.options?.length ? (
                                <select
                                  autoFocus
                                  data-testid={`inline-edit-${field.key}-${f.id}`}
                                  value={editingCell.draft}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setEditingCell((prev) =>
                                      prev ? { ...prev, draft: next } : null,
                                    );
                                    void commitInlineEdit(f, field.key, next, field.type);
                                  }}
                                  onBlur={() => setEditingCell(null)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Escape") {
                                      e.preventDefault();
                                      setEditingCell(null);
                                    }
                                  }}
                                  className="rounded-[2px] border border-primary bg-surface-sunken px-1.5 py-0.5 text-base font-medium text-ink focus:outline-none"
                                >
                                  <option value="">—</option>
                                  {field.options.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              ) : field.type === "boolean" ? (
                                <select
                                  autoFocus
                                  data-testid={`inline-edit-${field.key}-${f.id}`}
                                  value={editingCell.draft === "true" ? "true" : "false"}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setEditingCell((prev) =>
                                      prev ? { ...prev, draft: next } : null,
                                    );
                                    void commitInlineEdit(f, field.key, next, field.type);
                                  }}
                                  onBlur={() => setEditingCell(null)}
                                  className="rounded-[2px] border border-primary bg-surface-sunken px-1.5 py-0.5 text-base font-medium text-ink focus:outline-none"
                                >
                                  <option value="true">✓</option>
                                  <option value="false">✕</option>
                                </select>
                              ) : (
                                <input
                                  type={field.type === "date" ? "date" : "text"}
                                  inputMode={
                                    field.type === "number"
                                      ? "decimal"
                                      : field.type === "integer"
                                        ? "numeric"
                                        : undefined
                                  }
                                  autoFocus
                                  data-testid={`inline-edit-${field.key}-${f.id}`}
                                  value={editingCell.draft}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    setEditingCell((prev) =>
                                      prev ? { ...prev, draft: e.target.value } : null,
                                    )
                                  }
                                  onBlur={() =>
                                    void commitInlineEdit(
                                      f,
                                      field.key,
                                      editingCell.draft,
                                      field.type,
                                    )
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      void commitInlineEdit(
                                        f,
                                        field.key,
                                        editingCell.draft,
                                        field.type,
                                      );
                                    } else if (e.key === "Escape") {
                                      e.preventDefault();
                                      setEditingCell(null);
                                    }
                                  }}
                                  className="w-32 rounded-[2px] border border-primary bg-surface-sunken px-1.5 py-0.5 text-base font-medium text-ink focus:outline-none"
                                />
                              )
                            ) : (
                              <span
                                title={cellEditable ? t("layers.table.inlineEditHint") : undefined}
                                className={
                                  cellEditable
                                    ? "inline-block rounded-[2px] px-1 -mx-1 hover:bg-surface-sunken hover:ring-1 hover:ring-primary/40"
                                    : undefined
                                }
                              >
                                {rawVal === undefined || rawVal === null ? "—" : String(rawVal)}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-2.5 py-2 text-ink-faint tabular-nums">
                        {f.updatedAt ? formatGisDate(f.updatedAt, i18n.language) : "—"}
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td
                      colSpan={6 + schemaFields.slice(0, 6).length + (canEdit ? 1 : 0)}
                      className="p-6 text-center text-ink-muted"
                    >
                      {t("map.emptyFeatures")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
