// A throwaway local PostGIS in Docker for the database tests. Never touches Neon.
//   node scripts/local-db.mjs up    start the container, recreate the test database,
//                                   apply the migrations and load the geography
//   node scripts/local-db.mjs down  remove the container
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { loadGeography } from "./load-geography.mjs";
import { discoverMigrations } from "./migrations.mjs";
import { assertTestDbTarget } from "./test-db-target.mjs";

const CONTAINER = "gis-api-db";
const IMAGE = "postgis/postgis:17-3.5";
const portText = process.env.GIS_TEST_DB_PORT ?? "54329";
if (!/^[1-9]\d{0,4}$/.test(portText) || Number(portText) > 65535)
  throw new Error("GIS_TEST_DB_PORT must be an integer between 1 and 65535.");
const PORT = Number(portText);
const DATABASE = "gis_test";
const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));
export const TEST_DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${PORT}/${DATABASE}`;

// What migrations 008 to 012 create. If one of them is missing, the local database is not the
// schema the API expects, and the database tests would fail later with a confusing error.
const EXPECTED_OBJECTS = [
  { type: "column", schema: "realestate", table: "named_areas", name: "style" },
  { type: "column", schema: "gis", table: "layers", name: "kind" },
  { type: "column", schema: "gis", table: "layers", name: "published" },
  { type: "column", schema: "gis", table: "layers", name: "deleted_at" },
  { type: "column", schema: "gis", table: "features", name: "deleted_at" },
  { type: "column", schema: "gis", table: "features", name: "published" },
  { type: "table", schema: "realestate", name: "access_packages" },
  { type: "column", schema: "realestate", table: "users", name: "package_id" },
  { type: "column", schema: "realestate", table: "users", name: "access_overrides" },
  { type: "column", schema: "realestate", table: "users", name: "access_until" },
  { type: "column", schema: "realestate", table: "user_events", name: "access" },
  { type: "column", schema: "realestate", table: "invitations", name: "approved_by" },
  { type: "column", schema: "realestate", table: "invitations", name: "approved_at" },
  { type: "column", schema: "realestate", table: "invitations", name: "package_id" },
  { type: "column", schema: "realestate", table: "invitations", name: "access_overrides" },
  { type: "column", schema: "realestate", table: "invitations", name: "access_until" },
  { type: "index", schema: "gis", name: "features_live_layer_idx" },
  { type: "index", schema: "gis", name: "features_published_idx" },
  { type: "index", schema: "realestate", name: "access_packages_one_default" },
  { type: "index", schema: "realestate", name: "users_package_idx" },
  { type: "index", schema: "realestate", name: "invitations_one_live_per_email" },
];

const OBJECT_QUERIES = {
  table: `SELECT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind IN ('r', 'p')) AS present`,
  index: `SELECT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = $1 AND c.relname = $2 AND c.relkind = 'i') AS present`,
  column: `SELECT EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = $1 AND c.relname = $2 AND a.attname = $3
                AND a.attnum > 0 AND NOT a.attisdropped) AS present`,
};

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function start() {
  const state = docker("ps", "-a", "--filter", `name=^${CONTAINER}$`, "--format", "{{.State}}");
  if (state) {
    const config = JSON.parse(docker("inspect", "--format", "{{json .}}", CONTAINER));
    const bindings = config.HostConfig?.PortBindings?.["5432/tcp"];
    if (
      config.Config?.Image !== IMAGE ||
      !Array.isArray(bindings) ||
      !bindings.some(
        (binding) => binding.HostIp === "127.0.0.1" && binding.HostPort === String(PORT),
      )
    )
      throw new Error(
        `Existing ${CONTAINER} is not ${IMAGE} on 127.0.0.1:${PORT}. ` +
          "Inspect it and set GIS_TEST_DB_PORT to its actual port; no database was reset.",
      );
  }
  if (state === "running") return;
  if (state) docker("start", CONTAINER);
  else
    docker(
      "run",
      "-d",
      "--name",
      CONTAINER,
      "-e",
      "POSTGRES_PASSWORD=postgres",
      "-p",
      `127.0.0.1:${PORT}:5432`,
      IMAGE,
    );
}

async function connect(database) {
  // The server restarts once while the image initialises; retry for up to a minute.
  for (let attempt = 0; ; attempt++) {
    const client = new pg.Client({
      connectionString: `postgres://postgres:postgres@127.0.0.1:${PORT}/${database}`,
    });
    try {
      await client.connect();
      await client.query("SELECT 1");
      return client;
    } catch (error) {
      await client.end().catch(() => {});
      if (attempt >= 60) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

// Checks that the migrations really created what they should.
async function verifySchema(client) {
  const missing = [];
  for (const object of EXPECTED_OBJECTS) {
    const params =
      object.type === "column"
        ? [object.schema, object.table, object.name]
        : [object.schema, object.name];
    const { rows } = await client.query(OBJECT_QUERIES[object.type], params);
    if (!rows[0]?.present) {
      const label =
        object.type === "column"
          ? `${object.schema}.${object.table}.${object.name} (column)`
          : `${object.schema}.${object.name} (${object.type})`;
      missing.push(label);
    }
  }
  if (missing.length)
    throw new Error(
      `The local database is missing what the migrations should create: ${missing.join(", ")}. ` +
        "The migrations did not apply completely.",
    );
}

async function up() {
  // Both checks run before anything touches the database: the target must be the local test
  // database, and the migrations folder must be complete and numbered without gaps.
  assertTestDbTarget(TEST_DATABASE_URL);
  const migrations = discoverMigrations(MIGRATIONS_DIR);
  console.log(`Applying ${migrations.length} migrations:`);
  for (const migration of migrations)
    console.log(
      `  ${String(migration.ordinal).padStart(3, "0")}  ${migration.name}  sha256:${migration.sha256}`,
    );
  start();
  // Wait past the image's first-run restart before connecting for real.
  for (
    let i = 0;
    i < 60 && !docker("logs", CONTAINER).includes("PostgreSQL init process complete");
    i++
  )
    await new Promise((resolve) => setTimeout(resolve, 1000));
  const admin = await connect("postgres");
  await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${DATABASE}`);
  await admin.end();
  const client = await connect(DATABASE);
  try {
    for (const migration of migrations) await client.query(migration.sql);
    await verifySchema(client);
    const { areas } = await loadGeography(client);
    console.log(`Local database ready: ${TEST_DATABASE_URL} (${areas} admin areas).`);
  } finally {
    await client.end();
  }
}

const command = process.argv[2];
if (command === "up") await up();
else if (command === "down") docker("rm", "-f", CONTAINER);
else {
  console.error("Usage: node scripts/local-db.mjs up|down");
  process.exit(1);
}
