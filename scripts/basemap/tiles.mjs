// Shared PMTiles helpers for the basemap scripts. Only pmtiles and fflate are needed, so
// apps/web can unpack tiles before dev/build without the Planetiler toolchain.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { dirname, join } from "node:path";
import { gzipSync } from "fflate";
import { PMTiles } from "pmtiles";
import { hashFile, log, root } from "./lib.mjs";

// The committed archive is the single source of the served tiles.
export const archive = join(root, "apps", "web", "basemap", "damascus-rif.pmtiles");
export const output = join(root, "apps", "web", "public", "basemap");
export const tilesDir = join(output, "tiles");

/** Minimal pmtiles Source backed by a local file. */
export async function fileSource(path) {
  const handle = await open(path, "r");
  return {
    handle,
    source: {
      getKey: () => path,
      async getBytes(offset, length) {
        const data = Buffer.alloc(length);
        const { bytesRead } = await handle.read(data, 0, length, offset);
        return { data: data.buffer.slice(data.byteOffset, data.byteOffset + bytesRead) };
      },
    },
  };
}

/** Visit every stored tile of the archive within its header bounds. */
export async function eachTile(path, visit) {
  const { handle, source } = await fileSource(path);
  try {
    const pmtiles = new PMTiles(source);
    const header = await pmtiles.getHeader();
    for (let z = header.minZoom; z <= header.maxZoom; z++) {
      const n = 2 ** z;
      const tx = (lon) => Math.min(n - 1, Math.floor(((lon + 180) / 360) * n));
      const ty = (lat) => {
        const r = (lat * Math.PI) / 180;
        return Math.min(n - 1, Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n));
      };
      for (let x = tx(header.minLon); x <= tx(header.maxLon); x++)
        for (let y = ty(header.maxLat); y <= ty(header.minLat); y++) {
          const tile = await pmtiles.getZxy(z, x, y);
          if (tile) await visit(z, x, y, tile.data);
        }
    }
    return header;
  } finally {
    await handle.close();
  }
}

/** Number of unpacked tile files currently on disk. */
export function countTiles(dir = tilesDir) {
  try {
    return readdirSync(dir, { recursive: true }).filter((file) => String(file).endsWith(".pbf"))
      .length;
  } catch {
    return 0;
  }
}

/**
 * Write gzip-compressed z/x/y tiles and their index. Static assets ignore Range requests, so
 * the browser reads individual tiles; the index lets it skip tiles that do not exist instead
 * of receiving the SPA fallback page. index.json is written last, so an interrupted run is
 * detected and redone.
 */
export async function unpackTiles(source = archive, dir = tilesDir) {
  rmSync(dir, { recursive: true, force: true });
  const index = {};
  let count = 0;
  let bytes = 0;
  const header = await eachTile(source, (z, x, y, data) => {
    const target = join(dir, `${z}`, `${x}`, `${y}.pbf`);
    mkdirSync(dirname(target), { recursive: true });
    // mtime 0 keeps the gzip output byte-for-byte reproducible.
    const gz = gzipSync(new Uint8Array(data), { level: 9, mtime: 0 });
    writeFileSync(target, gz);
    count++;
    bytes += gz.byteLength;
    const column = ((index[z] ??= {})[x] ??= []);
    const last = column[column.length - 1];
    if (last && last[1] === y - 1) last[1] = y;
    else column.push([y, y]);
  });
  writeFileSync(
    join(dir, "index.json"),
    `${JSON.stringify({
      minzoom: header.minZoom,
      maxzoom: header.maxZoom,
      bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
      archiveSha256: await hashFile(source),
      count,
      tiles: index,
    })}\n`,
  );
  log(`unpacked ${count} tiles (${(bytes / 2 ** 20).toFixed(2)} MiB gzip) into ${dir}`);
}
