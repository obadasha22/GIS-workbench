import React from "react";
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
} from "lucide-react";
import type { DrawKind } from "../map/MapCanvas";

interface ActionDockProps {
  activeKind: DrawKind | null;
  measuring: boolean;
  canEdit: boolean;
  canUndo: boolean;
  canRedo: boolean;
  disabled: boolean;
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
  onBeginDraw,
  onCancelDraw,
  onUndo,
  onRedo,
}: ActionDockProps) {
  const { t } = useTranslation();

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
      role="toolbar"
      aria-label={t("tools.workspace")}
      className="glass-pill pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl p-1.5 shadow-xl transition-all duration-200 [scrollbar-width:none] *:shrink-0"
    >
      {/* Select / Default Pointer Mode */}
      <button
        type="button"
        title={t("map.select")}
        aria-label={t("map.select")}
        onClick={onCancelDraw}
        className={`flex size-10 items-center justify-center rounded-xl text-sm font-medium transition-all ${
          !activeKind && !measuring
            ? "bg-primary text-white shadow-md shadow-primary/25"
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
                ? "bg-primary text-white shadow-md shadow-primary/25 ring-2 ring-primary/30"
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
            ? "bg-primary text-white shadow-md shadow-primary/25 ring-2 ring-primary/30"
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
            ? "bg-primary text-white shadow-md shadow-primary/25 ring-2 ring-primary/30"
            : "text-ink hover:bg-surface-elevated/80 disabled:opacity-40 disabled:hover:bg-transparent active:scale-95"
        }`}
      >
        <Scaling className="size-4" />
      </button>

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
        <Undo2 className="size-4 rtl:scale-x-[-1]" />
      </button>

      <button
        type="button"
        title={t("tools.redoLast")}
        aria-label={t("tools.redoLast")}
        disabled={disabled || !canRedo}
        onClick={onRedo}
        className="flex size-10 items-center justify-center rounded-xl text-ink transition-all hover:bg-surface-elevated/80 disabled:opacity-35 disabled:hover:bg-transparent active:scale-95"
      >
        <Redo2 className="size-4 rtl:scale-x-[-1]" />
      </button>
    </div>
  );
}
