// Deliberate quality overrides applied after the pinned OpenFreeMap Liberty style is loaded.
// Keeping them here means `build-basemap.mjs assets` reproduces the committed style instead
// of silently discarding hand edits to style.json. Everything is idempotent: running
// `apply-style-quality.mjs` twice yields the same style.
import { readFileSync } from "node:fs";
import { droneAttribution, droneBounds } from "./drone.mjs";
import { sources } from "./lib.mjs";

const LANDCOVER_BASELINE_ID = "landcover-baseline"; // raster layer, right after background
const LANDCOVER_RASTER_ID = "landcover-raster";
const TERRAIN_ID = "terrain-dem";
const HILLSHADE_ID = "hillshade";
const BUILDING_ID = "building";
const BUILDING_SHADOW_ID = "building-shadow";
const BUILDING_3D_ID = "building-3d";
const HOUSENUMBER_ID = "housenumber";
const GAZETTEER_ID = "gazetteer";
const GAZETTEER_DATA = "/data/geonames-places.geojson";
const IMAGERY_ID = "imagery";
const IMAGERY_DETAIL_ID = "imagery-detail";
const DRONE_ID = "drone";
const POPULATION_ID = "population";
const BUSINESSES_ID = "businesses";
const BUSINESSES_DATA = "/data/businesses.geojson";
const REGION_GEOJSON = new URL(
  "../../apps/web/public/data/damascus-rif-union.geojson",
  import.meta.url,
);

// Fallback DEM credit for when sources.json has no terrain entry yet.
const TERRAIN_ATTRIBUTION_FALLBACK =
  '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain Tiles</a> (SRTM, GMTED2010, ETOPO1)';

// The raster and DEM archives cover exactly the union's bounding box (plan 1.1/1.2), so
// read it from the committed region file at build time instead of hard-coding coordinates.
let regionBoundsCache;
function regionBounds() {
  if (!regionBoundsCache) {
    const region = JSON.parse(readFileSync(REGION_GEOJSON, "utf8"));
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    const visit = (node) => {
      if (typeof node[0] === "number") {
        const [lng, lat] = node;
        if (lng < west) west = lng;
        if (lng > east) east = lng;
        if (lat < south) south = lat;
        if (lat > north) north = lat;
        return;
      }
      for (const child of node) visit(child);
    };
    for (const feature of region.features) visit(feature.geometry.coordinates);
    regionBoundsCache = [west, south, east, north];
  }
  return regionBoundsCache;
}

// ---------------------------------------------------------------- light / dark palettes

// Calm light cartography that replaces Liberty's loud colours while keeping its structure
// and widths. Every role here has a dark twin in DARK below; the app applies DARK through
// style.metadata["gis:dark"] (map-theme.ts) when the interface switches theme.
export const LIGHT = {
  background: "#f4f0e8",
  residential: "#ece6dc",
  commercial: "#efe5de",
  industrial: "#e8e3e8",
  school: "#eceecd",
  hospital: "#f6e6ec",
  university: "#e9ead8",
  park: "#d6e6c1",
  wood: "#c2d8a6",
  scrub: "#d3ddb2",
  farmland: "#ede8cc",
  farmlandOrchard: "#e4e9ba",
  sand: "#efe5cd",
  rock: "#e4ded3",
  water: "#a9cde1",
  waterway: "#8dbad6",
  waterLabel: "#4f7f9e",
  building: "#ddd7cd",
  buildingOutline: "#c5beb2",
  buildingShadow: "rgba(90,80,65,0.18)",
  rail: "#a49f97",
  label: "#3a352f",
  labelHalo: "#f7f4ee",
  roadName: "#5d564e",
  housenumber: "hsl(31,12%,46%)",
  roads: {
    motorway: { fill: "#f1b46e", casing: "#d38f48" },
    trunkPrimary: { fill: "#f7d48c", casing: "#d8ae5e" },
    secondaryTertiary: { fill: "#fdf6dc", casing: "#d3c5a4" },
    minor: { fill: "#ffffff", casing: "#dbd4c7" },
    path: { fill: "#b8ac99", casing: "#9c9284" },
    rail: { fill: "#a49f97" },
  },
};

// Road and rail layer ids of the Liberty stack, grouped by palette role: [role, fills,
// casings, rail hatching]. Tunnels and bridges keep their separate Liberty layers, so they
// restyle along with the rest; link = the secondary/tertiary ramps between those classes.
const ROAD_GROUPS = [
  [
    "motorway",
    [
      "road_motorway",
      "road_motorway_link",
      "tunnel_motorway",
      "tunnel_motorway_link",
      "bridge_motorway",
      "bridge_motorway_link",
    ],
    [
      "road_motorway_casing",
      "road_motorway_link_casing",
      "tunnel_motorway_casing",
      "tunnel_motorway_link_casing",
      "bridge_motorway_casing",
      "bridge_motorway_link_casing",
    ],
  ],
  [
    "trunkPrimary",
    ["road_trunk_primary", "tunnel_trunk_primary", "bridge_trunk_primary"],
    ["road_trunk_primary_casing", "tunnel_trunk_primary_casing", "bridge_trunk_primary_casing"],
  ],
  [
    "secondaryTertiary",
    [
      "road_secondary_tertiary",
      "tunnel_secondary_tertiary",
      "bridge_secondary_tertiary",
      "road_link",
      "tunnel_link",
      "bridge_link",
    ],
    [
      "road_secondary_tertiary_casing",
      "tunnel_secondary_tertiary_casing",
      "bridge_secondary_tertiary_casing",
      "road_link_casing",
      "tunnel_link_casing",
      "bridge_link_casing",
    ],
  ],
  [
    "minor",
    [
      "road_minor",
      "tunnel_minor",
      "bridge_street",
      "road_service_track",
      "tunnel_service_track",
      "bridge_service_track",
    ],
    [
      "road_minor_casing",
      "road_service_track_casing",
      "tunnel_service_track_casing",
      "bridge_service_track_casing",
      "tunnel_street_casing",
      "bridge_street_casing",
    ],
  ],
  [
    "path",
    ["road_path_pedestrian", "tunnel_path_pedestrian", "bridge_path_pedestrian"],
    ["bridge_path_pedestrian_casing"],
  ],
  [
    "rail",
    [
      "road_major_rail",
      "road_transit_rail",
      "tunnel_major_rail",
      "tunnel_transit_rail",
      "bridge_major_rail",
      "bridge_transit_rail",
    ],
    [],
    [
      "road_major_rail_hatching",
      "road_transit_rail_hatching",
      "tunnel_major_rail_hatching",
      "tunnel_transit_rail_hatching",
      "bridge_major_rail_hatching",
      "bridge_transit_rail_hatching",
    ],
  ],
];

// Dark tones for the same roles; every casing shares one quiet dark line per the plan.
const DARK_ROADS = {
  motorway: "#a5713d",
  trunkPrimary: "#87703f",
  secondaryTertiary: "#4a4e54",
  minor: "#3a3f45",
  path: "#44403a",
  rail: "#3f4145",
};
const DARK_CASING = "#15181b";

// Every layer whose colours change in dark mode: layer id -> paint property overrides.
// The app (map-theme.ts) applies these when <html> has the `dark` class.
export const DARK = {
  background: { "background-color": "#1c2024" },
  hillshade: {
    "hillshade-shadow-color": "rgba(0,0,0,0.55)",
    "hillshade-highlight-color": "rgba(255,255,255,0.06)",
  },
  "landcover-baseline": { "raster-brightness-max": 0.3, "raster-saturation": -0.35 },
  // Close to the dimmed land-cover raster, so OSM patches do not read as black holes.
  park: { "fill-color": "#33433a", "fill-outline-color": "#3f4f45" },
  park_outline: { "line-color": "#3f4f45" },
  landcover_grass: { "fill-color": "#36443a" },
  landcover_wood: { "fill-color": "#344632" },
  landcover_scrub: { "fill-color": "#3a4436" },
  landcover_farmland: { "fill-color": "#3c3f33" },
  landcover_sand: { "fill-color": "#33312b" },
  landcover_rock: { "fill-color": "#31363b" },
  landcover_ice: { "fill-color": "#394249" },
  landuse_residential: { "fill-color": "#33373b" },
  landuse_residential_detail: { "fill-color": "#33373b" },
  landuse_commercial: { "fill-color": "#26292e" },
  landuse_industrial: { "fill-color": "#252931" },
  landuse_school: { "fill-color": "#26302a" },
  landuse_hospital: { "fill-color": "#302b33" },
  landuse_university: { "fill-color": "#29332b" },
  landuse_pitch: { "fill-color": "#2b3034" },
  landuse_track: { "fill-color": "#2b3034" },
  landuse_cemetery: { "fill-color": "#26302a" },
  water: { "fill-color": "#14304a" },
  waterway_river: { "line-color": "#2b5677" },
  waterway_other: { "line-color": "#2b5677" },
  waterway_tunnel: { "line-color": "#2b5677" },
  building: { "fill-color": "#2d3338", "fill-outline-color": "#3a4147" },
  "building-shadow": { "fill-color": "rgba(0,0,0,0.32)" },
  "building-3d": { "fill-extrusion-color": "#2d3338" },
  housenumber: { "text-color": "#6f7b85", "text-halo-color": "#15181b" },
  poi_transit: { "text-color": "#7fb3d5", "text-halo-color": "#15181b" },
  // Airfields (Mezzeh, Damascus International) otherwise stay near-white on the dark map.
  aeroway_fill: { "fill-color": "#2a2e33" },
  aeroway_runway: { "line-color": "#3b4248" },
  aeroway_taxiway: { "line-color": "#353b41" },
};

// General labels go light so they stay readable on the dark land; label groups that keep
// their own hue in light mode (water names, road names, GeoNames kinds) lighten one step.
const darkLabels = (ids, color) => {
  for (const id of ids) DARK[id] = { "text-color": color, "text-halo-color": "#15181b" };
};
darkLabels(
  [
    "label_other",
    "label_village",
    "label_town",
    "label_city",
    "label_city_capital",
    "label_state",
    "label_country_1",
    "label_country_2",
    "label_country_3",
    "airport",
    "poi_r20",
    "poi_r7",
    "poi_r1",
    "business-major",
    "business",
  ],
  "#d8dde2",
);
darkLabels(["waterway_line_label", "water_name_point_label", "water_name_line_label"], "#6e9ec3");
darkLabels(["highway-name-path", "highway-name-minor", "highway-name-major"], "#c2c8ce");
for (const [id, color] of Object.entries({
  "gazetteer-locality": "#d8dde2",
  "gazetteer-neighbourhood": "#b3aca4",
  "gazetteer-terrain": "#b09a7e",
  "gazetteer-water": "#6e9ec3",
  "gazetteer-heritage": "#c99a71",
  "gazetteer-area": "#9aa08a",
}))
  DARK[id] = { "text-color": color, "text-halo-color": "#15181b" };
for (const [role, fills, casings, hatchings] of ROAD_GROUPS) {
  for (const id of fills) DARK[id] = { "line-color": DARK_ROADS[role] };
  for (const id of casings) DARK[id] = { "line-color": DARK_CASING };
  for (const id of hatchings ?? []) DARK[id] = { "line-color": DARK_ROADS[role] };
}

// Hybrid look over the satellite photo: thin light roads without casings and white names on
// a dark halo. The app (map-theme.ts) applies style.metadata["gis:hybrid"] while the
// satellite switch is on, in either theme, ahead of the dark values.
const HYBRID_ROADS = {
  motorway: "rgba(255,224,168,0.85)",
  trunkPrimary: "rgba(255,240,204,0.8)",
  secondaryTertiary: "rgba(255,255,255,0.7)",
  minor: "rgba(255,255,255,0.5)",
  path: "rgba(255,255,255,0.35)",
  rail: "rgba(255,255,255,0.45)",
};
const HYBRID_HALO = "rgba(0,0,0,0.75)";

export const HYBRID = {};
for (const [role, fills, casings, hatchings] of ROAD_GROUPS) {
  for (const id of [...fills, ...(hatchings ?? [])])
    HYBRID[id] = { "line-color": HYBRID_ROADS[role] };
  for (const id of casings) HYBRID[id] = { "line-opacity": 0 };
}
const hybridLabels = (ids, color) => {
  for (const id of ids) HYBRID[id] = { "text-color": color, "text-halo-color": HYBRID_HALO };
};
hybridLabels(
  [
    "label_other",
    "label_village",
    "label_town",
    "label_city",
    "label_city_capital",
    "label_state",
    "label_country_1",
    "label_country_2",
    "label_country_3",
    "airport",
    "poi_r20",
    "poi_r7",
    "poi_r1",
    "poi_transit",
    "business-major",
    "business",
    "gazetteer-locality",
    "gazetteer-neighbourhood",
    "gazetteer-terrain",
    "gazetteer-water",
    "gazetteer-heritage",
    "gazetteer-area",
  ],
  "#ffffff",
);
hybridLabels(["highway-name-path", "highway-name-minor", "highway-name-major"], "#f2f2f2");
hybridLabels(["waterway_line_label", "water_name_point_label", "water_name_line_label"], "#cbe6ff");
hybridLabels(["housenumber"], "#e6e6e6");

// GeoNames names that OSM lacks (scripts/basemap/build-places.mjs). Settlements in upright
// type, nature and land in italics, coloured like the features they name.
export const GAZETTEER_LAYERS = [
  { kinds: ["locality"], minzoom: 11, font: "Noto Sans Regular", size: [11, 14], color: "#333" },
  {
    kinds: ["neighbourhood"],
    minzoom: 13,
    font: "Noto Sans Regular",
    size: [11, 13],
    color: "#5b5550",
  },
  { kinds: ["terrain"], minzoom: 12, font: "Noto Sans Italic", size: [10, 12], color: "#7d5f3e" },
  { kinds: ["water"], minzoom: 13, font: "Noto Sans Italic", size: [10, 12], color: "#3d74a6" },
  { kinds: ["heritage"], minzoom: 14, font: "Noto Sans Italic", size: [10, 12], color: "#8b4a2b" },
  {
    kinds: ["area", "farm"],
    minzoom: 14,
    font: "Noto Sans Italic",
    size: [10, 12],
    color: "#6f7350",
  },
].map((spec) => ({ ...spec, id: `${GAZETTEER_ID}-${spec.kinds[0]}` }));

// Liberty's zoom thresholds suit densely mapped cities. OSM in Damascus and Rif Dimashq is
// sparse (few named streets, ~22k POIs), so names and POIs appear one zoom earlier. POIs
// wait until z15 (plan 1.4 low-zoom declutter); village labels wait until z11.
export const DETAIL_MINZOOM = {
  poi_r1: 15,
  poi_r7: 15,
  poi_r20: 16,
  "highway-name-minor": 14,
  "highway-name-path": 15,
};

const VILLAGE_MINZOOM = 11;

// POI classes present in the regional tiles that have no sprite of their own. Map them to
// the closest bundled Maki icon instead of letting MapLibre warn on every rendered feature.
export const POI_ALIASES = {
  atm: "bank",
  basin: "water",
  bollard: "roadblock",
  border_control: "roadblock",
  brownfield: "industry",
  gate: "entrance",
  horse_racing: "pitch",
  karting: "pitch",
  lift_gate: "roadblock",
  motor: "car",
  office: "commercial",
  orienteering: "mountain",
  recycling: "waste_basket",
  reservoir: "water",
  running: "pedestrian_polygon",
  sally_port: "castle",
  sports_centre: "pitch",
  swimming_pool: "swimming",
  theme_park: "amusement_park",
  water_park: "swimming",
};

// Overture place kinds (scripts/basemap/overture-places.mjs) and the bundled Maki icon each
// one shows. Clinics use the hospital icon: the sprite has no doctor icon.
export const BUSINESS_ICONS = {
  airport: "airport",
  bank: "bank",
  business: "commercial",
  cafe: "cafe",
  church: "religious_christian",
  clinic: "hospital",
  entertainment: "cinema",
  fuel: "fuel",
  government: "town_hall",
  heritage: "monument",
  hospital: "hospital",
  hotel: "lodging",
  mosque: "religious_muslim",
  museum: "museum",
  organization: "commercial",
  park: "park",
  pharmacy: "pharmacy",
  police: "police",
  restaurant: "restaurant",
  school: "school",
  shop: "shop",
  sport: "pitch",
  station: "bus",
  university: "college",
  worship: "place_of_worship",
};

// Landmarks people navigate by show from z15 like OSM's main POIs; shops, cafés and offices
// wait until z16 so the city view stays readable. Airports and museums wait too: OSM already
// maps the real ones, and Overture files restaurants and shops near them under those kinds.
export const BUSINESS_LAYERS = [
  {
    id: "business-major",
    minzoom: 15,
    kinds: [
      "government",
      "heritage",
      "hospital",
      "hotel",
      "mosque",
      "church",
      "park",
      "police",
      "school",
      "station",
      "university",
      "worship",
    ],
  },
  { id: "business", minzoom: 16 },
];

const POI_LAYERS = ["poi_r20", "poi_r7", "poi_r1"];
const SHIELD_LAYERS = ["highway-shield-non-us", "highway-shield-us-interstate", "road_shield_us"];

/** A match expression that returns a bundled sprite key for every class, with a safe fallback. */
export function poiIconExpression(iconKeys) {
  const aliases = Object.entries(POI_ALIASES).sort(([a], [b]) => a.localeCompare(b));
  const supported = [...new Set(iconKeys)]
    .filter((key) => !(key in POI_ALIASES))
    .sort((a, b) => a.localeCompare(b));
  return [
    "match",
    ["get", "subclass"],
    ["florist", "furniture"],
    ["get", "subclass"],
    [
      "match",
      ["get", "class"],
      ...aliases.flatMap(([key, icon]) => [key, icon]),
      supported,
      ["get", "class"],
      "default_1",
    ],
  ];
}

function layer(style, id) {
  return style.layers.find((item) => item.id === id);
}

function removeLayers(style, ids) {
  style.layers = style.layers.filter((item) => !ids.includes(item.id));
}

function insertAfter(style, afterId, ...layers) {
  const at = style.layers.findIndex((item) => item.id === afterId);
  style.layers.splice(at < 0 ? 0 : at + 1, 0, ...layers);
}

function insertBefore(style, beforeId, ...layers) {
  const at = style.layers.findIndex((item) => item.id === beforeId);
  style.layers.splice(at < 0 ? style.layers.length : at, 0, ...layers);
}

function noNullRef(node) {
  if (!Array.isArray(node)) return node;
  if (node[0] === "<=" && JSON.stringify(node[1]) === JSON.stringify(["get", "ref_length"]))
    return ["<=", ["coalesce", ["get", "ref_length"], 99], node[2]];
  return node.map(noNullRef);
}

function fixShield(style, id) {
  const shield = layer(style, id);
  if (!shield?.filter) return;
  let filter = noNullRef(shield.filter);
  // ref_length/ref are optional in OpenMapTiles; evaluate numeric tests only when they exist.
  if (!JSON.stringify(filter).includes('"has","ref"')) filter = ["all", ["has", "ref"], filter];
  shield.filter = filter;
}

// ---- sources and relief ----------------------------------------------------------------

function addLandcoverBaseline(style, attribution) {
  style.metadata = {
    ...style.metadata,
    "gis:landcover":
      "ESA WorldCover 2021 v200, generalized to about 100 m; a static physical baseline, not current fields or parks",
  };
  style.sources[LANDCOVER_RASTER_ID] = {
    type: "raster",
    // Served through the app's own "basemap" protocol; see basemap.ts registerBasemapProtocol.
    tiles: ["basemap://landcover/{z}/{x}/{y}"],
    tileSize: 512,
    minzoom: 6,
    maxzoom: 11,
    bounds: regionBounds(),
    attribution,
  };
  // The first round shipped the baseline as a 3.4 MB GeoJSON source; it is gone.
  delete style.sources[LANDCOVER_BASELINE_ID];
  removeLayers(style, [LANDCOVER_BASELINE_ID]);
  insertAfter(style, "background", {
    id: LANDCOVER_BASELINE_ID,
    type: "raster",
    source: LANDCOVER_RASTER_ID,
    minzoom: 6,
    paint: {
      // Fade the baked-out raster under OSM detail; the baseline never hides roads.
      "raster-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        6,
        0.9,
        11,
        0.9,
        13,
        0.6,
        15,
        0.25,
        16,
        0,
      ],
      "raster-resampling": "linear",
      "raster-fade-duration": 0,
    },
  });
}

function addTerrain(style) {
  style.sources[TERRAIN_ID] = {
    type: "raster-dem",
    tiles: ["basemap://terrain/{z}/{x}/{y}"],
    encoding: "terrarium",
    tileSize: 256,
    minzoom: 5,
    maxzoom: 11,
    bounds: regionBounds(),
    attribution: sources.terrain?.attribution ?? TERRAIN_ATTRIBUTION_FALLBACK,
  };
  removeLayers(style, [HILLSHADE_ID]);
  // Liberty draws sand after water for beaches; here sand is inland desert and needs the relief.
  const sand = layer(style, "landcover_sand");
  if (sand) {
    removeLayers(style, [sand.id]);
    insertBefore(style, "waterway_tunnel", sand);
  }
  insertBefore(style, "waterway_tunnel", {
    id: HILLSHADE_ID,
    type: "hillshade",
    source: TERRAIN_ID,
    minzoom: 5,
    paint: {
      // The strongest shaded-relief method MapLibre 6.14 supports (checked in its types).
      "hillshade-method": "igor",
      "hillshade-shadow-color": "rgba(74,60,40,0.45)",
      "hillshade-highlight-color": "rgba(255,252,245,0.35)",
      "hillshade-accent-color": "rgba(90,75,55,0.25)",
      "hillshade-exaggeration": [
        "interpolate",
        ["linear"],
        ["zoom"],
        5,
        0.55,
        11,
        0.4,
        14,
        0.2,
        16,
        0,
      ],
    },
  });
}

// ---- surfaces ---------------------------------------------------------------------------

// Flat colour overrides on layers that Liberty owns. Layers this module inserts (below)
// take their colours straight from LIGHT where they are created.
const SURFACE_PAINTS = {
  background: { "background-color": LIGHT.background },
  park: {
    "fill-color": LIGHT.park,
    // Liberty's loud pure green outline reads as speckle over the quiet plant palette.
    "fill-outline-color": "rgba(118,141,102,0.4)",
    "fill-opacity": 0.55,
  },
  landcover_sand: { "fill-color": LIGHT.sand },
  landuse_residential: { "fill-color": LIGHT.residential },
  water: { "fill-color": LIGHT.water },
  waterway_river: { "line-color": LIGHT.waterway },
  waterway_other: { "line-color": LIGHT.waterway },
  waterway_tunnel: { "line-color": LIGHT.waterway },
};

const PLACE_LABELS = [
  "label_other",
  "label_village",
  "label_town",
  "label_city",
  "label_city_capital",
  "label_state",
  "label_country_1",
  "label_country_2",
  "label_country_3",
];
const WATER_LABELS = ["waterway_line_label", "water_name_point_label", "water_name_line_label"];
const ROAD_NAME_LABELS = ["highway-name-path", "highway-name-minor", "highway-name-major"];

function restyleLabels(style) {
  for (const id of PLACE_LABELS) {
    const item = layer(style, id);
    if (!item?.paint) continue;
    item.paint["text-color"] = LIGHT.label;
    item.paint["text-halo-color"] = LIGHT.labelHalo;
    item.paint["text-halo-width"] = Math.max(item.paint["text-halo-width"] ?? 0, 1.4);
  }
  for (const id of WATER_LABELS) {
    const item = layer(style, id);
    if (!item?.paint) continue;
    item.paint["text-color"] = LIGHT.waterLabel;
    item.paint["text-halo-color"] = LIGHT.labelHalo;
    item.paint["text-halo-width"] = Math.max(item.paint["text-halo-width"] ?? 0, 1.4);
  }
  for (const id of ROAD_NAME_LABELS) {
    const item = layer(style, id);
    if (!item?.paint) continue;
    item.paint["text-color"] = LIGHT.roadName;
    item.paint["text-halo-color"] = LIGHT.labelHalo;
    item.paint["text-halo-width"] = Math.max(item.paint["text-halo-width"] ?? 0, 1.2);
  }
  // POI text keeps class colour ("keep POI icon colours"); halos join the paper halo.
  for (const id of [...POI_LAYERS, "poi_transit", "airport"]) {
    const item = layer(style, id);
    if (!item?.paint) continue;
    item.paint["text-halo-color"] = LIGHT.labelHalo;
  }
}

function restyleSurface(style) {
  for (const [id, patch] of Object.entries(SURFACE_PAINTS)) {
    const item = layer(style, id);
    if (!item?.paint) continue;
    for (const [prop, value] of Object.entries(patch)) item.paint[prop] = value;
  }
  restyleLabels(style);
}

function restyleRoads(style) {
  for (const [role, fills, casings, hatchings] of ROAD_GROUPS) {
    const { fill, casing } = LIGHT.roads[role];
    for (const id of fills) {
      const item = layer(style, id);
      if (item?.paint) item.paint["line-color"] = fill;
    }
    for (const id of casings) {
      const item = layer(style, id);
      if (item?.paint) item.paint["line-color"] = casing ?? fill;
    }
    for (const id of hatchings ?? []) {
      const item = layer(style, id);
      if (item?.paint) item.paint["line-color"] = fill;
    }
  }
  delayMinorRoads(style);
}

// Liberty fades the street/minor casings in across z12-z12.5; one zoom later keeps the
// overview from turning into a white mesh. Exact replacement keeps this idempotent.
const MINOR_CASINGS = ["road_minor_casing", "tunnel_street_casing", "bridge_street_casing"];
function delayMinorRoads(style) {
  for (const item of style.layers) {
    if (item.type !== "line" || !MINOR_CASINGS.includes(item.id) || !item.paint) continue;
    const fade = item.paint["line-opacity"];
    if (
      fade?.[0] === "interpolate" &&
      fade[3] === 12 &&
      fade[4] === 0 &&
      fade[5] === 12.5 &&
      fade[6] === 1
    )
      item.paint["line-opacity"] = ["interpolate", ["linear"], ["zoom"], 13, 0, 13.5, 1];
    const width = item.paint["line-width"];
    if (
      width?.[0] === "interpolate" &&
      width[2]?.[0] === "zoom" &&
      width[3] === 12 &&
      width[5] === 13
    )
      // Start at the z12 width one zoom later and keep Liberty's stops from z14 on; shifting
      // every stop would repeat z14, which MapLibre rejects.
      item.paint["line-width"] = [
        "interpolate",
        width[1],
        ["zoom"],
        13,
        width[4],
        ...width.slice(7),
      ];
  }
}

// ---- land cover / land use detail (layers inserted by this module) ----------------------

function addLandcoverDetail(style) {
  const grass = layer(style, "landcover_grass");
  if (grass) {
    grass.filter = [
      "all",
      ["==", ["get", "class"], "grass"],
      ["match", ["get", "subclass"], ["scrub", "heath"], false, true],
    ];
    // Lower opacities so OSM greens sit over the raster baseline without speckle.
    grass.paint = { ...grass.paint, "fill-color": LIGHT.park, "fill-opacity": 0.3 };
  }
  const wood = layer(style, "landcover_wood");
  if (wood) wood.paint = { ...wood.paint, "fill-color": LIGHT.wood, "fill-opacity": 0.45 };

  removeLayers(style, ["landcover_scrub", "landcover_farmland", "landcover_rock"]);
  insertAfter(
    style,
    "landcover_grass",
    {
      id: "landcover_scrub",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      minzoom: 12,
      filter: [
        "all",
        ["==", ["get", "class"], "grass"],
        ["match", ["get", "subclass"], ["scrub", "heath"], true, false],
      ],
      paint: { "fill-antialias": false, "fill-color": LIGHT.scrub, "fill-opacity": 0.34 },
    },
    {
      id: "landcover_farmland",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      minzoom: 10,
      filter: ["==", ["get", "class"], "farmland"],
      paint: {
        "fill-antialias": true,
        "fill-color": [
          "match",
          ["get", "subclass"],
          ["orchard", "vineyard"],
          LIGHT.farmlandOrchard,
          LIGHT.farmland,
        ],
        "fill-opacity": 0.45,
      },
    },
    {
      id: "landcover_rock",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      minzoom: 10,
      filter: ["==", ["get", "class"], "rock"],
      paint: {
        "fill-antialias": true,
        "fill-color": LIGHT.rock,
        "fill-opacity": 0.5,
      },
    },
  );
}

function addLanduseDetail(style) {
  const residential = layer(style, "landuse_residential");
  removeLayers(style, [
    "landuse_residential_detail",
    "landuse_commercial",
    "landuse_industrial",
    "landuse_university",
  ]);
  if (residential)
    insertAfter(style, "landuse_residential", {
      id: "landuse_residential_detail",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      minzoom: 12,
      filter: ["==", ["get", "class"], "residential"],
      paint: { "fill-color": LIGHT.residential, "fill-opacity": 0.35 },
    });
  insertAfter(
    style,
    "landuse_school",
    {
      id: "landuse_commercial",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      minzoom: 12,
      filter: ["==", ["get", "class"], "commercial"],
      paint: { "fill-color": LIGHT.commercial, "fill-opacity": 0.45 },
    },
    {
      id: "landuse_industrial",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      minzoom: 12,
      filter: ["==", ["get", "class"], "industrial"],
      paint: { "fill-color": LIGHT.industrial, "fill-opacity": 0.5 },
    },
    {
      id: "landuse_university",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      minzoom: 12,
      filter: ["==", ["get", "class"], "university"],
      paint: { "fill-color": LIGHT.university, "fill-opacity": 0.5 },
    },
  );
}

// ---- buildings ---------------------------------------------------------------------------

function updateBuildings(style) {
  removeLayers(style, [BUILDING_SHADOW_ID, BUILDING_3D_ID]);
  const building = layer(style, BUILDING_ID);
  if (!building) return;
  // Liberty stops this fill at z14 because the removed extrusion took over from there; keeping
  // that cap leaves every street-level zoom without a single building.
  delete building.maxzoom;
  building.paint = {
    "fill-color": LIGHT.building,
    "fill-outline-color": [
      "interpolate",
      ["linear"],
      ["zoom"],
      13,
      "rgba(197,190,178,0.5)",
      14,
      "rgba(197,190,178,0.7)",
      16,
      LIGHT.buildingOutline,
    ],
  };
  // A soft offset fill reads as depth without an extra buffer; sits directly below building.
  insertBefore(style, BUILDING_ID, {
    id: BUILDING_SHADOW_ID,
    type: "fill",
    source: "openmaptiles",
    "source-layer": "building",
    minzoom: 15,
    paint: {
      "fill-color": LIGHT.buildingShadow,
      "fill-translate": [1.5, 1.5],
      "fill-translate-anchor": "map",
    },
  });
  // Off by default; the layers menu turns it on. Heights: real render_* values merged by
  // buildings.mjs where they exist, otherwise a modest default that is never shown as data.
  insertAfter(style, BUILDING_ID, {
    id: BUILDING_3D_ID,
    type: "fill-extrusion",
    source: "openmaptiles",
    "source-layer": "building",
    minzoom: 14,
    layout: { visibility: "none" },
    paint: {
      "fill-extrusion-color": LIGHT.building,
      "fill-extrusion-opacity": 0.85,
      "fill-extrusion-height": [
        "case",
        ["boolean", ["get", "height_known"], false],
        ["max", ["to-number", ["coalesce", ["get", "render_height"], 0]], 3],
        6,
      ],
      "fill-extrusion-base": ["to-number", ["coalesce", ["get", "render_min_height"], 0]],
    },
  });
}

// ---- labels -------------------------------------------------------------------------------

function revealDetail(style) {
  for (const [id, minzoom] of Object.entries(DETAIL_MINZOOM)) {
    const target = layer(style, id);
    if (target) target.minzoom = minzoom;
  }
  // Village labels are compact places; they wait until z11 to leave the overview calm.
  const village = layer(style, "label_village");
  if (village) village.minzoom = VILLAGE_MINZOOM;
  // Suburb, neighbourhood and quarter names were 9-10 px, too small to read at city zooms.
  const other = layer(style, "label_other");
  if (other)
    other.layout = {
      ...other.layout,
      "text-size": ["interpolate", ["linear"], ["zoom"], 8, 10, 12, 12, 15, 14],
    };
  // The tiles carry house numbers but Liberty here had no layer for them. The text field has no
  // `name`, so the UI language switch leaves it alone.
  removeLayers(style, [HOUSENUMBER_ID]);
  insertAfter(style, BUILDING_ID, {
    id: HOUSENUMBER_ID,
    type: "symbol",
    source: "openmaptiles",
    "source-layer": "housenumber",
    minzoom: 17,
    layout: {
      "text-field": ["to-string", ["get", "housenumber"]],
      "text-font": ["Noto Sans Regular"],
      "text-size": 10,
    },
    paint: {
      "text-color": LIGHT.housenumber,
      "text-halo-color": LIGHT.labelHalo,
      "text-halo-width": 1,
    },
  });
}

function addGazetteer(style, attribution) {
  removeLayers(
    style,
    GAZETTEER_LAYERS.map((spec) => spec.id),
  );
  style.sources[GAZETTEER_ID] = { type: "geojson", data: GAZETTEER_DATA, attribution };
  // At the start of the label stack: above every fill and line (so buildings never cover the
  // text) and below every OSM label (so OSM names, POIs and road names win any collision).
  const at = style.layers.findLastIndex((item) => item.type !== "symbol") + 1;
  style.layers.splice(
    at,
    0,
    ...GAZETTEER_LAYERS.map(({ id, kinds, minzoom, font, size, color }) => ({
      id,
      type: "symbol",
      source: GAZETTEER_ID,
      minzoom,
      filter: ["match", ["get", "kind"], kinds, true, false],
      layout: {
        "text-field": ["coalesce", ["get", "name:ar"], ["get", "name"]],
        "text-font": [font],
        "text-size": ["interpolate", ["linear"], ["zoom"], minzoom, size[0], minzoom + 3, size[1]],
        "text-max-width": 8,
        "text-padding": 4,
      },
      paint: {
        "text-color": color,
        "text-halo-color": LIGHT.labelHalo,
        "text-halo-width": 1.4,
      },
    })),
  );
}

// ---- satellite imagery and businesses ------------------------------------------------

/**
 * EOxCloudless tiles (scripts/basemap/build-imagery.mjs), hidden until switched on in the map
 * layers menu. They sit above land cover and relief and below water, roads, buildings and
 * names, like a hybrid satellite map. The sharper z14 tiles exist only over the opening view,
 * so they are a second source bounded to it; elsewhere z13 is enlarged.
 */
function addImagery(style, imagery) {
  const tiles = ["basemap://imagery/{z}/{x}/{y}"];
  const { attribution, detail } = imagery;
  style.sources[IMAGERY_ID] = {
    type: "raster",
    tiles,
    tileSize: 256,
    minzoom: imagery.zooms[0],
    maxzoom: imagery.zooms[1],
    bounds: regionBounds(),
    attribution,
  };
  style.sources[IMAGERY_DETAIL_ID] = {
    type: "raster",
    tiles,
    tileSize: 256,
    minzoom: detail.zoom,
    maxzoom: detail.zoom,
    bounds: detail.bbox,
    attribution,
  };
  removeLayers(style, [IMAGERY_ID, IMAGERY_DETAIL_ID]);
  const paint = { "raster-fade-duration": 0 };
  insertAfter(
    style,
    HILLSHADE_ID,
    { id: IMAGERY_ID, type: "raster", source: IMAGERY_ID, layout: { visibility: "none" }, paint },
    {
      id: IMAGERY_DETAIL_ID,
      type: "raster",
      source: IMAGERY_DETAIL_ID,
      minzoom: detail.zoom,
      layout: { visibility: "none" },
      paint,
    },
  );
}

/**
 * OpenAerialMap drone sets (scripts/basemap/build-drone.mjs), centimetre-level photos cut to
 * their footprints. They draw over the satellite photo and switch with it.
 */
function addDrone(style, drone) {
  const [minzoom, maxzoom] = drone.zooms;
  removeLayers(style, [DRONE_ID]);
  style.sources[DRONE_ID] = {
    type: "raster",
    tiles: ["basemap://drone/{z}/{x}/{y}"],
    tileSize: 256,
    minzoom,
    maxzoom,
    bounds: droneBounds(drone.sets),
    attribution: droneAttribution(drone.sets),
  };
  insertAfter(style, IMAGERY_DETAIL_ID, {
    id: DRONE_ID,
    type: "raster",
    source: DRONE_ID,
    minzoom,
    layout: { visibility: "none" },
    paint: { "raster-fade-duration": 0 },
  });
}

/**
 * WorldPop people per km2 (scripts/basemap/build-population.mjs), off until switched on in the
 * map layers menu. Translucent and above the photos, so it reads on the map and the satellite
 * view alike, but below water, roads and names.
 */
function addPopulation(style, attribution) {
  removeLayers(style, [POPULATION_ID]);
  style.sources[POPULATION_ID] = {
    type: "raster",
    tiles: ["basemap://population/{z}/{x}/{y}"],
    tileSize: 256,
    minzoom: sources.worldpop.zooms[0],
    maxzoom: sources.worldpop.zooms[1],
    bounds: regionBounds(),
    attribution,
  };
  const below = [DRONE_ID, IMAGERY_DETAIL_ID, IMAGERY_ID, HILLSHADE_ID].find((id) =>
    layer(style, id),
  );
  insertAfter(style, below, {
    id: POPULATION_ID,
    type: "raster",
    source: POPULATION_ID,
    minzoom: sources.worldpop.zooms[0],
    layout: { visibility: "none" },
    paint: { "raster-opacity": 0.6, "raster-fade-duration": 0 },
  });
}

/**
 * Overture places that no OSM feature already names (scripts/basemap/build-search.mjs), drawn
 * like OSM's POIs. They go below the OSM POI layers, so OSM wins every label collision.
 */
function addBusinesses(style, attribution) {
  removeLayers(
    style,
    BUSINESS_LAYERS.map((spec) => spec.id),
  );
  style.sources[BUSINESSES_ID] = { type: "geojson", data: BUSINESSES_DATA, attribution };
  const poi = layer(style, "poi_r1");
  const major = BUSINESS_LAYERS[0].kinds;
  const icon = ["match", ["get", "kind"], ...Object.entries(BUSINESS_ICONS).flat(), "default_1"];
  insertBefore(
    style,
    "poi_r20",
    ...BUSINESS_LAYERS.map(({ id, minzoom, kinds }) => ({
      id,
      type: "symbol",
      source: BUSINESSES_ID,
      minzoom,
      filter: ["match", ["get", "kind"], major, Boolean(kinds), !kinds],
      layout: {
        ...poi.layout,
        "icon-image": icon,
        "text-field": ["coalesce", ["get", "name:ar"], ["get", "name"]],
        "text-optional": true,
      },
      paint: { ...poi.paint },
    })),
  );
}

/**
 * Apply the map-quality overrides in place. `iconKeys` are the committed sprite keys, so
 * the POI expression never asks for an icon that is not bundled. Idempotent.
 */
export function applyBasemapQuality(
  style,
  {
    iconKeys,
    landcoverAttribution,
    placesAttribution,
    imagery,
    drone,
    populationAttribution,
    businessesAttribution,
  },
) {
  if (!Array.isArray(iconKeys) || iconKeys.length === 0)
    throw new Error("applyBasemapQuality needs the bundled sprite keys");
  addTerrain(style);
  const landcoverAttributionRes = landcoverAttribution ?? sources.worldcover?.attribution;
  if (landcoverAttributionRes) addLandcoverBaseline(style, landcoverAttributionRes);
  else {
    removeLayers(style, [LANDCOVER_BASELINE_ID]);
    delete style.sources[LANDCOVER_BASELINE_ID];
    delete style.sources[LANDCOVER_RASTER_ID];
  }
  if (placesAttribution) addGazetteer(style, placesAttribution);
  else {
    removeLayers(
      style,
      GAZETTEER_LAYERS.map((spec) => spec.id),
    );
    delete style.sources[GAZETTEER_ID];
  }
  addLandcoverDetail(style);
  addLanduseDetail(style);
  restyleSurface(style);
  restyleRoads(style);
  updateBuildings(style);
  revealDetail(style);
  const iconImage = poiIconExpression(iconKeys);
  for (const id of POI_LAYERS) {
    const poi = layer(style, id);
    if (!poi?.layout) continue;
    poi.layout["icon-image"] = iconImage;
  }
  for (const id of SHIELD_LAYERS) fixShield(style, id);
  if (imagery) addImagery(style, imagery);
  else {
    removeLayers(style, [IMAGERY_ID, IMAGERY_DETAIL_ID]);
    delete style.sources[IMAGERY_ID];
    delete style.sources[IMAGERY_DETAIL_ID];
  }
  if (imagery && drone?.sets.length) addDrone(style, drone);
  else {
    removeLayers(style, [DRONE_ID]);
    delete style.sources[DRONE_ID];
  }
  if (populationAttribution) addPopulation(style, populationAttribution);
  else {
    removeLayers(style, [POPULATION_ID]);
    delete style.sources[POPULATION_ID];
  }
  if (businessesAttribution) addBusinesses(style, businessesAttribution);
  else {
    removeLayers(
      style,
      BUSINESS_LAYERS.map((spec) => spec.id),
    );
    delete style.sources[BUSINESSES_ID];
  }
  style.metadata = { ...style.metadata, "gis:dark": DARK, "gis:hybrid": HYBRID };
  return style;
}
