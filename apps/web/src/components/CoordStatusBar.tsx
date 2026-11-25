import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy, Crosshair, Grid3x3, Lock, Unlock, X } from "lucide-react";
import {
  formatCoord,
  parseCoordInput,
  scaleRatioAt,
  zoomForScaleRatio,
  type CoordPair,
  type DisplayCrs,
} from "@damascus/shared";
import { gisNumberLocale } from "@damascus/ui";

export const DISPLAY_CRS_OPTIONS: readonly DisplayCrs[] = [
  "EPSG:4326",
  "WGS84_DMS",
  "EPSG:32637",
  "EPSG:22780",
  "EPSG:22770",
];

export const SCALE_LOCK_PRESETS = [
  250, 500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000,
] as const;
export type ScaleLockPreset = (typeof SCALE_LOCK_PRESETS)[number];

const CRS_STORAGE_KEY = "gis.displayCrs";

export function loadDisplayCrs(): DisplayCrs {
  try {
    const saved = localStorage.getItem(CRS_STORAGE_KEY);
    if (saved && (DISPLAY_CRS_OPTIONS as readonly string[]).includes(saved)) {
      return saved as DisplayCrs;
    }
  } catch {
    // Private browsing or SSR fallback.
  }
  return "EPSG:4326";
}

export function saveDisplayCrs(crs: DisplayCrs): void {
  try {
    localStorage.setItem(CRS_STORAGE_KEY, crs);
  } catch {
    // Ignore storage quota/permission errors.
  }
}

/** Rounds a live scale denominator into a readable survey integer (`1:N`). */
export function formatScaleDenominator(lat: number, zoom: number): number | null {
  try {
    const raw = scaleRatioAt(lat, zoom);
    if (!Number.isFinite(raw) || raw <= 0) return null;
    if (raw < 1_000) return Math.max(1, Math.round(raw / 10) * 10);
    if (raw < 10_000) return Math.round(raw / 50) * 50;
    if (raw < 100_000) return Math.round(raw / 250) * 250;
    return Math.round(raw / 1_000) * 1_000;
  } catch {
    return null;
  }
}

/** Computes the exact MapLibre zoom level for a locked scale denominator at a latitude. */
export function scaleLockZoom(lat: number, denominator: number): number | null {
  try {
    const z = zoomForScaleRatio(lat, denominator);
    return Number.isFinite(z) ? Math.min(22, Math.max(0, z)) : null;
  } catch {
    return null;
  }
}

export interface CoordStatusBarProps {
  /** Live cursor coordinate `[lon, lat]`, falling back to map center when pointer leaves. */
  coord: CoordPair | null;
  /** Current map center latitude (degrees) for exact scale ratio calculation. */
  centerLat: number;
  /** Current MapLibre zoom level. */
  zoom: number;
  /** Active display CRS. */
  crs: DisplayCrs;
  onChangeCrs: (crs: DisplayCrs) => void;
  /** Locked scale denominator (`null` = free zoom). */
  lockedScale: number | null;
  onSelectScale: (denominator: number | null) => void;
  /** Coordinate grid overlay visibility. */
  gridEnabled: boolean;
  onToggleGrid: () => void;
  /** Called when the user submits a valid coordinate in Jump-to-Coord. */
  onJumpToCoord: (point: CoordPair, detectedCrs: DisplayCrs) => void;
  disabled?: boolean;
}

export default function CoordStatusBar({
  coord,
  centerLat,
  zoom,
  crs,
  onChangeCrs,
  lockedScale,
  onSelectScale,
  gridEnabled,
  onToggleGrid,
  onJumpToCoord,
  disabled = false,
}: CoordStatusBarProps) {
  const { t, i18n } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpInput, setJumpInput] = useState("");
  const [jumpError, setJumpError] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const jumpButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const formatted = useMemo(() => {
    if (!coord) return null;
    try {
      return formatCoord(coord, crs);
    } catch {
      return null;
    }
  }, [coord, crs]);

  const liveDenominator = useMemo(
    () => lockedScale ?? formatScaleDenominator(centerLat, zoom),
    [lockedScale, centerLat, zoom],
  );

  const parsedPreview = useMemo(() => {
    if (!jumpInput.trim()) return null;
    return parseCoordInput(jumpInput, crs);
  }, [jumpInput, crs]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!jumpOpen) return;
    inputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setJumpOpen(false);
        jumpButtonRef.current?.focus();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (
        target instanceof Node &&
        (popoverRef.current?.contains(target) || jumpButtonRef.current?.contains(target))
      ) {
        return;
      }
      setJumpOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [jumpOpen]);

  function handleCopy() {
    if (!formatted) return;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(formatted.primary).then(
        () => setCopied(true),
        () => undefined,
      );
    } else {
      setCopied(true);
    }
  }

  function handleJumpSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = parseCoordInput(jumpInput, crs);
    if (!parsed) {
      setJumpError(true);
      return;
    }
    setJumpError(false);
    onJumpToCoord(parsed.point, parsed.detectedCrs);
    setJumpOpen(false);
    setJumpInput("");
  }

  const numberFormatter = useMemo(
    () => new Intl.NumberFormat(gisNumberLocale(i18n.language), { maximumFractionDigits: 0 }),
    [i18n.language],
  );

  return (
    <div
      data-testid="coord-status-bar"
      role="region"
      aria-label={t("coords.barLabel")}
      className="gis-coord-bar gis-no-print glass-panel pointer-events-auto relative flex flex-wrap items-center gap-1.5 rounded-xl px-2 py-1 text-xs sm:text-sm shadow-lg dark:shadow-none"
    >
      {/* CRS Selector */}
      <label className="flex items-center">
        <span className="sr-only">{t("coords.crsLabel")}</span>
        <select
          data-testid="crs-select"
          aria-label={t("coords.crsLabel")}
          value={crs}
          disabled={disabled}
          onChange={(e) => onChangeCrs(e.target.value as DisplayCrs)}
          className="max-w-[7.5rem] truncate rounded-lg border border-line/70 bg-surface-sunken px-1.5 py-0.5 text-xs sm:text-sm font-bold text-ink focus:outline-none focus:ring-2 focus:ring-primary/40 sm:max-w-[11rem]"
        >
          {DISPLAY_CRS_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {t(`coords.crs.${option.replace(":", "_")}`)}
            </option>
          ))}
        </select>
      </label>

      {/* Live formatted coordinates */}
      <span
        data-testid="coord-readout"
        dir="ltr"
        className="min-w-0 truncate font-mono text-xs sm:text-sm font-medium text-ink tabular-nums select-all"
      >
        {formatted ? formatted.primary : "—"}
      </span>

      {/* One-click Copy */}
      <button
        type="button"
        data-testid="coord-copy"
        disabled={disabled || !formatted}
        onClick={handleCopy}
        title={t(copied ? "tools.copied" : "coords.copy")}
        aria-label={t(copied ? "tools.copied" : "coords.copy")}
        className={`flex size-6 sm:size-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
          copied
            ? "bg-primary-subtle text-primary-strong"
            : "text-ink-muted hover:bg-surface-elevated hover:text-ink disabled:opacity-40"
        }`}
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>

      {/* Jump-to-Coord Trigger */}
      <button
        ref={jumpButtonRef}
        type="button"
        data-testid="coord-jump-toggle"
        disabled={disabled}
        aria-expanded={jumpOpen}
        onClick={() => {
          setJumpOpen((v) => !v);
          setJumpError(false);
        }}
        title={t("coords.jumpTitle")}
        aria-label={t("coords.jumpTitle")}
        className={`flex size-6 sm:size-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
          jumpOpen
            ? "bg-primary-subtle text-primary-strong"
            : "text-ink-muted hover:bg-surface-elevated hover:text-ink disabled:opacity-40"
        }`}
      >
        <Crosshair className="size-3.5" />
      </button>

      <div className="hidden h-4 w-px bg-line/70 sm:block" aria-hidden="true" />

      {/* Live Scale + Scale Lock Selector */}
      <div className="flex items-center gap-1">
        <span
          className={lockedScale ? "text-primary" : "text-ink-muted"}
          title={t(lockedScale ? "coords.scaleLocked" : "coords.scaleFree")}
          aria-hidden="true"
        >
          {lockedScale ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
        </span>
        <select
          data-testid="scale-lock-select"
          aria-label={t("coords.scaleLabel")}
          dir="ltr"
          value={lockedScale ? String(lockedScale) : "free"}
          disabled={disabled}
          onChange={(e) => {
            const val = e.target.value;
            onSelectScale(val === "free" ? null : Number(val));
          }}
          className="rounded-lg border border-line/70 bg-surface-sunken px-1.5 py-0.5 font-mono text-xs sm:text-sm font-bold text-ink tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
        >
          <option value="free">
            {liveDenominator ? `1:${numberFormatter.format(liveDenominator)}` : "1:—"}
          </option>
          {SCALE_LOCK_PRESETS.map((preset) => (
            <option key={preset} value={String(preset)}>
              {`1:${numberFormatter.format(preset)}`}
            </option>
          ))}
        </select>
      </div>

      {/* Coordinate Grid Toggle */}
      <button
        type="button"
        data-testid="coord-grid-toggle"
        disabled={disabled}
        aria-pressed={gridEnabled}
        onClick={onToggleGrid}
        title={t("coords.gridToggle")}
        aria-label={t("coords.gridToggle")}
        className={`flex size-6 sm:size-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
          gridEnabled
            ? "bg-primary-subtle text-primary-strong"
            : "text-ink-muted hover:bg-surface-elevated hover:text-ink disabled:opacity-40"
        }`}
      >
        <Grid3x3 className="size-3.5" />
      </button>

      {/* Jump-to-Coord Popover */}
      {jumpOpen && (
        <div
          ref={popoverRef}
          data-testid="coord-jump-popover"
          role="dialog"
          aria-label={t("coords.jumpTitle")}
          className="solid-panel absolute bottom-full start-0 mb-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface-raised p-3 shadow-2xl dark:shadow-none space-y-2 z-40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-ink">{t("coords.jumpTitle")}</span>
            <button
              type="button"
              onClick={() => setJumpOpen(false)}
              aria-label={t("tools.dismiss")}
              className="rounded p-0.5 text-ink-muted hover:bg-surface-elevated hover:text-ink"
            >
              <X className="size-4" />
            </button>
          </div>
          <form onSubmit={handleJumpSubmit} className="space-y-2">
            <input
              ref={inputRef}
              type="text"
              dir="ltr"
              data-testid="coord-jump-input"
              value={jumpInput}
              onChange={(e) => {
                setJumpInput(e.target.value);
                setJumpError(false);
              }}
              placeholder={t("coords.jumpPlaceholder")}
              className="w-full rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5 font-mono text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            {parsedPreview && (
              <div className="rounded-lg bg-primary-subtle px-2.5 py-1.5 text-sm text-primary-strong space-y-0.5">
                <div className="font-bold">
                  {t(`coords.crs.${parsedPreview.detectedCrs.replace(":", "_")}`)}
                </div>
                <div dir="ltr" className="font-mono tabular-nums">
                  {formatCoord(parsedPreview.point, "EPSG:4326").primary}
                </div>
              </div>
            )}
            {jumpError && (
              <p role="alert" className="text-sm font-bold text-danger">
                {t("coords.jumpInvalid")}
              </p>
            )}
            <p className="text-xs text-ink-muted">{t("coords.jumpHint")}</p>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setJumpOpen(false)}
                className="rounded-lg border border-line bg-surface-elevated px-3 py-1.5 text-sm font-bold text-ink hover:bg-surface"
              >
                {t("map.cancel")}
              </button>
              <button
                type="submit"
                data-testid="coord-jump-submit"
                disabled={!jumpInput.trim()}
                className="rounded-lg bg-primary px-3 py-1.5 text-sm font-bold text-on-primary hover:bg-primary-hover disabled:opacity-40"
              >
                {t("coords.jumpAction")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
