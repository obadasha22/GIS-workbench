import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Plus,
  Minus,
  Compass,
  Crosshair,
  Maximize2,
  Home,
  Shield,
  Expand,
  Shrink,
} from "lucide-react";
import MapLayersMenu from "./MapLayersMenu";

interface MapControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetBearing: () => void;
  onLocateMe: () => void;
  onFitFeatures: () => void;
  onHome: () => void;
  onToggleBoundaries: (visible: boolean) => void;
  hasFeatures: boolean;
  disabled?: boolean;
}

export default function MapControls({
  onZoomIn,
  onZoomOut,
  onResetBearing,
  onLocateMe,
  onFitFeatures,
  onHome,
  onToggleBoundaries,
  hasFeatures,
  disabled,
}: MapControlsProps) {
  const { t } = useTranslation();
  const [boundariesVisible, setBoundariesVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  function toggleBoundaries() {
    const next = !boundariesVisible;
    setBoundariesVisible(next);
    onToggleBoundaries(next);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen();
      setIsFullscreen(true);
    } else {
      if (document.exitFullscreen) {
        void document.exitFullscreen();
        setIsFullscreen(false);
      }
    }
  }

  return (
    <div
      role="group"
      aria-label={t("map.controls")}
      className="pointer-events-auto flex flex-col gap-1.5"
    >
      {/* Zoom stack */}
      <div className="glass-panel flex flex-col overflow-hidden rounded-xl shadow-lg dark:shadow-none">
        <button
          type="button"
          title={t("map.zoomIn")}
          aria-label={t("map.zoomIn")}
          disabled={disabled}
          onClick={onZoomIn}
          className="flex size-9 items-center justify-center text-ink transition-colors hover:bg-surface-elevated active:bg-line/40 disabled:opacity-40"
        >
          <Plus className="size-4" />
        </button>
        <div className="h-px w-full bg-line/60" aria-hidden="true" />
        <button
          type="button"
          title={t("map.zoomOut")}
          aria-label={t("map.zoomOut")}
          disabled={disabled}
          onClick={onZoomOut}
          className="flex size-9 items-center justify-center text-ink transition-colors hover:bg-surface-elevated active:bg-line/40 disabled:opacity-40"
        >
          <Minus className="size-4" />
        </button>
      </div>

      {/* Navigation utilities */}
      <div className="glass-panel flex flex-col overflow-hidden rounded-xl shadow-lg dark:shadow-none">
        <button
          type="button"
          title={t("map.resetBearing")}
          aria-label={t("map.resetBearing")}
          disabled={disabled}
          onClick={onResetBearing}
          className="flex size-9 items-center justify-center text-ink transition-colors hover:bg-surface-elevated active:bg-line/40 disabled:opacity-40"
        >
          <Compass className="size-4" />
        </button>
        <div className="h-px w-full bg-line/60" aria-hidden="true" />
        <button
          type="button"
          title={t("map.locateMe")}
          aria-label={t("map.locateMe")}
          disabled={disabled}
          onClick={onLocateMe}
          className="flex size-9 items-center justify-center text-ink transition-colors hover:bg-surface-elevated active:bg-line/40 disabled:opacity-40"
        >
          <Crosshair className="size-4" />
        </button>
        <div className="h-px w-full bg-line/60" aria-hidden="true" />
        <button
          type="button"
          title={t("map.homeView")}
          aria-label={t("map.homeView")}
          disabled={disabled}
          onClick={onHome}
          className="flex size-9 items-center justify-center text-ink transition-colors hover:bg-surface-elevated active:bg-line/40 disabled:opacity-40"
        >
          <Home className="size-4" />
        </button>
        {hasFeatures && (
          <>
            <div className="h-px w-full bg-line/60" aria-hidden="true" />
            <button
              type="button"
              title={t("tools.fit")}
              aria-label={t("tools.fit")}
              disabled={disabled}
              onClick={onFitFeatures}
              className="flex size-9 items-center justify-center text-ink transition-colors hover:bg-surface-elevated active:bg-line/40 disabled:opacity-40"
            >
              <Maximize2 className="size-4" />
            </button>
          </>
        )}
      </div>

      {/* Map layers */}
      <div className="glass-panel relative flex flex-col rounded-xl shadow-lg dark:shadow-none">
        <MapLayersMenu />
      </div>

      {/* Toggles */}
      <div className="glass-panel flex flex-col overflow-hidden rounded-xl shadow-lg dark:shadow-none">
        <button
          type="button"
          title={t("tools.boundaries")}
          aria-label={t("tools.boundaries")}
          aria-pressed={boundariesVisible}
          disabled={disabled}
          onClick={toggleBoundaries}
          className={`flex size-9 items-center justify-center transition-colors ${
            boundariesVisible
              ? "bg-primary-subtle text-primary-strong"
              : "text-ink hover:bg-surface-elevated disabled:opacity-40"
          }`}
        >
          <Shield className="size-4" />
        </button>

        <div className="h-px w-full bg-line/60" aria-hidden="true" />
        <button
          type="button"
          title={t(isFullscreen ? "map.exitFullscreen" : "map.fullscreen")}
          aria-label={t(isFullscreen ? "map.exitFullscreen" : "map.fullscreen")}
          onClick={toggleFullscreen}
          className="flex size-9 items-center justify-center text-ink transition-colors hover:bg-surface-elevated active:bg-line/40"
        >
          {isFullscreen ? <Shrink className="size-4" /> : <Expand className="size-4" />}
        </button>
      </div>
    </div>
  );
}
