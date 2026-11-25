import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import type { Layer } from "@damascus/shared";
import type { RoadInputFeature } from "../map/road-router";

const storage = vi.hoisted(() => {
  const map = new Map<string, string>([["locale", "en"]]);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  });
  return map;
});

import {
  RoutePickerPanel,
  computeRouteAndCorridor,
  formatRouteDistance,
  type PickedBasemapRoad,
  type RouteWaypoint,
} from "./RoutePickerPanel";

beforeAll(async () => {
  storage.set("locale", "en");
  const { default: i18n } = await import("../i18n");
  await i18n.changeLanguage("en");
});

const ROUTES_LAYER_ID = "44444444-4444-4444-8444-444444444441";

const sampleLayers: Layer[] = [
  {
    id: ROUTES_LAYER_ID,
    name: "Planned Corridors",
    color: "#037E87",
    kind: "routes",
    published: false,
    locked: false,
    version: 1,
    updatedAt: "2026-11-25T00:00:00Z",
  },
];

// Simple connected Damascus road grid (two horizontal streets + two vertical streets)
const sampleRoads: RoadInputFeature[] = [
  {
    id: "road-1",
    geometry: {
      type: "LineString",
      coordinates: [
        [36.275, 33.513],
        [36.277, 33.513],
        [36.279, 33.513],
      ],
    },
    properties: { class: "primary", name: "Mezzeh Highway", oneway: 0 },
  },
  {
    id: "road-2",
    geometry: {
      type: "LineString",
      coordinates: [
        [36.277, 33.513],
        [36.277, 33.515],
      ],
    },
    properties: { class: "secondary", name: "Al-Jalaa St", oneway: 1 },
  },
  {
    id: "road-3",
    geometry: {
      type: "LineString",
      coordinates: [
        [36.277, 33.515],
        [36.279, 33.515],
      ],
    },
    properties: { class: "residential", name: "East Link", oneway: 0 },
  },
];

const sampleWaypoints: RouteWaypoint[] = [
  { id: "wp-1", rawLngLat: [36.2752, 33.513] },
  { id: "wp-2", rawLngLat: [36.2788, 33.515] },
];

const pickedSegment: PickedBasemapRoad = {
  sourceId: "osm-way-991",
  geometry: {
    type: "LineString",
    coordinates: [
      [36.275, 33.513],
      [36.277, 33.513],
    ],
  },
  roadClass: "primary",
  name: "Mezzeh Highway",
  oneway: true,
  lengthMeters: 186,
};

const noop = () => {};
const noopAsync = async () => {};

function baseProps() {
  return {
    open: true,
    mode: "route" as const,
    onModeChange: noop,
    canEdit: true,
    canPublish: false,
    layers: sampleLayers,
    activeLayerId: ROUTES_LAYER_ID,
    viewportRoads: sampleRoads,
    waypoints: sampleWaypoints,
    pickedRoad: null,
    onChangeWaypoints: noop,
    onClearPickedRoad: noop,
    onRefreshRoads: noop,
    onPreviewChange: noop,
    onSaveRoute: noopAsync,
    onAdoptRoad: noopAsync,
    onHideRoad: noopAsync,
    onClose: noop,
  };
}

describe("RoutePickerPanel (GP-11)", () => {
  it("renders nothing when closed", () => {
    const html = renderToString(<RoutePickerPanel {...baseProps()} open={false} />);
    expect(html).toBe("");
  });

  it("renders road graph count, snapped waypoints, distance, road names, and corridor presets", () => {
    const html = renderToString(<RoutePickerPanel {...baseProps()} />);
    expect(html).toContain('data-testid="route-picker-panel"');
    expect(html).toContain('data-testid="route-graph-status"');
    expect(html).toContain("3 viewport road segments loaded");
    expect(html).toContain('data-testid="route-waypoint-row"');
    expect(html).toContain('data-testid="route-metrics"');
    expect(html).toContain("Mezzeh Highway");
    expect(html).toContain("Al-Jalaa St");
    expect(html).toContain('data-testid="corridor-preset-12"');
    expect(html).toContain('data-testid="corridor-preset-20"');
    expect(html).toContain('data-testid="corridor-preset-30"');
    expect(html).toContain('data-testid="corridor-oneway-arrows"');
    expect(html).toContain('data-testid="route-save-btn"');
    expect(html).not.toContain('data-testid="route-fallback-warning"');
  });

  it("shows fallback straight-line warning when waypoints cannot snap to loaded roads", () => {
    const html = renderToString(
      <RoutePickerPanel
        {...baseProps()}
        viewportRoads={[]}
        waypoints={[
          { id: "wp-a", rawLngLat: [36.275, 33.513] },
          { id: "wp-b", rawLngLat: [36.279, 33.515] },
        ]}
      />,
    );
    expect(html).toContain("No visible roads in current view");
    expect(html).toContain('data-testid="route-fallback-warning"');
  });

  it("renders Pick Road segment mode with Adopt & Edit and Hide Basemap Road actions", () => {
    const emptyHtml = renderToString(
      <RoutePickerPanel {...baseProps()} mode="segment" pickedRoad={null} />,
    );
    expect(emptyHtml).toContain('data-testid="route-segment-empty"');

    const pickedHtml = renderToString(
      <RoutePickerPanel {...baseProps()} mode="segment" pickedRoad={pickedSegment} />,
    );
    expect(pickedHtml).toContain('data-testid="route-segment-card"');
    expect(pickedHtml).toContain("Mezzeh Highway");
    expect(pickedHtml).toContain("primary");
    expect(pickedHtml).toContain('data-testid="route-segment-adopt"');
    expect(pickedHtml).toContain('data-testid="route-segment-hide"');
  });

  it("disables saving, adopting, and hiding for read-only users", () => {
    const routeHtml = renderToString(<RoutePickerPanel {...baseProps()} canEdit={false} />);
    expect(routeHtml).toContain('data-testid="route-readonly-warning"');
    expect(routeHtml).toContain('data-testid="route-save-btn" disabled=""');

    const segHtml = renderToString(
      <RoutePickerPanel {...baseProps()} mode="segment" canEdit={false} pickedRoad={pickedSegment} />,
    );
    expect(segHtml).toContain('data-testid="route-segment-adopt" disabled=""');
    expect(segHtml).toContain('data-testid="route-segment-hide" disabled=""');
  });

  it("computes A* 2-stop and multi-waypoint routes, respects one-way flags, and builds street corridors", () => {
    const forward = computeRouteAndCorridor(sampleRoads, sampleWaypoints, {
      respectOneway: true,
      roadWidthMeters: 20,
      onewayArrows: true,
    });
    expect(forward.route).not.toBeNull();
    expect(forward.route!.isFallbackStraightLine).toBe(false);
    expect(forward.route!.roadNames).toEqual(["Mezzeh Highway", "Al-Jalaa St", "East Link"]);
    expect(forward.corridor).not.toBeNull();
    expect(forward.corridor!.roadWidthMeters).toBe(20);
    expect(forward.corridor!.oneway).toBe(true);
    expect(forward.corridor!.areaSqM).toBeGreaterThan(5000);
    expect(forward.corridor!.arrows.length).toBeGreaterThan(2);

    // Reverse against one-way Al-Jalaa St falls back when respectOneway=true, succeeds when false
    const reversedStops = [...sampleWaypoints].reverse();
    const blocked = computeRouteAndCorridor(sampleRoads, reversedStops, {
      respectOneway: true,
      roadWidthMeters: 0,
      onewayArrows: false,
    });
    expect(blocked.route!.isFallbackStraightLine).toBe(true);
    expect(blocked.corridor).toBeNull();

    const allowed = computeRouteAndCorridor(sampleRoads, reversedStops, {
      respectOneway: false,
      roadWidthMeters: 12,
      onewayArrows: false,
    });
    expect(allowed.route!.isFallbackStraightLine).toBe(false);
    expect(allowed.corridor!.roadWidthMeters).toBe(12);

    // 3+ waypoints uses routeViaWaypoints
    const threeStops: RouteWaypoint[] = [
      { id: "1", rawLngLat: [36.2752, 33.513] },
      { id: "2", rawLngLat: [36.277, 33.514] },
      { id: "3", rawLngLat: [36.2788, 33.515] },
    ];
    const multi = computeRouteAndCorridor(sampleRoads, threeStops, {
      respectOneway: true,
      roadWidthMeters: 30,
      onewayArrows: true,
    });
    expect(multi.route!.isFallbackStraightLine).toBe(false);
    expect(multi.corridor!.roadWidthMeters).toBe(30);
  });

  it("formats route distances cleanly in m and km with Western digits", () => {
    expect(formatRouteDistance(450, "en", { meters: "m", kilometers: "km" })).toBe("450 m");
    expect(formatRouteDistance(1450, "ar", { meters: "م", kilometers: "كم" })).toBe("1.45 كم");
  });
});
