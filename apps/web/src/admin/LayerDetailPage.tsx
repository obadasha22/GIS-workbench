import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderInput,
  Globe,
  History,
  Lock,
  Map as MapIcon,
  Pencil,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Trash2,
  X,
} from "lucide-react";
import {
  type BatchFeatureMutation,
  type GisHistoryEntry,
  type LayerCatalog,
  type MapFeature,
} from "@damascus/shared";
import { RequireAccess } from "./AdminLayout";
import { useCan, useSession } from "./session";
import { createGisLayersClient, GisLayersError } from "./data/gis-layers";
import {
  featuresToCsv,
  validateDraftAgainstSchema,
  type ScalarPropertyValue,
} from "../lib/field-schema";
import { downloadFile } from "../map/spatial";
import { Button, FormMessage, StatusBadge } from "./ui";
import LayerSettingsDrawer from "./LayerSettingsDrawer";
import SchemaFieldsForm from "../components/SchemaFieldsForm";
import ConflictResolverModal, {
  buildConflictDiff,
  type ConflictDiffRow,
} from "../components/ConflictResolverModal";

const PAGE_LIMIT = 50;

export default function LayerDetailPage() {
  return (
    <RequireAccess page="layers">
      <LayerFeatureManager />
    </RequireAccess>
  );
}

function LayerFeatureManager() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const isArabic = i18n.language.startsWith("ar");
  const { user } = useSession();
  const canEdit = useCan("editor");
  const canPublish = useCan("supervisor");

  const client = useMemo(
    () =>
      createGisLayersClient({
        role: canEdit ? "editor" : "viewer",
        canPublish,
        actorId: user?.id ?? "sample-user",
      }),
    [canEdit, canPublish, user?.id],
  );

  const [catalog, setCatalog] = useState<LayerCatalog | null>(null);
  const [features, setFeatures] = useState<MapFeature[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [cursorStack, setCursorStack] = useState<(string | undefined)[]>([undefined]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sort, setSort] = useState<"name" | "updated_at" | "id">("updated_at");
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchPanel, setBatchPanel] = useState<"none" | "move" | "update">("none");
  const [moveTargetId, setMoveTargetId] = useState("");
  const [bulkKey, setBulkKey] = useState("");
  const [bulkVal, setBulkVal] = useState("");

  // Inline editor state
  const [editing, setEditing] = useState<{
    feature: MapFeature;
    properties: Record<string, ScalarPropertyValue>;
    published: boolean;
  } | null>(null);

  // Conflict resolver state
  const [conflict, setConflict] = useState<{
    serverFeature: MapFeature;
    rows: ConflictDiffRow[];
  } | null>(null);

  // Per-feature history modal
  const [historyModal, setHistoryModal] = useState<{
    feature: MapFeature;
    entries: GisHistoryEntry[];
    loading: boolean;
  } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      setCursorStack([undefined]);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const currentCursor = cursorStack[cursorStack.length - 1];

  const loadCatalog = useCallback(async () => {
    try {
      const next = await client.getCatalog();
      setCatalog(next);
    } catch {
      // Handled by feature load error below.
    }
  }, [client]);

  const loadFeatures = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const page = await client.listFeatures({
        layerId: id,
        q: debouncedQuery || undefined,
        sort,
        dir,
        limit: PAGE_LIMIT,
        cursor: currentCursor,
      });
      setFeatures(page.features);
      setTotal(page.total);
      setNextCursor(page.nextCursor);
      setSelectedIds([]);
    } catch (err) {
      const code = err instanceof GisLayersError ? err.code : "storage_unavailable";
      setMessage({
        tone: "error",
        text: t(`admin.errors.${code}`, { defaultValue: t("admin.errors.storage_unavailable") }),
      });
    } finally {
      setLoading(false);
    }
  }, [client, id, debouncedQuery, sort, dir, currentCursor, t]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    void loadFeatures();
  }, [loadFeatures]);

  const layer = catalog?.layers.find((l) => l.id === id) ?? null;
  const allLayers = catalog?.layers ?? [];
  const groups = catalog?.groups ?? [];
  const fieldSchema = layer?.fieldSchema ?? [];
  const canEditLayer = canEdit && (!layer?.locked || canPublish);

  function showError(err: unknown) {
    const code = err instanceof GisLayersError ? err.code : "storage_unavailable";
    setMessage({
      tone: "error",
      text: t(`admin.errors.${code}`, { defaultValue: t("admin.errors.storage_unavailable") }),
    });
  }

  function toggleSort(nextSort: "name" | "updated_at" | "id") {
    setCursorStack([undefined]);
    if (sort === nextSort) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSort(nextSort);
      setDir(nextSort === "updated_at" ? "desc" : "asc");
    }
  }

  function startInlineEdit(feature: MapFeature) {
    setEditing({
      feature,
      properties: { ...feature.properties },
      published: Boolean(feature.published),
    });
    setConflict(null);
    setMessage(null);
  }

  async function saveInlineEdit(overrideVersion?: number) {
    if (!editing || !layer) return;
    const validation = validateDraftAgainstSchema(
      editing.properties,
      fieldSchema,
      Boolean(layer.strictSchema),
    );
    if (!validation.valid) {
      setMessage({ tone: "error", text: t("layers.validation.strictBlocked") });
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      const saved = await client.saveFeature(editing.feature.id, {
        layerId: editing.feature.layerId,
        geometry: editing.feature.geometry,
        properties: editing.properties,
        ...(canPublish ? { published: editing.published } : {}),
        ...(editing.feature.style !== undefined ? { style: editing.feature.style } : {}),
        ...(editing.feature.basemapSourceId !== undefined
          ? { basemapSourceId: editing.feature.basemapSourceId }
          : {}),
        ...(editing.feature.linkedParcelId !== undefined
          ? { linkedParcelId: editing.feature.linkedParcelId }
          : {}),
        version: overrideVersion ?? editing.feature.version,
      });
      setFeatures((prev) => prev.map((f) => (f.id === saved.id ? saved : f)));
      setEditing(null);
      setConflict(null);
      setMessage({ tone: "ok", text: t("layers.detail.featureSaved") });
    } catch (err) {
      if (err instanceof GisLayersError && err.code === "conflict") {
        try {
          const fresh = await client.listFeatures({ layerId: layer.id, limit: 500 });
          const serverFeature = fresh.features.find((f) => f.id === editing.feature.id);
          if (serverFeature) {
            const labels: Record<string, string> = {
              name: t("map.name"),
              notes: t("map.notes"),
              ...Object.fromEntries(
                fieldSchema.map((f) => [f.key, isArabic ? f.labelAr : f.labelEn]),
              ),
            };
            const rows = buildConflictDiff(editing.properties, serverFeature.properties, labels);
            setConflict({ serverFeature, rows });
            return;
          }
        } catch {
          // Fall through to generic conflict notice.
        }
      }
      showError(err);
    } finally {
      setBusy(false);
    }
  }

  async function runBatch(mutation: BatchFeatureMutation) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await client.batchMutateFeatures(mutation);
      setMessage({
        tone: "ok",
        text: t("layers.bulk.done", { count: res.updated }),
      });
      setBatchPanel("none");
      setBulkKey("");
      setBulkVal("");
      await Promise.all([loadFeatures(), loadCatalog()]);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  }

  async function openHistory(feature: MapFeature) {
    setHistoryModal({ feature, entries: [], loading: true });
    try {
      const entries = await client.getHistory({
        entityType: "feature",
        entityId: feature.id,
        limit: 50,
      });
      setHistoryModal({ feature, entries, loading: false });
    } catch {
      setHistoryModal({ feature, entries: [], loading: false });
    }
  }

  async function handleRestoreFeature(entry: GisHistoryEntry) {
    if (!window.confirm(t("layers.history.restoreConfirm", { version: entry.version }))) return;
    setBusy(true);
    setMessage(null);
    try {
      await client.restoreHistory(entry.id);
      setHistoryModal(null);
      setMessage({ tone: "ok", text: t("layers.history.restored") });
      await loadFeatures();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  }

  function exportFilteredGeoJson() {
    const fc = {
      type: "FeatureCollection",
      features: features.map((f) => ({
        type: "Feature",
        id: f.id,
        geometry: f.geometry,
        properties: { ...f.properties, layerId: f.layerId, layerName: layer?.name ?? "" },
      })),
    };
    const slug = (layer?.name || "layer").replace(/[^\w\u0600-\u06FF-]+/g, "-");
    downloadFile(`${slug}.geojson`, JSON.stringify(fc, null, 2), "application/geo+json");
  }

  function exportFilteredCsv() {
    const csv = featuresToCsv(features, fieldSchema);
    const slug = (layer?.name || "layer").replace(/[^\w\u0600-\u06FF-]+/g, "-");
    downloadFile(`${slug}.csv`, csv, "text/csv;charset=utf-8");
  }

  function toggleRow(fid: string) {
    setSelectedIds((prev) => (prev.includes(fid) ? prev.filter((x) => x !== fid) : [...prev, fid]));
  }

  function toggleAllRows() {
    if (selectedIds.length === features.length && features.length > 0) setSelectedIds([]);
    else setSelectedIds(features.map((f) => f.id));
  }

  const pageNum = cursorStack.length;
  const SortIcon = ({ col }: { col: "name" | "updated_at" | "id" }) =>
    sort === col ? (
      dir === "asc" ? (
        <ArrowUp className="inline size-3 ms-0.5" aria-hidden="true" />
      ) : (
        <ArrowDown className="inline size-3 ms-0.5" aria-hidden="true" />
      )
    ) : null;

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      {/* Breadcrumb & Header */}
      <div className="space-y-2">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-ink-muted">
          <Link to="/admin/layers" className="hover:text-primary hover:underline">
            {t("admin.nav.layers")}
          </Link>
          <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
          <span className="truncate font-semibold text-ink">{layer?.name ?? id}</span>
        </nav>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {layer && (
                <span
                  className="size-3.5 rounded-full border border-line"
                  style={{ background: layer.color }}
                  aria-hidden="true"
                />
              )}
              <h1 className="text-lg font-bold text-ink">{layer?.name ?? t("admin.loading")}</h1>
              {layer && <StatusBadge status={layer.reviewStatus} />}
              {layer?.published && <StatusBadge status="published" />}
              {layer?.locked && (
                <span className="inline-flex items-center gap-1 rounded-full bg-warn-subtle px-2 py-0.5 text-[11px] font-medium text-warn">
                  <Lock className="size-3" aria-hidden="true" />
                  {t("layers.badges.locked")}
                </span>
              )}
            </div>
            {layer && (
              <p className="text-xs text-ink-muted">
                {t(`map.layerKind.${layer.kind}`, { defaultValue: layer.kind })} ·{" "}
                <span className="font-mono">{layer.crsSource ?? "EPSG:4326"}</span> ·{" "}
                {t("layers.detail.featureCount", { count: total })}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {id && (
              <Link
                to={`/admin/map?layer=${encodeURIComponent(id)}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-elevated px-3 py-2 text-xs font-medium text-ink hover:bg-surface"
              >
                <MapIcon className="size-4 text-primary" aria-hidden="true" />
                {t("layers.actions.openOnMap")}
              </Link>
            )}
            {layer && (
              <Button onClick={() => setSettingsOpen(true)} className="text-xs">
                <Settings2 className="size-4" aria-hidden="true" />
                {t("layers.actions.settings")}
              </Button>
            )}
            <Button
              onClick={exportFilteredGeoJson}
              disabled={features.length === 0}
              className="text-xs"
            >
              <Download className="size-4 text-primary" aria-hidden="true" />
              {t("map.export")}
            </Button>
            <Button
              onClick={exportFilteredCsv}
              disabled={features.length === 0}
              className="text-xs"
            >
              <Download className="size-4 text-primary" aria-hidden="true" />
              {t("layers.exportCsv")}
            </Button>
          </div>
        </div>
      </div>

      {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}

      {/* Search & Bulk Action Toolbar */}
      <div className="rounded-2xl border border-line bg-surface-elevated p-3 space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="size-4 absolute start-3 top-1/2 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("map.search")}
              className="w-full rounded-lg border border-line bg-surface ps-9 pe-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 text-xs text-ink-muted">
            <span>
              {t("layers.detail.showing", {
                shown: features.length,
                total,
                page: pageNum,
              })}
            </span>
          </div>
        </div>

        {/* Multi-select Bulk Bar */}
        {canEditLayer && selectedIds.length > 0 && (
          <div
            data-testid="detail-batch-bar"
            className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-subtle/50 p-2.5 text-xs"
          >
            <span className="font-semibold text-primary">
              {t("layers.bulk.selected", { count: selectedIds.length })}
            </span>

            <Button
              disabled={busy}
              onClick={() => setBatchPanel((p) => (p === "move" ? "none" : "move"))}
              className="py-1 px-2.5 text-xs"
            >
              <FolderInput className="size-3.5" aria-hidden="true" />
              {t("layers.bulk.moveToLayer")}
            </Button>

            <Button
              disabled={busy}
              onClick={() => setBatchPanel((p) => (p === "update" ? "none" : "update"))}
              className="py-1 px-2.5 text-xs"
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              {t("layers.bulk.updateField")}
            </Button>

            {canPublish && (
              <>
                <Button
                  disabled={busy}
                  onClick={() =>
                    void runBatch({ action: "set_published", ids: selectedIds, published: true })
                  }
                  className="py-1 px-2.5 text-xs"
                >
                  <Globe className="size-3.5 text-primary" aria-hidden="true" />
                  {t("layers.bulk.publish")}
                </Button>
                <Button
                  disabled={busy}
                  onClick={() =>
                    void runBatch({ action: "set_published", ids: selectedIds, published: false })
                  }
                  className="py-1 px-2.5 text-xs"
                >
                  {t("layers.bulk.unpublish")}
                </Button>
              </>
            )}

            <Button
              tone="danger"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(t("layers.bulk.deleteConfirm", { count: selectedIds.length })))
                  return;
                void runBatch({ action: "delete", ids: selectedIds });
              }}
              className="py-1 px-2.5 text-xs"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              {t("layers.bulk.delete")}
            </Button>

            {batchPanel === "move" && (
              <div className="flex w-full flex-wrap items-center gap-2 pt-2 border-t border-primary/20">
                <select
                  value={moveTargetId}
                  onChange={(e) => setMoveTargetId(e.target.value)}
                  className="rounded-lg border border-line bg-surface-elevated px-2.5 py-1.5 text-xs text-ink"
                >
                  <option value="">{t("layers.bulk.chooseLayer")}</option>
                  {allLayers
                    .filter((l) => l.id !== id)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                </select>
                <Button
                  tone="primary"
                  disabled={!moveTargetId || busy}
                  onClick={() =>
                    void runBatch({
                      action: "move_layer",
                      ids: selectedIds,
                      layerId: moveTargetId,
                    })
                  }
                  className="py-1.5 px-3 text-xs"
                >
                  {t("layers.bulk.apply")}
                </Button>
              </div>
            )}

            {batchPanel === "update" && (
              <div className="flex w-full flex-wrap items-center gap-2 pt-2 border-t border-primary/20">
                <input
                  type="text"
                  list="schema-field-keys"
                  value={bulkKey}
                  onChange={(e) => setBulkKey(e.target.value)}
                  placeholder={t("tools.propertyKey")}
                  className="rounded-lg border border-line bg-surface-elevated px-2.5 py-1.5 text-xs text-ink"
                />
                <datalist id="schema-field-keys">
                  {fieldSchema.map((f) => (
                    <option key={f.key} value={f.key} />
                  ))}
                </datalist>
                <input
                  type="text"
                  value={bulkVal}
                  onChange={(e) => setBulkVal(e.target.value)}
                  placeholder={t("tools.propertyValue")}
                  className="rounded-lg border border-line bg-surface-elevated px-2.5 py-1.5 text-xs text-ink"
                />
                <Button
                  tone="primary"
                  disabled={!bulkKey.trim() || busy}
                  onClick={() =>
                    void runBatch({
                      action: "update_properties",
                      ids: selectedIds,
                      set: { [bulkKey.trim()]: bulkVal },
                    })
                  }
                  className="py-1.5 px-3 text-xs"
                >
                  {t("layers.bulk.apply")}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Inline Editor Card */}
      {editing && (
        <section
          data-testid="inline-feature-editor"
          className="rounded-2xl border-2 border-primary/50 bg-surface-elevated p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
            <h2 className="text-sm font-bold text-ink">
              {t("map.editFeature")}: {String(editing.properties.name || t("map.unnamed"))}
            </h2>
            <button
              type="button"
              onClick={() => setEditing(null)}
              aria-label={t("admin.close")}
              className="rounded-lg p-1 text-ink-muted hover:bg-surface"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-ink-muted">
              <span className="mb-1 block">{t("map.name")}</span>
              <input
                type="text"
                value={String(editing.properties.name ?? "")}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    properties: { ...editing.properties, name: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
              />
            </label>
            <label className="block text-xs font-medium text-ink-muted">
              <span className="mb-1 block">{t("map.notes")}</span>
              <input
                type="text"
                value={String(editing.properties.notes ?? "")}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    properties: { ...editing.properties, notes: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
              />
            </label>
          </div>

          <SchemaFieldsForm
            fieldSchema={fieldSchema}
            strictSchema={Boolean(layer?.strictSchema)}
            properties={editing.properties}
            disabled={busy}
            onChange={(nextProps) => setEditing({ ...editing, properties: nextProps })}
          />

          {canPublish && (
            <label className="flex items-center gap-2 text-xs text-ink">
              <input
                type="checkbox"
                checked={editing.published}
                onChange={(e) => setEditing({ ...editing, published: e.target.checked })}
                className="accent-primary"
              />
              <span>{t("map.published")}</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            <Button onClick={() => setEditing(null)} disabled={busy}>
              {t("admin.cancel")}
            </Button>
            <Button tone="primary" onClick={() => void saveInlineEdit()} disabled={busy}>
              <Save className="size-4" aria-hidden="true" />
              {t(busy ? "admin.saving" : "admin.save")}
            </Button>
          </div>
        </section>
      )}

      {/* Feature Table (Desktop) + Stacked Cards (375px Mobile) */}
      <section className="overflow-hidden rounded-2xl border border-line bg-surface-elevated">
        {loading ? (
          <p className="p-6 text-center text-sm text-ink-muted">{t("admin.loading")}</p>
        ) : features.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-muted">{t("map.emptyFeatures")}</p>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full border-collapse text-start text-xs">
                <thead className="border-b border-line bg-surface text-ink-muted">
                  <tr>
                    {canEditLayer && (
                      <th className="w-10 px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          aria-label={t("layers.bulk.selectAll")}
                          checked={selectedIds.length === features.length && features.length > 0}
                          onChange={toggleAllRows}
                          className="accent-primary"
                        />
                      </th>
                    )}
                    <th className="px-3 py-2.5 font-semibold">
                      <button
                        type="button"
                        onClick={() => toggleSort("name")}
                        className="hover:text-ink"
                      >
                        {t("map.name")}
                        <SortIcon col="name" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5 font-semibold">{t("layers.table.geometry")}</th>
                    {fieldSchema.map((field) => (
                      <th key={field.key} className="px-3 py-2.5 font-semibold">
                        {isArabic ? field.labelAr : field.labelEn}
                      </th>
                    ))}
                    <th className="px-3 py-2.5 font-semibold">{t("admin.users.status")}</th>
                    <th className="px-3 py-2.5 font-semibold">
                      <button
                        type="button"
                        onClick={() => toggleSort("updated_at")}
                        className="hover:text-ink"
                      >
                        {t("layers.updatedAt")}
                        <SortIcon col="updated_at" />
                      </button>
                    </th>
                    <th className="px-3 py-2.5 font-semibold text-end">
                      {t("admin.users.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {features.map((f) => (
                    <tr key={f.id} className="hover:bg-surface/60">
                      {canEditLayer && (
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(f.id)}
                            onChange={() => toggleRow(f.id)}
                            aria-label={String(f.properties.name ?? f.id)}
                            className="accent-primary"
                          />
                        </td>
                      )}
                      <td className="px-3 py-2.5 font-medium text-ink">
                        {String(f.properties.name || t("map.unnamed"))}
                      </td>
                      <td className="px-3 py-2.5 text-ink-muted">
                        {t(`map.kinds.${f.geometry.type}`, { defaultValue: f.geometry.type })}
                      </td>
                      {fieldSchema.map((field) => (
                        <td key={field.key} className="px-3 py-2.5 text-ink">
                          {f.properties[field.key] === undefined || f.properties[field.key] === null
                            ? "—"
                            : String(f.properties[field.key])}
                        </td>
                      ))}
                      <td className="px-3 py-2.5">
                        {f.published || layer?.published ? (
                          <StatusBadge status="published" />
                        ) : (
                          <StatusBadge status="draft" />
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-ink-muted tabular-nums">
                        {new Date(f.updatedAt).toLocaleDateString(i18n.language)}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            to={`/admin/map?layer=${encodeURIComponent(f.layerId)}&feature=${encodeURIComponent(f.id)}`}
                            className="rounded-lg border border-line bg-surface-elevated p-1.5 text-primary hover:bg-surface"
                            title={t("layers.actions.openOnMap")}
                          >
                            <MapIcon className="size-3.5" aria-hidden="true" />
                          </Link>
                          {canEditLayer && (
                            <button
                              type="button"
                              onClick={() => startInlineEdit(f)}
                              className="rounded-lg border border-line bg-surface-elevated p-1.5 text-ink hover:bg-surface"
                              title={t("map.edit")}
                            >
                              <Pencil className="size-3.5" aria-hidden="true" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void openHistory(f)}
                            className="rounded-lg border border-line bg-surface-elevated p-1.5 text-ink-muted hover:bg-surface hover:text-ink"
                            title={t("layers.settings.tabs.history")}
                          >
                            <History className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile 375px cards */}
            <div className="divide-y divide-line md:hidden">
              {features.map((f) => (
                <div key={f.id} className="space-y-2 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-start gap-2 min-w-0">
                      {canEditLayer && (
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(f.id)}
                          onChange={() => toggleRow(f.id)}
                          className="mt-0.5 accent-primary"
                        />
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-ink">
                          {String(f.properties.name || t("map.unnamed"))}
                        </span>
                        <span className="text-[11px] text-ink-muted">
                          {t(`map.kinds.${f.geometry.type}`, { defaultValue: f.geometry.type })} ·{" "}
                          {new Date(f.updatedAt).toLocaleDateString(i18n.language)}
                        </span>
                      </span>
                    </label>
                    <StatusBadge status={f.published || layer?.published ? "published" : "draft"} />
                  </div>

                  {fieldSchema.length > 0 && (
                    <dl className="grid grid-cols-2 gap-1.5 rounded-lg bg-surface p-2 text-[11px]">
                      {fieldSchema.slice(0, 6).map((field) => (
                        <div key={field.key} className="min-w-0">
                          <dt className="truncate text-ink-muted">
                            {isArabic ? field.labelAr : field.labelEn}
                          </dt>
                          <dd className="truncate font-medium text-ink">
                            {f.properties[field.key] === undefined ||
                            f.properties[field.key] === null
                              ? "—"
                              : String(f.properties[field.key])}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    <Link
                      to={`/admin/map?layer=${encodeURIComponent(f.layerId)}&feature=${encodeURIComponent(f.id)}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-elevated px-2.5 py-1 font-medium text-primary"
                    >
                      <MapIcon className="size-3.5" aria-hidden="true" />
                      {t("layers.actions.openOnMap")}
                    </Link>
                    {canEditLayer && (
                      <button
                        type="button"
                        onClick={() => startInlineEdit(f)}
                        className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-elevated px-2.5 py-1 font-medium text-ink"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                        {t("map.edit")}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void openHistory(f)}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-elevated px-2.5 py-1 font-medium text-ink-muted"
                    >
                      <History className="size-3.5" aria-hidden="true" />
                      {t("layers.settings.tabs.history")}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Cursor Pagination */}
            {(cursorStack.length > 1 || nextCursor) && (
              <div className="flex items-center justify-between border-t border-line bg-surface px-4 py-2.5 text-xs">
                <Button
                  disabled={cursorStack.length <= 1 || loading}
                  onClick={() => setCursorStack((s) => s.slice(0, -1))}
                  className="py-1.5 text-xs"
                >
                  <ChevronLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                  {t("tools.previous")}
                </Button>
                <span className="text-ink-muted">
                  {t("layers.detail.pageNumber", { page: pageNum })}
                </span>
                <Button
                  disabled={!nextCursor || loading}
                  onClick={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
                  className="py-1.5 text-xs"
                >
                  {t("tools.next")}
                  <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Layer Settings Drawer */}
      <LayerSettingsDrawer
        open={settingsOpen}
        layer={layer}
        groups={groups}
        client={client}
        canEdit={canEdit}
        canPublish={canPublish}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => {
          void loadCatalog();
        }}
      />

      {/* Per-Feature History Modal */}
      {historyModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="solid-panel flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line bg-surface-elevated shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="truncate text-sm font-bold text-ink">
                {t("layers.history.featureTitle", {
                  name: String(historyModal.feature.properties.name || t("map.unnamed")),
                })}
              </h2>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                aria-label={t("admin.close")}
                className="rounded-lg p-1 text-ink-muted hover:bg-surface"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {historyModal.loading ? (
                <p className="text-xs text-ink-muted">{t("admin.loading")}</p>
              ) : historyModal.entries.length === 0 ? (
                <p className="text-xs text-ink-muted">{t("layers.history.empty")}</p>
              ) : (
                historyModal.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface p-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full border border-line bg-surface-elevated px-2 py-0.5 font-mono text-[11px] font-semibold">
                          v{entry.version}
                        </span>
                        {entry.snapshot.deleted === true && (
                          <span className="rounded-full bg-danger-subtle px-2 py-0.5 text-[10px] font-medium text-danger">
                            {t("layers.history.deleted")}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-ink-muted">
                        {entry.actorId} · {new Date(entry.createdAt).toLocaleString(i18n.language)}
                      </p>
                    </div>
                    {canEditLayer && (!layer?.published || canPublish) && (
                      <Button
                        disabled={busy}
                        onClick={() => void handleRestoreFeature(entry)}
                        className="py-1 px-2.5 text-xs"
                      >
                        <RotateCcw className="size-3.5" aria-hidden="true" />
                        {t("layers.history.restore")}
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Conflict Resolver Modal */}
      {conflict && editing && (
        <ConflictResolverModal
          title={t("layers.conflict.featureTitle")}
          entityName={String(editing.properties.name || t("map.unnamed"))}
          localVersion={editing.feature.version}
          serverVersion={conflict.serverFeature.version}
          rows={conflict.rows}
          busy={busy}
          onReloadServer={() => {
            setFeatures((prev) =>
              prev.map((f) => (f.id === conflict.serverFeature.id ? conflict.serverFeature : f)),
            );
            setEditing({
              feature: conflict.serverFeature,
              properties: { ...conflict.serverFeature.properties },
              published: Boolean(conflict.serverFeature.published),
            });
            setConflict(null);
          }}
          onForceSave={() => void saveInlineEdit(conflict.serverFeature.version)}
          onClose={() => setConflict(null)}
        />
      )}
    </div>
  );
}
