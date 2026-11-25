import { describe, expect, it } from "vitest";
import { parseDxf } from "./dxf";

function dxf(...pairs: Array<[number, string | number]>): string {
  return pairs.map(([code, val]) => `${code}\n${val}`).join("\n") + "\n";
}

describe("dxf parser (pure TypeScript ASCII DXF)", () => {
  it("parses LAYER table frozen/off flags, ACI colors, Arabic Unicode escapes, and entity counts", () => {
    const content = dxf(
      [0, "SECTION"],
      [2, "TABLES"],
      [0, "TABLE"],
      [2, "LAYER"],
      // Active layer with Arabic \U+XXXX name ("مقاسم")
      [0, "LAYER"],
      [2, "\\U+0645\\U+0642\\U+0627\\U+0633\\U+0645"],
      [70, 0],
      [62, 1], // red
      // Frozen layer
      [0, "LAYER"],
      [2, "00_frozen"],
      [70, 1],
      [62, 3],
      // Off layer (negative ACI color)
      [0, "LAYER"],
      [2, "old_labels"],
      [70, 0],
      [62, -5],
      [0, "ENDTAB"],
      [0, "ENDSEC"],
      [0, "SECTION"],
      [2, "ENTITIES"],
      [0, "LINE"],
      [8, "\\U+0645\\U+0642\\U+0627\\U+0633\\U+0645"],
      [10, -268157.33],
      [20, -74178.12],
      [11, -268100.0],
      [21, -74178.12],
      [0, "POINT"],
      [8, "00_frozen"],
      [10, -268150],
      [20, -74170],
      [0, "ENDSEC"],
      [0, "EOF"],
    );

    const doc = parseDxf(content, "marota.dxf");
    expect(doc.format).toBe("dxf");
    expect(doc.detectedCrs.crs).toBe("EPSG:22780");
    expect(doc.detectedCrs.confidence).toBe("high");

    const plotsLayer = doc.layers.find((l) => l.name === "مقاسم");
    expect(plotsLayer).toBeDefined();
    expect(plotsLayer?.frozen).toBe(false);
    expect(plotsLayer?.off).toBe(false);
    expect(plotsLayer?.defaultSelected).toBe(true);
    expect(plotsLayer?.color).toBe("#FF0000");
    expect(plotsLayer?.entityCount).toBe(1);

    const frozenLayer = doc.layers.find((l) => l.name === "00_frozen");
    expect(frozenLayer?.frozen).toBe(true);
    expect(frozenLayer?.defaultSelected).toBe(false);
    expect(frozenLayer?.entityCount).toBe(1);

    const offLayer = doc.layers.find((l) => l.name === "old_labels");
    expect(offLayer?.off).toBe(true);
    expect(offLayer?.defaultSelected).toBe(false);
    expect(offLayer?.color).toBe("#0000FF");
  });

  it("tessellates LWPOLYLINE bulges, POLYLINE/VERTEX/SEQEND, ARC, CIRCLE, ELLIPSE, and SPLINE", () => {
    const content = dxf(
      [0, "SECTION"],
      [2, "ENTITIES"],
      // Closed LWPOLYLINE with semicircular bulge = 1 on first edge (0,0)->(10,0)
      [0, "LWPOLYLINE"],
      [8, "plots"],
      [70, 1],
      [10, 0],
      [20, 0],
      [42, 1],
      [10, 10],
      [20, 0],
      [10, 10],
      [20, 10],
      [10, 0],
      [20, 10],
      // Classic POLYLINE + VERTEX + SEQEND
      [0, "POLYLINE"],
      [8, "roads"],
      [70, 0],
      [0, "VERTEX"],
      [8, "roads"],
      [10, 0],
      [20, 0],
      [0, "VERTEX"],
      [8, "roads"],
      [10, 20],
      [20, 0],
      [0, "SEQEND"],
      // ARC (quarter circle)
      [0, "ARC"],
      [8, "curves"],
      [10, 0],
      [20, 0],
      [40, 10],
      [50, 0],
      [51, 90],
      // CIRCLE
      [0, "CIRCLE"],
      [8, "roundabouts"],
      [10, 50],
      [20, 50],
      [40, 5],
      // Full ELLIPSE
      [0, "ELLIPSE"],
      [8, "curves"],
      [10, 100],
      [20, 100],
      [11, 20],
      [21, 0],
      [40, 0.5],
      [41, 0],
      [42, Math.PI * 2],
      // Cubic SPLINE
      [0, "SPLINE"],
      [8, "curves"],
      [70, 0],
      [71, 3],
      [10, 0],
      [20, 0],
      [10, 5],
      [20, 10],
      [10, 15],
      [20, 10],
      [10, 20],
      [20, 0],
      [0, "ENDSEC"],
      [0, "EOF"],
    );

    const doc = parseDxf(content, "geom.dxf", { curveSegments: 16 });
    expect(doc.features).toHaveLength(6);

    const lw = doc.features[0]!;
    expect(lw.entityType).toBe("LWPOLYLINE");
    expect(lw.geometry.type).toBe("Polygon");
    if (lw.geometry.type === "Polygon") {
      // Semicircle bulge adds intermediate arc vertices (way more than 5 rectangle vertices)
      expect(lw.geometry.coordinates[0]!.length).toBeGreaterThan(8);
    }

    const poly = doc.features[1]!;
    expect(poly.entityType).toBe("POLYLINE");
    expect(poly.geometry.type).toBe("LineString");

    const arc = doc.features[2]!;
    expect(arc.entityType).toBe("ARC");
    expect(arc.geometry.type).toBe("LineString");
    if (arc.geometry.type === "LineString") {
      const start = arc.geometry.coordinates[0]!;
      const end = arc.geometry.coordinates[arc.geometry.coordinates.length - 1]!;
      expect(start[0]).toBeCloseTo(10, 4);
      expect(start[1]).toBeCloseTo(0, 4);
      expect(end[0]).toBeCloseTo(0, 4);
      expect(end[1]).toBeCloseTo(10, 4);
    }

    const circle = doc.features[3]!;
    expect(circle.entityType).toBe("CIRCLE");
    expect(circle.geometry.type).toBe("Polygon");

    const ellipse = doc.features[4]!;
    expect(ellipse.entityType).toBe("ELLIPSE");
    expect(ellipse.geometry.type).toBe("Polygon");

    const spline = doc.features[5]!;
    expect(spline.entityType).toBe("SPLINE");
    expect(spline.geometry.type).toBe("LineString");
    if (spline.geometry.type === "LineString") {
      expect(spline.geometry.coordinates.length).toBeGreaterThan(8);
      expect(spline.geometry.coordinates[0]![0]).toBeCloseTo(0, 4);
      expect(spline.geometry.coordinates[spline.geometry.coordinates.length - 1]![0]).toBeCloseTo(20, 4);
    }
  });

  it("extracts HATCH polyline loops with courtyard holes and edge-based loops", () => {
    const content = dxf(
      [0, "SECTION"],
      [2, "ENTITIES"],
      // HATCH with 2 polyline loops: outer 100x100 square + inner 20x20 courtyard hole
      [0, "HATCH"],
      [8, "hatch of S"],
      [2, "SOLID"],
      [70, 1],
      [91, 2],
      // Loop 1: outer polyline
      [92, 2],
      [72, 0],
      [73, 1],
      [93, 4],
      [10, 0],
      [20, 0],
      [10, 100],
      [20, 0],
      [10, 100],
      [20, 100],
      [10, 0],
      [20, 100],
      [97, 0],
      // Loop 2: inner hole
      [92, 2],
      [72, 0],
      [73, 1],
      [93, 4],
      [10, 40],
      [20, 40],
      [10, 60],
      [20, 40],
      [10, 60],
      [20, 60],
      [10, 40],
      [20, 60],
      [97, 0],
      // Edge-based HATCH (triangle via 3 line edges)
      [0, "HATCH"],
      [8, "hatch of B"],
      [2, "ANSI31"],
      [70, 0],
      [91, 1],
      [92, 1],
      [93, 3],
      [72, 1],
      [10, 200],
      [20, 0],
      [11, 250],
      [21, 0],
      [72, 1],
      [10, 250],
      [20, 0],
      [11, 225],
      [21, 50],
      [72, 1],
      [10, 225],
      [20, 50],
      [11, 200],
      [21, 0],
      [97, 0],
      [0, "ENDSEC"],
      [0, "EOF"],
    );

    const doc = parseDxf(content, "hatches.dxf");
    expect(doc.features).toHaveLength(2);

    const hatchWithHole = doc.features[0]!;
    expect(hatchWithHole.entityType).toBe("HATCH");
    expect(hatchWithHole.properties.patternName).toBe("SOLID");
    expect(hatchWithHole.properties.solidFill).toBe(true);
    expect(hatchWithHole.geometry.type).toBe("Polygon");
    if (hatchWithHole.geometry.type === "Polygon") {
      expect(hatchWithHole.geometry.coordinates).toHaveLength(2); // outer + courtyard hole
    }

    const edgeHatch = doc.features[1]!;
    expect(edgeHatch.geometry.type).toBe("Polygon");
    expect(edgeHatch.properties.patternName).toBe("ANSI31");
  });

  it("strips MTEXT formatting codes, decodes Windows-1256 Arabic bytes, and skips INSERT by default", () => {
    const content = dxf(
      [0, "SECTION"],
      [2, "ENTITIES"],
      [0, "MTEXT"],
      [8, "labels"],
      [10, 10],
      [20, 20],
      [1, "{\\fArial|b0|i0|c178;\\C1;S115\\P\\U+062F\\U+0645\\U+0634\\U+0642}"],
      [0, "TEXT"],
      [8, "labels"],
      [10, 0],
      [20, 0],
      [11, 15],
      [21, 25],
      [72, 1],
      [1, "B41"],
      [0, "INSERT"],
      [8, "furn"],
      [2, "TREE_01"],
      [10, 30],
      [20, 40],
      [0, "ENDSEC"],
      [0, "EOF"],
    );

    const doc = parseDxf(content, "text.dxf");
    expect(doc.textEntities).toHaveLength(2);
    expect(doc.textEntities[0]?.text).toBe("S115 دمشق");
    expect(doc.textEntities[1]?.text).toBe("B41");
    expect(doc.textEntities[1]?.position).toEqual([15, 25]);
    // INSERT skipped by default
    expect(doc.features).toHaveLength(0);
    expect(doc.warnings.some((w) => w.includes("INSERT"))).toBe(true);

    // INSERT included when requested
    const withInserts = parseDxf(content, "text.dxf", { includeInserts: true });
    expect(withInserts.features).toHaveLength(1);
    expect(withInserts.features[0]?.entityType).toBe("INSERT");
    expect(withInserts.features[0]?.properties.blockName).toBe("TREE_01");

    // Windows-1256 binary fallback test: "دمشق" in Windows-1256 is [0xCF, 0xE3, 0xD4, 0xDE]
    const prefix = new TextEncoder().encode("0\nSECTION\n2\nENTITIES\n0\nTEXT\n8\n0\n10\n1\n20\n2\n1\n");
    const arabicWin1256 = new Uint8Array([0xcf, 0xe3, 0xd4, 0xde]);
    const suffix = new TextEncoder().encode("\n0\nENDSEC\n0\nEOF\n");
    const combined = new Uint8Array(prefix.length + arabicWin1256.length + suffix.length);
    combined.set(prefix, 0);
    combined.set(arabicWin1256, prefix.length);
    combined.set(suffix, prefix.length + arabicWin1256.length);

    const winDoc = parseDxf(combined, "win1256.dxf");
    expect(winDoc.textEntities[0]?.text).toBe("دمشق");
  });
});
