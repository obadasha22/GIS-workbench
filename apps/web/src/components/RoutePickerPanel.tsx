import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LineString } from "geojson";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  EyeOff,
  Lock,
  MapPin,
  PencilLine,
  RefreshCw,
  Route,
  Save,
  Trash2,
  X,
} from "lucide-react";
import type { CoordPair, Layer } from "@damascus/shared";
import { formatGisNumber } from "@damascus/ui";
import { layerName } from "../lib/names";
import {
  buildRoadGraph,
  buildStreetCorridor,
  routeAStar,
  routeViaWaypoints,
  snapPointToRoadGraph,
  type RoadGraph,
  type RoadInputFeature,
  type RouteResult,
  type SnappedRoadPoint,
  type StreetCorridorResult,
} from "../map/road-router";

export type RoutePickerMode = "route" | "segment";

export interface RouteWaypoint {
  id: string;
  rawLngLat: CoordPair;
}

export interface PickedBasemapRoad {
  sourceId: string | null;
  geometry: LineString;
  roadClass: string;
  name: string | null;
  oneway: boolean;
  lengthMeters: number;
}

export interface RoutePreviewData {
  waypoints: Array<{ index: number; lngLat: CoordPair; snapped: boolean }>;
  routeLine: LineString | null;
  isFallback: boolean;
  corridor: StreetCorridorResult | null;
  pickedRoad: LineString | null;
}

export interface SaveRoutePayload {
  name: string;
  /** `null` instructs workspace to create a new `routes` layer automatically. */
  layerId: string | null;
  geometry: LineString;
  distanceMeters: number;
  roadNames: string[];
  roadWidthMeters: number | null;
  oneway: boolean;
  corridorAreaSqM: number | null;
}

export interface RouteComputationSummary {
  graph: RoadGraph;
  snappedWaypoints: Array<SnappedRoadPoint | null>;
  route: RouteResult | null;
  corridor: StreetCorridorResult | null;
}

export interface RoutePickerPanelProps {
  open: boolean;
  initialMode?: RoutePickerMode;
  mode: RoutePickerMode;
  onModeChange: (mode: RoutePickerMode) => void;
  canEdit: boolean;
  canPublish?: boolean;
  busy?: boolean;
  layers: Layer[];
  activeLayerId: string;
  viewportRoads: RoadInputFeature[];
  waypoints: RouteWaypoint[];
  pickedRoad: PickedBasemapRoad | null;
  onChangeWaypoints: (next: RouteWaypoint[]) => void;
  onClearPickedRoad: () => void;
  onRefreshRoads: () => void;
  onPreviewChange: (preview: RoutePreviewData | null) => void;
  onSaveRoute: (payload: SaveRoutePayload) => Promise<void> | void;
  onAdoptRoad: (
    road: PickedBasemapRoad,
    roadWidthMeters: number | null,
    oneway: boolean,
  ) => Promise<void> | void;
  onHideRoad: (road: PickedBasemapRoad) => Promise<void> | void;
  onClose: () => void;
}

const INPUT_CLASS =
  "w-full rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5 text-base font-mono text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-50";

const TEXT_INPUT_CLASS =
  "w-full rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5 text-base text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-50";

const CORRIDOR_WIDTH_PRESETS = [0, 12, 20, 30] as const;

export function computeRouteAndCorridor(
  roads: readonly RoadInputFeature[],
  waypoints: readonly RouteWaypoint[],
  options: {
    respectOneway: boolean;
    roadWidthMeters: number;
    onewayArrows: boolean;
  },
): RouteComputationSummary {
  const graph = buildRoadGraph(roads, { respectOneway: options.respectOneway });
  const snappedWaypoints = waypoints.map((wp) => snapPointToRoadGraph(graph, wp.rawLngLat));

  let route: RouteResult | null = null;
  if (waypoints.length === 2) {
    route = routeAStar(graph, waypoints[0]!.rawLngLat, waypoints[1]!.rawLngLat, {
      respectOneway: options.respectOneway,
    });
  } else if (waypoints.length > 2) {
    route = routeViaWaypoints(
      graph,
      waypoints.map((w) => w.rawLngLat),
      { respectOneway: options.respectOneway },
    );
  }

  let corridor: StreetCorridorResult | null = null;
  if (route && Number.isFinite(options.roadWidthMeters) && options.roadWidthMeters > 0) {
    try {
      corridor = buildStreetCorridor(route.geometry, options.roadWidthMeters, {
        oneway: options.onewayArrows,
      });
    } catch {
      corridor = null;
    }
  }

  return { graph, snappedWaypoints, route, corridor };
}

export function formatRouteDistance(
  meters: number,
  locale: string,
  units: { meters: string; kilometers: string },
): string {
  if (!Number.isFinite(meters) || meters <= 0) {
    return `0 ${units.meters}`;
  }
  if (meters >= 1000) {
    return `${formatGisNumber(meters / 1000, locale, { maximumFractionDigits: 2 })} ${units.kilometers}`;
  }
  return `${formatGisNumber(Math.round(meters), locale, { maximumFractionDigits: 0 })} ${units.meters}`;
}

export function RoutePickerPanel({
  open,
  mode,
  onModeChange,
  canEdit,
  canPublish = false,
  busy = false,
  layers,
  activeLayerId,
  viewportRoads,
  waypoints,
  pickedRoad,
  onChangeWaypoints,
  onClearPickedRoad,
  onRefreshRoads,
  onPreviewChange,
  onSaveRoute,
  onAdoptRoad,
  onHideRoad,
  onClose,
}: RoutePickerPanelProps) {
  const { t, i18n } = useTranslation();
  const [respectOneway, setRespectOneway] = useState(true);
  const [roadWidthStr, setRoadWidthStr] = useState("0");
  const [onewayArrows, setOnewayArrows] = useState(false);
  const [routeName, setRouteName] = useState("");
  const [error, setError] = useState("");

  // Prefer an existing unlocked `routes` layer by default, else the active layer, else auto-create.
  const defaultLayerId = useMemo(() => {
    const routesLayer = layers.find((l) => l.kind === "routes" && (!l.locked || canPublish));
    if (routesLayer) return routesLayer.id;
    const active = layers.find((l) => l.id === activeLayerId && (!l.locked || canPublish));
    if (active) return active.id;
    const firstUnlocked = layers.find((l) => !l.locked || canPublish);
    return firstUnlocked?.id ?? "__auto_routes__";
  }, [layers, activeLayerId, canPublish]);

  const [targetLayerId, setTargetLayerId] = useState<string>(defaultLayerId);

  useEffect(() => {
    if (
      targetLayerId !== "__auto_routes__" &&
      !layers.some((l) => l.id === targetLayerId)
    ) {
      setTargetLayerId(defaultLayerId);
    }
  }, [layers, targetLayerId, defaultLayerId]);

  const parsedWidth = useMemo(() => {
    const trimmed = roadWidthStr.trim();
    if (!trimmed) return 0;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.min(120, Math.max(1, num));
  }, [roadWidthStr]);

  const selectedLayerObj = useMemo(
    () => (targetLayerId === "__auto_routes__" ? null : layers.find((l) => l.id === targetLayerId) ?? null),
    [layers, targetLayerId],
  );
  const targetLayerLocked = Boolean(selectedLayerObj?.locked && !canPublish);

  const computed = useMemo(
    () =>
      open
        ? computeRouteAndCorridor(viewportRoads, waypoints, {
            respectOneway,
            roadWidthMeters: parsedWidth,
            onewayArrows,
          })
        : null,
    [open, viewportRoads, waypoints, respectOneway, parsedWidth, onewayArrows],
  );

  // Sync live route / corridor / picked-road preview onto MapCanvas
  useEffect(() => {
    if (!open || !computed) {
      onPreviewChange(null);
      return;
    }

    if (mode === "segment") {
      let segmentCorridor: StreetCorridorResult | null = null;
      if (pickedRoad && parsedWidth > 0) {
        try {
          segmentCorridor = buildStreetCorridor(pickedRoad.geometry, parsedWidth, {
            oneway: onewayArrows || pickedRoad.oneway,
          });
        } catch {
          segmentCorridor = null;
        }
      }
      onPreviewChange(
        pickedRoad
          ? {
              waypoints: [],
              routeLine: pickedRoad.geometry,
              isFallback: false,
              corridor: segmentCorridor,
              pickedRoad: pickedRoad.geometry,
            }
          : null,
      );
      return;
    }

    onPreviewChange({
      waypoints: waypoints.map((wp, idx) => {
        const snap = computed.snappedWaypoints[idx];
        return {
          index: idx + 1,
          lngLat: snap ? snap.lngLat : wp.rawLngLat,
          snapped: Boolean(snap),
        };
      }),
      routeLine: computed.route?.geometry ?? null,
      isFallback: Boolean(computed.route?.isFallbackStraightLine),
      corridor: computed.corridor,
      pickedRoad: null,
    });
  }, [open, mode, computed, waypoints, pickedRoad, parsedWidth, onewayArrows, onPreviewChange]);

  useEffect(() => {
    return () => {
      onPreviewChange(null);
    };
  }, [onPreviewChange]);

  if (!open) return null;

  function moveWaypoint(index: number, delta: -1 | 1) {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= waypoints.length) return;
    const copy = [...waypoints];
    const [item] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, item!);
    onChangeWaypoints(copy);
  }

  function removeWaypoint(id: string) {
    onChangeWaypoints(waypoints.filter((w) => w.id !== id));
  }

  async function handleSave() {
    if (!canEdit || busy || targetLayerLocked) return;
    if (!computed?.route || waypoints.length < 2) {
      setError(t("routes.save.needWaypoints"));
      return;
    }
    setError("");
    const fallbackName =
      computed.route.roadNames.length > 0
        ? computed.route.roadNames.slice(0, 2).join(" – ")
        : t("routes.save.defaultName");
    await onSaveRoute({
      name: routeName.trim() || fallbackName,
      layerId: targetLayerId === "__auto_routes__" ? null : targetLayerId,
      geometry: computed.route.geometry,
      distanceMeters: computed.route.distanceMeters,
      roadNames: computed.route.roadNames,
      roadWidthMeters: parsedWidth > 0 ? (computed.corridor?.roadWidthMeters ?? parsedWidth) : null,
      oneway: onewayArrows,
      corridorAreaSqM: computed.corridor ? Math.round(computed.corridor.areaSqM * 10) / 10 : null,
    });
    setRouteName("");
  }

  const distanceText = computed?.route
    ? formatRouteDistance(computed.route.distanceMeters, i18n.language, {
        meters: t("tools.meters"),
        kilometers: t("tools.kilometers"),
      })
    : null;

  return (
    <aside
      data-testid="route-picker-panel"
      aria-label={t("routes.title")}
      className="gis-no-print fixed bottom-4 end-4 z-30 flex max-h-[78vh] w-[min(94vw,410px)] flex-col overflow-hidden rounded-2xl border border-line bg-surface-raised shadow-2xl dark:shadow-none md:top-[8.75rem] md:bottom-auto md:max-h-[calc(100vh-10rem)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-elevated px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Route className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="truncate text-sm font-bold text-ink">{t("routes.title")}</h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="route-refresh-roads"
            onClick={onRefreshRoads}
            title={t("routes.refreshRoads")}
            aria-label={t("routes.refreshRoads")}
            className="rounded-lg p-1 text-ink-muted hover:bg-surface hover:text-ink"
          >
            <RefreshCw className="size-4" />
          </button>
          <button
            type="button"
            data-testid="route-close"
            onClick={() => {
              onPreviewChange(null);
              onClose();
            }}
            aria-label={t("routes.close")}
            title={t("routes.close")}
            className="rounded-lg p-1 text-ink-muted hover:bg-surface hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* Mode Tabs */}
      <div
        role="tablist"
        className="grid grid-cols-2 gap-1 border-b border-line bg-surface/60 p-1"
      >
        {(["route", "segment"] as const).map((m) => {
          const active = mode === m;
          return (
            <button
              key={m}
              type="button"
              role="tab"
              data-testid={`route-mode-${m}`}
              aria-selected={active}
              onClick={() => {
                onModeChange(m);
                setError("");
              }}
              className={`rounded-lg px-2 py-1.5 text-sm font-bold transition-colors ${
                active
                  ? "bg-primary text-on-primary"
                  : "text-ink-muted hover:bg-surface-elevated hover:text-ink"
              }`}
            >
              {t(`routes.modes.${m}`)}
            </button>
          );
        })}
      </div>

      {/* Viewport Road Graph Status */}
      <div
        data-testid="route-graph-status"
        className={`flex items-center justify-between gap-2 border-b border-line px-3.5 py-1.5 text-xs font-medium ${
          viewportRoads.length > 0
            ? "bg-primary-subtle/60 text-primary-strong"
            : "bg-warn-subtle text-warn"
        }`}
      >
        <span className="truncate">
          {viewportRoads.length > 0
            ? t("routes.graphStatus", {
                roads: formatGisNumber(viewportRoads.length, i18n.language),
              })
            : t("routes.graphEmpty")}
        </span>
      </div>

      {/* Read-only warning */}
      {!canEdit && (
        <div
          role="status"
          data-testid="route-readonly-warning"
          className="mx-3 mt-2.5 flex items-center gap-2 rounded-xl border border-warn/40 bg-warn-subtle px-3 py-2 text-sm font-medium text-warn"
        >
          <Lock className="size-4 shrink-0" aria-hidden="true" />
          <span>{t("cad.readOnlyWarning")}</span>
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          data-testid="route-error"
          className="mx-3 mt-2.5 rounded-xl border border-danger/30 bg-danger-subtle px-3 py-2 text-sm font-medium text-danger"
        >
          {error}
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {mode === "route" ? (
          <>
            <p className="text-xs text-ink-muted">{t("routes.clickToAddWaypoint")}</p>

            {/* Waypoints List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-ink">
                  {t("routes.waypointsTitle", {
                    count: formatGisNumber(waypoints.length, i18n.language),
                  })}
                </span>
                {waypoints.length > 0 && (
                  <button
                    type="button"
                    data-testid="route-clear-stops"
                    onClick={() => onChangeWaypoints([])}
                    className="rounded-lg border border-line bg-surface-elevated px-2 py-0.5 text-xs font-bold text-ink-muted hover:bg-surface hover:text-ink"
                  >
                    {t("routes.clearStops")}
                  </button>
                )}
              </div>

              {waypoints.length === 0 ? (
                <p
                  data-testid="route-waypoints-empty"
                  className="rounded-xl border border-line/60 bg-surface/50 p-3 text-xs text-ink-muted"
                >
                  {t("routes.waypointsEmpty")}
                </p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {waypoints.map((wp, idx) => {
                    const snap = computed?.snappedWaypoints[idx] ?? null;
                    return (
                      <div
                        key={wp.id}
                        data-testid="route-waypoint-row"
                        className="flex items-center justify-between gap-1.5 rounded-xl border border-line/60 bg-surface/50 px-2.5 py-1.5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-on-primary tabular-nums">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <span className="block truncate text-xs font-bold text-ink">
                              {t("routes.stopLabel", { index: idx + 1 })}
                            </span>
                            <span
                              className={`block text-xs font-medium ${
                                snap ? "text-primary-strong" : "text-warn"
                              }`}
                            >
                              {snap
                                ? t("routes.snappedBadge", {
                                    dist: formatGisNumber(Math.round(snap.distanceMeters), i18n.language),
                                  })
                                : t("routes.offRoadBadge")}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveWaypoint(idx, -1)}
                            aria-label={t("routes.moveUp")}
                            title={t("routes.moveUp")}
                            className="rounded-md p-1 text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-30"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === waypoints.length - 1}
                            onClick={() => moveWaypoint(idx, 1)}
                            aria-label={t("routes.moveDown")}
                            title={t("routes.moveDown")}
                            className="rounded-md p-1 text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-30"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeWaypoint(wp.id)}
                            aria-label={t("routes.removeStop")}
                            title={t("routes.removeStop")}
                            className="rounded-md p-1 text-ink-muted hover:bg-danger-subtle hover:text-danger"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Respect One-Way Toggle */}
            <label className="flex items-center gap-2 rounded-xl border border-line/60 bg-surface/50 px-3 py-2 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                data-testid="route-respect-oneway"
                checked={respectOneway}
                onChange={(e) => setRespectOneway(e.target.checked)}
                className="accent-primary"
              />
              <span>{t("routes.respectOneway")}</span>
            </label>

            {/* Computed Route Metrics */}
            {computed?.route && (
              <div
                data-testid="route-metrics"
                className="rounded-xl border border-line bg-surface/60 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-bold text-ink-muted">{t("routes.distance")}</span>
                  <span
                    data-testid="route-distance-value"
                    className="font-mono font-bold text-ink tabular-nums"
                  >
                    {distanceText}
                  </span>
                </div>

                {computed.route.roadNames.length > 0 && (
                  <div className="space-y-1">
                    <span className="block text-xs font-bold text-ink-muted">
                      {t("routes.roadNames")}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {computed.route.roadNames.map((rn) => (
                        <span
                          key={rn}
                          className="rounded-md border border-line/60 bg-surface-elevated px-2 py-0.5 text-xs font-medium text-ink"
                        >
                          {rn}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {computed.route.isFallbackStraightLine && (
                  <div
                    role="status"
                    data-testid="route-fallback-warning"
                    className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn-subtle px-2.5 py-2 text-xs font-bold text-warn"
                  >
                    <AlertTriangle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{t("routes.fallbackWarning")}</span>
                  </div>
                )}
              </div>
            )}

            {/* Planned Street Corridor Options */}
            <div className="rounded-xl border border-line bg-surface/50 p-3 space-y-2.5">
              <span className="block text-sm font-bold text-ink">
                {t("routes.corridor.title")}
              </span>

              <div className="grid grid-cols-4 gap-1.5">
                {CORRIDOR_WIDTH_PRESETS.map((preset) => {
                  const active = (preset === 0 && parsedWidth === 0) || parsedWidth === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      data-testid={`corridor-preset-${preset}`}
                      onClick={() => setRoadWidthStr(String(preset))}
                      className={`rounded-lg border px-2 py-1.5 text-xs font-bold transition-colors ${
                        active
                          ? "border-primary bg-primary text-on-primary"
                          : "border-line bg-surface-elevated text-ink hover:bg-surface"
                      }`}
                    >
                      {preset === 0
                        ? t("routes.corridor.none")
                        : t("routes.corridor.presetWidth", {
                            width: formatGisNumber(preset, i18n.language),
                          })}
                    </button>
                  );
                })}
              </div>

              <label className="block space-y-1">
                <span className="block text-xs font-bold text-ink-muted">
                  {t("routes.corridor.widthLabel")}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  data-testid="corridor-width-input"
                  value={roadWidthStr}
                  onChange={(e) => setRoadWidthStr(e.target.value)}
                  className={INPUT_CLASS}
                />
              </label>

              <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="corridor-oneway-arrows"
                  checked={onewayArrows}
                  disabled={parsedWidth <= 0}
                  onChange={(e) => setOnewayArrows(e.target.checked)}
                  className="accent-primary disabled:opacity-40"
                />
                <span className={parsedWidth <= 0 ? "text-ink-muted" : ""}>
                  {t("routes.corridor.onewayArrows")}
                </span>
              </label>

              {computed?.corridor && (
                <div
                  data-testid="corridor-area-readout"
                  className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary-subtle px-2.5 py-1.5 text-xs font-bold text-primary-strong"
                >
                  <span>{t("routes.corridor.areaLabel")}</span>
                  <span className="font-mono tabular-nums">
                    {t("routes.corridor.areaValue", {
                      sqm: formatGisNumber(Math.round(computed.corridor.areaSqM), i18n.language),
                      dunums: formatGisNumber(computed.corridor.areaSqM / 1000, i18n.language, {
                        maximumFractionDigits: 2,
                      }),
                    })}
                  </span>
                </div>
              )}
            </div>

            {/* Save Route Form */}
            <div className="space-y-2.5 border-t border-line pt-3">
              <label className="block space-y-1">
                <span className="block text-xs font-bold text-ink-muted">
                  {t("routes.save.nameLabel")}
                </span>
                <input
                  type="text"
                  data-testid="route-name-input"
                  value={routeName}
                  disabled={!canEdit || busy}
                  placeholder={t("routes.save.namePlaceholder")}
                  onChange={(e) => setRouteName(e.target.value)}
                  className={TEXT_INPUT_CLASS}
                />
              </label>

              <label className="block space-y-1">
                <span className="block text-xs font-bold text-ink-muted">
                  {t("routes.save.layerLabel")}
                </span>
                <select
                  data-testid="route-layer-select"
                  value={targetLayerId}
                  disabled={!canEdit || busy}
                  onChange={(e) => setTargetLayerId(e.target.value)}
                  className={TEXT_INPUT_CLASS}
                >
                  <option value="__auto_routes__">{t("routes.save.autoCreateRoutesLayer")}</option>
                  {layers.map((l) => (
                    <option key={l.id} value={l.id} disabled={Boolean(l.locked && !canPublish)}>
                      {layerName(l.name, t)}
                      {l.locked && !canPublish ? ` (${t("layers.badges.locked")})` : ""}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                data-testid="route-save-btn"
                disabled={!canEdit || busy || targetLayerLocked || !computed?.route}
                onClick={() => void handleSave()}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-sm font-bold text-on-primary shadow-sm dark:shadow-none hover:bg-primary-hover disabled:opacity-40 transition-colors"
              >
                <Save className="size-4" aria-hidden="true" />
                <span>{t("routes.save.action")}</span>
              </button>
            </div>
          </>
        ) : (
          /* SEGMENT PICK MODE (Adopt / Edit / Hide single basemap road segment) */
          <div className="space-y-3">
            <p className="text-xs text-ink-muted">{t("routes.clickToPickRoad")}</p>

            {!pickedRoad ? (
              <div
                data-testid="route-segment-empty"
                className="rounded-xl border border-line bg-surface/60 p-4 text-center space-y-1.5"
              >
                <MapPin className="size-5 mx-auto text-primary" aria-hidden="true" />
                <p className="text-sm text-ink-muted">{t("routes.segment.empty")}</p>
              </div>
            ) : (
              <div
                data-testid="route-segment-card"
                className="rounded-xl border border-line bg-surface/60 p-3 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="block text-xs font-bold text-ink-muted">
                      {t("routes.segment.title")}
                    </span>
                    <h3 className="truncate text-sm font-bold text-ink">
                      {pickedRoad.name || t("routes.segment.unnamedRoad")}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={onClearPickedRoad}
                    aria-label={t("tools.dismiss")}
                    className="rounded-lg p-1 text-ink-muted hover:bg-surface hover:text-ink"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                <dl className="grid grid-cols-2 gap-2 rounded-lg border border-line/60 bg-surface-elevated p-2.5 text-xs">
                  <div>
                    <dt className="text-ink-muted">{t("routes.segment.classLabel")}</dt>
                    <dd className="font-bold text-ink">{pickedRoad.roadClass}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-muted">{t("routes.segment.lengthLabel")}</dt>
                    <dd className="font-mono font-bold text-ink tabular-nums">
                      {formatRouteDistance(pickedRoad.lengthMeters, i18n.language, {
                        meters: t("tools.meters"),
                        kilometers: t("tools.kilometers"),
                      })}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-ink-muted">{t("routes.segment.onewayLabel")}</dt>
                    <dd className="font-bold text-ink">
                      {t(pickedRoad.oneway ? "routes.segment.onewayYes" : "routes.segment.onewayNo")}
                    </dd>
                  </div>
                </dl>

                {/* Optional corridor width before adopting */}
                <label className="block space-y-1">
                  <span className="block text-xs font-bold text-ink-muted">
                    {t("routes.corridor.widthLabel")}
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="segment-corridor-width-input"
                    value={roadWidthStr}
                    onChange={(e) => setRoadWidthStr(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="route-segment-adopt"
                    disabled={!canEdit || busy}
                    onClick={() =>
                      void onAdoptRoad(
                        pickedRoad,
                        parsedWidth > 0 ? parsedWidth : null,
                        onewayArrows || pickedRoad.oneway,
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-2.5 py-2 text-sm font-bold text-on-primary shadow-sm dark:shadow-none hover:bg-primary-hover disabled:opacity-40"
                  >
                    <PencilLine className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t("routes.segment.adopt")}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="route-segment-hide"
                    disabled={!canEdit || busy}
                    onClick={() => void onHideRoad(pickedRoad)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-danger/40 bg-danger-subtle px-2.5 py-2 text-sm font-bold text-danger hover:bg-danger/15 disabled:opacity-40"
                  >
                    <EyeOff className="size-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t("routes.segment.hide")}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

export default RoutePickerPanel;
