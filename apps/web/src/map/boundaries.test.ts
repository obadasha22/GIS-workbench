/// <reference types="node" />
import { readFileSync } from "node:fs";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { describe, expect, it, vi } from "vitest";
import type { Feature, Polygon, Position } from "geojson";
import {
  REGION_BBOX,
  governorateLabels,
  outsideMask,
  regionCamera,
  requireRegion,
  type Governorate,
} from "./spatial";

const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../public/data/${name}`, import.meta.url), "utf8"));
const adm1 = read("damascus-rif-adm1.geojson") as {
  type: "FeatureCollection";
  features: Feature<Polygon, Governorate & Record<string, unknown>>[];
};
const union = read("damascus-rif-union.geojson") as {
  type: "FeatureCollection";
  features: Feature<Polygon, Record<string, unknown>>[];
};
const source = read("damascus-rif-source.json");
vi.stubGlobal(
  "fetch",
  vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("union") ? union : adm1))),
);
const [damascus, rif] = adm1.features as [(typeof adm1.features)[0], (typeof adm1.features)[0]];
const key = ([x, y]: Position) => `${x},${y}`;

/** True when two non-adjacent edges of the ring touch or cross (exact orientation tests). */
function selfIntersects(ring: Position[]) {
  const orient = (a: Position, b: Position, c: Position) =>
    Math.sign((b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!));
  const within = (a: Position, b: Position, c: Position) =>
    Math.min(a[0]!, b[0]!) <= c[0]! &&
    c[0]! <= Math.max(a[0]!, b[0]!) &&
    Math.min(a[1]!, b[1]!) <= c[1]! &&
    c[1]! <= Math.max(a[1]!, b[1]!);
  const edges = ring.length - 1;
  for (let i = 0; i < edges; i++)
    for (let j = i + 2; j < edges; j++) {
      if (i === 0 && j === edges - 1) continue; // first and last edge share the closing vertex
      const [a, b, c, d] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
      const [o1, o2, o3, o4] = [orient(a, b, c), orient(a, b, d), orient(c, d, a), orient(c, d, b)];
      if (o1 !== o2 && o3 !== o4) return true;
      if (
        (o1 === 0 && within(a, b, c)) ||
        (o2 === 0 && within(a, b, d)) ||
        (o3 === 0 && within(c, d, a)) ||
        (o4 === 0 && within(c, d, b))
      )
        return true;
    }
  return false;
}

describe("Damascus + Rif Dimashq COD-AB boundaries", () => {
  it("bundles exactly the two governorates with Arabic and English names", () => {
    expect(adm1.features).toHaveLength(2);
    expect(
      adm1.features.map((f) => [
        f.properties.adm1_pcode,
        f.properties.adm1_name,
        f.properties.adm1_name1,
      ]),
    ).toEqual([
      ["SY01", "Damascus", "دمشق"],
      ["SY03", "Rural Damascus", "ريف دمشق"],
    ]);
    for (const feature of adm1.features) {
      expect(feature.properties.valid_on).toBe("2020-12-17");
      expect(feature.properties.version).toBe("v02");
    }
    expect(source.license).toBe("CC BY-IGO 3.0");
    expect(source.features.map((f: { pcode: string }) => f.pcode)).toEqual(["SY01", "SY03"]);
  });

  it("keeps valid, closed, unsimplified polygons", () => {
    expect(damascus.geometry.type).toBe("Polygon");
    expect(rif.geometry.type).toBe("Polygon");
    expect(damascus.geometry.coordinates.map((ring) => ring.length)).toEqual([1352]);
    expect(rif.geometry.coordinates).toHaveLength(2);
    expect(rif.geometry.coordinates[0]).toHaveLength(2329);
    for (const ring of [...damascus.geometry.coordinates, ...rif.geometry.coordinates]) {
      expect(ring.length).toBeGreaterThanOrEqual(4);
      expect(ring[0]).toEqual(ring[ring.length - 1]);
      for (const [x, y] of ring) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        // Inside Syria's envelope: no swapped axes or projected coordinates.
        expect(x).toBeGreaterThan(35.5);
        expect(x).toBeLessThan(42.5);
        expect(y).toBeGreaterThan(32.2);
        expect(y).toBeLessThan(37.4);
      }
      expect(selfIntersects(ring)).toBe(false);
    }
    // The checker itself catches a crossing ring.
    const bowtie = [
      [36.3, 33.5],
      [36.4, 33.6],
      [36.4, 33.5],
      [36.3, 33.6],
      [36.3, 33.5],
    ];
    expect(selfIntersects(bowtie)).toBe(true);
  }, 20000);

  it("derives the union exactly from the two governorates", () => {
    expect(union.features).toHaveLength(1);
    const geometry = union.features[0]!.geometry;
    expect(geometry.type).toBe("Polygon");
    // Damascus is an enclave: its ring is Rif Dimashq's only hole, vertex for vertex.
    expect(geometry.coordinates).toEqual([rif.geometry.coordinates[0]]);
    const hole = new Set(rif.geometry.coordinates[1]!.map(key));
    const city = new Set(damascus.geometry.coordinates[0]!.map(key));
    expect(hole.size).toBe(1351);
    expect([...city].every((position) => hole.has(position))).toBe(true);
    expect(city.size).toBe(hole.size);
    expect(union.features[0]!.properties.adm1_pcodes).toEqual(["SY01", "SY03"]);
    const ring = geometry.coordinates[0]!;
    const bbox = [
      Math.min(...ring.map((p) => p[0]!)),
      Math.min(...ring.map((p) => p[1]!)),
      Math.max(...ring.map((p) => p[0]!)),
      Math.max(...ring.map((p) => p[1]!)),
    ];
    expect(bbox).toEqual(source.unionBbox);
    expect(REGION_BBOX).toEqual(source.unionBbox);
  });

  it("accepts Damascus, Rif Dimashq and the shared boundary; rejects outside", async () => {
    const umayyadMosque: Position = [36.3065, 33.5115];
    const douma: Position = [36.4026, 33.5718];
    expect(booleanPointInPolygon(umayyadMosque, damascus)).toBe(true);
    expect(booleanPointInPolygon(umayyadMosque, rif)).toBe(false);
    expect(booleanPointInPolygon(douma, rif)).toBe(true);
    expect(booleanPointInPolygon(douma, damascus)).toBe(false);
    for (const coordinates of [umayyadMosque, douma])
      await expect(
        requireRegion({ type: "Point", coordinates: coordinates as [number, number] }),
      ).resolves.toBeUndefined();

    // A Damascus ring vertex that the source also lists in Rif Dimashq's hole.
    const shared = damascus.geometry.coordinates[0]![0]! as [number, number];
    expect(rif.geometry.coordinates[1]!.map(key)).toContain(key(shared));
    for (const governorate of [damascus, rif]) {
      expect(booleanPointInPolygon(shared, governorate)).toBe(true);
      expect(booleanPointInPolygon(shared, governorate, { ignoreBoundary: true })).toBe(false);
    }
    await expect(requireRegion({ type: "Point", coordinates: shared })).resolves.toBeUndefined();
    await expect(
      requireRegion({
        type: "LineString",
        coordinates: [umayyadMosque as [number, number], shared, douma as [number, number]],
      }),
    ).resolves.toBeUndefined();

    const beirut: [number, number] = [35.5018, 33.8938];
    const homs: [number, number] = [36.7134, 34.7268];
    for (const outside of [beirut, homs]) {
      expect(booleanPointInPolygon(outside, damascus) || booleanPointInPolygon(outside, rif)).toBe(
        false,
      );
      await expect(requireRegion({ type: "Point", coordinates: outside })).rejects.toThrow(
        "outside_region",
      );
    }
    await expect(
      requireRegion({ type: "LineString", coordinates: [douma as [number, number], homs] }),
    ).rejects.toThrow("outside_region");
  });

  it("places governorate labels at the source centres, inside their own polygons", () => {
    const labels = governorateLabels(adm1);
    expect(labels.features).toHaveLength(2);
    labels.features.forEach((label, index) => {
      const governorate = adm1.features[index]!;
      expect(label.geometry.coordinates).toEqual([
        governorate.properties.center_lon,
        governorate.properties.center_lat,
      ]);
      expect(booleanPointInPolygon(label.geometry.coordinates, governorate)).toBe(true);
      expect(label.properties).toMatchObject({
        "name:ar": governorate.properties.adm1_name1,
        "name:en": governorate.properties.adm1_name,
      });
    });
    expect(booleanPointInPolygon(labels.features[0]!.geometry.coordinates, rif)).toBe(false);
  });

  it("masks exactly what lies outside the union", () => {
    const mask = outsideMask(union);
    expect(mask.features).toHaveLength(1);
    const cover = mask.features[0]!;
    expect(cover.geometry.coordinates[1]).toEqual(union.features[0]!.geometry.coordinates[0]);
    expect(booleanPointInPolygon([35.5018, 33.8938], cover)).toBe(true);
    expect(booleanPointInPolygon([36.3065, 33.5115], cover)).toBe(false);
    expect(booleanPointInPolygon([36.4026, 33.5718], cover)).toBe(false);
  });

  it("lets desktop and portrait screens see the whole region and nothing far beyond", () => {
    const x = (lon: number) => (lon + 180) / 360;
    const y = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
    const padding = { top: 16, right: 16, bottom: 44, left: 56 };
    const [west, south, east, north] = REGION_BBOX;
    for (const [width, height] of [
      [1240, 700],
      [350, 406],
      [390, 760],
    ] as const) {
      const camera = regionCamera(REGION_BBOX, width, height, padding);
      if (!camera) throw new Error("no camera");
      const world = 512 * 2 ** camera.minZoom;
      const [[minLon, minLat], [maxLon, maxLat]] = camera.maxBounds;
      // The bounds are exactly the viewport at the lowest zoom...
      expect((x(maxLon) - x(minLon)) * world).toBeCloseTo(width, 6);
      expect((y(minLat) - y(maxLat)) * world).toBeCloseTo(height, 6);
      // ...and that viewport holds the whole region inside the padding.
      expect(minLon).toBeLessThan(west);
      expect(minLat).toBeLessThan(south);
      expect(maxLon).toBeGreaterThan(east);
      expect(maxLat).toBeGreaterThan(north);
      expect((x(west) - x(minLon)) * world).toBeGreaterThanOrEqual(padding.left - 1e-6);
      expect((x(maxLon) - x(east)) * world).toBeGreaterThanOrEqual(padding.right - 1e-6);
      expect((y(maxLat) - y(north)) * -world).toBeGreaterThanOrEqual(padding.top - 1e-6);
      expect((y(south) - y(minLat)) * -world).toBeGreaterThanOrEqual(padding.bottom - 1e-6);
    }
    expect(regionCamera(REGION_BBOX, 60, 400, padding)).toBeNull();
  });
});
