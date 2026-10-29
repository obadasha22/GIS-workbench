import {
  addProtocol,
  type ExpressionSpecification,
  type LayerSpecification,
  type StyleSpecification,
} from "maplibre-gl";

// Self-hosted basemap: the style uses "basemap://{z}/{x}/{y}" tiles that are read from the
// unpacked static files. Static assets ignore Range requests (so PMTiles cannot be read
// directly) and answer missing paths with the SPA page, hence the tile index.
export type TileIndex = {
  minzoom: number;
  maxzoom: number;
  tiles: Record<string, Record<string, [number, number][]>>;
};

const indexes = new Map<string, Promise<TileIndex>>();
type IndexedRaster = "imagery" | "drone" | "population";
const INDEXED_RASTERS = new Set<string>(["imagery", "drone", "population"]);

function familyIndex(family: "tiles" | IndexedRaster) {
  let index = indexes.get(family);
  if (!index) {
    index = fetch(`/basemap/${family}/index.json`)
      .then(async (response) => {
        if (!response.ok) throw new Error("basemap_failed");
        return (await response.json()) as TileIndex;
      })
      .catch((error: unknown) => {
        indexes.delete(family);
        throw error;
      });
    indexes.set(family, index);
  }
  return index;
}
export const tileIndex = () => familyIndex("tiles");

// Satellite, drone and population tiles exist only where they touch the region, a drone set or
// people; the rest of each source's bounds draws this 1x1 transparent PNG instead.
const EMPTY_RASTER = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  ),
  (char) => char.charCodeAt(0),
);

export function hasTile(tiles: TileIndex, z: number, x: number, y: number) {
  return tiles.tiles[z]?.[x]?.some(([from, to]) => y >= from && y <= to) ?? false;
}

/** Tiles are stored gzip-compressed; servers send the bytes as they are. */
export async function decodeTile(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (head[0] === 0x1f && head[1] === 0x8b)
    return new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
  // An uncompressed vector tile is empty or starts with a layer (field 3, length-delimited).
  if (bytes.byteLength === 0 || head[0] === 0x1a) return bytes;
  throw new Error("basemap_tile_invalid");
}

let registered = false;
/**
 * Registers the single same-origin "basemap" protocol for every un-packed tile family:
 * vector tiles need the run-length index and gzip decoding, the land-cover and terrain
 * WebP rasters, the satellite JPEGs and the drone and population WebPs are passed through with
 * their bytes (the raster/DEM decoders run in the map, and gzip would corrupt the images).
 * Exported so MapCanvas registers it early.
 */
export function registerBasemapProtocol() {
  if (registered) return;
  registered = true;
  addProtocol("basemap", async (params, abortController) => {
    const raster = /^(landcover|terrain|imagery|drone|population)\/(\d+)\/(\d+)\/(\d+)$/.exec(
      params.url.slice("basemap://".length),
    );
    if (raster) {
      const [family, z, x, y] = raster.slice(1) as [string, string, string, string];
      const imagery = family === "imagery";
      if (
        INDEXED_RASTERS.has(family) &&
        !hasTile(await familyIndex(family as IndexedRaster), +z, +x, +y)
      )
        return { data: EMPTY_RASTER.slice().buffer };
      const response = await fetch(
        `/basemap/${family}/${z}/${x}/${y}.${imagery ? "jpg" : "webp"}`,
        { signal: abortController.signal },
      );
      if (!response.ok) throw new Error(`basemap_tile_${response.status}`);
      return { data: await response.arrayBuffer() };
    }
    const match = /^(\d+)\/(\d+)\/(\d+)$/.exec(params.url.slice("basemap://".length));
    if (!match) throw new Error("basemap_tile_invalid");
    const [z, x, y] = match.slice(1).map(Number) as [number, number, number];
    // Tiles outside the clipped region do not exist; render them empty.
    if (!hasTile(await tileIndex(), z, x, y)) return { data: new ArrayBuffer(0) };
    const response = await fetch(`/basemap/tiles/${z}/${x}/${y}.pbf`, {
      signal: abortController.signal,
    });
    if (!response.ok) throw new Error(`basemap_tile_${response.status}`);
    return { data: await decodeTile(await response.arrayBuffer()) };
  });
}

/** Arabic or English names with the local name as fallback. */
export function labelField(language: string): ExpressionSpecification {
  return ["coalesce", ["get", language === "ar" ? "name:ar" : "name:en"], ["get", "name"]];
}

/** Symbol layers that show a feature name (road shields that show `ref` are left alone). */
export function nameLayers(layers: LayerSpecification[]) {
  return layers.filter(
    (layer) =>
      layer.type === "symbol" &&
      JSON.stringify(layer.layout?.["text-field"] ?? "").includes("name"),
  );
}

export async function loadBasemapStyle(language: string, signal: AbortSignal) {
  const [response] = await Promise.all([fetch("/basemap/style.json", { signal }), tileIndex()]);
  if (!response.ok) throw new Error("basemap_failed");
  const style = (await response.json()) as StyleSpecification;
  // MapLibre needs absolute glyph/sprite URLs; concatenate so the {fontstack} and {range}
  // placeholders are not percent-encoded by the URL constructor.
  const absolute = (path: string) => (path.startsWith("/") ? `${location.origin}${path}` : path);
  if (style.glyphs) style.glyphs = absolute(style.glyphs);
  if (typeof style.sprite === "string") style.sprite = absolute(style.sprite);
  style.layers = withoutOsmAdminLines(style.layers);
  for (const layer of nameLayers(style.layers))
    if (layer.type === "symbol")
      layer.layout = { ...layer.layout, "text-field": labelField(language) };
  return style;
}

/**
 * Country, governorate, district and sub-district lines and names come from COD-AB.
 * OpenStreetMap's own versions (admin levels 2-6) were surveyed separately and would show as
 * conflicting double lines, so they are dropped. Disputed lines stay.
 */
export function withoutOsmAdminLines(layers: LayerSpecification[]): LayerSpecification[] {
  const dropped = new Set(["boundary_2", "boundary_3", "label_state"]);
  return layers.filter((layer) => !dropped.has(layer.id));
}

export type DeferredSource = { url: string; zoom: number };

/**
 * GeoJSON sources whose layers only draw when zoomed in start empty, so the first view
 * downloads and parses less. Each is loaded one zoom level before its first layer appears.
 * Sources drawn at every zoom, or with inline data, are left alone.
 */
export function deferGeoJsonSources(style: StyleSpecification, ids: readonly string[]) {
  const deferred = new Map<string, DeferredSource>();
  for (const id of ids) {
    const source = style.sources[id];
    if (source?.type !== "geojson" || typeof source.data !== "string") continue;
    const minzoom = Math.min(
      ...style.layers
        .filter((layer) => "source" in layer && layer.source === id)
        .map((layer) => layer.minzoom ?? 0),
    );
    if (!Number.isFinite(minzoom) || minzoom <= 1) continue;
    deferred.set(id, { url: source.data, zoom: minzoom - 1 });
    style.sources[id] = { ...source, data: { type: "FeatureCollection", features: [] } };
  }
  return deferred;
}

export function backgroundColor(style: StyleSpecification) {
  const layer = style.layers.find((item) => item.type === "background");
  const color = layer?.type === "background" ? layer.paint?.["background-color"] : undefined;
  return typeof color === "string" ? color : "#f8f4f0";
}
