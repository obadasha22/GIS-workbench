import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  MousePointer,
  MapPin,
  Spline,
  Pentagon,
  Square,
  Circle,
  Pencil,
  Ruler,
  Scaling,
  Undo2,
  Redo2,
  Magnet,
  ChevronDown,
  CornerUpRight,
  Compass,
  Scissors,
  Route,
} from "lucide-react";
import type { DrawKind } from "../map/MapCanvas";
import {
  DEFAULT_ORTHO_CONFIG,
  DEFAULT_SNAP_CONFIG,
  type OrthoConfig,
  type SnapConfig,
} from "../map/snapping";

interface ActionDockProps {
  activeKind: DrawKind | null;
  measuring: boolean;
  canEdit: boolean;
  canUndo: boolean;
  canRedo: boolean;
  disabled: boolean;
  snapConfig?: SnapConfig;
  orthoConfig?: OrthoConfig;
  cogoOpen?: boolean;
  cadOpen?: boolean;
  routeOpen?: boolean;
  onChangeSnapConfig?: (next: SnapConfig) => void;
  onChangeOrthoConfig?: (next: OrthoConfig) => void;
  onToggleCogo?: () => void;
  onToggleCad?: () => void;
  onToggleRoute?: () => void;
  onBeginDraw: (kind: DrawKind, measure?: boolean) => void;
  onCancelDraw: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

export default function ActionDock({
  activeKind,
  measuring,
  canEdit,
  canUndo,
  canRedo,
  disabled,
  snapConfig = DEFAULT_SNAP_CONFIG,
  orthoConfig = DEFAULT_ORTHO_CONFIG,
  cogoOpen = false,
  cadOpen = false,
  routeOpen = false,
  onChangeSnapConfig,
  onChangeOrthoConfig,
  onToggleCogo,
  onToggleCad,
  onToggleRoute,
  onBeginDraw,
  onCancelDraw,
  onUndo,
  onRedo,
}: ActionDockProps) {
  const { t, i18n } = useTranslation();
  const bar = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // Edges with buttons scrolled out of view, in reading order.
  const [hidden, setHidden] = useState({ start: false, end: false });
  const [snapPopoverOpen, setSnapPopoverOpen] = useState(false);

  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const update = () => {
      const overflow = element.scrollWidth - element.clientWidth;
      // Right-to-left scrolling runs from 0 down to -overflow.
      const offset = Math.abs(element.scrollLeft);
      const next = { start: offset > 1, end: offset < overflow - 1 };
      setHidden((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, [i18n.language]);

  useEffect(() => {
    if (!snapPopoverOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(event.target as Node)) {
        setSnapPopoverOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSnapPopoverOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [snapPopoverOpen]);

  const drawTools: Array<{
    kind: DrawKind;
    icon: React.ComponentType<{ className?: string }>;
    labelKey: string;
    testId: string;
    measure?: boolean;
  }> = [
    { kind: "Point", icon: MapPin, labelKey: "map.draw.Point", testId: "draw-Point" },
    {
      kind: "LineString",
      icon: Spline,
      labelKey: "map.draw.LineString",
      testId: "draw-LineString",
    },
    { kind: "Polygon", icon: Pentagon, labelKey: "map.draw.Polygon", testId: "draw-Polygon" },
    { kind: "Rectangle", icon: Square, labelKey: "map.draw.Rectangle", testId: "draw-Rectangle" },
    { kind: "Circle", icon: Circle, labelKey: "map.draw.Circle", testId: "draw-Circle" },
    { kind: "Freehand", icon: Pencil, labelKey: "map.draw.Freehand", testId: "draw-Freehand" },
  ];

  return (
    <div
      ref={wrap}
      className="relative max-w-full"
      data-overflow-start={hidden.start}
      data-overflow-end={hidden.end}
    >
      <span
        aria-hidden="true"
        className="gis-dock-fade"
        data-edge="start"
        data-visible={hidden.start}
      />
      <span
        aria-hidden="true"
        className="gis-dock-fade"
        data-edge="end"
        data-visible={hidden.end}
      />
      <div
        ref={bar}
        role="toolbar"
        aria-label={t("tools.workspace")}
        className="glass-pill pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl p-1.5 shadow-xl dark:shadow-none transition-all duration-200 [scrollbar-width:none] *:shrink-0"
      >
        {/* Select / Default Pointer Mode */}
        <button
          type="button"
          title={t("map.select")}
          aria-label={t("map.select")}
          onClick={onCancelDraw}
          className={`flex size-10 items-center justify-center rounded-xl text-sm font-medium transition-all ${
            !activeKind && !measuring
              ? "bg-primary text-on-primary shadow-md shadow-primary/25 dark:shadow-none"
              : "text-ink hover:bg-surface-elevated/80 active:scale-95"
          }`}
        >
          <MousePointer className="size-4" />
        </button>

        <div className="mx-1 h-5 w-px bg-line/60" aria-hidden="true" />

        {/* Geometry Draw Tools */}
        {drawTools.map((tool) => {
          const Icon = tool.icon;
          const isActive = activeKind === tool.kind && !measuring;
          return (
            <button
              key={tool.kind}
              type="button"
              data-testid={tool.testId}
              title={t(tool.labelKey)}
              aria-label={t(tool.labelKey)}
              disabled={!canEdit || disabled}
              onClick={() => onBeginDraw(tool.kind, false)}
              className={`relative flex size-10 items-center justify-center rounded-xl text-sm font-medium transition-all ${
                isActive
                  ? "bg-primary text-on-primary shadow-md shadow-primary/25 dark:shadow-none ring-2 ring-primary/30"
                  : "text-ink hover:bg-surface-elevated/80 disabled:opacity-40 disabled:hover:bg-transparent active:scale-95"
              }`}
            >
              <Icon className="size-4" />
            </button>
          );
        })}

        <div className="mx-1 h-5 w-px bg-line/60" aria-hidden="true" />

        {/* Measurement Tools */}
        <button
          type="button"
          title={t("tools.measureDistance")}
          aria-label={t("tools.measureDistance")}
          disabled={!canEdit || disabled}
          onClick={() => onBeginDraw("LineString", true)}
          className={`flex size-10 items-center justify-center rounded-xl text-sm font-medium transition-all ${
            measuring && activeKind === "LineString"
              ? "bg-primary text-on-primary shadow-md shadow-primary/25 dark:shadow-none ring-2 ring-primary/30"
              : "text-ink hover:bg-surface-elevated/80 disabled:opacity-40 disabled:hover:bg-transparent active:scale-95"
          }`}
        >
          <Ruler className="size-4" />
        </button>

        <button
          type="button"
          title={t("tools.measureArea")}
          aria-label={t("tools.measureArea")}
          disabled={!canEdit || disabled}
          onClick={() => onBeginDraw("Polygon", true)}
          className={`flex size-10 items-center justify-center rounded-xl text-sm font-medium transition-all ${
            measuring && activeKind === "Polygon"
              ? "bg-primary text-on-primary shadow-md shadow-primary/25 dark:shadow-none ring-2 ring-primary/30"
              : "text-ink hover:bg-surface-elevated/80 disabled:opacity-40 disabled:hover:bg-transparent active:scale-95"
          }`}
        >
          <Scaling className="size-4" />
        </button>

        {/* GP-07 Snap & Ortho Toggles */}
        {onChangeSnapConfig && (
          <>
            <div className="mx-1 h-5 w-px bg-line/60" aria-hidden="true" />
            <div className="flex items-center rounded-xl border border-line/60 bg-surface-elevated/60 p-0.5">
              <button
                type="button"
                data-testid="snap-toggle"
                aria-pressed={snapConfig.enabled}
                title={t("snapping.toggle")}
                aria-label={t("snapping.toggle")}
                onClick={() =>
                  onChangeSnapConfig({ ...snapConfig, enabled: !snapConfig.enabled })
                }
                className={`flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold transition-all ${
                  snapConfig.enabled
                    ? "bg-primary text-on-primary"
                    : "text-ink-muted hover:bg-surface hover:text-ink"
                }`}
              >
                <Magnet className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t("snapping.toggle")}</span>
              </button>
              <button
                type="button"
                data-testid="snap-settings-toggle"
                aria-expanded={snapPopoverOpen}
                aria-label={t("snapping.settings")}
                title={t("snapping.settings")}
                onClick={() => setSnapPopoverOpen((v) => !v)}
                className="flex h-9 w-6 items-center justify-center rounded-lg text-ink-muted hover:bg-surface hover:text-ink"
              >
                <ChevronDown className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </>
        )}

        {onChangeOrthoConfig && (
          <div className="flex items-center rounded-xl border border-line/60 bg-surface-elevated/60 p-0.5">
            <button
              type="button"
              data-testid="ortho-toggle"
              aria-pressed={orthoConfig.enabled}
              title={t("snapping.orthoToggle", { step: orthoConfig.stepDeg })}
              aria-label={t("snapping.orthoToggle", { step: orthoConfig.stepDeg })}
              onClick={() =>
                onChangeOrthoConfig({ ...orthoConfig, enabled: !orthoConfig.enabled })
              }
              className={`flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold transition-all ${
                orthoConfig.enabled
                  ? "bg-primary text-on-primary"
                  : "text-ink-muted hover:bg-surface hover:text-ink"
              }`}
            >
              <CornerUpRight className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t("snapping.ortho")}</span>
            </button>
            <button
              type="button"
              data-testid="ortho-step-toggle"
              title={t("snapping.orthoToggle", { step: orthoConfig.stepDeg === 90 ? 45 : 90 })}
              onClick={() =>
                onChangeOrthoConfig({
                  ...orthoConfig,
                  stepDeg: orthoConfig.stepDeg === 90 ? 45 : 90,
                })
              }
              className="flex h-9 items-center justify-center rounded-lg px-1.5 font-mono text-xs font-bold text-ink-muted hover:bg-surface hover:text-ink"
            >
              {orthoConfig.stepDeg === 90 ? t("snapping.step90") : t("snapping.step45")}
            </button>
          </div>
        )}

        {/* GP-08 COGO Panel Toggle */}
        {onToggleCogo && (
          <button
            type="button"
            data-testid="cogo-toggle"
            aria-pressed={cogoOpen}
            title={t("cogo.openTooltip")}
            aria-label={t("cogo.openTooltip")}
            disabled={disabled}
            onClick={onToggleCogo}
            className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition-all ${
              cogoOpen
                ? "bg-primary text-on-primary shadow-md shadow-primary/25 dark:shadow-none"
                : "text-ink hover:bg-surface-elevated/80 disabled:opacity-40 active:scale-95"
            }`}
          >
            <Compass className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t("cogo.openButton")}</span>
          </button>
        )}

        {/* GP-09 CAD Geometry Operations Panel Toggle */}
        {onToggleCad && (
          <button
            type="button"
            data-testid="cad-toggle"
            aria-pressed={cadOpen}
            title={t("cad.openTooltip")}
            aria-label={t("cad.openTooltip")}
            disabled={disabled}
            onClick={onToggleCad}
            className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition-all ${
              cadOpen
                ? "bg-primary text-on-primary shadow-md shadow-primary/25 dark:shadow-none"
                : "text-ink hover:bg-surface-elevated/80 disabled:opacity-40 active:scale-95"
            }`}
          >
            <Scissors className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t("cad.openButton")}</span>
          </button>
        )}

        {/* GP-11 Snap-to-Road & Corridors Panel Toggle */}
        {onToggleRoute && (
          <button
            type="button"
            data-testid="route-toggle"
            aria-pressed={routeOpen}
            title={t("routes.openTooltip")}
            aria-label={t("routes.openTooltip")}
            disabled={disabled}
            onClick={onToggleRoute}
            className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition-all ${
              routeOpen
                ? "bg-primary text-on-primary shadow-md shadow-primary/25 dark:shadow-none"
                : "text-ink hover:bg-surface-elevated/80 disabled:opacity-40 active:scale-95"
            }`}
          >
            <Route className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t("routes.openButton")}</span>
          </button>
        )}

        <div className="mx-1 h-5 w-px bg-line/60" aria-hidden="true" />

        {/* Undo & Redo */}
        <button
          type="button"
          title={t("tools.undoLast")}
          aria-label={t("tools.undoLast")}
          disabled={disabled || !canUndo}
          onClick={onUndo}
          className="flex size-10 items-center justify-center rounded-xl text-ink transition-all hover:bg-surface-elevated/80 disabled:opacity-35 disabled:hover:bg-transparent active:scale-95"
        >
          <Undo2 className="size-4 gis-icon-rtl" />
        </button>

        <button
          type="button"
          title={t("tools.redoLast")}
          aria-label={t("tools.redoLast")}
          disabled={disabled || !canRedo}
          onClick={onRedo}
          className="flex size-10 items-center justify-center rounded-xl text-ink transition-all hover:bg-surface-elevated/80 disabled:opacity-35 disabled:hover:bg-transparent active:scale-95"
        >
          <Redo2 className="size-4 gis-icon-rtl" />
        </button>
      </div>

      {/* Snapping Settings Popover */}
      {snapPopoverOpen && onChangeSnapConfig && (
        <div
          data-testid="snap-settings-popover"
          role="dialog"
          aria-label={t("snapping.settings")}
          className="pointer-events-auto absolute top-full end-0 mt-2 z-40 w-64 rounded-2xl border border-line bg-surface-raised p-3.5 shadow-2xl dark:shadow-none space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-ink">{t("snapping.settings")}</span>
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-muted cursor-pointer">
              <input
                type="checkbox"
                checked={snapConfig.enabled}
                onChange={(e) =>
                  onChangeSnapConfig({ ...snapConfig, enabled: e.target.checked })
                }
                className="accent-primary"
              />
              <span>{t("snapping.enabled")}</span>
            </label>
          </div>

          <div className="space-y-1.5 text-sm">
            {(
              [
                ["vertices", "snapping.vertices"],
                ["midpoints", "snapping.midpoints"],
                ["edges", "snapping.edges"],
                ["basemapBuildings", "snapping.basemapBuildings"],
              ] as const
            ).map(([field, labelKey]) => (
              <label
                key={field}
                className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-ink-body hover:bg-surface cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={snapConfig[field]}
                  disabled={!snapConfig.enabled}
                  onChange={(e) =>
                    onChangeSnapConfig({ ...snapConfig, [field]: e.target.checked })
                  }
                  className="accent-primary"
                />
                <span>{t(labelKey)}</span>
              </label>
            ))}
          </div>

          <label className="block space-y-1 border-t border-line pt-2.5">
            <div className="flex items-center justify-between text-xs font-bold text-ink-muted">
              <span>{t("snapping.tolerance")}</span>
              <span className="font-mono text-ink">{snapConfig.tolerancePx} px</span>
            </div>
            <input
              type="range"
              min={4}
              max={24}
              step={1}
              value={snapConfig.tolerancePx}
              disabled={!snapConfig.enabled}
              onChange={(e) =>
                onChangeSnapConfig({ ...snapConfig, tolerancePx: Number(e.target.value) })
              }
              className="w-full accent-primary"
            />
          </label>

          <p className="text-xs text-ink-muted">{t("snapping.orthoHint")}</p>
        </div>
      )}
    </div>
  );
}

