import { describe, expect, it } from "vitest";
import { geodesicDestination, geodesicDistance, type CoordPair } from "@damascus/shared";
import {
  applyOrthoConstraint,
  buildLiveEdgeLabels,
  extractActiveDraftAnchor,
  findBestSnap,
  formatEdgeLength,
  type SnapCandidate,
} from "./snapping";

// Linear local screen projection centered on Damascus (~1 px ≈ 0.5 m at high zoom).
const ORIGIN: CoordPair = [36.2765, 33.5138];
const PX_PER_DEG_LNG = 180_000;
const PX_PER_DEG_LAT = 220_000;

const project = (lng: number, lat: number) => ({
  x: (lng - ORIGIN[0]) * PX_PER_DEG_LNG,
  y: -(lat - ORIGIN[1]) * PX_PER_DEG_LAT,
});

const unproject = (x: number, y: number) => ({
  lng: ORIGIN[0] + x / PX_PER_DEG_LNG,
  lat: ORIGIN[1] - y / PX_PER_DEG_LAT,
});

describe("snapping engine (GP-07)", () => {
  const p0 = ORIGIN;
  const p1 = geodesicDestination(p0, 40, 90);
  const p2 = geodesicDestination(p1, 30, 0);
  const p3 = geodesicDestination(p0, 30, 0);

  const rectCandidate: SnapCandidate = {
    id: "parcel-1",
    source: "layer",
    geometry: {
      type: "Polygon",
      coordinates: [[p0, p1, p2, p3, p0]],
    },
  };

  it("prioritizes vertex > midpoint > edge within pixel tolerance", () => {
    // Cursor 5px away from p0 (which is also right on two edges).
    const p0Px = project(p0[0], p0[1]);
    const nearVertex = unproject(p0Px.x + 4, p0Px.y + 3);
    const snapVertex = findBestSnap([nearVertex.lng, nearVertex.lat], [rectCandidate], {
      project,
      unproject,
      tolerancePx: 12,
    });
    expect(snapVertex?.kind).toBe("vertex");
    expect(snapVertex?.lngLat[0]).toBeCloseTo(p0[0], 7);
    expect(snapVertex?.lngLat[1]).toBeCloseTo(p0[1], 7);
    expect(snapVertex?.featureId).toBe("parcel-1");

    // Cursor near midpoint of bottom edge p0->p1 (4px away from midpoint, 0px from edge).
    const mid = geodesicDestination(p0, 20, 90);
    const midPx = project(mid[0], mid[1]);
    const nearMid = unproject(midPx.x + 3, midPx.y + 2);
    const snapMid = findBestSnap([nearMid.lng, nearMid.lat], [rectCandidate], {
      project,
      unproject,
      tolerancePx: 12,
    });
    expect(snapMid?.kind).toBe("midpoint");
    expect(geodesicDistance(snapMid!.lngLat, mid).meters).toBeLessThan(0.05);

    // Cursor away from vertex and midpoint, 4px off edge p0->p1 at 25% along the edge.
    const quarter = geodesicDestination(p0, 10, 90);
    const qPx = project(quarter[0], quarter[1]);
    const nearEdge = unproject(qPx.x, qPx.y + 4);
    const snapEdge = findBestSnap([nearEdge.lng, nearEdge.lat], [rectCandidate], {
      project,
      unproject,
      tolerancePx: 12,
    });
    expect(snapEdge?.kind).toBe("edge");
    expect(geodesicDistance(snapEdge!.lngLat, quarter).meters).toBeLessThan(0.1);
  });

  it("returns null outside pixel tolerance and respects target toggles & excludeFeatureId", () => {
    const p0Px = project(p0[0], p0[1]);
    const far = unproject(p0Px.x - 40, p0Px.y + 40);
    expect(
      findBestSnap([far.lng, far.lat], [rectCandidate], {
        project,
        unproject,
        tolerancePx: 12,
      }),
    ).toBeNull();

    const nearVertex = unproject(p0Px.x + 3, p0Px.y);
    expect(
      findBestSnap([nearVertex.lng, nearVertex.lat], [rectCandidate], {
        project,
        unproject,
        tolerancePx: 12,
        excludeFeatureId: "parcel-1",
      }),
    ).toBeNull();

    const snapEdgeOnly = findBestSnap([nearVertex.lng, nearVertex.lat], [rectCandidate], {
      project,
      unproject,
      tolerancePx: 12,
      targets: { vertex: false, midpoint: false, edge: true },
    });
    expect(snapEdgeOnly?.kind).toBe("edge");
  });

  it("supports MultiPolygon and basemap building candidates", () => {
    const b0 = geodesicDestination(p0, 80, 180);
    const b1 = geodesicDestination(b0, 20, 90);
    const b2 = geodesicDestination(b1, 15, 0);
    const b3 = geodesicDestination(b0, 15, 0);
    const basemapCandidate: SnapCandidate = {
      id: "osm-building-42",
      source: "basemap",
      geometry: {
        type: "MultiPolygon",
        coordinates: [[[b0, b1, b2, b3, b0]]],
      },
    };
    const b2Px = project(b2[0], b2[1]);
    const nearB2 = unproject(b2Px.x - 2, b2Px.y + 2);
    const result = findBestSnap([nearB2.lng, nearB2.lat], [basemapCandidate], {
      project,
      unproject,
      tolerancePx: 12,
    });
    expect(result?.kind).toBe("vertex");
    expect(result?.source).toBe("basemap");
    expect(result?.featureId).toBe("osm-building-42");
  });

  it("applies compass 90°/45° ortho constraints and relative perpendicular/parallel constraints", () => {
    // Cursor at bearing 84°, distance 50m -> snaps to 90° East in 90° mode.
    const cursor90 = geodesicDestination(p0, 50, 84);
    const res90 = applyOrthoConstraint(p0, cursor90, undefined, 90);
    expect(res90.angleDeg).toBeCloseTo(90, 5);
    expect(res90.distanceM).toBeCloseTo(50 * Math.cos((6 * Math.PI) / 180), 2);
    expect(res90.guideLine[0]).toEqual(p0);
    expect(res90.guideLine[1]).toEqual(res90.snappedLngLat);

    // Cursor at bearing 50°, distance 50m -> snaps to 45° in 45° mode.
    const cursor45 = geodesicDestination(p0, 50, 50);
    const res45 = applyOrthoConstraint(p0, cursor45, undefined, 45);
    expect(res45.angleDeg).toBeCloseTo(45, 5);

    // Relative to a previous edge at bearing 23°: cursor at 119° snaps perpendicular to 113°.
    const cursorRel = geodesicDestination(p0, 40, 119);
    const resRel = applyOrthoConstraint(p0, cursorRel, 23, 90);
    expect(resRel.angleDeg).toBeCloseTo(113, 5);
    expect(resRel.relativeAngleDeg).toBeCloseTo(90, 5);
  });

  it("builds live per-edge lengths and interior angles for closed polygons and open lines", () => {
    // Closed CCW rectangle 40m × 30m
    const ccwLabels = buildLiveEdgeLabels([p0, p1, p2, p3, p0], true);
    const edgeLabels = ccwLabels.features.filter((f) => f.properties.kind === "edge");
    const angleLabels = ccwLabels.features.filter((f) => f.properties.kind === "angle");
    expect(edgeLabels).toHaveLength(4);
    expect(angleLabels).toHaveLength(4);
    expect(edgeLabels[0]!.properties.meters).toBeCloseTo(40, 1);
    expect(edgeLabels[0]!.properties.label).toBe("40.0 m");
    expect(edgeLabels[1]!.properties.meters).toBeCloseTo(30, 1);
    for (const a of angleLabels) {
      expect(a.properties.angleDeg).toBeCloseTo(90, 0);
      expect(a.properties.label).toBe("90.0°");
    }

    // Same rectangle reversed (CW) should still report 90.0° interior angles.
    const cwLabels = buildLiveEdgeLabels([p0, p3, p2, p1, p0], true);
    const cwAngles = cwLabels.features.filter((f) => f.properties.kind === "angle");
    for (const a of cwAngles) {
      expect(a.properties.angleDeg).toBeCloseTo(90, 0);
    }

    // Concave L-shape polygon should report ~270° at the reflex corner.
    const l0 = p0;
    const l1 = geodesicDestination(l0, 40, 90);
    const l2 = geodesicDestination(l1, 20, 0);
    const l3 = geodesicDestination(l2, 20, 270);
    const l4 = geodesicDestination(l3, 20, 0);
    const l5 = geodesicDestination(l4, 20, 270);
    const lLabels = buildLiveEdgeLabels([l0, l1, l2, l3, l4, l5, l0], true);
    const reflex = lLabels.features
      .filter((f) => f.properties.kind === "angle")
      .map((f) => f.properties.angleDeg ?? 0);
    expect(reflex.some((deg) => Math.abs(deg - 270) < 1)).toBe(true);

    // Open LineString with 3 points -> 2 edge labels, 1 interior angle label.
    const lineLabels = buildLiveEdgeLabels([p0, p1, p2], false);
    expect(lineLabels.features.filter((f) => f.properties.kind === "edge")).toHaveLength(2);
    expect(lineLabels.features.filter((f) => f.properties.kind === "angle")).toHaveLength(1);
    expect(formatEdgeLength(1250)).toBe("1.25 km");
  });

  it("extracts active draft anchor and previous bearing from TerraDraw snapshots", () => {
    const snapshot: GeoJSON.Polygon = {
      type: "Polygon",
      coordinates: [[p0, p1, p2, p0]],
    };
    const info = extractActiveDraftAnchor(snapshot, 2);
    expect(info?.anchor).toEqual(p1);
    expect(info?.prevBearingDeg).toBeCloseTo(90, 1);
  });
});
