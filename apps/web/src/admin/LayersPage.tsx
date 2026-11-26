import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import {
  ArrowDown,
  ArrowUp,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  FolderPlus,
  Globe,
  Layers as LayersIcon,
  Lock,
  Map as MapIcon,
  MessageSquareWarning,
  Pencil,
  Plus,
  Route,
  Search,
  Send,
  Settings2,
  Shapes,
  ShieldCheck,
  Table2,
  Trash2,
  Unlock,
} from "lucide-react";
import {
  MAP_LAYER_KINDS,
  type Layer,
  type LayerCatalog,
  type LayerCatalogItem,
  type LayerGroup,
  type MapLayerKind,
} from "@damascus/shared";
import { formatGisDate, gisNumberLocale } from "@damascus/ui";
import { RequireAccess } from "./AdminLayout";
import { useCan, useSession } from "./session";
import { createGisLayersClient, GisLayersError } from "./data/gis-layers";
import { Button, Field, FormMessage, inputClass, StatusBadge } from "./ui";
import LayerSettingsDrawer from "./LayerSettingsDrawer";

type StatusFilter = "all" | "published" | "draft" | "in_review" | "changes_requested" | "locked";

export default function LayersPage() {
  return (
    <RequireAccess page="layers">
      <LayersConsole />
    </RequireAccess>
  );
}

function KindIcon({ kind, color }: { kind: MapLayerKind; color: string }) {
  const props = { className: "size-4 shrink-0", style: { color }, "aria-hidden": true as const };
  switch (kind) {
    case "buildings":
      return <Building2 {...props} />;
    case "areas":
      return <Shapes {...props} />;
    case "routes":
      return <Route {...props} />;
    case "zoning":
      return <MapIcon {...props} />;
    default:
      return <LayersIcon {...props} />;
  }
}

function LayersConsole() {
  const { t, i18n } = useTranslation();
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
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [kindFilter, setKindFilter] = useState<MapLayerKind | "all">("all");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Settings drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingLayer, setEditingLayer] = useState<Layer | null>(null);
  const [newLayerGroupId, setNewLayerGroupId] = useState<string | null>(null);

  // Folder modal state
  const [folderModal, setFolderModal] = useState<{
    id: string;
    version: number;
    name: string;
    zIndex: number;
    published: boolean;
  } | null>(null);

  // Duplicate layer modal state
  const [duplicateModal, setDuplicateModal] = useState<{
    layer: LayerCatalogItem;
    name: string;
    copyFeatures: boolean;
  } | null>(null);

  // Request changes modal state
  const [changesModal, setChangesModal] = useState<{
    layer: LayerCatalogItem;
    note: string;
  } | null>(null);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const next = await client.getCatalog();
      setCatalog(next);
    } catch (err) {
      const code = err instanceof GisLayersError ? err.code : "storage_unavailable";
      setMessage({
        tone: "error",
        text: t(`admin.errors.${code}`, { defaultValue: t("admin.errors.storage_unavailable") }),
      });
    } finally {
      setLoading(false);
    }
  }, [client, t]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const groups = catalog?.groups ?? [];
  const allLayers = catalog?.layers ?? [];

  const filteredLayers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allLayers.filter((layer) => {
      if (kindFilter !== "all" && layer.kind !== kindFilter) return false;
      if (statusFilter === "published" && !layer.published) return false;
      if (statusFilter === "draft" && layer.reviewStatus !== "draft") return false;
      if (statusFilter === "in_review" && layer.reviewStatus !== "in_review") return false;
      if (statusFilter === "changes_requested" && layer.reviewStatus !== "changes_requested")
        return false;
      if (statusFilter === "locked" && !layer.locked) return false;
      if (q) {
        const hay =
          `${layer.name} ${layer.description ?? ""} ${layer.crsSource ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allLayers, query, statusFilter, kindFilter]);

  const counts = useMemo(
    () => ({
      all: allLayers.length,
      published: allLayers.filter((l) => l.published).length,
      draft: allLayers.filter((l) => l.reviewStatus === "draft").length,
      in_review: allLayers.filter((l) => l.reviewStatus === "in_review").length,
      changes_requested: allLayers.filter((l) => l.reviewStatus === "changes_requested").length,
      locked: allLayers.filter((l) => l.locked).length,
      features: allLayers.reduce((sum, l) => sum + l.featureCount, 0),
    }),
    [allLayers],
  );

  function showError(err: unknown) {
    const code = err instanceof GisLayersError ? err.code : "storage_unavailable";
    setMessage({
      tone: "error",
      text: t(`admin.errors.${code}`, { defaultValue: t("admin.errors.storage_unavailable") }),
    });
  }

  async function saveFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!folderModal || !folderModal.name.trim()) return;
    setBusyId(folderModal.id);
    setMessage(null);
    try {
      await client.saveGroup(folderModal.id, {
        name: folderModal.name.trim(),
        zIndex: folderModal.zIndex,
        published: folderModal.published,
        version: folderModal.version,
      });
      setFolderModal(null);
      setMessage({ tone: "ok", text: t("layers.folders.saved") });
      await loadCatalog();
    } catch (err) {
      showError(err);
    } finally {
      setBusyId(null);
    }
  }

  async function moveFolder(group: LayerGroup, delta: -1 | 1) {
    const idx = groups.findIndex((g) => g.id === group.id);
    const swap = groups[idx + delta];
    if (!swap) return;
    setBusyId(group.id);
    setMessage(null);
    try {
      const nextZ = swap.zIndex === group.zIndex ? group.zIndex + delta : swap.zIndex;
      await client.saveGroup(group.id, {
        name: group.name,
        projectId: group.projectId ?? null,
        zIndex: nextZ,
        published: group.published,
        version: group.version,
      });
      await loadCatalog();
    } catch (err) {
      showError(err);
    } finally {
      setBusyId(null);
    }
  }

  async function toggleFolderPublish(group: LayerGroup) {
    if (!canPublish) return;
    setBusyId(group.id);
    setMessage(null);
    try {
      await client.saveGroup(group.id, {
        name: group.name,
        projectId: group.projectId ?? null,
        zIndex: group.zIndex,
        published: !group.published,
        version: group.version,
      });
      await loadCatalog();
    } catch (err) {
      showError(err);
    } finally {
      setBusyId(null);
    }
  }

  async function deleteFolder(group: LayerGroup) {
    const childCount = allLayers.filter((l) => l.groupId === group.id).length;
    const confirmed = window.confirm(
      t(
        childCount > 0
          ? "layers.folders.deleteConfirmWithChildren"
          : "layers.folders.deleteConfirm",
        {
          name: group.name,
          count: childCount,
        },
      ),
    );
    if (!confirmed) return;
    const cascade =
      childCount > 0 &&
      window.confirm(t("layers.folders.deleteCascadePrompt", { count: childCount }));
    setBusyId(group.id);
    setMessage(null);
    try {
      await client.deleteGroup(group.id, group.version, cascade);
      setMessage({ tone: "ok", text: t("layers.folders.deleted") });
      await loadCatalog();
    } catch (err) {
      showError(err);
    } finally {
      setBusyId(null);
    }
  }

  async function patchLayerGovernance(
    layer: LayerCatalogItem,
    patch: Partial<Pick<Layer, "reviewStatus" | "reviewNote" | "published" | "locked">>,
    okText: string,
  ) {
    setBusyId(layer.id);
    setMessage(null);
    try {
      await client.saveLayer(layer.id, {
        name: layer.name,
        color: layer.color,
        kind: layer.kind,
        published: patch.published ?? layer.published,
        groupId: layer.groupId ?? null,
        zIndex: layer.zIndex,
        style: layer.style,
        crsSource: layer.crsSource ?? null,
        description: layer.description ?? null,
        fieldSchema: layer.fieldSchema,
        metadata: layer.metadata,
        locked: patch.locked ?? layer.locked,
        strictSchema: layer.strictSchema,
        minZoom: layer.minZoom ?? null,
        maxZoom: layer.maxZoom ?? null,
        reviewStatus: patch.reviewStatus ?? layer.reviewStatus,
        reviewNote: patch.reviewNote !== undefined ? patch.reviewNote : (layer.reviewNote ?? null),
        version: layer.version,
      });
      setMessage({ tone: "ok", text: okText });
      await loadCatalog();
    } catch (err) {
      showError(err);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDuplicateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!duplicateModal) return;
    setBusyId(duplicateModal.layer.id);
    setMessage(null);
    try {
      const res = await client.duplicateLayer(duplicateModal.layer.id, {
        name: duplicateModal.name.trim() || undefined,
        copyFeatures: duplicateModal.copyFeatures,
      });
      setDuplicateModal(null);
      setMessage({
        tone: "ok",
        text: t("layers.duplicated", { name: res.layer.name, count: res.featuresCopied }),
      });
      await loadCatalog();
    } catch (err) {
      showError(err);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteLayer(layer: LayerCatalogItem) {
    if (
      !window.confirm(t("layers.deleteConfirm", { name: layer.name, count: layer.featureCount }))
    ) {
      return;
    }
    setBusyId(layer.id);
    setMessage(null);
    try {
      await client.deleteLayer(layer.id, layer.version);
      setMessage({ tone: "ok", text: t("layers.deleted") });
      await loadCatalog();
    } catch (err) {
      showError(err);
    } finally {
      setBusyId(null);
    }
  }

  const filterPills: { key: StatusFilter; label: string; count: number }[] = [
    { key: "all", label: t("layers.filters.all"), count: counts.all },
    { key: "published", label: t("layers.filters.published"), count: counts.published },
    { key: "draft", label: t("layers.filters.draft"), count: counts.draft },
    { key: "in_review", label: t("layers.filters.inReview"), count: counts.in_review },
    {
      key: "changes_requested",
      label: t("layers.filters.changesRequested"),
      count: counts.changes_requested,
    },
    { key: "locked", label: t("layers.filters.locked"), count: counts.locked },
  ];

  const groupedSections: { group: LayerGroup | null; layers: LayerCatalogItem[] }[] = [
    ...groups.map((g) => ({
      group: g,
      layers: filteredLayers.filter((l) => l.groupId === g.id),
    })),
    {
      group: null,
      layers: filteredLayers.filter((l) => !l.groupId || !groups.some((g) => g.id === l.groupId)),
    },
  ];

  const numFmt = new Intl.NumberFormat(gisNumberLocale(i18n.language));

  function renderLayerActions(layer: LayerCatalogItem) {
    const busy = busyId === layer.id;
    const canModify = canEdit && (!layer.locked || canPublish);
    const canDelete = canEdit && ((!layer.published && !layer.locked) || canPublish);

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <Link
          to={`/admin/layers/${layer.id}`}
          className="inline-flex items-center gap-1 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1.5 text-sm font-bold text-ink hover:bg-surface"
        >
          <Table2 className="size-3.5 text-primary" aria-hidden="true" />
          <span>{t("layers.actions.manageFeatures")}</span>
        </Link>

        <Link
          to={`/admin/map?layer=${encodeURIComponent(layer.id)}`}
          className="inline-flex items-center gap-1 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1.5 text-sm font-bold text-ink hover:bg-surface"
          title={t("layers.actions.openOnMap")}
        >
          <MapIcon className="size-3.5 text-primary" aria-hidden="true" />
          <span className="hidden xl:inline">{t("layers.actions.openOnMap")}</span>
        </Link>

        <button
          type="button"
          onClick={() => {
            setEditingLayer(layer);
            setDrawerOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1.5 text-sm font-bold text-ink hover:bg-surface"
          title={t("layers.actions.settings")}
        >
          <Settings2 className="size-3.5" aria-hidden="true" />
          <span className="hidden xl:inline">{t("layers.actions.settings")}</span>
        </button>

        {canEdit && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              setDuplicateModal({
                layer,
                name: `${layer.name} (${t("tools.copy")})`,
                copyFeatures: false,
              })
            }
            className="inline-flex items-center gap-1 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1.5 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40"
            title={t("layers.actions.duplicate")}
          >
            <Copy className="size-3.5" aria-hidden="true" />
          </button>
        )}

        {canModify &&
          (layer.reviewStatus === "draft" || layer.reviewStatus === "changes_requested") && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void patchLayerGovernance(
                  layer,
                  { reviewStatus: "in_review" },
                  t("layers.governance.submittedForReview"),
                )
              }
              className="inline-flex items-center gap-1 rounded-[4px] border border-primary/40 bg-primary-subtle px-2.5 py-1.5 text-sm font-bold text-primary-strong hover:bg-primary/15 disabled:opacity-40"
            >
              <Send className="size-3.5 gis-icon-rtl" aria-hidden="true" />
              <span>{t("layers.actions.submitReview")}</span>
            </button>
          )}

        {canPublish && (
          <>
            {(!layer.published || layer.reviewStatus !== "approved") && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void patchLayerGovernance(
                    layer,
                    { reviewStatus: "approved", published: true, reviewNote: null },
                    t("layers.governance.approvedPublished"),
                  )
                }
                className="inline-flex items-center gap-1 rounded-[4px] bg-primary px-2.5 py-1.5 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
              >
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                <span>{t("layers.actions.approvePublish")}</span>
              </button>
            )}

            {layer.reviewStatus === "in_review" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setChangesModal({ layer, note: layer.reviewNote ?? "" })}
                className="inline-flex items-center gap-1 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1.5 text-sm font-bold text-warn hover:bg-warn-subtle disabled:opacity-40"
                title={t("layers.actions.requestChanges")}
              >
                <MessageSquareWarning className="size-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void patchLayerGovernance(
                  layer,
                  { locked: !layer.locked },
                  t(layer.locked ? "layers.governance.unlocked" : "layers.governance.locked"),
                )
              }
              className="inline-flex items-center gap-1 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1.5 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40"
              title={t(layer.locked ? "layers.actions.unlock" : "layers.actions.lock")}
            >
              {layer.locked ? (
                <Unlock className="size-3.5" aria-hidden="true" />
              ) : (
                <Lock className="size-3.5" aria-hidden="true" />
              )}
            </button>
          </>
        )}

        {canDelete && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDeleteLayer(layer)}
            className="inline-flex items-center gap-1 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1.5 text-sm font-bold text-danger hover:bg-danger-subtle disabled:opacity-40"
            title={t("map.deleteLayer")}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">{t("admin.nav.layers")}</h1>
          <p className="mt-0.5 text-base text-ink-muted">
            {t("layers.subtitle", {
              layers: numFmt.format(counts.all),
              features: numFmt.format(counts.features),
            })}
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() =>
                setFolderModal({
                  id: crypto.randomUUID(),
                  version: 0,
                  name: "",
                  zIndex: groups.length,
                  published: false,
                })
              }
            >
              <FolderPlus className="size-4" aria-hidden="true" />
              {t("layers.folders.new")}
            </Button>
            <Button
              tone="primary"
              onClick={() => {
                setEditingLayer(null);
                setNewLayerGroupId(null);
                setDrawerOpen(true);
              }}
            >
              <Plus className="size-4" aria-hidden="true" />
              {t("map.newLayer")}
            </Button>
          </div>
        )}
      </div>

      {!client.live && <FormMessage tone="ok">{t("admin.sampleData")}</FormMessage>}
      {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}

      {/* Search & Filter Controls */}
      <div className="rounded-[4px] border border-line bg-surface-elevated p-3 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="size-4 absolute start-3 top-1/2 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("layers.searchPlaceholder")}
              className="w-full rounded-[4px] border border-line bg-surface-sunken ps-9 pe-3 py-2 text-base font-medium text-ink placeholder:text-ink-faint focus:border-primary focus:outline-none"
            />
          </div>

          <select
            aria-label={t("map.layerKind.label")}
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as MapLayerKind | "all")}
            className="rounded-[4px] border border-line bg-surface-sunken px-3 py-2 text-base font-medium text-ink sm:w-48"
          >
            <option value="all">{t("layers.filters.allKinds")}</option>
            {MAP_LAYER_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`map.layerKind.${k}`, { defaultValue: k })}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {filterPills.map((pill) => {
            const active = statusFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => setStatusFilter(pill.key)}
                className={`inline-flex items-center gap-1.5 rounded-[2px] border px-3 py-1 text-sm font-bold transition-colors ${
                  active
                    ? "border-primary bg-primary-subtle text-primary-strong"
                    : "border-line bg-surface text-ink-muted hover:text-ink"
                }`}
              >
                <span>{pill.label}</span>
                <span className="font-mono text-sm">{numFmt.format(pill.count)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Collapsible Folder Sections */}
      {loading && !catalog ? (
        <p className="rounded-[4px] border border-line bg-surface-elevated p-6 text-center text-sm text-ink-muted">
          {t("admin.loading")}
        </p>
      ) : (
        <div className="space-y-4">
          {groupedSections.map(({ group, layers: sectionLayers }) => {
            const sectionId = group?.id ?? "__ungrouped__";
            // Hide empty ungrouped section when there are groups and filters don't need it
            if (!group && sectionLayers.length === 0 && groups.length > 0) return null;
            const collapsed = Boolean(collapsedGroups[sectionId]);
            const groupIdx = group ? groups.findIndex((g) => g.id === group.id) : -1;

            return (
              <section
                key={sectionId}
                className="overflow-hidden rounded-[4px] border border-line bg-surface-elevated"
              >
                {/* Section Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({ ...prev, [sectionId]: !collapsed }))
                    }
                    className="flex items-center gap-2 text-start text-sm font-bold text-ink"
                  >
                    {collapsed ? (
                      <ChevronRight className="size-4 text-ink-muted gis-icon-rtl" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="size-4 text-ink-muted" aria-hidden="true" />
                    )}
                    <Folder className="size-4 text-primary" aria-hidden="true" />
                    <span>{group ? group.name : t("layers.ungrouped")}</span>
                    <span className="rounded-[2px] border border-line bg-surface-elevated px-2 py-0.5 font-mono text-sm font-bold text-ink-muted">
                      {numFmt.format(sectionLayers.length)}
                    </span>
                    {group?.published && (
                      <span className="inline-flex items-center gap-1 rounded-[2px] bg-ok-subtle px-2.5 py-0.5 text-sm font-bold text-ok">
                        <Globe className="size-3.5" aria-hidden="true" />
                        {t("admin.status.published")}
                      </span>
                    )}
                  </button>

                  <div className="flex flex-wrap items-center gap-1">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLayer(null);
                          setNewLayerGroupId(group?.id ?? null);
                          setDrawerOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-[4px] border border-line bg-surface-elevated px-2.5 py-1.5 text-sm font-bold text-ink hover:bg-surface"
                      >
                        <Plus className="size-3.5 text-primary" aria-hidden="true" />
                        <span className="hidden sm:inline">{t("map.newLayer")}</span>
                      </button>
                    )}

                    {group && canEdit && (
                      <>
                        <button
                          type="button"
                          disabled={groupIdx <= 0 || busyId === group.id}
                          onClick={() => void moveFolder(group, -1)}
                          aria-label={t("layers.folders.moveUp")}
                          className="rounded-[4px] p-1.5 text-ink-muted hover:bg-surface-elevated disabled:opacity-30"
                        >
                          <ArrowUp className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={groupIdx === groups.length - 1 || busyId === group.id}
                          onClick={() => void moveFolder(group, 1)}
                          aria-label={t("layers.folders.moveDown")}
                          className="rounded-[4px] p-1.5 text-ink-muted hover:bg-surface-elevated disabled:opacity-30"
                        >
                          <ArrowDown className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setFolderModal({
                              id: group.id,
                              version: group.version,
                              name: group.name,
                              zIndex: group.zIndex,
                              published: group.published,
                            })
                          }
                          aria-label={t("layers.folders.rename")}
                          className="rounded-[4px] p-1.5 text-ink-muted hover:bg-surface-elevated hover:text-ink"
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                        </button>
                        {canPublish && (
                          <button
                            type="button"
                            disabled={busyId === group.id}
                            onClick={() => void toggleFolderPublish(group)}
                            title={t(
                              group.published ? "layers.bulk.unpublish" : "layers.bulk.publish",
                            )}
                            className="rounded-[4px] p-1.5 text-ink-muted hover:bg-surface-elevated hover:text-primary"
                          >
                            <Globe className="size-3.5" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === group.id || (group.published && !canPublish)}
                          onClick={() => void deleteFolder(group)}
                          aria-label={t("layers.folders.delete")}
                          className="rounded-[4px] p-1.5 text-ink-muted hover:bg-danger-subtle hover:text-danger disabled:opacity-30"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {!collapsed &&
                  (sectionLayers.length === 0 ? (
                    <p className="p-4 text-sm text-ink-muted">{t("layers.emptySection")}</p>
                  ) : (
                    <>
                      {/* Desktop table */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full border-collapse text-start text-sm">
                          <thead className="border-b border-line bg-surface/60 text-ink-muted">
                            <tr>
                              <th className="px-3.5 py-2.5 font-bold">{t("map.layer")}</th>
                              <th className="px-3 py-2.5 font-bold">{t("map.features")}</th>
                              <th className="px-3 py-2.5 font-bold">{t("layers.crsZoom")}</th>
                              <th className="px-3 py-2.5 font-bold">
                                {t("layers.governanceHeader")}
                              </th>
                              <th className="px-3 py-2.5 font-bold">{t("layers.updatedAt")}</th>
                              <th className="px-3.5 py-2.5 font-bold text-end">
                                {t("admin.users.actions")}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {sectionLayers.map((layer) => (
                              <tr key={layer.id} className="hover:bg-surface/60">
                                <td className="px-3.5 py-3 align-top">
                                  <div className="flex items-start gap-2.5">
                                    <span
                                      className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[4px] border border-line bg-surface"
                                      title={t(`map.layerKind.${layer.kind}`, {
                                        defaultValue: layer.kind,
                                      })}
                                    >
                                      <KindIcon kind={layer.kind} color={layer.color} />
                                    </span>
                                    <div className="min-w-0">
                                      <Link
                                        to={`/admin/layers/${layer.id}`}
                                        className="font-bold text-ink hover:text-link hover:underline"
                                      >
                                        {layer.name}
                                      </Link>
                                      <div className="text-sm text-ink-muted">
                                        {t(`map.layerKind.${layer.kind}`, {
                                          defaultValue: layer.kind,
                                        })}
                                      </div>
                                      {layer.description && (
                                        <p className="mt-0.5 line-clamp-1 max-w-xs text-sm text-ink-faint">
                                          {layer.description}
                                        </p>
                                      )}
                                      {layer.reviewNote && (
                                        <p className="mt-0.5 text-sm text-warn">
                                          {layer.reviewNote}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3 py-3 align-top font-mono font-bold text-ink tabular-nums">
                                  {numFmt.format(layer.featureCount)}
                                </td>
                                <td className="px-3 py-3 align-top text-sm text-ink-muted space-y-0.5">
                                  <div className="font-mono">{layer.crsSource ?? "EPSG:4326"}</div>
                                  {(layer.minZoom !== null && layer.minZoom !== undefined) ||
                                  (layer.maxZoom !== null && layer.maxZoom !== undefined) ? (
                                    <div className="font-mono text-ink-faint">
                                      z{layer.minZoom ?? 0}–{layer.maxZoom ?? 22}
                                    </div>
                                  ) : null}
                                </td>
                                <td className="px-3 py-3 align-top">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <StatusBadge status={layer.reviewStatus} />
                                    {layer.published && <StatusBadge status="published" />}
                                    {layer.locked && (
                                      <span className="inline-flex items-center gap-1 rounded-[2px] bg-warn-subtle px-2.5 py-0.5 text-sm font-bold text-warn">
                                        <Lock className="size-3.5" aria-hidden="true" />
                                        {t("layers.badges.locked")}
                                      </span>
                                    )}
                                    {layer.accessPackageIds.length > 0 && (
                                      <span
                                        className="inline-flex items-center gap-1 rounded-[2px] border border-line bg-surface px-2.5 py-0.5 text-sm font-bold text-ink-muted"
                                        title={t("layers.badges.accessPackagesHint")}
                                      >
                                        <ShieldCheck
                                          className="size-3.5 text-primary"
                                          aria-hidden="true"
                                        />
                                        {t("layers.badges.accessPackages", {
                                          count: layer.accessPackageIds.length,
                                        })}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3 py-3 align-top text-sm text-ink-muted tabular-nums">
                                  {formatGisDate(layer.updatedAt, i18n.language)}
                                </td>
                                <td className="px-3.5 py-3 align-top">
                                  <div className="flex justify-end">
                                    {renderLayerActions(layer)}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile 375px stacked cards */}
                      <div className="divide-y divide-line md:hidden">
                        {sectionLayers.map((layer) => (
                          <div key={layer.id} className="space-y-2.5 p-3.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2 min-w-0">
                                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[4px] border border-line bg-surface">
                                  <KindIcon kind={layer.kind} color={layer.color} />
                                </span>
                                <div className="min-w-0">
                                  <Link
                                    to={`/admin/layers/${layer.id}`}
                                    className="block truncate text-base font-bold text-ink hover:text-link"
                                  >
                                    {layer.name}
                                  </Link>
                                  <div className="text-sm text-ink-muted">
                                    {t(`map.layerKind.${layer.kind}`, { defaultValue: layer.kind })}{" "}
                                    · {numFmt.format(layer.featureCount)} {t("map.features")} ·{" "}
                                    <span className="font-mono">
                                      {layer.crsSource ?? "EPSG:4326"}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>

                            {layer.description && (
                              <p className="text-sm text-ink-muted">{layer.description}</p>
                            )}

                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusBadge status={layer.reviewStatus} />
                              {layer.published && <StatusBadge status="published" />}
                              {layer.locked && (
                                <span className="inline-flex items-center gap-1 rounded-[2px] bg-warn-subtle px-2.5 py-0.5 text-sm font-bold text-warn">
                                  <Lock className="size-3.5" aria-hidden="true" />
                                  {t("layers.badges.locked")}
                                </span>
                              )}
                              {layer.accessPackageIds.length > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-[2px] border border-line bg-surface px-2.5 py-0.5 text-sm font-bold text-ink-muted">
                                  <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
                                  {t("layers.badges.accessPackages", {
                                    count: layer.accessPackageIds.length,
                                  })}
                                </span>
                              )}
                            </div>

                            {renderLayerActions(layer)}
                          </div>
                        ))}
                      </div>
                    </>
                  ))}
              </section>
            );
          })}
        </div>
      )}

      {/* Layer Settings Drawer */}
      <LayerSettingsDrawer
        open={drawerOpen}
        layer={editingLayer}
        groups={groups}
        client={client}
        canEdit={canEdit}
        canPublish={canPublish}
        defaultGroupId={newLayerGroupId}
        onClose={() => setDrawerOpen(false)}
        onSaved={() => {
          void loadCatalog();
        }}
      />

      {/* Create / Rename Folder Modal */}
      {folderModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <form
            onSubmit={(e) => void saveFolder(e)}
            className="solid-panel w-full max-w-md space-y-4 rounded-[4px] border border-line-strong bg-surface-raised p-5"
          >
            <h2 className="text-lg font-bold text-ink">
              {t(folderModal.version ? "layers.folders.rename" : "layers.folders.new")}
            </h2>
            <Field label={t("map.name")}>
              <input
                type="text"
                required
                maxLength={120}
                value={folderModal.name}
                onChange={(e) => setFolderModal({ ...folderModal, name: e.target.value })}
                className={inputClass}
              />
            </Field>
            {canPublish && (
              <label className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={folderModal.published}
                  onChange={(e) => setFolderModal({ ...folderModal, published: e.target.checked })}
                  className="accent-primary"
                />
                <span>{t("map.published")}</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-line">
              <Button onClick={() => setFolderModal(null)}>{t("admin.cancel")}</Button>
              <Button type="submit" tone="primary" disabled={busyId === folderModal.id}>
                {t("admin.save")}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Duplicate Layer Modal */}
      {duplicateModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <form
            onSubmit={(e) => void handleDuplicateSubmit(e)}
            className="solid-panel w-full max-w-md space-y-4 rounded-[4px] border border-line-strong bg-surface-raised p-5"
          >
            <h2 className="text-lg font-bold text-ink">{t("layers.actions.duplicate")}</h2>
            <Field label={t("map.name")}>
              <input
                type="text"
                required
                maxLength={100}
                value={duplicateModal.name}
                onChange={(e) => setDuplicateModal({ ...duplicateModal, name: e.target.value })}
                className={inputClass}
              />
            </Field>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={duplicateModal.copyFeatures}
                onChange={(e) =>
                  setDuplicateModal({ ...duplicateModal, copyFeatures: e.target.checked })
                }
                className="accent-primary"
              />
              <span>
                {t("layers.duplicateCopyFeatures", {
                  count: duplicateModal.layer.featureCount,
                })}
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-line">
              <Button onClick={() => setDuplicateModal(null)}>{t("admin.cancel")}</Button>
              <Button type="submit" tone="primary" disabled={busyId === duplicateModal.layer.id}>
                {t("layers.actions.duplicate")}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Request Changes Modal */}
      {changesModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void patchLayerGovernance(
                changesModal.layer,
                {
                  reviewStatus: "changes_requested",
                  reviewNote: changesModal.note.trim() || null,
                },
                t("layers.governance.changesRequested"),
              ).then(() => setChangesModal(null));
            }}
            className="solid-panel w-full max-w-md space-y-4 rounded-[4px] border border-line-strong bg-surface-raised p-5"
          >
            <h2 className="text-lg font-bold text-ink">{t("layers.actions.requestChanges")}</h2>
            <Field label={t("layers.settings.reviewNote")}>
              <textarea
                rows={3}
                required
                maxLength={500}
                value={changesModal.note}
                onChange={(e) => setChangesModal({ ...changesModal, note: e.target.value })}
                className={inputClass}
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-line">
              <Button onClick={() => setChangesModal(null)}>{t("admin.cancel")}</Button>
              <Button type="submit" tone="primary" disabled={busyId === changesModal.layer.id}>
                {t("layers.actions.requestChanges")}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
