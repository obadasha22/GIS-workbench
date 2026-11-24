import type {
  HatchPattern,
  PublishedLayer,
  PublishedLayerGroup,
  ThematicRule,
} from "@damascus/shared";
import { ChevronDown, ChevronLeft, ChevronRight, Layers, X } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export interface ClientLayerGroupBranch {
  group: PublishedLayerGroup;
  layers: PublishedLayer[];
}

export interface ClientLayerTree {
  grouped: ClientLayerGroupBranch[];
  ungrouped: PublishedLayer[];
}

export type GroupVisibilityState = "all" | "some" | "none";

/**
 * Organizes published groups & layers into a deterministic display tree.
 * Empty groups (0 published/allowed layers) are omitted automatically.
 */
export function organizeClientLayerTree(
  groups: readonly PublishedLayerGroup[],
  layers: readonly PublishedLayer[],
): ClientLayerTree {
  const byGroupId = new Map<string, PublishedLayer[]>();
  const groupIds = new Set(groups.map((g) => g.id));
  const ungrouped: PublishedLayer[] = [];

  const sortedLayers = [...layers].sort(
    (a, b) =>
      (b.zIndex ?? 0) - (a.zIndex ?? 0) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );

  for (const layer of sortedLayers) {
    if (layer.groupId && groupIds.has(layer.groupId)) {
      const bucket = byGroupId.get(layer.groupId);
      if (bucket) bucket.push(layer);
      else byGroupId.set(layer.groupId, [layer]);
    } else {
      ungrouped.push(layer);
    }
  }

  const sortedGroups = [...groups].sort(
    (a, b) =>
      (a.zIndex ?? 0) - (b.zIndex ?? 0) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );

  const grouped: ClientLayerGroupBranch[] = [];
  for (const group of sortedGroups) {
    const children = byGroupId.get(group.id);
    if (children && children.length > 0) {
      grouped.push({ group, layers: children });
    }
  }

  return { grouped, ungrouped };
}

/** Computes whether all, some, or none of `layerIds` are currently visible. */
export function groupVisibilityState(
  layerIds: readonly string[],
  hiddenLayerIds: ReadonlySet<string>,
): GroupVisibilityState {
  let visible = 0;
  for (const id of layerIds) {
    if (!hiddenLayerIds.has(id)) visible += 1;
  }
  if (visible === 0) return "none";
  if (visible === layerIds.length) return "all";
  return "some";
}

/** Builds a lightweight CSS swatch preview reflecting color, outline, and hatch pattern. */
export function swatchStyle(
  color: string,
  options: { outlineColor?: string; hatch?: HatchPattern } = {},
): CSSProperties {
  const borderColor = options.outlineColor ?? color;
  const hatch = options.hatch ?? "none";
  if (hatch === "diagonal") {
    return {
      backgroundColor: `color-mix(in srgb, ${color} 18%, transparent)`,
      backgroundImage: `repeating-linear-gradient(-45deg, ${color} 0 1.5px, transparent 1.5px 5px)`,
      borderColor,
    };
  }
  if (hatch === "crosshatch") {
    return {
      backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`,
      backgroundImage: `repeating-linear-gradient(-45deg, ${color} 0 1.5px, transparent 1.5px 5px), repeating-linear-gradient(45deg, ${color} 0 1.5px, transparent 1.5px 5px)`,
      borderColor,
    };
  }
  if (hatch === "grid") {
    return {
      backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`,
      backgroundImage: `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to bottom, ${color} 1px, transparent 1px)`,
      backgroundSize: "5px 5px",
      borderColor,
    };
  }
  if (hatch === "dots") {
    return {
      backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`,
      backgroundImage: `radial-gradient(${color} 1.25px, transparent 1.25px)`,
      backgroundSize: "5px 5px",
      borderColor,
    };
  }
  return { backgroundColor: color, borderColor };
}

export type ClientLayerPanelProps = {
  groups: readonly PublishedLayerGroup[];
  layers: readonly PublishedLayer[];
  hiddenLayerIds: ReadonlySet<string>;
  onToggleLayer: (layerId: string) => void;
  onToggleGroup: (layerIds: string[], show: boolean) => void;
  onShowAll?: () => void;
  onHideAll?: () => void;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
};

function LayerRow({
  layer,
  visible,
  onToggle,
}: {
  layer: PublishedLayer;
  visible: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const baseColor = layer.style?.color ?? layer.color;
  const rules: ThematicRule[] = layer.style?.rules ?? [];

  return (
    <li className="flex flex-col gap-1 py-1" data-testid={`client-layer-row-${layer.id}`}>
      <label className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 hover:bg-surface">
        <input
          type="checkbox"
          checked={visible}
          onChange={onToggle}
          aria-label={t("map.clientLayers.toggleLayer", { name: layer.name })}
          className="size-3.5 shrink-0 accent-primary"
        />
        <span
          className="size-3.5 shrink-0 rounded-sm border"
          style={swatchStyle(baseColor, {
            outlineColor: layer.style?.outlineColor ?? baseColor,
            hatch: layer.style?.hatch,
          })}
          aria-hidden
        />
        <span className="min-w-0 flex-1 truncate text-start text-xs font-medium text-ink">
          {layer.name}
        </span>
        <span className="shrink-0 rounded bg-surface px-1.5 py-0.5 text-[10px] text-ink-muted">
          {t(`map.clientLayers.kinds.${layer.kind}`)}
        </span>
      </label>
      {visible && rules.length > 0 && (
        <ul
          className="ms-6 flex flex-col gap-1 border-s border-line ps-2.5 pb-1"
          data-testid={`client-layer-legend-${layer.id}`}
        >
          {rules.map((rule) => (
            <li key={rule.value} className="flex items-center gap-1.5 text-[11px] text-ink-muted">
              <span
                className="size-2.5 shrink-0 rounded-[2px] border"
                style={swatchStyle(rule.color, { hatch: rule.hatch })}
                aria-hidden
              />
              <span className="min-w-0 truncate text-start">{rule.label || rule.value}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * Access-Package-gated floating layers control for the members' map (`/`).
 * Hidden completely when the signed-in member has 0 published layers.
 */
export default function ClientLayerPanel({
  groups,
  layers,
  hiddenLayerIds,
  onToggleLayer,
  onToggleGroup,
  onShowAll,
  onHideAll,
  defaultOpen = false,
  onOpenChange,
}: ClientLayerPanelProps) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(defaultOpen);
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());
  const containerRef = useRef<HTMLDivElement>(null);

  const tree = useMemo(() => organizeClientLayerTree(groups, layers), [groups, layers]);

  const setPanelOpen = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanelOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setPanelOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  // Completely hidden when a member has 0 published layers.
  if (layers.length === 0) return null;

  const visibleCount = layers.filter((layer) => !hiddenLayerIds.has(layer.id)).length;
  const allVisible = visibleCount === layers.length;
  const isRtl = i18n.language.startsWith("ar");

  const toggleCollapse = (groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  return (
    <div ref={containerRef} className="relative" data-testid="client-layer-panel">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="client-layers-drawer"
        onClick={() => setPanelOpen(!open)}
        data-testid="client-layer-panel-toggle"
        className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold shadow ${
          open
            ? "border-primary bg-primary text-on-primary"
            : "border-line bg-surface-elevated text-ink hover:bg-surface"
        }`}
      >
        <Layers className="size-4 shrink-0" aria-hidden />
        <span>{t("map.clientLayers.button")}</span>
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ltr-nums ${
            open ? "bg-white/20 text-on-primary" : "bg-surface text-ink-muted"
          }`}
        >
          {`${visibleCount}/${layers.length}`}
        </span>
      </button>

      {open && (
        <div
          id="client-layers-drawer"
          role="region"
          aria-label={t("map.clientLayers.title")}
          data-testid="client-layer-panel-drawer"
          className="absolute start-0 top-full z-[9] mt-1.5 flex w-[min(19rem,calc(100vw-1.5rem))] max-h-[min(52svh,24rem)] flex-col overflow-hidden rounded-xl border border-line bg-surface-elevated text-ink shadow-xl lg:start-auto lg:end-0"
        >
          <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
            <Layers className="size-4 shrink-0 text-primary" aria-hidden />
            <h2 className="min-w-0 flex-1 truncate text-start text-xs font-semibold">
              {t("map.clientLayers.title")}
            </h2>
            {layers.length > 1 && (onShowAll || onHideAll) && (
              <button
                type="button"
                onClick={() => (allVisible ? onHideAll?.() : onShowAll?.())}
                className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-surface"
              >
                {t(allVisible ? "map.clientLayers.hideAll" : "map.clientLayers.showAll")}
              </button>
            )}
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              aria-label={t("map.clientLayers.close")}
              className="shrink-0 rounded-full p-1 text-ink-muted hover:bg-surface hover:text-ink"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
            {tree.grouped.map(({ group, layers: groupLayers }) => {
              const ids = groupLayers.map((l) => l.id);
              const state = groupVisibilityState(ids, hiddenLayerIds);
              const collapsed = collapsedGroups.has(group.id);
              const groupVisibleCount = groupLayers.filter((l) => !hiddenLayerIds.has(l.id)).length;

              return (
                <div
                  key={group.id}
                  className="mb-1.5 last:mb-0"
                  data-testid={`client-layer-group-${group.id}`}
                >
                  <div className="flex items-center gap-1 rounded-md bg-surface/60 px-1.5 py-1">
                    <button
                      type="button"
                      onClick={() => toggleCollapse(group.id)}
                      aria-expanded={!collapsed}
                      aria-label={t("map.clientLayers.expandGroup", { name: group.name })}
                      className="shrink-0 rounded p-0.5 text-ink-muted hover:bg-surface hover:text-ink"
                    >
                      {collapsed ? (
                        isRtl ? (
                          <ChevronLeft className="size-3.5" aria-hidden />
                        ) : (
                          <ChevronRight className="size-3.5" aria-hidden />
                        )
                      ) : (
                        <ChevronDown className="size-3.5" aria-hidden />
                      )}
                    </button>
                    <input
                      type="checkbox"
                      checked={state === "all"}
                      aria-checked={state === "some" ? "mixed" : state === "all"}
                      ref={(node) => {
                        if (node) node.indeterminate = state === "some";
                      }}
                      onChange={() => onToggleGroup(ids, state !== "all")}
                      aria-label={t("map.clientLayers.toggleGroup", { name: group.name })}
                      className="size-3.5 shrink-0 accent-primary"
                    />
                    <span className="min-w-0 flex-1 truncate text-start text-xs font-semibold text-ink">
                      {group.name}
                    </span>
                    <span className="shrink-0 text-[10px] text-ink-muted ltr-nums">
                      {`${groupVisibleCount}/${groupLayers.length}`}
                    </span>
                  </div>
                  {!collapsed && (
                    <ul className="ms-3 mt-0.5 flex flex-col border-s border-line ps-1.5">
                      {groupLayers.map((layer) => (
                        <LayerRow
                          key={layer.id}
                          layer={layer}
                          visible={!hiddenLayerIds.has(layer.id)}
                          onToggle={() => onToggleLayer(layer.id)}
                        />
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}

            {tree.ungrouped.length > 0 && (
              <div className={tree.grouped.length > 0 ? "mt-2 border-t border-line pt-1.5" : ""}>
                {tree.grouped.length > 0 && (
                  <p className="px-1.5 pb-1 text-start text-[11px] font-semibold text-ink-muted">
                    {t("map.clientLayers.ungrouped")}
                  </p>
                )}
                <ul className="flex flex-col">
                  {tree.ungrouped.map((layer) => (
                    <LayerRow
                      key={layer.id}
                      layer={layer}
                      visible={!hiddenLayerIds.has(layer.id)}
                      onToggle={() => onToggleLayer(layer.id)}
                    />
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
