import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Dwg_File_Type, LibreDwg } from "file:///C:/Users/LENOVO/.gemini/antigravity/brain/2f1648ba-9f26-44c7-9b1a-3f09f3f1a230/scratch/dwg-inspect/node_modules/@mlightcad/libredwg-web/dist/libredwg-web.js";

const dwgPath = "C:/Users/LENOVO/Downloads/Telegram Desktop/المخطط التنظيمي كامل.dwg";
const wasmDir = "C:/Users/LENOVO/.gemini/antigravity/brain/2f1648ba-9f26-44c7-9b1a-3f09f3f1a230/scratch/dwg-inspect/node_modules/@mlightcad/libredwg-web/wasm/";

const libredwg = await LibreDwg.create(wasmDir);
const buf = readFileSync(dwgPath);
const dwg = libredwg.dwg_read_data(
  buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  Dwg_File_Type.DWG,
);
const db = libredwg.convert(dwg);
libredwg.dwg_free(dwg);

const minX = -269040, maxX = -268420;
const minY = -74640, maxY = -74310;

function entityPoints(e) {
  const pts = [];
  const add = (p) => {
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) pts.push({ x: p.x, y: p.y, bulge: p.bulge });
  };
  if (e.type === "TEXT" || e.type === "MTEXT") {
    add(e.startPoint ?? e.insertionPoint ?? e.position);
    return pts;
  }
  add(e.startPoint);
  add(e.endPoint);
  add(e.center);
  add(e.insertionPoint);
  add(e.position);
  if (Array.isArray(e.vertices)) e.vertices.forEach(add);
  if (Array.isArray(e.points)) e.points.forEach(add);
  return pts;
}

const layersMap = new Map((db.tables?.LAYER?.entries ?? []).map((l) => [l.name, l]));
const entities = [];

for (const e of db.entities ?? []) {
  const pts = entityPoints(e);
  if (pts.length === 0) continue;
  const exs = pts.map((p) => p.x);
  const eys = pts.map((p) => p.y);
  const eMinX = Math.min(...exs), eMaxX = Math.max(...exs);
  const eMinY = Math.min(...eys), eMaxY = Math.max(...eys);
  if (eMaxX < minX || eMinX > maxX || eMaxY < minY || eMinY > maxY) continue;
  // Skip huge city-wide frames (> 1500m)
  if ((eMaxX - eMinX) > 1500 || (eMaxY - eMinY) > 1500) continue;
  const lMeta = layersMap.get(e.layer);
  entities.push({
    type: e.type,
    layer: e.layer,
    layerColor: lMeta?.colorIndex,
    layerFrozen: Boolean(lMeta?.frozen),
    layerOff: Boolean(lMeta?.off),
    closed: Boolean(e.closed || (e.flag & 1)),
    text: e.text ?? e.string,
    ptsCount: pts.length,
    bbox: [Number(eMinX.toFixed(3)), Number(eMinY.toFixed(3)), Number(eMaxX.toFixed(3)), Number(eMaxY.toFixed(3))],
    entity: e,
  });
}

const outPath = "C:/Users/LENOVO/.gemini/antigravity/brain/a9ae1cb0-196c-4a7c-a119-2bafc3fbe119/scratch/marota_all3_raw.json";
writeFileSync(outPath, JSON.stringify({ bbox: [minX, minY, maxX, maxY], entities }, null, 2));
console.log(`Extracted ${entities.length} entities across all 3 blocks + roundabout -> ${outPath}`);

// Print any circles (roundabouts!) in this bbox
for (const e of entities) {
  if (e.type === "CIRCLE" && !e.layerFrozen && !e.layerOff) {
    console.log("CIRCLE:", e.entity.handle, e.layer, "center=", e.entity.center, "r=", e.entity.radius);
  }
}
