import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Download,
  FolderInput,
  Globe,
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
import { formatGisDate, gisNumberLocale } from "@damascus/ui";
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
}

type SortKey = "name" | "layer" | "type" | "area" | "updatedAt" | `prop:${string}`;
type DrawerSize = "compact" | "tall";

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
}: AttributeTableDrawerProps) {
  const { t, i18n } = useTranslation();
  const isArabic = i18n.language.startsWith("ar");
  const [size, setSize] = useState<DrawerSize>("compact");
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

  const layerById = useMemo(() => new Map(layers.map((l) => [l.id, l])), [layers]);
  const selectedLayerObj = layerFilter !== "all" ? layerById.get(layerFilter) : undefined;
  const schemaFields = selectedLayerObj?.fieldSchema ?? [];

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
      aria-label={t("tools.table")}
      data-testid="attribute-table-drawer"
      className={`gis-no-print solid-panel pointer-events-auto fixed bottom-0 start-0 end-0 z-30 flex flex-col border-t border-line bg-surface-elevated shadow-2xl dark:shadow-none transition-[height] duration-200 md:absolute ${
        minimized
          ? "h-11"
          : size === "tall"
            ? "h-[60vh] max-h-[560px]"
            : "h-[38vh] min-h-[240px] max-h-[360px]"
      }`}
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 bg-surface">
        <div className="flex items-center gap-1.5 text-sm font-bold text-ink">
          <Table className="size-4 text-primary" aria-hidden="true" />
          <span>{t("tools.table")}</span>
          <span className="rounded-full border border-line bg-surface-elevated px-2 py-0.5 font-mono text-xs font-bold text-ink-muted">
            {summary.count}
          </span>
        </div>

        {/* Summary pills */}
        <div className="hidden sm:flex items-center gap-2 text-xs text-ink-muted">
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
              <select
                aria-label={t("map.layer")}
                value={layerFilter}
                onChange={(e) => {
                  setLayerFilter(e.target.value);
                  setCheckedIds([]);
                }}
                className="max-w-36 rounded-lg border border-line bg-surface-sunken px-2 py-1 text-sm font-medium text-ink"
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
                  className="w-40 rounded-lg border border-line bg-surface-sunken ps-8 pe-2 py-1 text-sm font-medium text-ink placeholder:text-ink-faint focus:border-primary focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filtered.length === 0}
                title={t("layers.exportCsv")}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40"
              >
                <Download className="size-3.5 text-primary" aria-hidden="true" />
                <span className="hidden md:inline">{t("layers.exportCsv")}</span>
              </button>

              <button
                type="button"
                onClick={() => setSize((s) => (s === "compact" ? "tall" : "compact"))}
                title={t(
                  size === "compact" ? "layers.table.expandHeight" : "layers.table.compactHeight",
                )}
                aria-label={t(
                  size === "compact" ? "layers.table.expandHeight" : "layers.table.compactHeight",
                )}
                className="rounded-lg p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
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
            className="rounded-lg p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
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
            className="rounded-lg p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {!minimized && (
        <>
          {/* Mobile search + summary row */}
          <div className="flex sm:hidden items-center justify-between gap-2 border-b border-line/60 px-3 py-1.5 bg-surface/60">
            <div className="relative flex-1">
              <Search className="size-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("map.search")}
                className="w-full rounded-lg border border-line bg-surface-sunken ps-8 pe-2 py-1 text-sm font-medium text-ink"
              />
            </div>
            <span className="shrink-0 text-xs text-ink-muted">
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
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface"
              >
                <FolderInput className="size-3.5" aria-hidden="true" />
                {t("layers.bulk.moveToLayer")}
              </button>

              <button
                type="button"
                disabled={busy || batchBusy}
                onClick={() => setBatchAction((a) => (a === "update" ? "none" : "update"))}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface"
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
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface"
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
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-elevated px-2.5 py-1 text-sm font-bold text-ink hover:bg-surface"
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
                className="inline-flex items-center gap-1 rounded-lg border border-danger bg-surface-elevated px-2.5 py-1 text-sm font-bold text-danger hover:bg-danger-subtle"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                {t("layers.bulk.delete")}
              </button>

              {batchAction === "move" && (
                <div className="flex items-center gap-1.5 w-full sm:w-auto sm:ms-auto">
                  <select
                    value={targetLayerId}
                    onChange={(e) => setTargetLayerId(e.target.value)}
                    className="rounded-lg border border-line bg-surface-sunken px-2 py-1 text-sm font-medium text-ink"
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
                    className="rounded-lg bg-primary px-3 py-1 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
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
                    className="w-28 rounded-lg border border-line bg-surface-sunken px-2 py-1 text-sm text-ink"
                  />
                  <input
                    type="text"
                    value={fieldValue}
                    onChange={(e) => setFieldValue(e.target.value)}
                    placeholder={t("tools.propertyValue")}
                    className="w-28 rounded-lg border border-line bg-surface-sunken px-2 py-1 text-sm text-ink"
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
                    className="rounded-lg bg-primary px-3 py-1 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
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
                      <td className="px-2.5 py-2 font-bold text-ink">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ background: layer?.color ?? "#037E87" }}
                            aria-hidden="true"
                          />
                          <span className="truncate max-w-44">
                            {String(f.properties.name || t("map.unnamed"))}
                          </span>
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-ink-muted">
                        {layer ? layerName(layer.name, t) : "—"}
                      </td>
                      <td className="px-2.5 py-2 text-ink-muted">
                        {t(`map.kinds.${f.geometry.type}`, { defaultValue: f.geometry.type })}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-xs text-ink-muted tabular-nums">
                        {metrics && metrics.areaSqM > 0
                          ? `${numFmt.format(metrics.areaSqM)} ${t("tools.squareMeters")}`
                          : metrics && metrics.lengthMeters > 0
                            ? `${numFmt.format(metrics.lengthMeters)} ${t("tools.meters")}`
                            : "—"}
                      </td>
                      {schemaFields.slice(0, 6).map((field) => (
                        <td key={field.key} className="px-2.5 py-2 text-ink">
                          {f.properties[field.key] === undefined || f.properties[field.key] === null
                            ? "—"
                            : String(f.properties[field.key])}
                        </td>
                      ))}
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
