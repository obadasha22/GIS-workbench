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
      "landcover-baseline",
      "gazetteer",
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
    expect(committedStyle.sources["landcover-baseline"]).toMatchObject({
      type: "geojson",
      data: "/data/landcover/worldcover-2021-v200-100m.geojson",
    });
    expect(committedStyle.glyphs).toBe("/basemap/fonts/{fontstack}/{range}.pbf");
    expect(committedStyle.sprite).toBe("/basemap/sprites/ofm");
    const attribution = String(
      (committedStyle.sources.openmaptiles as { attribution?: string }).attribution,
    );
    expect(attribution).toContain("OpenMapTiles");
    expect(attribution).toContain("OpenStreetMap contributors");
    const landcoverAttribution = String(
      (committedStyle.sources["landcover-baseline"] as { attribution?: string }).attribution,
    );
    expect(landcoverAttribution).toContain("ESA WorldCover");
    expect(landcoverAttribution).toContain("CC BY 4.0");
    // Apart from the credit links, nothing in the style points at another host.
    const text = JSON.stringify({ ...committedStyle, sources: {} });
    expect(text).not.toMatch(/https?:\/\//);
    expect(backgroundColor(committedStyle)).toBe("#f8f4f0");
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
      ]),
    );
    expect(ids).not.toContain("building-3d");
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
    const deferred = deferGeoJsonSources(style, ["gazetteer", "landcover-baseline", "inline"]);
    // Place names start at z11; the land-cover baseline draws at every zoom and stays.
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
    expect(style.sources["landcover-baseline"]).toEqual(
      committedStyle.sources["landcover-baseline"],
    );
  });
});
