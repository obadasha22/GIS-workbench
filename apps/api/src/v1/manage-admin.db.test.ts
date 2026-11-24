import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  agencySchema,
  fxRateSchema,
  ownerNameViewSchema,
  pageOf,
  settingSchema,
  teamContactSchema,
  userSchema,
} from "@damascus/shared";
import { pgDb, testDbPool } from "../testing/pg-db";
import { SAMPLE_SYP_PER_USD, seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";
import { damascusToday } from "./manage-admin";

// The admin routes (users, roles, agencies, owner-names log, exchange rate) against the shared
// sample data in the local PostGIS (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = testDbPool(url);
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? { sub: header.slice(7), name: null, email: null, emailVerified: true }
    : null;
const routes = v1Routes({ db: () => pgDb(pool), verify, legacyRoutes: true });

const CLIENT = "sample-member-1";
const AGENT = "sample-agent-1";
const ADMIN = "sample-admin-1";
const OTHER_ADMIN = "test-admin-2";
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
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as unknown) : null };
}
const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const AGENCY = id(801);
const userPage = pageOf(userSchema);
const viewPage = pageOf(ownerNameViewSchema);

beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query(
    `INSERT INTO realestate.users (id, role, status, display_name, phone, created_at)
     VALUES ($1, 'admin', 'active', 'مدير الاختبار', '+963110000777', now() + interval '1 s')`,
    [OTHER_ADMIN],
  );
});
afterAll(async () => {
  await pool.end();
});

describe("GET /manage/users", () => {
  const ids = async (query: string) => {
    const { status, body } = await call(ADMIN, "GET", `/manage/users${query}`);
    expect(status).toBe(200);
    return userPage.parse(body).items.map((u) => u.id);
  };

  it("pages every user, newest first", async () => {
    const page = userPage.parse((await call(ADMIN, "GET", "/manage/users")).body);
    expect([page.total, page.page, page.pageSize]).toEqual([8, 1, 50]);
    expect(page.items[0]!.id).toBe(OTHER_ADMIN);
    expect(page.items.find((u) => u.id === AGENT)).toMatchObject({
      role: "agent",
      agencyId: AGENCY,
    });
    const second = userPage.parse((await call(ADMIN, "GET", "/manage/users?page=2")).body);
    expect([second.total, second.items]).toEqual([8, []]);
  });

  it("filters by role and by the words of the name, id or phone", async () => {
    expect(await ids("?role=admin")).toEqual([OTHER_ADMIN, ADMIN]);
    expect(await ids("?role=member")).toEqual([CLIENT]);
    expect(await ids(`?q=${encodeURIComponent("الاختبار")}`)).toEqual([OTHER_ADMIN]);
    expect(await ids("?q=sample%20AGENT")).toEqual([AGENT]);
    expect(await ids("?q=963110000777")).toEqual([OTHER_ADMIN]);
    expect(await ids("?role=member&q=admin")).toEqual([]);
  });
});

describe("PUT /manage/users/:id/access", () => {
  const ACCESS = {
    role: "agent",
    status: "active",
    agencyId: AGENCY,
    agentVerified: true,
    version: 1,
  };

  it("makes a member an agent of an agency and logs a user event", async () => {
    const { status, body } = await call(ADMIN, "PUT", `/manage/users/${CLIENT}/access`, ACCESS);
    expect(status).toBe(200);
    expect(userSchema.parse(body)).toMatchObject({
      id: CLIENT,
      role: "agent",
      status: "active",
      agencyId: AGENCY,
      agentVerified: true,
      version: 2,
    });
    expect(userSchema.parse((await call(CLIENT, "GET", "/me")).body).role).toBe("agent");
    const { rows } = await pool.query(
      `SELECT kind, from_role, to_role, from_status, to_status, reason, actor_id
       FROM realestate.user_events WHERE user_id = $1`,
      [CLIENT],
    );
    expect(rows).toEqual([
      {
        kind: "access_changed",
        from_role: "member",
        to_role: "agent",
        from_status: "active",
        to_status: "active",
        reason: null,
        actor_id: ADMIN,
      },
    ]);
  });

  it("lets another admin change an admin and refuses self-change", async () => {
    const selfRes = await call(ADMIN, "PUT", `/manage/users/${ADMIN}/access`, {
      ...ACCESS,
      role: "admin",
      agencyId: null,
      agentVerified: false,
    });
    expect(selfRes.status).toBe(403);
    expect(selfRes.body).toEqual({ error: "self_review" });

    const { status, body } = await call(OTHER_ADMIN, "PUT", `/manage/users/${ADMIN}/access`, {
      role: "supervisor",
      status: "active",
      agencyId: null,
      agentVerified: false,
      version: 1,
    });
    expect([status, (body as { role: string }).role]).toEqual([200, "supervisor"]);
    // Now a supervisor, the former admin is refused here.
    expect((await call(ADMIN, "GET", "/manage/users")).status).toBe(403);
  });

  it("refuses a stale version, a missing user and a missing agency", async () => {
    expect(
      await call(ADMIN, "PUT", `/manage/users/${CLIENT}/access`, { ...ACCESS, version: 2 }),
    ).toEqual({ status: 409, body: { error: "conflict" } });
    expect(await call(ADMIN, "PUT", "/manage/users/nobody/access", ACCESS)).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    expect(
      await call(ADMIN, "PUT", `/manage/users/${CLIENT}/access`, { ...ACCESS, agencyId: uuid(9) }),
    ).toEqual({ status: 400, body: { error: "invalid_input" } });
    const { rows } = await pool.query("SELECT role, version FROM realestate.users WHERE id = $1", [
      CLIENT,
    ]);
    expect(rows).toEqual([{ role: "member", version: 1 }]);
  });
});

describe("PUT /manage/agencies/:id", () => {
  const INPUT = {
    name: { ar: "مكتب جديد", en: "New agency" },
    licenseNo: "LIC-2",
    phone: "+963110000020",
    verified: false,
    version: 0,
  };
  const history = async (agencyId: string) =>
    (
      await pool.query(
        `SELECT version, snapshot, actor_id FROM realestate.history
         WHERE entity_type = 'agency' AND entity_id = $1 ORDER BY version`,
        [agencyId],
      )
    ).rows;

  it("creates and edits an agency, with a history row per version", async () => {
    const created = await call(ADMIN, "PUT", `/manage/agencies/${uuid(1)}`, INPUT);
    expect(created.status).toBe(200);
    expect(agencySchema.parse(created.body)).toMatchObject({
      id: uuid(1),
      name: INPUT.name,
      version: 1,
      createdBy: ADMIN,
    });
    const edited = await call(OTHER_ADMIN, "PUT", `/manage/agencies/${uuid(1)}`, {
      ...INPUT,
      name: { ar: "مكتب جديد" },
      verified: true,
      version: 1,
    });
    expect(edited.status).toBe(200);
    const agency = agencySchema.parse(edited.body);
    expect(agency).toMatchObject({ name: { ar: "مكتب جديد" }, verified: true, version: 2 });
    expect(agency.updatedBy).toBe(OTHER_ADMIN);
    const rows = await history(uuid(1));
    expect(rows.map((r) => [r.version, r.actor_id])).toEqual([
      [1, ADMIN],
      [2, OTHER_ADMIN],
    ]);
    expect(rows[1]!.snapshot).toEqual(edited.body);
  });

  it("refuses a stale version, a taken id and a missing agency", async () => {
    expect(
      await call(ADMIN, "PUT", `/manage/agencies/${AGENCY}`, { ...INPUT, version: 2 }),
    ).toEqual({ status: 409, body: { error: "conflict" } });
    expect(await call(ADMIN, "PUT", `/manage/agencies/${AGENCY}`, INPUT)).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
    expect(
      await call(ADMIN, "PUT", `/manage/agencies/${uuid(2)}`, { ...INPUT, version: 1 }),
    ).toEqual({ status: 404, body: { error: "not_found" } });
    expect(await history(AGENCY)).toEqual([]);
  });
});

describe("GET /manage/owner-views", () => {
  beforeEach(async () => {
    const view = (viewer: string, parcel: string, days: number) =>
      pool.query(
        `INSERT INTO realestate.owner_name_views (viewer_id, parcel_id, party_ids, reason, viewed_at)
         VALUES ($1, $2, ARRAY[$3::uuid], 'buying', now() - make_interval(days => $4))`,
        [viewer, parcel, id(701), days],
      );
    await view(CLIENT, id(101), 3);
    await view(CLIENT, id(102), 1);
    await view(AGENT, id(101), 2);
  });
  const views = async (query: string) => {
    const { status, body } = await call(ADMIN, "GET", `/manage/owner-views${query}`);
    expect(status).toBe(200);
    return viewPage.parse(body);
  };

  it("pages the log newest first and filters by parcel and viewer", async () => {
    const all = await views("");
    expect(all.total).toBe(3);
    expect(all.items.map((v) => [v.viewerId, v.parcelId])).toEqual([
      [CLIENT, id(102)],
      [AGENT, id(101)],
      [CLIENT, id(101)],
    ]);
    expect(all.items[0]).toMatchObject({ partyIds: [id(701)], reason: "buying" });
    expect((await views(`?parcelId=${id(101)}`)).items.map((v) => v.viewerId)).toEqual([
      AGENT,
      CLIENT,
    ]);
    expect((await views(`?viewerId=${CLIENT}&parcelId=${id(101)}`)).total).toBe(1);
    expect((await views("?viewerId=nobody")).items).toEqual([]);
  });
});

describe("PUT /manage/fx-rates/:day", () => {
  const prices = async () =>
    (
      await pool.query<{ id: string; price_usd: string | null; version: number }>(
        `SELECT id, price_usd, version FROM realestate.listings
         WHERE id = ANY($1::uuid[]) ORDER BY id`,
        [[id(501), id(502), id(504)]],
      )
    ).rows.map((r) => [r.id, r.price_usd === null ? null : Number(r.price_usd), r.version]);

  it("stores the day and refreshes every SYP price from the latest day", async () => {
    expect(await prices()).toEqual([
      [id(501), 95000, 1],
      [id(502), Math.round(2_500_000 / SAMPLE_SYP_PER_USD), 1],
      [id(504), Math.round(6_000_000 / SAMPLE_SYP_PER_USD), 1],
    ]);
    const { status, body } = await call(ADMIN, "PUT", "/manage/fx-rates/2026-10-28", {
      sypPerUsd: 15000.5,
    });
    expect(status).toBe(200);
    expect(fxRateSchema.parse(body)).toMatchObject({
      day: "2026-10-28",
      sypPerUsd: 15000.5,
      setBy: ADMIN,
    });
    // Derived: no new version, no history.
    expect(await prices()).toEqual([
      [id(501), 95000, 1],
      [id(502), Math.round(2_500_000 / 15000.5), 1],
      [id(504), Math.round(6_000_000 / 15000.5), 1],
    ]);
    expect((await pool.query("SELECT 1 FROM realestate.history")).rows).toEqual([]);
  });

  it("corrects a day, and an older day leaves the prices on the latest", async () => {
    await call(ADMIN, "PUT", "/manage/fx-rates/2026-10-28", { sypPerUsd: 15000 });
    const corrected = await call(OTHER_ADMIN, "PUT", "/manage/fx-rates/2026-10-28", {
      sypPerUsd: 14000,
    });
    expect(corrected.body).toMatchObject({ sypPerUsd: 14000, setBy: OTHER_ADMIN });
    const older = await call(ADMIN, "PUT", "/manage/fx-rates/2026-10-01", { sypPerUsd: 9000 });
    expect(older.status).toBe(200);
    expect((await prices())[1]).toEqual([id(502), Math.round(2_500_000 / 14000), 1]);
    const { rows } = await pool.query(
      "SELECT to_char(day, 'YYYY-MM-DD') AS day, syp_per_usd::float8 AS rate FROM realestate.fx_rates ORDER BY day",
    );
    expect(rows).toEqual([
      { day: "2026-10-01", rate: 9000 },
      { day: "2026-10-20", rate: SAMPLE_SYP_PER_USD },
      { day: "2026-10-28", rate: 14000 },
    ]);
  });

  it("accepts today in Damascus and refuses a rate that rounds to zero", async () => {
    const today = damascusToday();
    expect(
      (await call(ADMIN, "PUT", `/manage/fx-rates/${today}`, { sypPerUsd: 13500 })).status,
    ).toBe(200);
    expect(await call(ADMIN, "PUT", "/manage/fx-rates/2026-10-27", { sypPerUsd: 0.00001 })).toEqual(
      { status: 400, body: { error: "invalid_input" } },
    );
  });
});

describe("team contact settings", () => {
  const contact = async () => {
    const res = await routes.request(
      "/settings/contact",
      { headers: { Authorization: `Bearer ${CLIENT}` } },
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("X-Client-Cache-Control")).toBeNull();
    return teamContactSchema.parse(await res.json());
  };

  it("starts empty, then stores, edits and clears a number with history", async () => {
    expect(await contact()).toEqual({ phone: null, whatsapp: null });
    expect((await call(ADMIN, "GET", "/manage/settings")).body).toEqual({ settings: [] });

    const first = await call(ADMIN, "PUT", "/manage/settings/team_phone", {
      value: "+963110000100",
      version: 0,
    });
    expect(first.status).toBe(200);
    expect(settingSchema.parse(first.body)).toMatchObject({
      key: "team_phone",
      value: "+963110000100",
      version: 1,
      updatedBy: ADMIN,
    });
    const edited = await call(OTHER_ADMIN, "PUT", "/manage/settings/team_phone", {
      value: "+963110000200",
      version: 1,
    });
    expect(edited.body).toMatchObject({ value: "+963110000200", version: 2 });
    await call(ADMIN, "PUT", "/manage/settings/team_whatsapp", {
      value: "+963930000300",
      version: 0,
    });
    expect(await contact()).toEqual({ phone: "+963110000200", whatsapp: "+963930000300" });

    const cleared = await call(ADMIN, "PUT", "/manage/settings/team_phone", {
      value: null,
      version: 2,
    });
    expect(cleared.body).toMatchObject({ value: null, version: 3 });
    const { rows } = await pool.query(
      `SELECT version, actor_id FROM realestate.history WHERE entity_type = 'setting'
       ORDER BY created_at, version`,
    );
    expect(rows.map((r) => r.version)).toEqual([1, 2, 1, 3]);
    const listed = await call(ADMIN, "GET", "/manage/settings");
    expect((listed.body as { settings: { key: string }[] }).settings.map((x) => x.key)).toEqual([
      "team_phone",
      "team_whatsapp",
    ]);
  });

  it("refuses stale versions, unknown keys, bad numbers and non-admins", async () => {
    await call(ADMIN, "PUT", "/manage/settings/team_phone", { value: "+963110000100", version: 0 });
    for (const version of [0, 2]) {
      const stale = await call(ADMIN, "PUT", "/manage/settings/team_phone", {
        value: "+963110000999",
        version,
      });
      expect([stale.status, stale.body]).toEqual([409, { error: "conflict" }]);
    }
    for (const [key, value] of [
      ["team_email", "+963110000100"],
      ["team_phone", "0933"],
    ]) {
      const bad = await call(ADMIN, "PUT", `/manage/settings/${key}`, { value, version: 0 });
      expect([bad.status, bad.body], key).toEqual([400, { error: "invalid_input" }]);
    }
    for (const user of [CLIENT, AGENT]) {
      const denied = await call(user, "PUT", "/manage/settings/team_whatsapp", {
        value: "+963930000300",
        version: 0,
      });
      expect(denied.status).toBe(403);
      expect((await call(user, "GET", "/manage/settings")).status).toBe(403);
    }
  });
});
