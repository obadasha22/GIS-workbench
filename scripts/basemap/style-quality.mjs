// Deliberate quality overrides applied after the pinned OpenFreeMap Liberty style is loaded.
// Keeping them here means `build-basemap.mjs assets` reproduces the committed style instead
// of silently discarding hand edits to style.json.

const LANDCOVER_BASELINE_ID = "landcover-baseline";
const LANDCOVER_BASELINE_DATA = "/data/landcover/worldcover-2021-v200-100m.geojson";
const BUILDING_3D_ID = "building-3d";
const BUILDING_ID = "building";
const HOUSENUMBER_ID = "housenumber";
const GAZETTEER_ID = "gazetteer";
const GAZETTEER_DATA = "/data/geonames-places.geojson";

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
// sparse (few named streets, ~22k POIs), so names and POIs appear one zoom earlier.
export const DETAIL_MINZOOM = {
  poi_r1: 14,
  poi_r7: 15,
  poi_r20: 16,
  "highway-name-minor": 14,
  "highway-name-path": 15,
};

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

function addLandcoverBaseline(style, attribution) {
  style.sources[LANDCOVER_BASELINE_ID] = {
    type: "geojson",
    data: LANDCOVER_BASELINE_DATA,
    attribution,
  };
  style.metadata = {
    ...style.metadata,
    "gis:landcover":
      "ESA WorldCover 2021 v200, generalized to about 100 m; a static physical baseline, not current fields or parks",
  };
  removeLayers(style, [LANDCOVER_BASELINE_ID]);
  insertAfter(style, "background", {
    id: LANDCOVER_BASELINE_ID,
    type: "fill",
    source: LANDCOVER_BASELINE_ID,
    paint: {
      "fill-antialias": true,
      "fill-color": [
        "match",
        ["get", "class"],
        10,
        "#a9c98f",
        20,
        "#bdcb99",
        30,
        "#cfe0ad",
        40,
        "#e6d9a3",
        50,
        "#d8d2c8",
        60,
        "#e2dbcb",
        80,
        "#a6cbdf",
        90,
        "#b5d6c8",
        "#f0ece6",
      ],
      // Fade under OSM detail as the user zooms in; the baseline must never hide roads.
      "fill-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        5,
        0.85,
        10,
        0.8,
        12,
        0.72,
        14,
        0.5,
        16,
        0.32,
      ],
    },
  });
}

function addLandcoverDetail(style) {
  const grass = layer(style, "landcover_grass");
  if (grass) {
    grass.filter = [
      "all",
      ["==", ["get", "class"], "grass"],
      ["match", ["get", "subclass"], ["scrub", "heath"], false, true],
    ];
    grass.paint = {
      ...grass.paint,
      "fill-color": [
        "match",
        ["get", "subclass"],
        ["park", "garden", "village_green", "golf_course"],
        "#cfe2b2",
        "#dce8c6",
      ],
      "fill-opacity": 0.38,
    };
  }
  const wood = layer(style, "landcover_wood");
  if (wood)
    wood.paint = { ...wood.paint, "fill-color": "hsla(98,45%,68%,0.75)", "fill-opacity": 0.55 };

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
      paint: { "fill-antialias": false, "fill-color": "#c9d3a8", "fill-opacity": 0.42 },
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
        "fill-color": ["match", ["get", "subclass"], ["orchard", "vineyard"], "#d4ddb0", "#e0d79a"],
        "fill-opacity": 0.55,
      },
    },
    {
      id: "landcover_rock",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landcover",
      minzoom: 10,
      filter: ["==", ["get", "class"], "rock"],
      paint: { "fill-antialias": true, "fill-color": "#d9d2c4", "fill-opacity": 0.62 },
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
      paint: { "fill-color": "hsla(35,45%,87%,0.32)" },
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
      paint: { "fill-color": "#f0e1e4", "fill-opacity": 0.45 },
    },
    {
      id: "landuse_industrial",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      minzoom: 12,
      filter: ["==", ["get", "class"], "industrial"],
      paint: { "fill-color": "#e6e2d9", "fill-opacity": 0.5 },
    },
    {
      id: "landuse_university",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "landuse",
      minzoom: 12,
      filter: ["==", ["get", "class"], "university"],
      paint: { "fill-color": "#e9ead8", "fill-opacity": 0.5 },
    },
  );
}

function updateBuildings(style) {
  removeLayers(style, [BUILDING_3D_ID]);
  const building = layer(style, BUILDING_ID);
  if (!building) return;
  // Liberty stops this fill at z14 because the removed extrusion took over from there; keeping
  // that cap leaves every street-level zoom without a single building.
  delete building.maxzoom;
  building.paint = {
    "fill-color": "hsl(30,9%,76%)",
    "fill-outline-color": [
      "interpolate",
      ["linear"],
      ["zoom"],
      13,
      "hsla(30,8%,52%,0.5)",
      14,
      "hsla(30,8%,52%,0.7)",
      16,
      "hsl(30,8%,52%)",
    ],
  };
}

function revealDetail(style) {
  for (const [id, minzoom] of Object.entries(DETAIL_MINZOOM)) {
    const target = layer(style, id);
    if (target) target.minzoom = minzoom;
  }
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
      "text-color": "hsl(30,8%,38%)",
      "text-halo-color": "hsla(0,0%,100%,0.8)",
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
        "text-halo-color": "hsla(0,0%,100%,0.85)",
        "text-halo-width": 1.2,
      },
    })),
  );
}

/**
 * Apply the map-quality overrides in place. `iconKeys` are the committed sprite keys, so
 * the POI expression never asks for an icon that is not bundled. Idempotent.
 */
export function applyBasemapQuality(style, { iconKeys, landcoverAttribution, placesAttribution }) {
  if (!Array.isArray(iconKeys) || iconKeys.length === 0)
    throw new Error("applyBasemapQuality needs the bundled sprite keys");
  if (landcoverAttribution) addLandcoverBaseline(style, landcoverAttribution);
  else delete style.sources[LANDCOVER_BASELINE_ID];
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
  updateBuildings(style);
  revealDetail(style);
  const iconImage = poiIconExpression(iconKeys);
  for (const id of POI_LAYERS) {
    const poi = layer(style, id);
    if (!poi?.layout) continue;
    poi.layout["icon-image"] = iconImage;
  }
  for (const id of SHIELD_LAYERS) fixShield(style, id);
  return style;
}
