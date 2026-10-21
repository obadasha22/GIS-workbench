// Place-name labels that OpenStreetMap lacks in Damascus and Rif Dimashq: OCHA district,
// sub-district and neighbourhood names, plus GeoNames villages, neighbourhoods, terrain,
// water, named land, heritage sites and farms. Anything OSM already names nearby is dropped
// so the map never labels the same place twice.
import { VectorTile } from "@mapbox/vector-tile";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { gunzipSync } from "fflate";
import { PbfReader } from "pbf";

// GeoNames feature class.code -> map kind. Unlisted codes (streets, admin units, mosques,
// schools, hotels, embassies, military sites...) are left to OSM and COD-AB.
const LOCALITY = new Set(["PPL", "PPLA2", "PPLA3", "PPLC", "PPLL"]);
const AREA = new Set(["L.AREA", "L.LCTY", "L.OAS", "V.CULT", "V.OCH", "V.VIN"]);
const HERITAGE = new Set(["ANS", "CARN", "CAVE", "HSTS", "MNMT", "RUIN", "SHRN", "TMB"]);
// In the cities GeoNames files swimming pools (POOL) and water tanks (RSVT) as water.
const NOT_WATER = new Set(["POOL", "RSVT"]);

export const KINDS = ["neighbourhood", "locality", "terrain", "water", "area", "heritage", "farm"];

export function kindOf(featureClass, code) {
  if (featureClass === "P")
    return code === "PPLX" ? "neighbourhood" : LOCALITY.has(code) ? "locality" : null;
  if (featureClass === "T") return "terrain";
  if (featureClass === "H") return NOT_WATER.has(code) ? null : "water";
  if (AREA.has(`${featureClass}.${code}`)) return "area";
  if (featureClass === "S" && HERITAGE.has(code)) return "heritage";
  if (featureClass === "S" && code === "FRM") return "farm";
  return null;
}

// A name OSM shows within this distance (metres) means the GeoNames entry is the same place.
// Settlement points differ most between sources; heritage sites and farms are small.
export const MATCH_RADIUS = {
  neighbourhood: 2500,
  locality: 2500,
  terrain: 2000,
  water: 2000,
  area: 1000,
  heritage: 500,
  farm: 500,
};
// OSM layers whose names count as the same place for each kind. A bus stop or shop named
// after a district must not hide that district's label.
export const MATCH_LAYERS = {
  neighbourhood: ["place"],
  locality: ["place"],
  terrain: ["mountain_peak", "place"],
  water: ["water_name", "waterway", "poi"],
  area: ["place", "poi"],
  heritage: ["poi", "place"],
  farm: ["place", "poi"],
};
// A settlement label this close to any OSM place label would collide with it.
export const CROWD_RADIUS = 300;

const ARABIC = /[؀-ۿ]/;

/** Spelling-insensitive key: drops diacritics, articles, hamza/alef/taa-marbuta variants. */
export function normalizeName(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ًͯ-ٰٟـ]/g, "")
    .replace(/[آأإٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .toLowerCase()
    .replace(/(^|[\s'’‘-])(al|el|an|ar|as|ash|at|ad|az|adh)[\s'’‘-]+/g, "$1")
    .replace(/(^|\s)ال/g, "$1")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * Match keys for a set of names: the normalized form, plus for Arabic a consonant skeleton
 * without long vowels, so أبو رمانة and أبو رومانة or محي and محيى meet. Skeletons only
 * meet each other, and only within a kind's match radius.
 */
export function nameKeys(names) {
  const keys = new Set();
  for (const name of names) {
    const key = normalizeName(name);
    if (!key) continue;
    keys.add(key);
    const skeleton = key.replace(/[اوي]/g, "");
    if (ARABIC.test(key) && skeleton.length >= 3) keys.add(`~${skeleton}`);
  }
  return keys;
}

// GeoNames files some orchards and fields inside towns as neighbourhoods (PPLX).
const AREA_PREFIX = /^(أرض|ارض|أراضي|اراضي|موقع|حقل|بساتين|بستان|جنينة|كرم)\s/;
const FARM_PREFIX = /^(مزرعة|حوش)\s/;

export function distanceMetres([lon1, lat1], [lon2, lat2]) {
  const x = (lon2 - lon1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180) * 111_320;
  const y = (lat2 - lat1) * 110_540;
  return Math.hypot(x, y);
}

/** Point lookup on a 0.02 degree grid; a cell is at least 1.8 km wide at these latitudes. */
export function pointIndex(entries) {
  const cell = 0.02;
  const key = (lon, lat) => `${Math.floor(lon / cell)}:${Math.floor(lat / cell)}`;
  const grid = new Map();
  for (const entry of entries) {
    const k = key(...entry.point);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(entry);
  }
  return {
    near([lon, lat], radius) {
      const reach = Math.ceil(radius / 1800);
      const [cx, cy] = [Math.floor(lon / cell), Math.floor(lat / cell)];
      const found = [];
      for (let dx = -reach; dx <= reach; dx++)
        for (let dy = -reach; dy <= reach; dy++)
          for (const entry of grid.get(`${cx + dx}:${cy + dy}`) ?? [])
            if (distanceMetres([lon, lat], entry.point) <= radius) found.push(entry);
      return found;
    },
  };
}

/** One GeoNames row (tab-separated, see the GeoNames readme) as a candidate, or null. */
export function parseGeoNames(line) {
  const f = line.split("\t");
  if (f.length < 9) return null;
  let kind = kindOf(f[6], f[7]);
  if (!kind) return null;
  const point = [Number(f[5]), Number(f[4])];
  if (!point.every(Number.isFinite)) return null;
  const local = f[1].trim();
  const arabic = ARABIC.test(local)
    ? local
    : (f[3] ?? "")
        .split(",")
        .map((name) => name.trim())
        .find((name) => ARABIC.test(name));
  const english = ARABIC.test(local) ? f[2].trim() || null : local;
  const keys = nameKeys([arabic, english, f[2]].filter(Boolean));
  if (keys.size === 0) return null;
  if (kind === "neighbourhood" && AREA_PREFIX.test(arabic ?? "")) kind = "area";
  else if (kind === "neighbourhood" && FARM_PREFIX.test(arabic ?? "")) kind = "farm";
  return { id: Number(f[0]), kind, code: `${f[6]}.${f[7]}`, point, arabic, english, keys };
}

/** Names OSM already labels in the committed z14 tiles, with their positions. */
export function osmNames(bytes, z, x, y) {
  const data = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
  const tile = new VectorTile(new PbfReader(data));
  const found = [];
  for (const name of ["place", "mountain_peak", "water_name", "waterway", "poi"]) {
    const layer = tile.layers[name];
    for (let i = 0; layer && i < layer.length; i++) {
      const feature = layer.feature(i);
      const p = feature.properties;
      const keys = nameKeys([p.name, p["name:ar"], p["name:en"], p.name_en].filter(Boolean));
      if (keys.size === 0) continue;
      const geometry = feature.toGeoJSON(x, y, z).geometry;
      const coordinates =
        geometry.type === "Point"
          ? [geometry.coordinates]
          : geometry.type === "MultiPoint"
            ? geometry.coordinates
            : [middle(geometry)];
      for (const point of coordinates) found.push({ layer: name, point, keys });
    }
  }
  return found;
}

function middle(geometry) {
  const lines =
    geometry.type === "LineString"
      ? [geometry.coordinates]
      : geometry.type === "MultiLineString" || geometry.type === "Polygon"
        ? geometry.coordinates
        : geometry.coordinates.flat();
  const line = lines.reduce((a, b) => (b.length > a.length ? b : a));
  return line[Math.floor(line.length / 2)];
}

const sharesName = (a, b) => [...a.keys].some((key) => b.keys.has(key));

/**
 * Keep candidates that add a name: not shown by OSM (or another kept source) within the
 * kind's radius, not crowding an OSM place label, and not repeated within 1 km.
 */
export function dedupe(candidates, osm, others = []) {
  const osmIndex = pointIndex(osm);
  const otherIndex = pointIndex(others);
  const places = pointIndex(osm.filter((entry) => entry.layer === "place"));
  const kept = [];
  const keptIndex = { entries: [] };
  const counts = { kept: 0, osm: 0, other: 0, crowded: 0, repeated: 0 };
  for (const candidate of candidates) {
    const radius = MATCH_RADIUS[candidate.kind];
    const layers = MATCH_LAYERS[candidate.kind];
    const named = osmIndex
      .near(candidate.point, radius)
      .some((entry) => layers.includes(entry.layer) && sharesName(candidate, entry));
    if (named) {
      counts.osm++;
      continue;
    }
    if (otherIndex.near(candidate.point, radius).some((entry) => sharesName(candidate, entry))) {
      counts.other++;
      continue;
    }
    const settlement = candidate.kind === "locality" || candidate.kind === "neighbourhood";
    if (settlement && places.near(candidate.point, CROWD_RADIUS).length > 0) {
      counts.crowded++;
      continue;
    }
    const repeat = keptIndex.entries.some(
      (entry) =>
        entry.kind === candidate.kind &&
        sharesName(candidate, entry) &&
        distanceMetres(candidate.point, entry.point) <= 1000,
    );
    if (repeat) {
      counts.repeated++;
      continue;
    }
    kept.push(candidate);
    keptIndex.entries.push(candidate);
    counts.kept++;
  }
  return { kept, counts };
}

function ringArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++)
    sum += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return sum / 2;
}

/** A point inside the largest part of a polygon, near its centroid, for a label. */
export function interiorPoint(geometry) {
  const parts = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const part = parts.reduce((a, b) =>
    Math.abs(ringArea(b[0])) > Math.abs(ringArea(a[0])) ? b : a,
  );
  const ring = part[0];
  const area = ringArea(ring);
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const cross = ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    cx += (ring[i][0] + ring[i + 1][0]) * cross;
    cy += (ring[i][1] + ring[i + 1][1]) * cross;
  }
  const centroid = [cx / (6 * area), cy / (6 * area)];
  const polygon = { type: "Polygon", coordinates: part };
  if (booleanPointInPolygon(centroid, polygon)) return centroid;
  // Concave shape: take the inside grid point closest to the centroid.
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  let best = null;
  for (let i = 1; i < 40; i++)
    for (let j = 1; j < 40; j++) {
      const point = [minX + ((maxX - minX) * i) / 40, minY + ((maxY - minY) * j) / 40];
      if (!booleanPointInPolygon(point, polygon)) continue;
      const d = distanceMetres(point, centroid);
      if (!best || d < best.d) best = { point, d };
    }
  if (!best) throw new Error("no interior point found for a label");
  return best.point;
}
