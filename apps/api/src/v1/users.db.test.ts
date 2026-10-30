import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { pgDb } from "../testing/pg-db";
import { v1Routes } from "./app";
import { triggerError } from "./errors";

// Runs against the local PostGIS from `pnpm db:up` (migrations applied, geography loaded).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const db = pgDb(pool);
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? {
        sub: header.slice(7),
        name: header.slice(7) === "alice" ? "Alice" : null,
        email: null,
        emailVerified: true,
      }
    : null;
const routes = v1Routes({ db: () => db, verify });
const me = async (sub: string) =>
  routes.request("/me", { headers: { Authorization: `Bearer ${sub}` } }, env);
const meJson = async (sub: string) => (await (await me(sub)).json()) as Record<string, unknown>;

// Damascus old city, and Beirut (outside the region).
const DAMASCUS = "ST_SetSRID(ST_MakePoint(36.3065, 33.5115), 4326)";
const BEIRUT = "ST_SetSRID(ST_MakePoint(35.5018, 33.8938), 4326)";

beforeEach(async () => {
  await pool.query("TRUNCATE realestate.users CASCADE");
});
afterAll(async () => {
  await pool.end();
});

describe("signed-in users", () => {
  it("creates a pending user on the first request and returns the same row after", async () => {
    const first = await me("alice");
    expect(first.status).toBe(200);
    const user = (await first.json()) as Record<string, unknown>;
    expect(user).toMatchObject({
      id: "alice",
      role: null,
      status: "pending",
      displayName: "Alice",
      version: 1,
    });
    expect(user.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(await meJson("alice")).toEqual(user);
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM realestate.users");
    expect(rows[0].n).toBe(1);
  });

  it("reads the role and the ID check from the database", async () => {
    await me("alice");
    await me("rania");
    await pool.query(
      "UPDATE realestate.users SET role = 'supervisor', status = 'active' WHERE id = 'rania'",
    );
    expect(await meJson("rania")).toMatchObject({
      role: "supervisor",
      status: "active",
      displayName: "user",
    });

    const check = (expires: string) =>
      pool.query(
        `INSERT INTO realestate.id_verifications
           (id, user_id, document_type, document_keys, status, reviewed_by, reviewed_at, expires_at)
         VALUES (gen_random_uuid(), 'alice', 'national_id', '{id/alice/front.webp}', 'approved',
           'rania', now(), now() + $1::interval)`,
        [expires],
      );
    await check("-1 day");
    expect((await meJson("alice")).idVerified).toBe(false);
    await check("1 year");
    expect((await meJson("alice")).idVerified).toBe(true);
  });
});

describe("reference geography and triggers", () => {
  it("has the region and the 149 admin areas", async () => {
    const { rows } = await pool.query(
      `SELECT (SELECT count(*)::int FROM realestate.admin_areas) AS areas,
         realestate.in_region(${DAMASCUS}) AS damascus,
         realestate.in_region(${BEIRUT}) AS beirut,
         realestate.admin_area_at(${DAMASCUS}) AS area`,
    );
    expect(rows[0]).toMatchObject({ areas: 149, damascus: true, beirut: false });
    expect(rows[0].area).toMatch(/^(N\d{4}|SY01\d{4})$/);
  });

  it("raises outside_region in a form the API passes on", async () => {
    await me("alice");
    const insert = (point: string) =>
      db.query(
        `INSERT INTO realestate.building_units
           (id, building_source_id, location, subtype, created_by, updated_by)
         VALUES (gen_random_uuid(), 'osm:1', ${point}, 'apartment', 'alice', 'alice')`,
      );
    await expect(insert(DAMASCUS)).resolves.toEqual([]);
    const error = await insert(BEIRUT).catch((e: unknown) => e);
    expect(triggerError(error)).toBe("outside_region");
  });
});
