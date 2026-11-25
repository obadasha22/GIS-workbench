import { describe, expect, it } from "vitest";
import { mapLibreDwgToCadDocument, type LibreDwgDatabaseLike } from "./dwg-adapter";

describe("dwg-adapter (pure LibreDWG DwgDatabase -> CadDocument mapper)", () => {
  it("maps mock LibreDWG master plan payload with frozen/off layers, curves, hatches, text, and INSERT skip", () => {
    const mockDb: LibreDwgDatabaseLike = {
      tables: {
        LAYER: {
          entries: [
            { name: "00", frozen: true, off: false, colorIndex: 7, standardFlag: 1 },
            { name: "old_nums", frozen: false, off: true, colorIndex: -2, standardFlag: 0 },
            { name: "hatch of S", frozen: false, off: false, colorIndex: 3, standardFlag: 0 },
            { name: "أرقام المقاسم بعد التعديل2", frozen: false, off: false, colorIndex: 1, standardFlag: 0 },
            { name: "furn", frozen: false, off: false, colorIndex: 8, standardFlag: 0 },
          ],
        },
      },
      entities: [
        // Closed LWPOLYLINE with bulge near Damascus EPSG:22780 (-268157, -74178)
        {
          type: "LWPOLYLINE",
          layer: "hatch of S",
          handle: "A1",
          flag: 1,
          vertices: [
            { x: -268200, y: -74200, bulge: 0.41421356 },
            { x: -268100, y: -74200, bulge: 0 },
            { x: -268100, y: -74100, bulge: 0 },
            { x: -268200, y: -74100, bulge: 0 },
          ],
        },
        // LINE
        {
          type: "LINE",
          layer: "hatch of S",
          handle: "A2",
          startPoint: { x: -268200, y: -74200 },
          endPoint: { x: -268150, y: -74150 },
        },
        // ARC (radians in LibreDWG)
        {
          type: "ARC",
          layer: "hatch of S",
          handle: "A3",
          center: { x: -268150, y: -74150 },
          radius: 15,
          startAngle: 0,
          endAngle: Math.PI / 2,
        },
        // CIRCLE
        {
          type: "CIRCLE",
          layer: "hatch of S",
          handle: "A4",
          center: { x: -268160, y: -74160 },
          radius: 8,
        },
        // ELLIPSE
        {
          type: "ELLIPSE",
          layer: "hatch of S",
          handle: "A5",
          center: { x: -268140, y: -74140 },
          majorAxisEndPoint: { x: 10, y: 0 },
          axisRatio: 0.6,
          startAngle: 0,
          endAngle: Math.PI * 2,
        },
        // SPLINE
        {
          type: "SPLINE",
          layer: "hatch of S",
          handle: "A6",
          flag: 0,
          degree: 3,
          controlPoints: [
            { x: -268180, y: -74180 },
            { x: -268170, y: -74160 },
            { x: -268150, y: -74160 },
            { x: -268140, y: -74180 },
          ],
        },
        // HATCH with polyline exterior + interior hole
        {
          type: "HATCH",
          layer: "hatch of S",
          handle: "A7",
          patternName: "SOLID",
          solidFill: 1,
          boundaryPaths: [
            {
              isClosed: true,
              vertices: [
                { x: -268300, y: -74300, bulge: 0 },
                { x: -268220, y: -74300, bulge: 0 },
                { x: -268220, y: -74220, bulge: 0 },
                { x: -268300, y: -74220, bulge: 0 },
              ],
            },
            {
              isClosed: true,
              vertices: [
                { x: -268270, y: -74270, bulge: 0 },
                { x: -268250, y: -74270, bulge: 0 },
                { x: -268250, y: -74250, bulge: 0 },
                { x: -268270, y: -74250, bulge: 0 },
              ],
            },
          ],
        },
        // TEXT parcel code
        {
          type: "TEXT",
          layer: "أرقام المقاسم بعد التعديل2",
          handle: "T1",
          text: "S115",
          startPoint: { x: -268150, y: -74150 },
          rotation: 0,
          textHeight: 2.5,
        },
        // MTEXT with AutoCAD formatting
        {
          type: "MTEXT",
          layer: "أرقام المقاسم بعد التعديل2",
          handle: "T2",
          text: "{\\fTahoma|b1;T11'\\P\\U+0645\\U+0627\\U+0631\\U+0648\\U+062A\\U+0627}",
          insertionPoint: { x: -268260, y: -74260 },
          rotation: 0,
          textHeight: 3,
        },
        // INSERT noise (furniture/tree)
        {
          type: "INSERT",
          layer: "furn",
          handle: "I1",
          name: "PALM_TREE",
          insertionPoint: { x: -268120, y: -74120 },
          xScale: 1,
          yScale: 1,
          rotation: 0,
        },
      ],
    };

    const doc = mapLibreDwgToCadDocument(mockDb, "المخطط_التنظيمي_كامل.dwg");
    expect(doc.format).toBe("dwg");
    expect(doc.fileName).toBe("المخطط_التنظيمي_كامل.dwg");
    expect(doc.detectedCrs.crs).toBe("EPSG:22780");
    expect(doc.detectedCrs.confidence).toBe("high");

    // Layer flags
    const frozen = doc.layers.find((l) => l.name === "00");
    expect(frozen?.frozen).toBe(true);
    expect(frozen?.defaultSelected).toBe(false);

    const off = doc.layers.find((l) => l.name === "old_nums");
    expect(off?.off).toBe(true);
    expect(off?.defaultSelected).toBe(false);

    const active = doc.layers.find((l) => l.name === "hatch of S");
    expect(active?.defaultSelected).toBe(true);
    expect(active?.entityCount).toBe(7);

    // Features: 7 geometric entities (INSERT skipped by default)
    expect(doc.features).toHaveLength(7);
    expect(doc.features.find((f) => f.id === "A1")?.geometry.type).toBe("Polygon");
    expect(doc.features.find((f) => f.id === "A2")?.geometry.type).toBe("LineString");
    expect(doc.features.find((f) => f.id === "A3")?.geometry.type).toBe("LineString");
    expect(doc.features.find((f) => f.id === "A4")?.geometry.type).toBe("Polygon");
    expect(doc.features.find((f) => f.id === "A5")?.geometry.type).toBe("Polygon");
    expect(doc.features.find((f) => f.id === "A6")?.geometry.type).toBe("LineString");

    const hatch = doc.features.find((f) => f.id === "A7");
    expect(hatch?.geometry.type).toBe("Polygon");
    if (hatch?.geometry.type === "Polygon") {
      expect(hatch.geometry.coordinates).toHaveLength(2); // outer + inner hole
    }

    // Text entities
    expect(doc.textEntities).toHaveLength(2);
    expect(doc.textEntities[0]?.text).toBe("S115");
    expect(doc.textEntities[1]?.text).toBe("T11' ماروتا");

    // INSERT skipped warning
    expect(doc.warnings.some((w) => w.includes("INSERT"))).toBe(true);

    // Re-run with includeInserts: true
    const withInserts = mapLibreDwgToCadDocument(mockDb, "plan.dwg", { includeInserts: true });
    expect(withInserts.features).toHaveLength(8);
    expect(withInserts.features.find((f) => f.id === "I1")?.properties.blockName).toBe("PALM_TREE");
  });
});
