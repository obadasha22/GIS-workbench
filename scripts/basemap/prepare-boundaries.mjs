// Extract the Damascus and Rif Dimashq governorates (ADM1) from the pinned OCHA COD-AB
// release, without simplification, and build their union for clipping and validation.
// The same archive also gives their districts (ADM2), sub-districts (ADM3) and the OCHA
// neighbourhood areas, written unsimplified for display.
// Usage: node scripts/basemap/prepare-boundaries.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { bbox, dataDir, ensureSource, log, root, sources } from "./lib.mjs";

const source = sources.codAb;
const keep = [
  "adm1_pcode",
  "adm1_name",
  "adm1_name1",
  "adm1_ref_name",
  "adm0_pcode",
  "lang",
  "lang1",
  "valid_on",
  "valid_to",
  "version",
  "area_sqkm",
  "center_lat",
  "center_lon",
];

// Lower levels inside the two governorates. Counts are pinned so a changed release stops the
// script for review instead of silently adding or dropping areas.
const lowerLevels = [
  {
    key: "adm2",
    pcode: "adm2_pcode",
    en: "adm2_name",
    ar: "adm2_name1",
    expected: 10,
    keep: ["adm1_pcode", "area_sqkm", "center_lat", "center_lon", "valid_on", "version"],
  },
  {
    key: "adm3",
    pcode: "adm3_pcode",
    en: "adm3_name",
    ar: "adm3_name1",
    expected: 37,
    keep: [
      "adm2_pcode",
      "adm1_pcode",
      "area_sqkm",
      "center_lat",
      "center_lon",
      "valid_on",
      "version",
    ],
  },
  {
    key: "neighbourhoods",
    pcode: "neighborhoodpcode",
    en: "neighborhoodname_en",
    ar: "neighborhoodname_ar",
    expected: 100,
    keep: ["adm4_pcode", "adm3_pcode", "adm1_pcode", "area_sqkm", "date", "validon", "version"],
  },
];

function fail(message) {
  throw new Error(`COD-AB check failed: ${message}`);
}

function polygons(geometry) {
  if (geometry?.type === "Polygon") return [geometry.coordinates];
  if (geometry?.type === "MultiPolygon") return geometry.coordinates;
  return fail(`unexpected geometry type ${geometry?.type}`);
}

function checkGeometry(pcode, geometry) {
  for (const polygon of polygons(geometry))
    for (const ring of polygon) {
      if (ring.length < 4) fail(`${pcode} has a ring with fewer than 4 positions`);
      const [first, last] = [ring[0], ring[ring.length - 1]];
      if (first[0] !== last[0] || first[1] !== last[1]) fail(`${pcode} has an unclosed ring`);
      for (const position of ring)
        if (
          position.length < 2 ||
          !position.every(Number.isFinite) ||
          position[0] < 35 ||
          position[0] > 43 ||
          position[1] < 32 ||
          position[1] > 38
        )
          fail(`${pcode} has a position outside Syria's envelope: ${position}`);
    }
}

// Orientation- and start-independent identity of a closed ring.
function ringKey(ring) {
  const open = ring.slice(0, -1).map(([x, y]) => `${x},${y}`);
  const variants = [open, [...open].reverse()].map((points) => {
    const start = points.indexOf([...points].sort()[0]);
    return [...points.slice(start), ...points.slice(0, start)].join(";");
  });
  return variants.sort()[0];
}

// Damascus is an enclave of Rif Dimashq: each Damascus part must be exactly one hole of
// Rif Dimashq. Removing those holes is then the exact union, with no new coordinates.
function exactUnion(damascus, rif) {
  const holes = new Map();
  const rifPolygons = polygons(rif);
  rifPolygons.forEach((polygon, p) =>
    polygon.forEach((ring, r) => {
      if (r > 0) holes.set(ringKey(ring), { p, r });
    }),
  );
  const removed = new Set();
  for (const polygon of polygons(damascus)) {
    if (polygon.length !== 1) fail("Damascus has holes; the shared-ring union no longer applies");
    const match = holes.get(ringKey(polygon[0]));
    if (!match) fail("a Damascus ring is not an exact hole of Rif Dimashq; review the method");
    removed.add(`${match.p}:${match.r}`);
  }
  const union = rifPolygons.map((polygon, p) =>
    polygon.filter((_, r) => !removed.has(`${p}:${r}`)),
  );
  return union.length === 1
    ? { type: "Polygon", coordinates: union[0] }
    : { type: "MultiPolygon", coordinates: union };
}

const zip = await ensureSource(source);
const members = [source.member, ...Object.values(source.members)];
const files = unzipSync(readFileSync(zip), { filter: (file) => members.includes(file.name) });
function read(member) {
  if (!files[member]) fail(`${member} missing from the archive`);
  const parsed = JSON.parse(strFromU8(files[member]));
  if (parsed.crs?.properties?.name !== "urn:ogc:def:crs:OGC:1.3:CRS84")
    fail(`${member} has unexpected CRS ${JSON.stringify(parsed.crs)}`);
  return parsed;
}
const collection = read(source.member);

const order = [source.pcodes.damascus, source.pcodes.rifDimashq];
const selected = order.map((pcode) => {
  const matches = collection.features.filter((f) => f.properties?.adm1_pcode === pcode);
  if (matches.length !== 1) fail(`expected one feature for ${pcode}, found ${matches.length}`);
  const feature = matches[0];
  const { adm1_name: en, adm1_name1: ar, lang, lang1 } = feature.properties;
  if (lang !== "en" || lang1 !== "ar") fail(`${pcode} name languages are ${lang}/${lang1}`);
  if (!en?.trim() || !/[؀-ۿ]/.test(ar ?? "")) fail(`${pcode} lacks English/Arabic names`);
  checkGeometry(pcode, feature.geometry);
  return {
    type: "Feature",
    properties: Object.fromEntries(keep.map((key) => [key, feature.properties[key] ?? null])),
    geometry: feature.geometry,
  };
});

const union = exactUnion(selected[0].geometry, selected[1].geometry);
const bounds = bbox([union]);

// Each feature keeps its P-code, the source names as `name`/`name:ar`/`name:en` (the map's
// label convention) and a few source fields; geometry is unchanged.
const lower = Object.fromEntries(
  lowerLevels.map((level) => {
    const member = source.members[level.key];
    const features = read(member)
      .features.filter((feature) => order.includes(feature.properties?.adm1_pcode))
      .map((feature) => {
        const properties = feature.properties;
        const pcode = properties[level.pcode];
        // A few source names carry stray underscores ("الحرية_ عش الورور").
        const clean = (name) => name?.replaceAll("_", " ").replace(/\s+/g, " ").trim();
        const en = clean(properties[level.en]);
        const ar = clean(properties[level.ar]);
        if (!pcode) fail(`${member} has a feature without ${level.pcode}`);
        if (!en || !/[؀-ۿ]/.test(ar ?? "")) fail(`${pcode} lacks English/Arabic names`);
        checkGeometry(pcode, feature.geometry);
        return {
          type: "Feature",
          properties: {
            pcode,
            name: ar,
            "name:ar": ar,
            "name:en": en,
            ...Object.fromEntries(level.keep.map((key) => [key, properties[key] ?? null])),
          },
          geometry: feature.geometry,
        };
      })
      .sort((a, b) => a.properties.pcode.localeCompare(b.properties.pcode));
    if (features.length !== level.expected)
      fail(`expected ${level.expected} ${level.key} features, found ${features.length}`);
    if (new Set(features.map((feature) => feature.properties.pcode)).size !== features.length)
      fail(`duplicate ${level.key} P-codes`);
    return [level.key, features];
  }),
);

const outputs = {
  adm1: join(dataDir, "damascus-rif-adm1.geojson"),
  union: join(dataDir, "damascus-rif-union.geojson"),
  adm2: join(dataDir, "damascus-rif-adm2.geojson"),
  adm3: join(dataDir, "damascus-rif-adm3.geojson"),
  neighbourhoods: join(dataDir, "damascus-rif-neighbourhoods.geojson"),
  provenance: join(dataDir, "damascus-rif-source.json"),
};
for (const level of lowerLevels)
  writeFileSync(
    outputs[level.key],
    `${JSON.stringify({ type: "FeatureCollection", features: lower[level.key] })}\n`,
  );
writeFileSync(
  outputs.adm1,
  `${JSON.stringify({ type: "FeatureCollection", features: selected })}\n`,
);
writeFileSync(
  outputs.union,
  `${JSON.stringify({
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {
          adm1_pcodes: order,
          name_en: "Damascus and Rif Dimashq",
          name_ar: "دمشق وريف دمشق",
          method: "exact union: Damascus rings removed as holes of Rif Dimashq",
        },
        geometry: union,
      },
    ],
  })}\n`,
);
writeFileSync(
  outputs.provenance,
  `${JSON.stringify(
    {
      ...Object.fromEntries(Object.entries(source).filter(([key]) => key !== "file")),
      notice:
        "Humanitarian administrative boundaries for operational use. Not a legal, cadastral or official determination of boundaries.",
      features: selected.map(({ properties }) => ({
        pcode: properties.adm1_pcode,
        name_en: properties.adm1_name,
        name_ar: properties.adm1_name1,
      })),
      lowerLevels: Object.fromEntries(
        lowerLevels.map((level) => [
          level.key,
          {
            member: source.members[level.key],
            file: relative(dataDir, outputs[level.key]).replaceAll("\\", "/"),
            count: lower[level.key].length,
          },
        ]),
      ),
      unionBbox: bounds,
      generatedBy: "scripts/basemap/prepare-boundaries.mjs",
    },
    null,
    2,
  )}\n`,
);
for (const path of Object.values(outputs)) log(`wrote ${relative(root, path)}`);
log(`union bbox ${bounds.join(", ")}`);
