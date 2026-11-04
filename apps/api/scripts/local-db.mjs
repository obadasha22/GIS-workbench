// A throwaway local PostGIS in Docker for the database tests. Never touches Neon.
//   node scripts/local-db.mjs up    start the container, recreate the test database,
//                                   apply the migrations and load the geography
//   node scripts/local-db.mjs down  remove the container
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import pg from "pg";
import { loadGeography } from "./load-geography.mjs";

const CONTAINER = "gis-api-db";
const IMAGE = "postgis/postgis:17-3.5";
const portText = process.env.GIS_TEST_DB_PORT ?? "54329";
if (!/^[1-9]\d{0,4}$/.test(portText) || Number(portText) > 65535)
  throw new Error("GIS_TEST_DB_PORT must be an integer between 1 and 65535.");
const PORT = Number(portText);
const DATABASE = "gis_test";
const MIGRATIONS = [
  "001_shared_map.sql",
  "002_realestate.sql",
  "003_access.sql",
  "004_v4_model.sql",
  "005_catalog.sql",
  "006_ux_production.sql",
  "007_named_areas.sql",
];
export const TEST_DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${PORT}/${DATABASE}`;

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

async function up() {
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
    for (const name of MIGRATIONS)
      await client.query(readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"));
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
