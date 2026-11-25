import { describe, expect, it } from "vitest";
import { fromWgs84, toWgs84, type CoordPair } from "@damascus/shared";
import { mapLibreDwgToCadDocument, type LibreDwgDatabaseLike } from "./dwg-adapter";
import { postprocessDocument } from "./postprocess";
import type { CadDocument } from "./types";

describe("postprocess (Syrian Master Plan CRS, outlier filter, TEXT-to-polygon join, Helmert/Affine)", () => {
  it("projects EPSG:22780 Marota plots, filters (0,0) Legend outliers, skips frozen layers, and joins deduplicated parcel codes", () => {
    // Anchor at Damascus Mazzeh / Marota City in EPSG:22780 (~ -268157.33, -74178.12 -> 36.2601 E, 33.4995 N)
    const cx = -268157.33;
    const cy = -74178.12;

    const mockDb: LibreDwgDatabaseLike = {
      tables: {
        LAYER: {
          entries: [
            { name: "plots", frozen: false, off: false, colorIndex: 3 },
            { name: "island_boundary", frozen: false, off: false, colorIndex: 4 },
            { name: "أرقام المقاسم بعد التعديل2", frozen: false, off: false, colorIndex: 1 },
            { name: "Legend", frozen: false, off: false, colorIndex: 7 },
            { name: "00", frozen: true, off: false, colorIndex: 8 },
            { name: "furn", frozen: false, off: false, colorIndex: 9 },
          ],
        },
      },
      entities: [
        // Large enclosing island polygon (contains both plots)
        {
          type: "LWPOLYLINE",
          layer: "island_boundary",
          handle: "ISLAND-1",
          flag: 1,
          vertices: [
            { x: cx - 100, y: cy - 100 },
            { x: cx + 100, y: cy - 100 },
            { x: cx + 100, y: cy + 100 },
            { x: cx - 100, y: cy + 100 },
          ],
        },
        // Specific plot S115 inside island
        {
          type: "LWPOLYLINE",
          layer: "plots",
          handle: "PLOT-S115",
          flag: 1,
          vertices: [
            { x: cx - 40, y: cy - 20 },
            { x: cx - 5, y: cy - 20 },
            { x: cx - 5, y: cy + 20 },
            { x: cx - 40, y: cy + 20 },
          ],
        },
        // Specific plot T11' inside island
        {
          type: "LWPOLYLINE",
          layer: "plots",
          handle: "PLOT-T11",
          flag: 1,
          vertices: [
            { x: cx + 5, y: cy - 20 },
            { x: cx + 40, y: cy - 20 },
            { x: cx + 40, y: cy + 20 },
            { x: cx + 5, y: cy + 20 },
          ],
        },
        // CAD Legend box sitting near origin (0, 0) -> outside Damascus!
        {
          type: "LWPOLYLINE",
          layer: "Legend",
          handle: "LEGEND-1",
          flag: 1,
          vertices: [
            { x: 0, y: 0 },
            { x: 50, y: 0 },
            { x: 50, y: 30 },
            { x: 0, y: 30 },
          ],
        },
        // Entity on frozen layer 00
        {
          type: "LWPOLYLINE",
          layer: "00",
          handle: "FROZEN-1",
          flag: 1,
          vertices: [
            { x: cx, y: cy },
            { x: cx + 10, y: cy },
            { x: cx + 10, y: cy + 10 },
            { x: cx, y: cy + 10 },
          ],
        },
        // INSERT noise
        {
          type: "INSERT",
          layer: "furn",
          handle: "TREE-1",
          name: "TREE",
          insertionPoint: { x: cx, y: cy },
        },
        // Duplicate S115 text entities inside PLOT-S115 (tests deduplication + smallest-polygon preference)
        {
          type: "TEXT",
          layer: "أرقام المقاسم بعد التعديل2",
          text: "S115",
          startPoint: { x: cx - 20, y: cy },
        },
        {
          type: "MTEXT",
          layer: "أرقام المقاسم بعد التعديل2",
          text: "{\\fArial;S115}",
          insertionPoint: { x: cx - 22, y: cy + 2 },
        },
        // T11' text entity inside PLOT-T11
        {
          type: "TEXT",
          layer: "أرقام المقاسم بعد التعديل2",
          text: "T11'",
          startPoint: { x: cx + 20, y: cy },
        },
      ],
    };

    const rawDoc = mapLibreDwgToCadDocument(mockDb, "المخطط_التنظيمي_كامل.dwg", {
      includeInserts: true,
    });
    expect(rawDoc.detectedCrs.crs).toBe("EPSG:22780");

    const processed = postprocessDocument(rawDoc, {
      onlyDefaultSelectedLayers: true,
      skipOutOfRegion: true,
      skipInserts: true,
      joinTextToPolygons: true,
    });

    expect(processed.currentCrs).toBe("EPSG:4326");
    expect(processed.outOfRegionCount).toBe(1); // Legend box filtered
    expect(processed.features.map((f) => f.id)).toEqual(["ISLAND-1", "PLOT-S115", "PLOT-T11"]);

    // Verify projected WGS84 coordinates land in Damascus Mazzeh / Marota City
    const plotS115 = processed.features.find((f) => f.id === "PLOT-S115")!;
    expect(plotS115.properties.parcelCode).toBe("S115"); // deduplicated!
    expect(plotS115.textLabel).toBe("S115");
    if (plotS115.geometry.type === "Polygon") {
      const [lon, lat] = plotS115.geometry.coordinates[0]![0]!;
      expect(lon).toBeGreaterThan(36.24);
      expect(lon).toBeLessThan(36.28);
      expect(lat).toBeGreaterThan(33.48);
      expect(lat).toBeLessThan(33.52);
    }

    const plotT11 = processed.features.find((f) => f.id === "PLOT-T11")!;
    expect(plotT11.properties.parcelCode).toBe("T11'");

    // Outer island polygon did NOT steal child plot codes
    const island = processed.features.find((f) => f.id === "ISLAND-1")!;
    expect(island.properties.parcelCode).toBeUndefined();

    // When skipOutOfRegion is false, Legend is preserved with isOutOfRegion = true
    const keepOutliers = postprocessDocument(rawDoc, {
      onlyDefaultSelectedLayers: true,
      skipOutOfRegion: false,
      skipInserts: true,
    });
    const legend = keepOutliers.features.find((f) => f.id === "LEGEND-1");
    expect(legend?.isOutOfRegion).toBe(true);
    expect(keepOutliers.outOfRegionCount).toBe(1);
  });

  it("aligns an unreferenced local CAD drawing via 2-pt Helmert and 3-pt Affine GCPs and joins text", () => {
    const anchorUtm = fromWgs84([36.26, 33.5], "EPSG:32637");
    const rotRad = (25 * Math.PI) / 180;
    const scale = 1.05;
    const a = scale * Math.cos(rotRad);
    const b = scale * Math.sin(rotRad);
    const toTargetWgs84 = (x: number, y: number): CoordPair =>
      toWgs84([anchorUtm[0] + a * x + b * y, anchorUtm[1] - b * x + a * y], "EPSG:32637");

    const localDoc: CadDocument = {
      format: "dxf",
      fileName: "local_plan.dxf",
      layers: [
        { name: "plots", color: "#037E87", frozen: false, off: false, entityCount: 1, defaultSelected: true },
      ],
      features: [
        {
          id: "local-plot-1",
          sourceLayer: "plots",
          entityType: "LWPOLYLINE",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [0, 0],
                [50, 0],
                [50, 40],
                [0, 40],
                [0, 0],
              ],
            ],
          },
        },
      ],
      textEntities: [{ text: "B41", position: [25, 20], layer: "plots" }],
      detectedCrs: { crs: "local", confidence: "low" },
      currentCrs: "local",
      outOfRegionCount: 0,
      warnings: [],
    };

    // 2-point Helmert GCP alignment
    const helmertResult = postprocessDocument(localDoc, {
      controlPoints: [
        { source: [0, 0], target: toTargetWgs84(0, 0) },
        { source: [50, 40], target: toTargetWgs84(50, 40) },
      ],
    });
    expect(helmertResult.currentCrs).toBe("EPSG:4326");
    expect(helmertResult.outOfRegionCount).toBe(0);
    expect(helmertResult.features).toHaveLength(1);
    expect(helmertResult.features[0]?.properties.parcelCode).toBe("B41");
    if (helmertResult.features[0]?.geometry.type === "Polygon") {
      const expectedCorner = toTargetWgs84(50, 0);
      const ring = helmertResult.features[0].geometry.coordinates[0]!;
      const hasMatch = ring.some(
        (pt) => Math.abs(pt[0]! - expectedCorner[0]) < 1e-6 && Math.abs(pt[1]! - expectedCorner[1]) < 1e-6,
      );
      expect(hasMatch).toBe(true);
    }

    // 3-point Affine GCP alignment
    const affineResult = postprocessDocument(localDoc, {
      controlPoints: [
        { source: [0, 0], target: toTargetWgs84(0, 0) },
        { source: [50, 0], target: toTargetWgs84(50, 0) },
        { source: [0, 40], target: toTargetWgs84(0, 40) },
      ],
    });
    expect(affineResult.features).toHaveLength(1);
    expect(affineResult.features[0]?.properties.parcelCode).toBe("B41");
  });
});
