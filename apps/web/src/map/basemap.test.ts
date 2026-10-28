/// <reference types="node" />
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AddProtocolAction, StyleSpecification } from "maplibre-gl";

const protocols = vi.hoisted(() => new Map<string, unknown>());
vi.mock("maplibre-gl", () => ({
  addProtocol: (name: string, load: unknown) => protocols.set(name, load),
}));
const {
  decodeTile,
  hasTile,
  labelField,
  loadBasemapStyle,
  nameLayers,
  registerBasemapProtocol,
  backgroundColor,
  deferGeoJsonSources,
} = await import("./basemap");

const committedStyle = JSON.parse(
  readFileSync(new URL("../../public/basemap/style.json", import.meta.url), "utf8"),
) as StyleSpecification;
const index = {
  minzoom: 0,
  maxzoom: 14,
  tiles: { "14": { "9843": [[6570, 6571]] as [number, number][] } },
};
// Smallest valid vector tile: one empty layer (field 3, length 0).
const tile = Uint8Array.from([0x1a, 0x00]);
const bytes = (data: Uint8Array) =>
  data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
function serve(files: Record<string, BodyInit>) {
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      requests.push(url);
      return url in files ? new Response(files[url]) : new Response("<!doctype html>");
    }),
  );
  return requests;
}
afterEach(() => vi.unstubAllGlobals());

describe("self-hosted basemap", () => {
  it("finds tiles in the run-length index", () => {
    expect(hasTile(index, 14, 9843, 6570)).toBe(true);
    expect(hasTile(index, 14, 9843, 6571)).toBe(true);
    expect(hasTile(index, 14, 9843, 6572)).toBe(false);
    expect(hasTile(index, 14, 9844, 6570)).toBe(false);
    expect(hasTile(index, 13, 4921, 3285)).toBe(false);
  });

  it("decompresses gzip tiles and refuses the SPA fallback page", async () => {
    const raw = new Uint8Array(await decodeTile(bytes(gzipSync(tile))));
    expect([...raw]).toEqual([...tile]);
    expect([...new Uint8Array(await decodeTile(bytes(tile)))]).toEqual([...tile]);
    expect((await decodeTile(new ArrayBuffer(0))).byteLength).toBe(0);
    await expect(decodeTile(bytes(new TextEncoder().encode("<!doctype html>")))).rejects.toThrow(
      "basemap_tile_invalid",
    );
  });

  it("serves indexed tiles through basemap:// and skips missing ones", async () => {
    registerBasemapProtocol();
    const load = protocols.get("basemap") as AddProtocolAction;
    const requests = serve({
      "/basemap/tiles/index.json": JSON.stringify(index),
      "/basemap/tiles/14/9843/6570.pbf": new Blob([bytes(gzipSync(tile))]),
    });
    const params = (url: string) => ({ url, type: "arrayBuffer" as const });
    const found = await load(params("basemap://14/9843/6570"), new AbortController());
    expect([...new Uint8Array(found.data as ArrayBuffer)]).toEqual([...tile]);
    const missing = await load(params("basemap://14/9900/6570"), new AbortController());
    expect((missing.data as ArrayBuffer).byteLength).toBe(0);
    expect(requests).toEqual(["/basemap/tiles/index.json", "/basemap/tiles/14/9843/6570.pbf"]);
  });

  it("ships a style that needs no external server", () => {
    expect(Object.keys(committedStyle.sources)).toEqual([
      "openmaptiles",
      "gazetteer",
      "terrain-dem",
      "landcover-raster",
      "imagery",
      "imagery-detail",
      "businesses",
      "drone",
      "population",
    ]);
    expect(committedStyle.sources.gazetteer).toMatchObject({
      type: "geojson",
      data: "/data/geonames-places.geojson",
    });
    expect(
      String((committedStyle.sources.gazetteer as { attribution?: string }).attribution),
    ).toMatch(/GeoNames.*CC BY 4\.0/);
    expect(committedStyle.sources.openmaptiles).toMatchObject({
      type: "vector",
      tiles: ["basemap://{z}/{x}/{y}"],
    });
    expect(committedStyle.sources["landcover-raster"]).toMatchObject({
      type: "raster",
      tiles: ["basemap://landcover/{z}/{x}/{y}"],
    });
    expect(committedStyle.sources["terrain-dem"]).toMatchObject({
      type: "raster-dem",
      tiles: ["basemap://terrain/{z}/{x}/{y}"],
    });
    for (const id of ["imagery", "imagery-detail"])
      expect(committedStyle.sources[id]).toMatchObject({
        type: "raster",
        tiles: ["basemap://imagery/{z}/{x}/{y}"],
      });
    expect(committedStyle.sources.drone).toMatchObject({
      type: "raster",
      tiles: ["basemap://drone/{z}/{x}/{y}"],
    });
    expect(committedStyle.sources.population).toMatchObject({
      type: "raster",
      tiles: ["basemap://population/{z}/{x}/{y}"],
    });
    expect(committedStyle.sources.businesses).toMatchObject({
      type: "geojson",
      data: "/data/businesses.geojson",
    });
    expect(committedStyle.glyphs).toBe("/basemap/fonts/{fontstack}/{range}.pbf");
    expect(committedStyle.sprite).toBe("/basemap/sprites/ofm");
    const attribution = String(
      (committedStyle.sources.openmaptiles as { attribution?: string }).attribution,
    );
    expect(attribution).toContain("OpenMapTiles");
    expect(attribution).toContain("OpenStreetMap contributors");
    const landcoverAttribution = String(
      (committedStyle.sources["landcover-raster"] as { attribution?: string }).attribution,
    );
    expect(landcoverAttribution).toContain("ESA WorldCover");
    expect(landcoverAttribution).toContain("CC BY 4.0");
    // Apart from the credit links, nothing in the style points at another host.
    const text = JSON.stringify({ ...committedStyle, sources: {} });
    expect(text).not.toMatch(/https?:\/\//);
    expect(backgroundColor(committedStyle)).toBe("#f4f0e8");
    const ids = committedStyle.layers.map((layer) => layer.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "landcover-baseline",
        "landcover_farmland",
        "landcover_rock",
        "landcover_scrub",
        "landuse_commercial",
        "landuse_industrial",
        "landuse_university",
        "hillshade",
        "building-3d",
      ]),
    );
  });

  it("serves terrain rasters unchanged through basemap://", async () => {
    registerBasemapProtocol();
    const load = protocols.get("basemap") as AddProtocolAction;
    const raster = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x12, 0x34, 0x56, 0x78]);
    const requests = serve({
      "/basemap/terrain/11/1230/817.webp": new Blob([raster]),
    });
    const params = (url: string) => ({ url, type: "arrayBuffer" as const });
    const found = await load(params("basemap://terrain/11/1230/817"), new AbortController());
    expect([...new Uint8Array(found.data as ArrayBuffer)]).toEqual([...raster]);
    expect(requests).toEqual(["/basemap/terrain/11/1230/817.webp"]);
  });

  it("serves satellite JPEGs only where the imagery index has them", async () => {
    registerBasemapProtocol();
    const load = protocols.get("basemap") as AddProtocolAction;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x12, 0x34]);
    const requests = serve({
      "/basemap/imagery/index.json": JSON.stringify(index),
      "/basemap/imagery/14/9843/6570.jpg": new Blob([jpeg]),
    });
    const params = (url: string) => ({ url, type: "arrayBuffer" as const });
    const found = await load(params("basemap://imagery/14/9843/6570"), new AbortController());
    expect([...new Uint8Array(found.data as ArrayBuffer)]).toEqual([...jpeg]);
    // Outside the region: a transparent PNG, so the map draws nothing instead of failing.
    const missing = await load(params("basemap://imagery/14/9900/6570"), new AbortController());
    expect([...new Uint8Array(missing.data as ArrayBuffer, 0, 4)]).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ]);
    expect(requests).toEqual(["/basemap/imagery/index.json", "/basemap/imagery/14/9843/6570.jpg"]);
  });

  it("loads the style with absolute asset URLs and names in the UI language", async () => {
    vi.stubGlobal("location", { origin: "https://gis.example" });
    serve({
      "/basemap/style.json": JSON.stringify(committedStyle),
      "/basemap/tiles/index.json": JSON.stringify(index),
    });
    for (const language of ["ar", "en"]) {
      const style = await loadBasemapStyle(language, new AbortController().signal);
      expect(style.glyphs).toBe("https://gis.example/basemap/fonts/{fontstack}/{range}.pbf");
      expect(style.sprite).toBe("https://gis.example/basemap/sprites/ofm");
      const named = nameLayers(style.layers);
      expect(named.map((layer) => layer.id)).toEqual(
        expect.arrayContaining(["label_city", "label_town", "highway-name-major", "poi_r1"]),
      );
      for (const layer of named)
        expect(layer.type === "symbol" && layer.layout?.["text-field"]).toEqual(
          labelField(language),
        );
      // Road shields show their reference number, not a name.
      const shield = style.layers.find((layer) => layer.id === "highway-shield-non-us");
      expect(shield?.type === "symbol" && shield.layout?.["text-field"]).toEqual([
        "to-string",
        ["get", "ref"],
      ]);
      // Country, governorate, district and sub-district lines/names come from COD-AB, not
      // OpenStreetMap; disputed lines stay.
      const ids = style.layers.map((layer) => layer.id);
      expect(ids).not.toContain("boundary_2");
      expect(ids).not.toContain("boundary_3");
      expect(ids).not.toContain("label_state");
      expect(ids).toContain("boundary_disputed");
      // GeoNames labels switch language like every other name.
      expect(named.map((layer) => layer.id)).toEqual(
        expect.arrayContaining(["gazetteer-locality", "gazetteer-terrain", "gazetteer-water"]),
      );
    }
    expect(labelField("ar")).toEqual(["coalesce", ["get", "name:ar"], ["get", "name"]]);
    expect(labelField("en")).toEqual(["coalesce", ["get", "name:en"], ["get", "name"]]);
  });

  it("defers zoomed-in context until one zoom level before it draws", () => {
    const style = structuredClone(committedStyle);
    style.sources.inline = { type: "geojson", data: { type: "FeatureCollection", features: [] } };
    style.layers.push({ id: "inline-points", type: "circle", source: "inline", minzoom: 12 });
    const deferred = deferGeoJsonSources(style, ["gazetteer", "landcover-raster", "inline"]);
    // Place names start at z11; raster sources are not GeoJSON and stay as they are.
    expect([...deferred]).toEqual([
      ["gazetteer", { url: "/data/geonames-places.geojson", zoom: 10 }],
    ]);
    expect(style.sources.gazetteer).toMatchObject({
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    expect(String((style.sources.gazetteer as { attribution?: string }).attribution)).toMatch(
      /GeoNames/,
    );
    expect(style.sources["landcover-raster"]).toEqual(committedStyle.sources["landcover-raster"]);
  });
});
