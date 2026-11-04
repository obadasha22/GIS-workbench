import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  accessPackageSchema,
  FULL_ACCESS,
  listingQueryToParams,
  listingSearchResultSchema,
  myAccessSchema,
  userAccessSchema,
  type AccessRules,
  type ListingSearchQueryInput,
} from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";

// Client access packages (migration 011) against the local PostGIS: the rules a supervisor
// sets decide what a client finds, counts, opens, prices and contacts.
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? {
        sub: header.slice(7),
        name: null,
        email: `${header.slice(7)}@example.org`,
        emailVerified: true,
      }
    : null;
const routes = v1Routes({ db: () => pgDb(pool), verify });

const MEMBER = "sample-member-1";
const AGENT = "sample-agent-1";
const SUPERVISOR = "sample-supervisor-1";
const NEWCOMER = "test-newcomer-1";
async function call(user: string, method: string, path: string, body?: unknown) {
  const res = await routes.request(
    path,
    {
      method,
      headers: { Authorization: `Bearer ${user}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as unknown) : null };
}
const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const short = (items: { id: string }[]) => items.map((item) => Number(item.id.slice(-3))).sort();
async function search(user: string, query: ListingSearchQueryInput = {}) {
  const res = await call(user, "GET", `/listings/search?${listingQueryToParams(query)}`);
  expect(res.status).toBe(200);
  return listingSearchResultSchema.parse(res.body);
}

const HOMES: AccessRules = {
  categories: ["residential"],
  subtypes: [],
  blockedSubtypes: [],
  dealTypes: ["sale"],
  teamLayers: [],
  contact: false,
  prices: false,
};
async function createPackage(rules: AccessRules, isDefault = false) {
  const res = await call(SUPERVISOR, "POST", "/manage/access-packages", {
    name: { ar: "بيوت للبيع", en: "Homes for sale" },
    rules,
    isDefault,
    version: 0,
  });
  expect(res.status).toBe(201);
  return accessPackageSchema.parse(res.body);
}
async function memberVersion(user = MEMBER) {
  const { rows } = await pool.query("SELECT version FROM realestate.users WHERE id = $1", [user]);
  return rows[0].version as number;
}
async function assign(body: Record<string, unknown>, user = MEMBER) {
  return call(SUPERVISOR, "PUT", `/manage/users/${user}/client-access`, {
    packageId: null,
    overrides: null,
    until: null,
    version: await memberVersion(user),
    ...body,
  });
}

beforeEach(async () => {
  await seedFixtures(pool);
  // Back to the migration's state: one default package, "Everything".
  await pool.query("DELETE FROM realestate.access_packages");
  await pool.query(
    `INSERT INTO realestate.access_packages (name_ar, name_en, rules, is_default, created_by,
       updated_by) VALUES ('كل شيء', 'Everything', $1, true, 'system', 'system')`,
    [JSON.stringify(FULL_ACCESS)],
  );
});
afterAll(() => pool.end());

describe("client access", () => {
  it("leaves every client unrestricted under the seeded default", async () => {
    expect(short((await search(MEMBER)).items)).toEqual([501, 502, 503, 504, 506, 507]);
    const me = myAccessSchema.parse((await call(MEMBER, "GET", "/me/access")).body);
    expect(me).toEqual({ restricted: false, rules: FULL_ACCESS, until: null });
  });

  it("hides what a package leaves out from the list, counts, pins and pages", async () => {
    const homes = await createPackage(HOMES);
    expect((await assign({ packageId: homes.id })).status).toBe(200);

    const result = await search(MEMBER);
    expect(short(result.items)).toEqual([501]);
    expect(result.total).toBe(1);
    expect(result.facets.category).toEqual({ residential: 1 });
    expect(result.facets.dealType).toEqual({ sale: 1 });
    // No prices: none on the cards, no price buckets, and a price filter is ignored.
    expect(result.items[0]!.price).toBeNull();
    expect(result.facets.price).toEqual([]);
    expect(short((await search(MEMBER, { priceMin: 1e9, sort: "price_desc" })).items)).toEqual([
      501,
    ]);

    const pins = await call(MEMBER, "GET", "/listings/pins");
    expect((pins.body as { pins: { id: string; price: unknown }[] }).pins).toEqual([
      expect.objectContaining({ id: id(501), price: null }),
    ]);
    expect((await call(MEMBER, "GET", `/listings/${id(502)}`)).status).toBe(404);
    expect((await call(MEMBER, "GET", `/projects/${id(601)}`)).status).toBe(404);
    const page = await call(MEMBER, "GET", `/listings/${id(501)}`);
    expect(page.status).toBe(200);
    expect(page.body).toMatchObject({ price: null, contactName: "", contactWhatsapp: false });
    // Contact off: no reveal, and nothing logged.
    expect(await call(MEMBER, "POST", `/listings/${id(501)}/contact`)).toEqual({
      status: 403,
      body: { error: "access_denied" },
    });

    const me = myAccessSchema.parse((await call(MEMBER, "GET", "/me/access")).body);
    expect(me.restricted).toBe(true);
    expect(me.rules.categories).toEqual(["residential"]);
    // Agents and staff are never limited.
    expect(short((await search(AGENT)).items)).toEqual([501, 502, 503, 504, 506, 507]);
  });

  it("applies one person's overrides on top of the package", async () => {
    const homes = await createPackage(HOMES);
    const res = await assign({
      packageId: homes.id,
      overrides: {
        dealTypes: "all",
        blockedSubtypes: ["apartment"],
        subtypes: ["shop"],
        prices: true,
      },
    });
    expect(res.status).toBe(200);
    const access = userAccessSchema.parse(
      Object.fromEntries(Object.entries(res.body as object).filter(([k]) => k !== "version")),
    );
    expect(access.effective).toMatchObject({ dealTypes: "all", prices: true, contact: false });
    const result = await search(MEMBER);
    expect(short(result.items)).toEqual([504]);
    expect(result.items[0]!.price).not.toBeNull();
  });

  it("falls back to the default package after the end date", async () => {
    const homes = await createPackage(HOMES);
    await assign({ packageId: homes.id, until: "2020-01-31" });
    expect((await search(MEMBER)).total).toBe(6);
    const read = await call(SUPERVISOR, "GET", `/manage/users/${MEMBER}/client-access`);
    expect(read.body).toMatchObject({ expired: true, effective: FULL_ACCESS, until: "2020-01-31" });
  });

  it("follows the default package, which can move but never disappear", async () => {
    const list = await call(SUPERVISOR, "GET", "/manage/access-packages");
    const [everything] = (list.body as { packages: { id: string; version: number }[] }).packages;
    const homes = await createPackage(HOMES, true);
    expect(homes.isDefault).toBe(true);
    // A client without a package follows the new default.
    expect(short((await search(MEMBER)).items)).toEqual([501]);

    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM realestate.access_packages WHERE is_default",
    );
    expect(rows[0].n).toBe(1);
    expect(
      await call(SUPERVISOR, "PUT", `/manage/access-packages/${homes.id}`, {
        name: { ar: "بيوت" },
        rules: HOMES,
        isDefault: false,
        version: homes.version,
      }),
    ).toEqual({ status: 409, body: { error: "default_required" } });
    expect(
      await call(SUPERVISOR, "DELETE", `/manage/access-packages/${homes.id}?version=1`),
    ).toEqual({ status: 409, body: { error: "default_required" } });

    // The old default can go once no one is assigned to it.
    await assign({ packageId: everything!.id });
    const stale = (await call(SUPERVISOR, "GET", "/manage/access-packages")).body as {
      packages: { id: string; version: number; users: number }[];
    };
    const old = stale.packages.find((p) => p.id === everything!.id)!;
    expect(old.users).toBe(1);
    expect(
      await call(SUPERVISOR, "DELETE", `/manage/access-packages/${old.id}?version=${old.version}`),
    ).toEqual({ status: 409, body: { error: "package_in_use" } });
    await assign({ packageId: null });
    const gone = await call(
      SUPERVISOR,
      "DELETE",
      `/manage/access-packages/${old.id}?version=${old.version}`,
    );
    expect(gone.status).toBe(204);
    const history = await pool.query(
      `SELECT version, snapshot->>'deleted' AS deleted FROM realestate.history
       WHERE entity_type = 'access_package' AND entity_id = $1 ORDER BY version`,
      [homes.id],
    );
    expect(history.rows).toEqual([{ version: 1, deleted: null }]);
  });

  it("is set by supervisors, for clients only", async () => {
    expect((await call(MEMBER, "GET", "/manage/access-packages")).status).toBe(403);
    expect(await assign({}, AGENT)).toEqual({ status: 409, body: { error: "not_a_client" } });
    expect(await assign({ packageId: "20000000-0000-4000-8000-0000000000aa" })).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    expect((await assign({ version: 99 })).status).toBe(409);
    const homes = await createPackage(HOMES);
    await assign({ packageId: homes.id });
    const { rows } = await pool.query(
      `SELECT kind, access->>'packageId' AS package FROM realestate.user_events
       WHERE user_id = $1 ORDER BY id`,
      [MEMBER],
    );
    expect(rows.at(-1)).toEqual({ kind: "access_changed", package: homes.id });
  });

  it("gives a new client their package when the request is approved", async () => {
    const homes = await createPackage(HOMES);
    expect((await call(NEWCOMER, "GET", "/me")).status).toBe(200);
    const request = await call(NEWCOMER, "POST", "/access-requests", {
      kind: "member",
      displayName: "Sample Newcomer",
      phone: "+963110000123",
      reason: "I am looking for land in Damascus.",
    });
    expect(request.status).toBe(201);
    const { id: requestId, version } = request.body as { id: string; version: number };
    const decide = (body: Record<string, unknown>) =>
      call(SUPERVISOR, "POST", `/manage/access-requests/${requestId}/decision`, {
        decision: "approve",
        version,
        ...body,
      });
    const access = { packageId: homes.id, overrides: { prices: true }, until: "2099-12-31" };
    expect((await decide({ role: "agent", access })).status).toBe(400);
    expect((await decide({ role: "member", access })).status).toBe(200);
    const { rows } = await pool.query(
      `SELECT package_id, access_overrides, to_char(access_until, 'YYYY-MM-DD') AS until
       FROM realestate.users WHERE id = $1`,
      [NEWCOMER],
    );
    expect(rows[0]).toEqual({
      package_id: homes.id,
      access_overrides: { prices: true },
      until: "2099-12-31",
    });
    const result = await search(NEWCOMER);
    expect(short(result.items)).toEqual([501]);
    expect(result.items[0]!.price).not.toBeNull();
  });
});
