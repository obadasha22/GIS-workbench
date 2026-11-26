import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronDown,
  ChevronRight,
  Download,
  Edit2,
  Eye,
  EyeOff,
  Folder,
  FolderPlus,
  GripVertical,
  Lock,
  Map as MapIcon,
  Palette,
  Route,
  Shapes,
  SlidersHorizontal,
  Table2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { Layer, LayerGroup, MapFeature, Project } from "@damascus/shared";
import { layerName } from "../lib/names";
import { hatchCssPreview } from "../map/hatch-patterns";

/** Sorts project folders deterministically by ascending `zIndex`, then `id`. */
export function sortGroups(groups: readonly LayerGroup[]): LayerGroup[] {
  return [...groups].sort((a, b) => a.zIndex - b.zIndex || a.id.localeCompare(b.id));
}

/** Sorts layers deterministically by ascending `zIndex`, then `id`. */
export function sortLayers(layers: readonly Layer[]): Layer[] {
  return [...layers].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0) || a.id.localeCompare(b.id));
}

/**
 * Computes the minimal set of folder `zIndex` updates needed to persist a new folder ordering.
 * Assigns sequential `0..N-1` indices and only returns folders whose `zIndex` changed.
 */
export function computeGroupZIndexUpdates(
  groups: readonly LayerGroup[],
  orderedIds: readonly string[],
): Array<{ group: LayerGroup; nextZIndex: number }> {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const updates: Array<{ group: LayerGroup; nextZIndex: number }> = [];
  orderedIds.forEach((id, idx) => {
    const group = byId.get(id);
    if (!group) return;
    if (group.zIndex !== idx) updates.push({ group, nextZIndex: idx });
  });
  return updates;
}

/**
 * Computes the minimal set of layer `{ groupId, zIndex }` updates when moving or reordering a
 * layer into `targetGroupId` at `targetIndex` (clamped to `[0, siblings.length]`).
 */
export function computeLayerMoveUpdates(
  layers: readonly Layer[],
  layerId: string,
  targetGroupId: string | null,
  targetIndex: number,
): Array<{ layer: Layer; nextGroupId: string | null; nextZIndex: number }> {
  const moving = layers.find((l) => l.id === layerId);
  if (!moving) return [];

  const siblings = sortLayers(
    layers.filter((l) => l.id !== layerId && (l.groupId ?? null) === targetGroupId),
  );
  const clampedIdx = Math.max(0, Math.min(siblings.length, targetIndex));
  const nextOrder = [...siblings.slice(0, clampedIdx), moving, ...siblings.slice(clampedIdx)];

  const updates: Array<{ layer: Layer; nextGroupId: string | null; nextZIndex: number }> = [];
  nextOrder.forEach((layer, idx) => {
    const prevGroup = layer.groupId ?? null;
    const prevZ = layer.zIndex ?? 0;
    if (prevGroup !== targetGroupId || prevZ !== idx) {
      updates.push({ layer, nextGroupId: targetGroupId, nextZIndex: idx });
    }
  });
  return updates;
}

export interface LayerTreeProps {
  groups: LayerGroup[];
  layers: Layer[];
  features: MapFeature[];
  featureCounts?: Record<string, number>;
  projects?: Pick<Project, "id" | "name">[];
  hiddenLayers: string[];
  activeLayer: string;
  layerOpacities?: Record<string, number>;
  canEdit: boolean;
  canPublish: boolean;
  shared: boolean;
  disabled: boolean;
  onToggleLayerHidden: (layerId: string) => void;
  onToggleGroupHidden: (groupId: string, hide: boolean) => void;
  onChangeActiveLayer: (layerId: string) => void;
  onChangeLayerOpacity?: (layerId: string, opacity: number) => void;
  onOpenStyleEditor: (layer: Layer) => void;
  onEditLayer: (layer: Layer) => void;
  onCreateGroup: (input: { name: string; projectId: string | null }) => Promise<void> | void;
  onUpdateGroup: (
    group: LayerGroup,
    patch: { name?: string; projectId?: string | null; published?: boolean },
  ) => Promise<void> | void;
  onDeleteGroup: (group: LayerGroup, cascade: boolean) => Promise<void> | void;
  onReorderGroups: (orderedIds: string[]) => Promise<void> | void;
  onMoveLayer: (
    layerId: string,
    targetGroupId: string | null,
    targetIndex: number,
  ) => Promise<void> | void;
  onExportLayer?: (layer: Layer) => void;
  onExportGroup?: (group: LayerGroup) => void;
}

type DragPayload =
  | { kind: "group"; id: string }
  | { kind: "layer"; id: string; groupId: string | null };

export default function LayerTree({
  groups,
  layers,
  features,
  featureCounts,
  projects = [],
  hiddenLayers,
  activeLayer,
  layerOpacities = {},
  canEdit,
  canPublish,
  shared,
  disabled,
  onToggleLayerHidden,
  onToggleGroupHidden,
  onChangeActiveLayer,
  onChangeLayerOpacity,
  onOpenStyleEditor,
  onEditLayer,
  onCreateGroup,
  onUpdateGroup,
  onDeleteGroup,
  onReorderGroups,
  onMoveLayer,
  onExportLayer,
  onExportGroup,
}: LayerTreeProps) {
  const { t, i18n } = useTranslation();
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [optionsOpenId, setOptionsOpenId] = useState<string | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderProjectId, setNewFolderProjectId] = useState<string>("");
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupName, setEditGroupName] = useState("");
  const [editGroupProjectId, setEditGroupProjectId] = useState<string>("");
  const [dragItem, setDragItem] = useState<DragPayload | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const sortedGroups = useMemo(() => sortGroups(groups), [groups]);
  const sortedLayers = useMemo(() => sortLayers(layers), [layers]);
  const hiddenSet = useMemo(() => new Set(hiddenLayers), [hiddenLayers]);
  const groupedIds = useMemo(() => new Set(sortedGroups.map((g) => g.id)), [sortedGroups]);
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const countsByLayer = useMemo(() => {
    const map = new Map<string, number>();
    if (featureCounts) {
      for (const [id, count] of Object.entries(featureCounts)) map.set(id, count);
    }
    const localCounts = new Map<string, number>();
    for (const f of features) {
      localCounts.set(f.layerId, (localCounts.get(f.layerId) ?? 0) + 1);
    }
    for (const [id, count] of localCounts) {
      map.set(id, Math.max(map.get(id) ?? 0, count));
    }
    return map;
  }, [features, featureCounts]);

  const ungroupedLayers = useMemo(
    () => sortedLayers.filter((l) => !l.groupId || !groupedIds.has(l.groupId)),
    [sortedLayers, groupedIds],
  );

  const projectLabel = (project: Pick<Project, "id" | "name">) =>
    i18n.language.startsWith("en") ? project.name.en || project.name.ar : project.name.ar;

  async function handleCreateFolderSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || disabled) return;
    await onCreateGroup({ name: trimmed, projectId: newFolderProjectId || null });
    setNewFolderName("");
    setNewFolderProjectId("");
    setNewFolderOpen(false);
  }

  async function handleRenameGroupSubmit(e: React.FormEvent, group: LayerGroup) {
    e.preventDefault();
    const trimmed = editGroupName.trim();
    if (!trimmed || disabled) return;
    await onUpdateGroup(group, {
      name: trimmed,
      projectId: editGroupProjectId || null,
    });
    setEditingGroupId(null);
  }

  function handleDeleteGroupClick(group: LayerGroup, childCount: number) {
    if (disabled) return;
    if (childCount === 0) {
      if (!window.confirm(t("layers.folders.deleteConfirm", { name: group.name }))) return;
      void onDeleteGroup(group, false);
      return;
    }
    if (
      !window.confirm(
        t("layers.folders.deleteConfirmWithChildren", { name: group.name, count: childCount }),
      )
    ) {
      return;
    }
    const cascade = window.confirm(t("layers.folders.deleteCascadePrompt", { count: childCount }));
    void onDeleteGroup(group, cascade);
  }

  function moveGroupByDelta(groupId: string, delta: -1 | 1) {
    const ids = sortedGroups.map((g) => g.id);
    const idx = ids.indexOf(groupId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= ids.length) return;
    const reordered = [...ids];
    const [item] = reordered.splice(idx, 1);
    reordered.splice(nextIdx, 0, item!);
    void onReorderGroups(reordered);
  }

  function handleDropOnGroup(targetGroupId: string) {
    setDropTarget(null);
    if (!dragItem || disabled || !canEdit) return;
    if (dragItem.kind === "group") {
      if (dragItem.id === targetGroupId) return;
      const ids = sortedGroups.map((g) => g.id);
      const from = ids.indexOf(dragItem.id);
      const to = ids.indexOf(targetGroupId);
      if (from < 0 || to < 0) return;
      const reordered = [...ids];
      const [item] = reordered.splice(from, 1);
      reordered.splice(to, 0, item!);
      void onReorderGroups(reordered);
    } else {
      const children = sortedLayers.filter((l) => l.groupId === targetGroupId);
      void onMoveLayer(dragItem.id, targetGroupId, children.length);
    }
    setDragItem(null);
  }

  function handleDropOnLayer(targetLayer: Layer, targetGroupId: string | null, index: number) {
    setDropTarget(null);
    if (!dragItem || dragItem.kind !== "layer" || disabled || !canEdit) return;
    if (dragItem.id === targetLayer.id) return;
    void onMoveLayer(dragItem.id, targetGroupId, index);
    setDragItem(null);
  }

  function handleDropOnUngrouped() {
    setDropTarget(null);
    if (!dragItem || dragItem.kind !== "layer" || disabled || !canEdit) return;
    void onMoveLayer(dragItem.id, null, ungroupedLayers.length);
    setDragItem(null);
  }

  function renderLayerRow(
    layer: Layer,
    groupId: string | null,
    indexInGroup: number,
    siblingsCount: number,
  ) {
    const isHidden = hiddenSet.has(layer.id);
    const isSelectedForDraw = activeLayer === layer.id;
    const count = countsByLayer.get(layer.id) ?? 0;
    const layerOpacity = layerOpacities[layer.id] ?? 1;
    const optionsOpen = optionsOpenId === layer.id;
    const hasZoomRange =
      (layer.minZoom !== null && layer.minZoom !== undefined) ||
      (layer.maxZoom !== null && layer.maxZoom !== undefined);
    const isLockedForUser = Boolean(layer.locked && !canPublish);
    const canModifyLayer = canEdit && !isLockedForUser && !disabled;
    const hatchPreview = hatchCssPreview(layer.style?.hatch, layer.style?.color ?? layer.color);
    const hasThematic = Boolean(
      layer.style?.colorBy?.trim() && (layer.style?.rules?.length ?? 0) > 0,
    );
    const displayColor = layer.style?.color ?? layer.color;
    const isDragOver = dropTarget === `layer:${layer.id}`;

    return (
      <div
        key={layer.id}
        data-testid="layer-tree-row"
        data-layer-id={layer.id}
        draggable={canModifyLayer}
        onDragStart={(e) => {
          if (!canModifyLayer) return;
          e.stopPropagation();
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", layer.id);
          setDragItem({ kind: "layer", id: layer.id, groupId });
        }}
        onDragEnd={() => {
          setDragItem(null);
          setDropTarget(null);
        }}
        onDragOver={(e) => {
          if (dragItem?.kind !== "layer" || dragItem.id === layer.id) return;
          e.preventDefault();
          e.stopPropagation();
          setDropTarget(`layer:${layer.id}`);
        }}
        onDragLeave={() => {
          if (dropTarget === `layer:${layer.id}`) setDropTarget(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          handleDropOnLayer(layer, groupId, indexInGroup);
        }}
        className={`group rounded-[4px] border p-2 transition-colors space-y-1.5 ${
          isDragOver
            ? "border-primary border-dashed bg-primary/10"
            : isSelectedForDraw
              ? "border-primary/60 bg-primary-subtle/40"
              : "border-line bg-surface hover:bg-surface-elevated"
        }`}
      >
        <div className="flex items-center justify-between gap-1 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
            {canModifyLayer && (
              <span
                className="cursor-grab text-ink-faint hover:text-ink-muted shrink-0"
                title={t("layers.folders.dragHint")}
                aria-hidden="true"
              >
                <GripVertical className="size-3" />
              </span>
            )}
            <button
              type="button"
              data-testid="layer-visibility-toggle"
              onClick={() => onToggleLayerHidden(layer.id)}
              title={t(isHidden ? "map.showLayer" : "map.hideLayer")}
              aria-label={t(isHidden ? "map.showLayer" : "map.hideLayer")}
              aria-pressed={!isHidden}
              className="text-ink-muted hover:text-ink p-0.5 shrink-0"
            >
              {isHidden ? (
                <EyeOff className="size-3.5 text-ink-faint" />
              ) : (
                <Eye className="size-3.5 text-primary" />
              )}
            </button>

            {layer.kind === "general" ? (
              <span
                className="relative size-3.5 shrink-0 rounded-[2px] border border-black/20"
                style={{
                  backgroundColor: displayColor,
                  backgroundImage: hatchPreview,
                }}
                aria-hidden="true"
              />
            ) : (
              <span
                className="shrink-0"
                style={{ color: displayColor }}
                title={t(`map.layerKind.${layer.kind}`, { defaultValue: layer.kind })}
              >
                {layer.kind === "buildings" ? (
                  <Building2 className="size-3.5" aria-hidden="true" />
                ) : layer.kind === "routes" ? (
                  <Route className="size-3.5" aria-hidden="true" />
                ) : layer.kind === "zoning" ? (
                  <MapIcon className="size-3.5" aria-hidden="true" />
                ) : (
                  <Shapes className="size-3.5" aria-hidden="true" />
                )}
                <span className="sr-only">
                  {t(`map.layerKind.${layer.kind}`, { defaultValue: layer.kind })}
                </span>
              </span>
            )}

            <button
              type="button"
              onClick={() => onChangeActiveLayer(layer.id)}
              className="truncate text-start text-sm font-medium text-ink hover:underline"
            >
              {layerName(layer.name, t)}
            </button>

            <span
              data-testid="layer-feature-count"
              className="text-sm text-ink-muted font-mono bg-surface-elevated px-1.5 py-0.5 rounded-[2px] border border-line shrink-0 tabular-nums"
            >
              {count}
            </span>

            {hasZoomRange && (
              <span
                data-testid="layer-zoom-badge"
                className="shrink-0 rounded-[2px] bg-surface-elevated px-1 py-0.5 font-mono text-sm text-ink-faint border border-line tabular-nums"
                title={t("layers.crsZoom")}
              >
                {`z${layer.minZoom ?? 0}–${layer.maxZoom ?? 22}`}
              </span>
            )}

            {layer.locked && (
              <span
                data-testid="layer-lock-badge"
                className="shrink-0 text-warn"
                title={t("layers.badges.locked")}
              >
                <Lock className="size-3.5" aria-hidden="true" />
                <span className="sr-only">{t("layers.badges.locked")}</span>
              </span>
            )}

            {layer.published && (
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

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              data-testid="layer-style-btn"
              onClick={() => onOpenStyleEditor(layer)}
              title={t("layers.symbology.quickStyle")}
              aria-label={`${t("layers.symbology.quickStyle")}: ${layerName(layer.name, t)}`}
              className={`p-1 rounded hover:bg-surface transition-colors ${
                hasThematic || hatchPreview
                  ? "text-primary"
                  : "text-ink-muted hover:text-primary"
              }`}
            >
              <Palette className="size-3.5" aria-hidden="true" />
            </button>

            {canModifyLayer && siblingsCount > 1 && (
              <>
                <button
                  type="button"
                  data-testid="layer-move-up"
                  disabled={indexInGroup === 0}
                  onClick={() => void onMoveLayer(layer.id, groupId, indexInGroup - 1)}
                  title={t("layers.folders.layerMoveUp")}
                  aria-label={`${t("layers.folders.layerMoveUp")}: ${layerName(layer.name, t)}`}
                  className="p-1 rounded text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-25"
                >
                  <ArrowUp className="size-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="layer-move-down"
                  disabled={indexInGroup === siblingsCount - 1}
                  onClick={() => void onMoveLayer(layer.id, groupId, indexInGroup + 1)}
                  title={t("layers.folders.layerMoveDown")}
                  aria-label={`${t("layers.folders.layerMoveDown")}: ${layerName(layer.name, t)}`}
                  className="p-1 rounded text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-25"
                >
                  <ArrowDown className="size-3" aria-hidden="true" />
                </button>
              </>
            )}

            {(onChangeLayerOpacity || (canModifyLayer && sortedGroups.length > 0)) && (
              <button
                type="button"
                onClick={() => setOptionsOpenId(optionsOpen ? null : layer.id)}
                title={t("map.reference.opacity")}
                aria-label={t("map.reference.opacity")}
                aria-pressed={optionsOpen}
                className={`p-1 rounded hover:bg-surface ${
                  optionsOpen || layerOpacity < 1 ? "text-primary" : "text-ink-muted hover:text-ink"
                }`}
              >
                <SlidersHorizontal className="size-3" aria-hidden="true" />
              </button>
            )}

            {onExportLayer && (
              <button
                type="button"
                data-testid="layer-export-btn"
                onClick={() => onExportLayer(layer)}
                title={t("exportModal.exportLayer")}
                aria-label={`${t("exportModal.exportLayer")}: ${layerName(layer.name, t)}`}
                className="p-1 rounded text-ink-muted hover:bg-surface hover:text-primary"
              >
                <Download className="size-3.5" aria-hidden="true" />
              </button>
            )}

            <Link
              to={`/admin/layers/${layer.id}`}
              title={t("layers.actions.manageFeatures")}
              aria-label={t("layers.actions.manageFeatures")}
              className="hidden sm:inline-flex p-1 text-ink-muted hover:text-primary"
            >
              <Table2 className="size-3.5" aria-hidden="true" />
            </Link>

            {canEdit && (
              <button
                type="button"
                aria-label={`${t("map.editLayer")}: ${layerName(layer.name, t)}`}
                onClick={() => onEditLayer(layer)}
                className="p-1 text-ink-muted hover:text-ink"
              >
                <Edit2 className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        {optionsOpen && (
          <div className="space-y-1.5 ps-5 pt-0.5">
            {onChangeLayerOpacity && (
              <label className="flex items-center gap-2 text-sm font-medium text-ink-muted">
                <span className="shrink-0">{t("map.reference.opacity")}</span>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  disabled={isHidden}
                  value={Math.round(layerOpacity * 100)}
                  onChange={(e) => onChangeLayerOpacity(layer.id, Number(e.target.value) / 100)}
                  className="min-w-0 flex-1 accent-primary disabled:opacity-40"
                />
                <span className="w-9 shrink-0 text-end font-mono tabular-nums">
                  {Math.round(layerOpacity * 100)}%
                </span>
              </label>
            )}
            {canModifyLayer && sortedGroups.length > 0 && (
              <label className="flex items-center gap-2 text-sm font-medium text-ink-muted">
                <span className="shrink-0">{t("layers.folders.moveLayerTo")}</span>
                <select
                  data-testid="layer-folder-select"
                  value={groupId ?? ""}
                  onChange={(e) => {
                    const nextGroup = e.target.value || null;
                    const destCount = sortedLayers.filter(
                      (l) => (l.groupId ?? null) === nextGroup,
                    ).length;
                    void onMoveLayer(layer.id, nextGroup, destCount);
                  }}
                  className="min-w-0 flex-1 rounded-[4px] border border-line-strong bg-surface-sunken px-2 py-1 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
                >
                  <option value="">{t("layers.ungrouped")}</option>
                  {sortedGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2" data-testid="layer-tree">
      {/* New Folder trigger + inline creation form */}
      {canEdit && (
        <div className="space-y-2">
          {!newFolderOpen ? (
            <button
              type="button"
              data-testid="new-folder-btn"
              disabled={disabled || sortedGroups.length >= 200}
              onClick={() => setNewFolderOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-2.5 py-1.5 text-sm font-bold text-ink hover:bg-surface disabled:opacity-40"
            >
              <FolderPlus className="size-4 text-primary" aria-hidden="true" />
              <span>{t("layers.folders.new")}</span>
            </button>
          ) : (
            <form
              data-testid="folder-form"
              onSubmit={(e) => void handleCreateFolderSubmit(e)}
              className="rounded-[4px] border border-primary/50 bg-surface-elevated p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-ink">
                  {t("layers.folders.new")}
                </span>
                <button
                  type="button"
                  onClick={() => setNewFolderOpen(false)}
                  aria-label={t("map.cancel")}
                  className="rounded-[2px] p-0.5 text-ink-muted hover:text-ink"
                >
                  <X className="size-4" />
                </button>
              </div>
              <input
                type="text"
                data-testid="folder-name-input"
                required
                maxLength={120}
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder={t("layers.folders.namePlaceholder")}
                disabled={disabled}
                className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
              />
              {projects.length > 0 && (
                <label className="block space-y-1">
                  <span className="block text-sm font-bold text-ink-muted">
                    {t("layers.folders.project")}
                  </span>
                  <select
                    data-testid="folder-project-select"
                    value={newFolderProjectId}
                    onChange={(e) => setNewFolderProjectId(e.target.value)}
                    disabled={disabled}
                    className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
                  >
                    <option value="">{t("layers.folders.noProject")}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {projectLabel(p)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setNewFolderOpen(false)}
                  className="rounded-[4px] border border-line-strong px-2.5 py-1 text-sm font-bold text-ink-muted hover:text-ink"
                >
                  {t("map.cancel")}
                </button>
                <button
                  type="submit"
                  data-testid="folder-save-btn"
                  disabled={disabled || !newFolderName.trim()}
                  className="rounded-[4px] bg-primary px-3 py-1 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
                >
                  {t("map.save")}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Project Folders */}
      {sortedGroups.map((group, groupIdx) => {
        const children = sortedLayers.filter((l) => l.groupId === group.id);
        const isCollapsed = Boolean(collapsedGroups[group.id]);
        const anyChildVisible =
          children.length === 0 || children.some((l) => !hiddenSet.has(l.id));
        const totalGroupFeatures = children.reduce(
          (sum, l) => sum + (countsByLayer.get(l.id) ?? 0),
          0,
        );
        const linkedProject = group.projectId ? projectById.get(group.projectId) : undefined;
        const isEditing = editingGroupId === group.id;
        const isDragOver = dropTarget === `group:${group.id}`;
        const canDeleteThis = canEdit && (!group.published || canPublish);

        return (
          <div
            key={group.id}
            data-testid="layer-group-row"
            data-group-id={group.id}
            draggable={canEdit && !disabled && !isEditing}
            onDragStart={(e) => {
              if (!canEdit || disabled || isEditing) return;
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", group.id);
              setDragItem({ kind: "group", id: group.id });
            }}
            onDragEnd={() => {
              setDragItem(null);
              setDropTarget(null);
            }}
            onDragOver={(e) => {
              if (!dragItem || (dragItem.kind === "group" && dragItem.id === group.id)) return;
              e.preventDefault();
              setDropTarget(`group:${group.id}`);
            }}
            onDragLeave={() => {
              if (dropTarget === `group:${group.id}`) setDropTarget(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              handleDropOnGroup(group.id);
            }}
            className={`rounded-[4px] border transition-colors overflow-hidden ${
              isDragOver
                ? "border-primary border-dashed bg-primary-subtle"
                : "border-line bg-surface"
            }`}
          >
            {isEditing ? (
              <form
                onSubmit={(e) => void handleRenameGroupSubmit(e, group)}
                className="p-2 space-y-2 bg-surface-elevated"
              >
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={editGroupName}
                  onChange={(e) => setEditGroupName(e.target.value)}
                  disabled={disabled}
                  className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink focus:border-primary focus:outline-none md:text-sm"
                />
                {projects.length > 0 && (
                  <select
                    value={editGroupProjectId}
                    onChange={(e) => setEditGroupProjectId(e.target.value)}
                    disabled={disabled}
                    className="w-full rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-base font-medium text-ink md:text-sm"
                  >
                    <option value="">{t("layers.folders.noProject")}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {projectLabel(p)}
                      </option>
                    ))}
                  </select>
                )}
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingGroupId(null)}
                    className="rounded-[4px] border border-line-strong px-2.5 py-1 text-sm font-bold text-ink-muted"
                  >
                    {t("map.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={disabled || !editGroupName.trim()}
                    className="rounded-[4px] bg-primary px-3 py-1 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
                  >
                    {t("map.save")}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex items-center gap-1 px-2 py-1.5 bg-surface/50">
                {canEdit && !disabled && (
                  <span
                    className="cursor-grab text-ink-faint hover:text-ink-muted shrink-0"
                    title={t("layers.folders.dragHint")}
                    aria-hidden="true"
                  >
                    <GripVertical className="size-3" />
                  </span>
                )}
                <button
                  type="button"
                  data-testid="group-collapse-toggle"
                  aria-expanded={!isCollapsed}
                  onClick={() =>
                    setCollapsedGroups((prev) => ({ ...prev, [group.id]: !isCollapsed }))
                  }
                  className="p-0.5 text-ink-muted hover:text-ink shrink-0"
                >
                  {isCollapsed ? (
                    <ChevronRight className="size-4 gis-icon-rtl" />
                  ) : (
                    <ChevronDown className="size-4" />
                  )}
                </button>
                <button
                  type="button"
                  data-testid="group-visibility-toggle"
                  disabled={children.length === 0}
                  onClick={() => onToggleGroupHidden(group.id, anyChildVisible)}
                  title={t(anyChildVisible ? "layers.folders.hideAll" : "layers.folders.showAll")}
                  aria-label={t(
                    anyChildVisible ? "layers.folders.hideAll" : "layers.folders.showAll",
                  )}
                  aria-pressed={anyChildVisible}
                  className="p-0.5 text-ink-muted hover:text-ink shrink-0 disabled:opacity-40"
                >
                  {anyChildVisible ? (
                    <Eye className="size-3.5 text-primary" />
                  ) : (
                    <EyeOff className="size-3.5 text-ink-faint" />
                  )}
                </button>
                <Folder className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1 overflow-hidden">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="truncate text-sm font-bold text-ink">{group.name}</span>
                    <span className="shrink-0 rounded-[2px] bg-surface-elevated px-1.5 py-0.5 font-mono text-sm text-ink-muted border border-line tabular-nums">
                      {children.length}
                      {totalGroupFeatures > 0 ? ` · ${totalGroupFeatures}` : ""}
                    </span>
                    {group.published && (
                      <span
                        className="shrink-0 text-primary"
                        title={t("map.published")}
                        data-testid="group-published-badge"
                      >
                        <Users className="size-3" aria-hidden="true" />
                        <span className="sr-only">{t("map.published")}</span>
                      </span>
                    )}
                  </div>
                  {linkedProject && (
                    <span className="block truncate text-sm text-primary">
                      {projectLabel(linkedProject)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  {onExportGroup && (
                    <button
                      type="button"
                      data-testid="group-export-btn"
                      onClick={() => onExportGroup(group)}
                      title={t("exportModal.exportFolder")}
                      aria-label={`${t("exportModal.exportFolder")}: ${group.name}`}
                      className="rounded p-1 text-ink-muted hover:bg-surface-elevated hover:text-primary"
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {canEdit && (
                    <>
                      {sortedGroups.length > 1 && (
                      <>
                        <button
                          type="button"
                          data-testid="group-move-up"
                          disabled={disabled || groupIdx === 0}
                          onClick={() => moveGroupByDelta(group.id, -1)}
                          title={t("layers.folders.moveUp")}
                          aria-label={`${t("layers.folders.moveUp")}: ${group.name}`}
                          className="rounded p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink disabled:opacity-25"
                        >
                          <ArrowUp className="size-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-testid="group-move-down"
                          disabled={disabled || groupIdx === sortedGroups.length - 1}
                          onClick={() => moveGroupByDelta(group.id, 1)}
                          title={t("layers.folders.moveDown")}
                          aria-label={`${t("layers.folders.moveDown")}: ${group.name}`}
                          className="rounded p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink disabled:opacity-25"
                        >
                          <ArrowDown className="size-3" aria-hidden="true" />
                        </button>
                      </>
                    )}
                    {shared && canPublish && (
                      <button
                        type="button"
                        data-testid="group-publish-toggle"
                        disabled={disabled}
                        onClick={() => void onUpdateGroup(group, { published: !group.published })}
                        title={t(
                          group.published ? "layers.folders.unpublish" : "layers.folders.publish",
                        )}
                        aria-label={t(
                          group.published ? "layers.folders.unpublish" : "layers.folders.publish",
                        )}
                        aria-pressed={group.published}
                        className={`rounded p-1 hover:bg-surface-elevated ${
                          group.published ? "text-primary" : "text-ink-muted"
                        }`}
                      >
                        <Users className="size-3" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="group-rename-btn"
                      disabled={disabled}
                      onClick={() => {
                        setEditingGroupId(group.id);
                        setEditGroupName(group.name);
                        setEditGroupProjectId(group.projectId ?? "");
                      }}
                      title={t("layers.folders.rename")}
                      aria-label={`${t("layers.folders.rename")}: ${group.name}`}
                      className="rounded p-1 text-ink-muted hover:bg-surface-elevated hover:text-ink"
                    >
                      <Edit2 className="size-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="group-delete-btn"
                      disabled={disabled || !canDeleteThis}
                      onClick={() => handleDeleteGroupClick(group, children.length)}
                      title={t("layers.folders.delete")}
                      aria-label={`${t("layers.folders.delete")}: ${group.name}`}
                      className="rounded p-1 text-danger hover:bg-danger-subtle disabled:opacity-30"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </>
                )}
                </div>
              </div>
            )}

            {!isCollapsed && (
              <div className="space-y-1.5 p-1.5 pt-1">
                {children.length === 0 ? (
                  <p className="px-2 py-1 text-sm text-ink-faint">{t("layers.folders.empty")}</p>
                ) : (
                  children.map((child, idx) =>
                    renderLayerRow(child, group.id, idx, children.length),
                  )
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Ungrouped layers (also acts as a drop zone when dragging a layer out of a folder) */}
      {(ungroupedLayers.length > 0 || (sortedGroups.length > 0 && dragItem?.kind === "layer")) && (
        <div
          data-testid="layer-ungrouped-zone"
          onDragOver={(e) => {
            if (dragItem?.kind !== "layer") return;
            e.preventDefault();
            setDropTarget("ungrouped");
          }}
          onDragLeave={() => {
            if (dropTarget === "ungrouped") setDropTarget(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            handleDropOnUngrouped();
          }}
          className={`space-y-1.5 rounded-[4px] transition-colors ${
            dropTarget === "ungrouped" ? "border border-dashed border-primary bg-primary-subtle p-1.5" : ""
          }`}
        >
          {sortedGroups.length > 0 && (
            <span className="block px-1 text-sm font-bold text-ink-faint">
              {t("layers.ungrouped")}
            </span>
          )}
          {ungroupedLayers.map((layer, idx) =>
            renderLayerRow(layer, null, idx, ungroupedLayers.length),
          )}
        </div>
      )}
    </div>
  );
}
