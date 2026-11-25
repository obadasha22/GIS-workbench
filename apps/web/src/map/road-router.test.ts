import { describe, expect, it } from "vitest";
import type { LineString, MultiLineString, Polygon } from "geojson";
import { fromWgs84, geodesicDistance, toWgs84, type CoordPair } from "@damascus/shared";
import {
  buildRoadGraph,
  buildStreetCorridor,
  routeAStar,
  routeViaWaypoints,
  snapPointToRoadGraph,
  type RoadInputFeature,
} from "./road-router";

const DAMASCUS_ANCHOR: CoordPair = [36.26, 33.5];
const ANCHOR_UTM = fromWgs84(DAMASCUS_ANCHOR, "EPSG:32637");

function pt(dxMeters: number, dyMeters: number): CoordPair {
  return toWgs84([ANCHOR_UTM[0] + dxMeters, ANCHOR_UTM[1] + dyMeters], "EPSG:32637");
}

function makeRoad(
  id: string,
  coords: CoordPair[],
  props: RoadInputFeature["properties"] = {},
): RoadInputFeature {
  return {
    id,
    geometry: {
      type: "LineString",
      coordinates: coords,
    },
    properties: props,
  };
}

/**
 * Synthetic 200m x 100m Damascus street grid:
 *   South Avenue (y=0,   x=0..200) — primary, oneway=1 (Eastbound only)
 *   North Avenue (y=100, x=0..200) — secondary, bidirectional
 *   West Street  (x=0,   y=0..100) — residential, bidirectional
 *   Mid Street   (x=100, y=0..100) — residential, bidirectional (crossing without shared mid-vertices)
 *   East Street  (x=200, y=0..100) — residential, bidirectional
 *   Alley T      (x=150, y=100.8..160) — service, stops 0.8 m north of North Avenue (mid-segment T-junction!)
 */
function buildDamascusGrid(): RoadInputFeature[] {
  return [
    makeRoad("south-ave", [pt(0, 0), pt(200, 0)], {
      class: "primary",
      oneway: 1,
      name: "أوتوستراد المزة",
      "name:ar": "أوتوستراد المزة",
      "name:en": "Mazzeh Highway",
    }),
    makeRoad("north-ave", [pt(0, 100), pt(200, 100)], {
      class: "secondary",
      oneway: 0,
      name: "شارع الشمال",
      "name:en": "North Street",
    }),
    makeRoad("west-st", [pt(0, 0), pt(0, 100)], {
      class: "residential",
      name: "شارع الغرب",
    }),
    makeRoad("mid-st", [pt(100, 0), pt(100, 100)], {
      class: "residential",
      name: "شارع الوسط",
    }),
    makeRoad("east-st", [pt(200, 0), pt(200, 100)], {
      class: "residential",
      name: "شارع الشرق",
    }),
    // Mid-segment T-junction stopping 0.8 m short of North Avenue (within default 1.5 m snapToleranceMeters)
    makeRoad("t-alley", [pt(150, 100.8), pt(150, 160)], {
      class: "service",
      name: "حارة التفرع",
    }),
    // Excluded by default (rail)
    makeRoad("rail-line", [pt(0, 50), pt(200, 50)], {
      class: "rail",
      name: "سكة حديد",
    }),
  ];
}

describe("road-router (GP-11 viewport road graph, A* router & metric corridor)", () => {
  it("nodes intersections, mid-segment T-junctions within tolerance, and excludes non-road classes", () => {
    const graph = buildRoadGraph(buildDamascusGrid());
    expect(graph.nodes.length).toBeGreaterThanOrEqual(7);
    expect(graph.edges.some((e) => e.roadClass === "rail")).toBe(false);

    // Route from West Street (0, 50) to end of T-junction alley (150, 155)
    // Requires noding BOTH West/North corner AND the mid-segment 0.8m T-junction at (150, 100)!
    const route = routeAStar(graph, pt(0, 50), pt(150, 155));
    expect(route.isFallbackStraightLine).toBe(false);
    // 50m N + 150m E + ~55m N = ~255m
    expect(route.distanceMeters).toBeGreaterThan(250);
    expect(route.distanceMeters).toBeLessThan(262);
    expect(route.roadNames).toEqual(["شارع الغرب", "شارع الشمال", "حارة التفرع"]);
  });

  it("nodes mid-segment X-crossings even without shared vertices", () => {
    const crossingRoads: RoadInputFeature[] = [
      makeRoad("ew", [pt(0, 50), pt(100, 50)], { class: "primary", name: "شرق غرب" }),
      makeRoad("ns", [pt(50, 0), pt(50, 100)], { class: "primary", name: "شمال جنوب" }),
    ];
    const graph = buildRoadGraph(crossingRoads);
    const route = routeAStar(graph, pt(10, 50), pt(50, 90));
    expect(route.isFallbackStraightLine).toBe(false);
    // 40m E to (50,50) + 40m N to (50,90) = 80m
    expect(route.distanceMeters).toBeCloseTo(80, 0);
    expect(route.roadNames).toEqual(["شرق غرب", "شمال جنوب"]);
  });

  it("snaps points onto mid-edge locations (not just endpoints) and respects maxSnapMeters", () => {
    const graph = buildRoadGraph([
      makeRoad("main", [pt(0, 0), pt(100, 0)], { class: "primary", name: "الشارع الرئيسي" }),
    ]);

    // Query 12m north of midpoint (50, 0)
    const snapped = snapPointToRoadGraph(graph, pt(50, 12), 50);
    expect(snapped).not.toBeNull();
    expect(snapped!.t).toBeCloseTo(0.5, 2);
    expect(snapped!.distanceMeters).toBeCloseTo(12, 1);

    // Too far for maxSnapMeters = 10
    expect(snapPointToRoadGraph(graph, pt(50, 12), 10)).toBeNull();
  });

  it("enforces oneway direction when respectOneway=true and allows direct traversal when false", () => {
    const graph = buildRoadGraph(buildDamascusGrid(), { respectOneway: true });

    // South Avenue is oneway=1 (Eastbound: 0 -> 200).
    // Going East (20,0) -> (180,0) is direct (~160 m)
    const eastbound = routeAStar(graph, pt(20, 0), pt(180, 0));
    expect(eastbound.isFallbackStraightLine).toBe(false);
    expect(eastbound.distanceMeters).toBeCloseTo(160, 0);
    expect(eastbound.roadNames).toEqual(["أوتوستراد المزة"]);

    // Going West (180,0) -> (20,0) with respectOneway=true CANNOT reverse on South Ave!
    // Must go East to (200,0) [20m], North to (200,100) [100m], West to (0,100) [200m], South to (0,0) [100m], East to (20,0) [20m] = 440m
    const westboundEnforced = routeAStar(graph, pt(180, 0), pt(20, 0), { respectOneway: true });
    expect(westboundEnforced.isFallbackStraightLine).toBe(false);
    expect(westboundEnforced.distanceMeters).toBeCloseTo(440, 0);
    expect(westboundEnforced.roadNames).toContain("شارع الشمال");

    // Going West with respectOneway=false overrides and goes straight along South Ave (~160 m)
    const westboundIgnored = routeAStar(graph, pt(180, 0), pt(20, 0), { respectOneway: false });
    expect(westboundIgnored.isFallbackStraightLine).toBe(false);
    expect(westboundIgnored.distanceMeters).toBeCloseTo(160, 0);
    expect(westboundIgnored.roadNames).toEqual(["أوتوستراد المزة"]);

    // Reverse oneway (-1): vertex order is (0,0)->(100,0) so legal travel is Westbound (100->0) only
    const reverseGraph = buildRoadGraph([
      makeRoad("rev", [pt(0, 0), pt(100, 0)], { class: "primary", oneway: -1, name: "عكسي" }),
    ]);
    const legalWest = routeAStar(reverseGraph, pt(80, 0), pt(20, 0));
    expect(legalWest.isFallbackStraightLine).toBe(false);
    expect(legalWest.distanceMeters).toBeCloseTo(60, 0);

    const illegalEast = routeAStar(reverseGraph, pt(20, 0), pt(80, 0));
    expect(illegalEast.isFallbackStraightLine).toBe(true);
  });

  it("prefers faster road classes via cost multipliers when lengths are comparable", () => {
    // Two parallel paths from (0,0) to (100,0):
    //   Upper path via service road: (0,0)->(0,10)->(100,10)->(100,0) = 120m * 1.8 = 216 cost
    //   Lower path via primary road: (0,0)->(0,-20)->(100,-20)->(100,0) = 140m * 1.1 = 154 cost
    const graph = buildRoadGraph([
      makeRoad("svc", [pt(0, 0), pt(0, 10), pt(100, 10), pt(100, 0)], {
        class: "service",
        name: "طريق خدمة",
      }),
      makeRoad("pri", [pt(0, 0), pt(0, -20), pt(100, -20), pt(100, 0)], {
        class: "primary",
        name: "طريق رئيسي",
      }),
    ]);

    const route = routeAStar(graph, pt(0, 0), pt(100, 0));
    expect(route.isFallbackStraightLine).toBe(false);
    expect(route.roadNames).toEqual(["طريق رئيسي"]);
  });

  it("stitches multi-waypoint routes cleanly without duplicate junction vertices", () => {
    const graph = buildRoadGraph(buildDamascusGrid());
    const route = routeViaWaypoints(graph, [pt(10, 0), pt(100, 50), pt(150, 150)]);
    expect(route.isFallbackStraightLine).toBe(false);

    // Check no consecutive duplicate vertices
    const coords = route.geometry.coordinates;
    expect(coords.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1]!;
      const cur = coords[i]!;
      const same = Math.abs(prev[0]! - cur[0]!) < 1e-10 && Math.abs(prev[1]! - cur[1]!) < 1e-10;
      expect(same).toBe(false);
    }

    // Leg 1: (10,0)->(100,0)->(100,50) = 140m; Leg 2: (100,50)->(100,100)->(150,100)->(150,150) = 150m; total = 290m
    expect(route.distanceMeters).toBeCloseTo(290, 0);
    expect(route.roadNames).toEqual([
      "أوتوستراد المزة",
      "شارع الوسط",
      "شارع الشمال",
      "حارة التفرع",
    ]);

    expect(() => routeViaWaypoints(graph, [pt(10, 0)])).toThrow(RangeError);
  });

  it("falls back cleanly to straight line on disconnected road islands or out-of-range snap", () => {
    const graph = buildRoadGraph([
      makeRoad("island-a", [pt(0, 0), pt(50, 0)], { class: "residential", name: "جزيرة أ" }),
      makeRoad("island-b", [pt(300, 0), pt(350, 0)], { class: "residential", name: "جزيرة ب" }),
    ]);

    const disconnected = routeAStar(graph, pt(25, 0), pt(325, 0));
    expect(disconnected.isFallbackStraightLine).toBe(true);
    expect(disconnected.geometry.coordinates).toHaveLength(2);
    expect(disconnected.distanceMeters).toBeCloseTo(
      geodesicDistance(pt(25, 0), pt(325, 0)).meters,
      1,
    );
    expect(disconnected.roadNames).toEqual([]);

    // Far away from any road (> maxSnapMeters=50)
    const farAway = routeAStar(graph, pt(25, 0), pt(25, 200), { maxSnapMeters: 50 });
    expect(farAway.isFallbackStraightLine).toBe(true);
  });

  it("builds accurate metric street corridors (100m x 20m ≈ 2,000 m² within 2%), clamping, MultiLineString, and arrows", () => {
    const straightRoad: LineString = {
      type: "LineString",
      coordinates: [pt(0, 0), pt(100, 0)], // 100 m due East
    };

    const result = buildStreetCorridor(straightRoad, 20, {
      oneway: true,
      arrowSpacingMeters: 25,
    });
    expect(result.roadWidthMeters).toBe(20);
    expect(result.oneway).toBe(true);
    expect(result.corridor.type).toBe("Polygon");
    expect(result.centerlineLengthMeters).toBeCloseTo(100, 0);
    // 100 m * 20 m = 2,000 m², check strictly within 2%
    expect(Math.abs(result.areaSqM - 2000) / 2000).toBeLessThan(0.02);

    // 4 evenly spaced arrows at 12.5, 37.5, 62.5, 87.5 m along Eastbound road
    expect(result.arrows).toHaveLength(4);
    for (const arrow of result.arrows) {
      // Bearing near 90° East (Damascus UTM convergence ~1.5°)
      expect(arrow.bearingDeg).toBeGreaterThan(87);
      expect(arrow.bearingDeg).toBeLessThan(93);
    }

    // Width clamping to [1, 120]
    expect(buildStreetCorridor(straightRoad, 0.2).roadWidthMeters).toBe(1);
    expect(buildStreetCorridor(straightRoad, 250).roadWidthMeters).toBe(120);

    // Short street (< spacing) still emits 1 centered arrow
    const shortRoad: LineString = { type: "LineString", coordinates: [pt(0, 0), pt(10, 0)] };
    expect(buildStreetCorridor(shortRoad, 8, { arrowSpacingMeters: 30 }).arrows).toHaveLength(1);

    // MultiLineString intersecting crossroad dissolves into a single clean Polygon
    const crossroad: MultiLineString = {
      type: "MultiLineString",
      coordinates: [
        [pt(0, 50), pt(100, 50)],
        [pt(50, 0), pt(50, 100)],
      ],
    };
    const crossCorridor = buildStreetCorridor(crossroad, 10);
    expect(crossCorridor.corridor.type).toBe("Polygon");
    const crossPoly = crossCorridor.corridor as Polygon;
    expect(crossPoly.coordinates[0]!.length).toBeGreaterThanOrEqual(4);
    // Two 100x10 strips minus 10x10 overlap = 1,900 m²
    expect(Math.abs(crossCorridor.areaSqM - 1900) / 1900).toBeLessThan(0.02);
  });
});
