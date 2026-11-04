import {
  addProtocol,
  type ExpressionSpecification,
  type Map as MapLibreMap,
  setWorkerUrl,
  type StyleSpecification,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

// The self-hosted basemap the back office draws (apps/web/public/basemap), read the same way:
// "basemap://" tiles from the unpacked static files, with a run-length index of the tiles that
// exist. A trimmed copy of apps/web/src/map/basemap.ts;
// both apps can share one module once they are merged in Phase 3.

type TileIndex = { tiles: Record<string, Record<string, [number, number][]>> };

/** Damascus with the Ghouta and the western suburbs, as in the back office. */
export const START_BBOX: [number, number, number, number] = [36.1, 33.38, 36.55, 33.65];
/** Damascus and Rif Dimashq (COD-AB union): the camera stays inside it. */
export const REGION_BBOX: [number, number, number, number] = [35.6, 32.5, 39.3, 34.4];

let index: Promise<TileIndex> | undefined;
function tileIndex(): Promise<TileIndex> {
  index ??= fetch("/basemap/tiles/index.json")
    .then(async (response) => {
      if (!response.ok) throw new Error("basemap_failed");
      return (await response.json()) as TileIndex;
    })
    .catch((error: unknown) => {
      index = undefined;
      throw error;
    });
  return index;
}

const hasTile = (tiles: TileIndex, z: number, x: number, y: number) =>
  tiles.tiles[z]?.[x]?.some(([from, to]) => y >= from && y <= to) ?? false;

/** Tiles are stored gzip-compressed; static servers send the bytes as they are. */
async function decodeTile(bytes: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (head[0] === 0x1f && head[1] === 0x8b)
    return new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
  return bytes;
}

let registered = false;
/** Sets MapLibre's worker (bundled by Vite, as in the back office) and the tile protocol. */
export function registerBasemapProtocol() {
  if (registered) return;
  registered = true;
  setWorkerUrl(workerUrl);
  addProtocol("basemap", async (params, abortController) => {
    const path = params.url.slice("basemap://".length);
    const raster = /^(landcover|terrain)\/(\d+)\/(\d+)\/(\d+)$/.exec(path);
    if (raster) {
      const [family, z, x, y] = raster.slice(1);
      const response = await fetch(`/basemap/${family}/${z}/${x}/${y}.webp`, {
        signal: abortController.signal,
      });
      if (!response.ok) throw new Error(`basemap_tile_${response.status}`);
      return { data: await response.arrayBuffer() };
    }
    const match = /^(\d+)\/(\d+)\/(\d+)$/.exec(path);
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

const labelField = (language: string): ExpressionSpecification => [
  "coalesce",
  ["get", language === "en" ? "name:en" : "name:ar"],
  ["get", "name"],
];

// Place names that only draw when zoomed in start empty and load one level before they show.
const DEFERRED = ["gazetteer", "businesses"];
// OSM's own admin lines double COD-AB's.
const DROPPED = new Set(["boundary_2", "boundary_3", "label_state"]);

export async function loadBasemapStyle(language: string, signal: AbortSignal) {
  const [response] = await Promise.all([fetch("/basemap/style.json", { signal }), tileIndex()]);
  if (!response.ok) throw new Error("basemap_failed");
  const style = (await response.json()) as StyleSpecification;
  const absolute = (path: string) => (path.startsWith("/") ? `${location.origin}${path}` : path);
  if (style.glyphs) style.glyphs = absolute(style.glyphs);
  if (typeof style.sprite === "string") style.sprite = absolute(style.sprite);
  style.layers = style.layers.filter((layer) => !DROPPED.has(layer.id));
  for (const layer of style.layers)
    if (
      layer.type === "symbol" &&
      JSON.stringify(layer.layout?.["text-field"] ?? "").includes("name")
    )
      layer.layout = { ...layer.layout, "text-field": labelField(language) };
  const deferred: { id: string; url: string; zoom: number }[] = [];
  for (const id of DEFERRED) {
    const source = style.sources[id];
    if (source?.type !== "geojson" || typeof source.data !== "string") continue;
    const zooms = style.layers
      .filter((layer) => "source" in layer && layer.source === id)
      .map((layer) => layer.minzoom ?? 0);
    deferred.push({ id, url: source.data, zoom: Math.min(...zooms) - 1 });
    style.sources[id] = { ...source, data: { type: "FeatureCollection", features: [] } };
  }
  return { style, deferred };
}

/** Loads each deferred source once the map reaches its zoom. */
export function loadWhenZoomed(
  map: MapLibreMap,
  deferred: { id: string; url: string; zoom: number }[],
) {
  const pending = [...deferred];
  const check = () => {
    for (const item of [...pending])
      if (map.getZoom() >= item.zoom) {
        pending.splice(pending.indexOf(item), 1);
        const source = map.getSource(item.id);
        if (source && "setData" in source)
          (source as { setData: (data: string) => void }).setData(item.url);
      }
    if (pending.length === 0) map.off("zoomend", check);
  };
  map.on("zoomend", check);
  check();
}

/** The platform's own credit, first in the map credits; the licensed sources follow it. */
export const ownerCredit = (text: string) =>
  `<a href="https://aisyria.org" target="_blank" rel="noopener">${text}</a>`;

/** A paint value of one of the basemap's own layers, so added shapes can match it. */
export function basemapPaint(
  style: StyleSpecification,
  layerId: string,
  property: string,
  fallback: string,
): string | ExpressionSpecification {
  const layer = style.layers.find((l) => l.id === layerId);
  const paint = layer && "paint" in layer ? (layer.paint as Record<string, unknown>) : undefined;
  return (paint?.[property] as string | ExpressionSpecification | undefined) ?? fallback;
}
