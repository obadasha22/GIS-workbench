// Build the place-name label files from the pinned COD-AB and GeoNames sources, dropping
// names the committed OSM basemap already shows. Run prepare-boundaries.mjs first.
// Usage: node scripts/basemap/build-places.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { strFromU8, unzipSync } from "fflate";
import { dataDir, ensureSource, hashFile, log, root, sources } from "./lib.mjs";
import { dedupe, interiorPoint, KINDS, nameKeys, osmNames, parseGeoNames } from "./places.mjs";
import { archive, eachTile } from "./tiles.mjs";

const readJson = (name) => JSON.parse(readFileSync(join(dataDir, name), "utf8"));
const region = readJson("damascus-rif-union.geojson").features[0];
const adm2 = readJson("damascus-rif-adm2.geojson").features;
const adm3 = readJson("damascus-rif-adm3.geojson").features;
const neighbourhoods = readJson("damascus-rif-neighbourhoods.geojson").features;

// Every name the basemap can show is present at its maximum zoom, 14.
const osm = [];
await eachTile(archive, (z, x, y, data) => {
  if (z === 14) osm.push(...osmNames(new Uint8Array(data), z, x, y));
});
log(`${osm.length} named OSM features at z14`);

const keysOf = (properties) => nameKeys([properties["name:ar"], properties["name:en"]]);

// Districts and sub-districts share their names with their main towns, which OSM labels
// nearby, so they carry the Syrian administrative term to read as units, not duplicates.
const UNIT_TERMS = {
  district: { ar: "منطقة", en: "District" },
  subdistrict: { ar: "ناحية", en: "Sub-district" },
};

function adminLabel(feature, level, point) {
  const { pcode } = feature.properties;
  let ar = feature.properties["name:ar"];
  let en = feature.properties["name:en"];
  const term = UNIT_TERMS[level];
  // Sub-districts named "مركز ..." (the district centre) already read as a unit.
  if (term && !ar.startsWith("مركز ")) ar = `${term.ar} ${ar}`;
  if (term) en = `${en} ${term.en}`;
  return {
    type: "Feature",
    properties: { pcode, level, name: ar, "name:ar": ar, "name:en": en },
    geometry: { type: "Point", coordinates: point },
  };
}

function centrePoint(feature) {
  const { center_lon: lon, center_lat: lat } = feature.properties;
  const point = [lon, lat];
  return booleanPointInPolygon(point, feature.geometry) ? point : interiorPoint(feature.geometry);
}

// Damascus is a single district and sub-district identical to the governorate, which the map
// already labels, so only Rif Dimashq's units get labels.
const units = [
  ...adm2
    .filter((f) => f.properties.adm1_pcode !== "SY01")
    .map((f) => adminLabel(f, "district", centrePoint(f))),
  ...adm3
    .filter((f) => f.properties.adm1_pcode !== "SY01")
    .map((f) => adminLabel(f, "subdistrict", centrePoint(f))),
];

const neighbourhoodCandidates = neighbourhoods.map((feature) => ({
  feature,
  kind: "neighbourhood",
  point: interiorPoint(feature.geometry),
  keys: keysOf(feature.properties),
}));
const ocha = dedupe(neighbourhoodCandidates, osm);
const adminLabels = [
  ...units,
  ...ocha.kept.map(({ feature, point }) => adminLabel(feature, "neighbourhood", point)),
];

// GeoNames: everything inside the union with a supported kind, Arabic-named rows first so a
// repeated name keeps the Arabic spelling, then by id for a stable result.
const zip = await ensureSource(sources.geonames);
const { member } = sources.geonames;
const text = strFromU8(unzipSync(readFileSync(zip), { filter: (f) => f.name === member })[member]);
let inRegion = 0;
const candidates = [];
for (const line of text.split("\n")) {
  const candidate = parseGeoNames(line);
  if (!candidate || !booleanPointInPolygon(candidate.point, region)) continue;
  inRegion++;
  candidates.push(candidate);
}
candidates.sort((a, b) => Number(!a.arabic) - Number(!b.arabic) || a.id - b.id);
// Only neighbourhood names can repeat a GeoNames entry; a district label sits at the
// district's centre, not on the town that shares its name.
const others = ocha.kept.map(({ feature, point }) => ({ point, keys: keysOf(feature.properties) }));
const geonames = dedupe(candidates, osm, others);

const places = geonames.kept
  .sort((a, b) => a.id - b.id)
  .map(({ id, kind, code, point, arabic, english }) => ({
    type: "Feature",
    // Without an Arabic spelling there is no `name` fallback: the Arabic map leaves the
    // feature unlabelled instead of showing a transliteration; the English map shows it.
    properties: {
      id,
      kind,
      code,
      ...(arabic && { name: arabic, "name:ar": arabic }),
      ...(english && { "name:en": english }),
    },
    geometry: { type: "Point", coordinates: point },
  }));

const byKind = Object.fromEntries(
  KINDS.map((kind) => [kind, places.filter((f) => f.properties.kind === kind).length]),
);
const outputs = {
  adminLabels: join(dataDir, "damascus-rif-admin-labels.geojson"),
  places: join(dataDir, "geonames-places.geojson"),
  provenance: join(dataDir, "places-source.json"),
};
writeFileSync(
  outputs.adminLabels,
  `${JSON.stringify({ type: "FeatureCollection", features: adminLabels })}\n`,
);
writeFileSync(
  outputs.places,
  `${JSON.stringify({ type: "FeatureCollection", features: places })}\n`,
);
const { file: _file, ...geonamesSource } = sources.geonames;
writeFileSync(
  outputs.provenance,
  `${JSON.stringify(
    {
      notice:
        "Gazetteer and humanitarian names for orientation. Points are not surveyed positions or extents, and names are not official determinations.",
      adminLabels: {
        source: "OCHA COD-AB (see damascus-rif-source.json)",
        districts: units.filter((f) => f.properties.level === "district").length,
        subdistricts: units.filter((f) => f.properties.level === "subdistrict").length,
        neighbourhoods: ocha.counts.kept,
        neighbourhoodsShownByOsm: ocha.counts.osm + ocha.counts.crowded,
      },
      geonames: {
        ...geonamesSource,
        rowsInRegionWithSupportedKind: inRegion,
        kept: places.length,
        byKind,
        dropped: {
          sameNameInOsm: geonames.counts.osm,
          sameNameInCodAb: geonames.counts.other,
          crowdingAnOsmPlace: geonames.counts.crowded,
          repeated: geonames.counts.repeated,
        },
      },
      osmArchiveSha256: await hashFile(archive),
      generatedBy: "scripts/basemap/build-places.mjs",
    },
    null,
    2,
  )}\n`,
);
for (const path of Object.values(outputs)) log(`wrote ${relative(root, path)}`);
log(`admin labels ${adminLabels.length}; GeoNames kept ${places.length} of ${inRegion}`);
log(`by kind ${JSON.stringify(byKind)}`);
