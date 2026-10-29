// Loads realestate.region (the Damascus + Rif Dimashq union) and realestate.admin_areas
// (governorates, districts, sub-districts, OCHA neighbourhoods) from the committed COD-AB files
// in apps/web/public/data. Rows are upserted, so it can run again after a boundary refresh.
// Used by local-db.mjs; against Neon only with the owner's approval (it is live SQL).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

const DATA = new URL("../../web/public/data/", import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, DATA), "utf8"));
// Valid multipolygons, as the table checks require.
const GEOMETRY =
  "ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)), 3))";

/** Admin areas in parent-first order. */
export function adminAreas() {
  const rows = [];
  for (const f of read("damascus-rif-adm1.geojson").features) {
    const p = f.properties;
    rows.push([p.adm1_pcode, "governorate", null, p.adm1_name1, p.adm1_name, f.geometry]);
  }
  const levels = [
    ["damascus-rif-adm2.geojson", "district", "adm1_pcode"],
    ["damascus-rif-adm3.geojson", "sub_district", "adm2_pcode"],
    ["damascus-rif-neighbourhoods.geojson", "neighbourhood", "adm3_pcode"],
  ];
  for (const [file, level, parent] of levels) {
    for (const f of read(file).features) {
      const p = f.properties;
      rows.push([p.pcode, level, p[parent], p["name:ar"], p["name:en"], f.geometry]);
    }
  }
  return rows;
}

/** Loads both tables inside one transaction on a connected pg client. */
export async function loadGeography(client) {
  const union = read("damascus-rif-union.geojson").features[0].geometry;
  const areas = adminAreas();
  await client.query("BEGIN");
  try {
    await client.query(
      `INSERT INTO realestate.region (id, geometry) VALUES (1, ${GEOMETRY})
       ON CONFLICT (id) DO UPDATE SET geometry = EXCLUDED.geometry`,
      [JSON.stringify(union)],
    );
    for (const [pcode, level, parent, nameAr, nameEn, geometry] of areas) {
      await client.query(
        `INSERT INTO realestate.admin_areas (pcode, level, parent_pcode, name_ar, name_en, geometry)
         VALUES ($2, $3, $4, $5, $6, ${GEOMETRY})
         ON CONFLICT (pcode) DO UPDATE SET level = EXCLUDED.level,
           parent_pcode = EXCLUDED.parent_pcode, name_ar = EXCLUDED.name_ar,
           name_en = EXCLUDED.name_en, geometry = EXCLUDED.geometry`,
        [JSON.stringify(geometry), pcode, level, parent, nameAr, nameEn],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  return { areas: areas.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.argv[2];
  if (!url) {
    console.error("Usage: node scripts/load-geography.mjs <postgres-url>");
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { areas } = await loadGeography(client);
    console.log(`Loaded the region and ${areas} admin areas.`);
  } finally {
    await client.end();
  }
}
