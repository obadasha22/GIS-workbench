import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import parcelsFile from "@damascus/shared/fixtures/parcels.json";
import {
  foldName,
  historySchema,
  parcelOwnersSchema,
  parcelSchema,
  partySchema,
  rightSchema,
} from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";
import { foldSql } from "./manage-rights";

// The back-office parcel, right, party and history routes, and the owners route, against the
// shared sample data in the local PostGIS (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? { sub: header.slice(7), name: null, email: null, emailVerified: true }
    : null;
const routes = v1Routes({ db: () => pgDb(pool), verify, legacyRoutes: true });

const CLIENT = "sample-member-1";
const AGENT = "sample-agent-1";
const EDITOR = "sample-editor-1";
const OTHER_EDITOR = "test-editor-2";
const SUPERVISOR = "sample-supervisor-1";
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
const count = async (sql: string, params: unknown[] = []) =>
  (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, params)).rows[0]!.n;
const history = (entityType: string, entityId: string) =>
  pool.query<{ version: number; snapshot: Record<string, unknown>; actor_id: string }>(
    `SELECT version, snapshot, actor_id FROM realestate.history
     WHERE entity_type = $1 AND entity_id = $2 ORDER BY version`,
    [entityType, entityId],
  );
const events = (entityId: string) =>
  pool.query(
    `SELECT from_status, to_status, actor_id, note FROM realestate.status_events
     WHERE entity_type = 'parcel' AND entity_id = $1 ORDER BY id`,
    [entityId],
  );

/** A sample parcel as the back office would send it. */
function inputOf(n: number, version = 1, changes: Record<string, unknown> = {}) {
  const parcel = parcelsFile.parcels.find((p) => p.id === id(n))!;
  const {
    id: _id,
    version: _version,
    createdAt,
    updatedAt,
    createdBy,
    updatedBy,
    status,
    areaMeasuredM2,
    adminArea,
    centroid,
    ...fields
  } = parcel;
  return { ...fields, ...changes, version };
}
const square = (w: number, s: number, e: number, n: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
});
// East of parcel 102, sharing its edge: about 21 m × 30 m.
const NEW_PARCEL = {
  geometry: square(36.2466739, 33.499, 36.2469, 33.4992695),
  cadastralZone: "المزة",
  parcelNumber: "9199",
  areaDeclaredM2: 600,
  approximate: true,
  source: "team_trace",
  confidence: "medium",
  sourceNote: null,
  legalClass: "mulk",
  landUse: "residential",
  zoning: "residential_zone",
  insideMasterPlan: true,
  maxFloors: 4,
  notes: "ملاحظة داخلية",
  version: 0,
};
const right = (changes: Record<string, unknown>) => ({
  parcelId: id(103),
  unitId: null,
  partyId: id(203),
  type: "ownership",
  shares: 1200,
  startDate: null,
  endDate: null,
  documentRef: null,
  note: null,
  verified: false,
  version: 0,
  ...changes,
});

beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query(
    `INSERT INTO realestate.users (id, role, status, display_name) VALUES ($1, 'editor', 'active', 'Entry 2')`,
    [OTHER_EDITOR],
  );
});
afterAll(async () => {
  await pool.end();
});

describe("PUT /manage/parcels/:id", () => {
  it("creates a draft with the measured area, centroid and area code", async () => {
    const created = await call(EDITOR, "PUT", `/manage/parcels/${uuid(1)}`, NEW_PARCEL);
    expect(created.status).toBe(200);
    const parcel = parcelSchema.parse(created.body);
    expect(parcel).toMatchObject({
      id: uuid(1),
      status: "draft",
      version: 1,
      createdBy: EDITOR,
      updatedBy: EDITOR,
      notes: "ملاحظة داخلية",
      adminArea: "N0064",
      geometry: NEW_PARCEL.geometry,
    });
    expect(parcel.areaMeasuredM2).toBeGreaterThan(600);
    expect(parcel.areaMeasuredM2).toBeLessThan(650);
    const { rows } = await history("parcel", uuid(1));
    expect(rows).toEqual([{ version: 1, snapshot: created.body, actor_id: EDITOR }]);
    // The id is taken now.
    const again = await call(EDITOR, "PUT", `/manage/parcels/${uuid(1)}`, NEW_PARCEL);
    expect(again).toEqual({ status: 409, body: { error: "conflict" } });
  });

  it("sends a data-entry edit of a published parcel back to review", async () => {
    const edit = inputOf(101, 1, { notes: "تحقق من الحدود" });
    const saved = await call(EDITOR, "PUT", `/manage/parcels/${id(101)}`, edit);
    expect(parcelSchema.parse(saved.body)).toMatchObject({
      status: "in_review",
      version: 2,
      notes: "تحقق من الحدود",
      updatedBy: EDITOR,
    });
    expect((await events(id(101))).rows).toEqual([
      { from_status: "published", to_status: "in_review", actor_id: EDITOR, note: null },
    ]);
    expect((await history("parcel", id(101))).rows.map((r) => r.version)).toEqual([2]);
    // Gone from the portal until approved.
    expect(
      (
        await routes.request(
          `/parcels/${id(101)}`,
          { headers: { Authorization: "Bearer sample-member-1" } },
          env,
        )
      ).status,
    ).toBe(404);
  });

  it("lets reviewers edit a published parcel without review", async () => {
    const saved = await call(SUPERVISOR, "PUT", `/manage/parcels/${id(102)}`, inputOf(102));
    expect(parcelSchema.parse(saved.body)).toMatchObject({ status: "published", version: 2 });
    expect(await count("realestate.status_events")).toBe(0);
  });

  it("refuses stale versions, missing and retired parcels", async () => {
    const stale = await call(EDITOR, "PUT", `/manage/parcels/${id(101)}`, inputOf(101, 2));
    expect(stale).toEqual({ status: 409, body: { error: "conflict" } });
    const missing = await call(EDITOR, "PUT", `/manage/parcels/${uuid(9)}`, inputOf(101));
    expect(missing).toEqual({ status: 404, body: { error: "not_found" } });
    await pool.query("UPDATE realestate.parcels SET status = 'retired' WHERE id = $1", [id(104)]);
    const retired = await call(EDITOR, "PUT", `/manage/parcels/${id(104)}`, inputOf(104));
    expect(retired).toEqual({ status: 409, body: { error: "invalid_transition" } });
    expect(await count("realestate.history")).toBe(0);
  });

  it("refuses shapes outside the region or over another parcel, and taken numbers", async () => {
    const put = (changes: Record<string, unknown>) =>
      call(EDITOR, "PUT", `/manage/parcels/${uuid(2)}`, { ...NEW_PARCEL, ...changes });
    expect(await put({ geometry: square(36.1, 32.7, 36.1003, 32.7003) })).toEqual({
      status: 422,
      body: { error: "outside_region" },
    });
    // Half over parcels 101 and 102.
    expect(await put({ geometry: square(36.2463, 33.499, 36.2466, 33.4992) })).toEqual({
      status: 422,
      body: { error: "parcel_overlap" },
    });
    expect(await put({ parcelNumber: "9101" })).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
    expect(await count("realestate.parcels WHERE id = $1", [uuid(2)])).toBe(0);
    expect(await count("realestate.history")).toBe(0);
  });
});

describe("GET /manage/parcels", () => {
  const list = async (query = "") => {
    const { status, body } = await call(EDITOR, "GET", `/manage/parcels${query}`);
    expect(status).toBe(200);
    const { parcels, truncated } = body as { parcels: unknown[]; truncated: boolean };
    expect(truncated).toBe(false);
    return parcels.map((p) => parcelSchema.parse(p));
  };

  it("shows every status with the staff fields, filtered by box and status", async () => {
    const all = await list();
    expect(all.map((p) => p.id)).toEqual([101, 102, 103, 104, 105, 106].map((n) => id(n)));
    expect(all.find((p) => p.id === id(104))).toMatchObject({ status: "in_review" });
    const inReview = await list("?status=in_review");
    expect(inReview.map((p) => p.id)).toEqual([id(104)]);
    const mezzeh = await list("?bbox=36.245,33.498,36.247,33.4995");
    expect(mezzeh.map((p) => p.id)).toEqual([id(101), id(102)]);
    expect(await list("?bbox=36.245,33.498,36.247,33.4995&status=draft")).toEqual([]);
  });

  it("reads one parcel at any status", async () => {
    const { status, body } = await call(EDITOR, "GET", `/manage/parcels/${id(104)}`);
    expect(status).toBe(200);
    expect(parcelSchema.parse(body)).toMatchObject({ id: id(104), status: "in_review" });
    expect(await call(EDITOR, "GET", `/manage/parcels/${uuid(9)}`)).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
  });
});

describe("POST /manage/parcels/:id/status", () => {
  const change = (user: string, parcelId: string, to: string, version: number, note?: string) =>
    call(user, "POST", `/manage/parcels/${parcelId}/status`, { to, version, note });

  it("follows the workflow: submit, publish, retire", async () => {
    await call(OTHER_EDITOR, "PUT", `/manage/parcels/${uuid(1)}`, NEW_PARCEL);
    const submitted = await change(OTHER_EDITOR, uuid(1), "in_review", 1);
    expect(parcelSchema.parse(submitted.body)).toMatchObject({ status: "in_review", version: 2 });
    expect(await change(EDITOR, uuid(1), "published", 2)).toEqual({
      status: 409,
      body: { error: "invalid_transition" },
    });
    const published = await change(SUPERVISOR, uuid(1), "published", 2);
    expect(parcelSchema.parse(published.body)).toMatchObject({
      status: "published",
      version: 3,
      updatedBy: SUPERVISOR,
    });
    expect(
      (
        await routes.request(
          `/parcels/${uuid(1)}`,
          { headers: { Authorization: "Bearer sample-member-1" } },
          env,
        )
      ).status,
    ).toBe(200);
    const retired = await change(SUPERVISOR, uuid(1), "retired", 3, "دمج مع القطعة 9102");
    expect(parcelSchema.parse(retired.body)).toMatchObject({ status: "retired", version: 4 });
    expect((await events(uuid(1))).rows).toEqual([
      { from_status: "draft", to_status: "in_review", actor_id: OTHER_EDITOR, note: null },
      { from_status: "in_review", to_status: "published", actor_id: SUPERVISOR, note: null },
      {
        from_status: "published",
        to_status: "retired",
        actor_id: SUPERVISOR,
        note: "دمج مع القطعة 9102",
      },
    ]);
    expect((await history("parcel", uuid(1))).rows.map((r) => r.version)).toEqual([1, 2, 3, 4]);
    // A retired parcel no longer blocks its shape or number.
    const replaced = await call(EDITOR, "PUT", `/manage/parcels/${uuid(2)}`, NEW_PARCEL);
    expect(replaced.status).toBe(200);
  });

  it("refuses self-approval by an author supervisor with self_review", async () => {
    await call(SUPERVISOR, "PUT", `/manage/parcels/${uuid(3)}`, NEW_PARCEL);
    await change(SUPERVISOR, uuid(3), "in_review", 1);
    const selfApprove = await change(SUPERVISOR, uuid(3), "published", 2);
    expect(selfApprove).toEqual({ status: 403, body: { error: "self_review" } });
  });

  it("asks a reason to send back someone else's parcel", async () => {
    expect(await change(SUPERVISOR, id(104), "draft", 1)).toEqual({
      status: 400,
      body: { error: "invalid_input" },
    });
    const returned = await change(SUPERVISOR, id(104), "draft", 1, "ارسم الحدود من الدرون");
    expect(parcelSchema.parse(returned.body)).toMatchObject({ status: "draft", version: 2 });
    // Its author resubmits and takes it back without a note.
    expect((await change(EDITOR, id(104), "in_review", 2)).status).toBe(200);
    expect((await change(EDITOR, id(104), "draft", 3)).status).toBe(200);
    expect((await events(id(104))).rows.map((r) => r.note)).toEqual([
      "ارسم الحدود من الدرون",
      null,
      null,
    ]);
  });

  it("refuses stale versions, missing parcels and moves out of retired", async () => {
    expect(await change(SUPERVISOR, id(104), "published", 2)).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
    expect(await change(SUPERVISOR, uuid(9), "published", 1)).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    expect((await change(SUPERVISOR, id(105), "retired", 1)).status).toBe(200);
    expect(await change(SUPERVISOR, id(105), "published", 2)).toEqual({
      status: 409,
      body: { error: "invalid_transition" },
    });
    expect(await count("realestate.status_events")).toBe(1);
  });
});

describe("rights", () => {
  const put = (rightId: string, body: unknown, user = EDITOR) =>
    call(user, "PUT", `/manage/rights/${rightId}`, body);
  const rightsOf = async (parcelId: string) => {
    const { status, body } = await call(EDITOR, "GET", `/manage/parcels/${parcelId}/rights`);
    expect(status).toBe(200);
    const { rights, parties } = body as { rights: unknown[]; parties: unknown[] };
    return {
      rights: rights.map((r) => rightSchema.parse(r)),
      parties: parties.map((p) => partySchema.parse(p)),
    };
  };

  it("reads a parcel's rights with their parties", async () => {
    const { rights, parties } = await rightsOf(id(101));
    expect(rights.map((r) => r.id)).toEqual([301, 302, 303].map((n) => id(n)));
    expect(rights[2]).toMatchObject({ type: "mortgage", shares: null, endDate: "2030-03-01" });
    expect(parties.map((p) => p.id)).toEqual([201, 202, 208].map((n) => id(n)));
    expect(await call(EDITOR, "GET", `/manage/parcels/${uuid(9)}/rights`)).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
  });

  it("creates and edits rights, keeping ownership within 2400 shares", async () => {
    const created = await put(uuid(21), right({}));
    expect(rightSchema.parse(created.body)).toMatchObject({
      id: uuid(21),
      version: 1,
      parcelId: id(103),
      shares: 1200,
      createdBy: EDITOR,
    });
    expect((await history("right", uuid(21))).rows).toEqual([
      { version: 1, snapshot: created.body, actor_id: EDITOR },
    ]);
    const over = await put(uuid(22), right({ partyId: id(204), shares: 1300 }));
    expect(over).toEqual({ status: 422, body: { error: "shares_exceeded" } });
    expect((await put(uuid(22), right({ partyId: id(204) }))).status).toBe(200);
    // Moving shares between owners of parcel 101: lower one, then raise the other.
    const lowered = await put(
      id(301),
      right({ parcelId: id(101), partyId: id(201), shares: 1000, version: 1 }),
    );
    expect(rightSchema.parse(lowered.body)).toMatchObject({ version: 2, shares: 1000 });
    expect(
      (await put(id(302), right({ parcelId: id(101), partyId: id(202), shares: 1400, version: 1 })))
        .status,
    ).toBe(200);
    const stale = await put(id(301), right({ parcelId: id(101), partyId: id(201), version: 1 }));
    expect(stale).toEqual({ status: 409, body: { error: "conflict" } });
  });

  it("frees the shares of ended and deleted rights", async () => {
    const extra = right({ parcelId: id(102), partyId: id(201), shares: 600 });
    expect(await put(uuid(23), extra)).toEqual({ status: 422, body: { error: "shares_exceeded" } });
    const ended = right({
      parcelId: id(102),
      partyId: id(204),
      shares: 2400,
      endDate: "2026-01-01",
      version: 1,
    });
    expect((await put(id(304), ended)).status).toBe(200);
    expect((await put(uuid(23), extra)).status).toBe(200);

    expect(await call(EDITOR, "DELETE", `/manage/rights/${id(301)}`)).toEqual({
      status: 204,
      body: null,
    });
    expect((await rightsOf(id(101))).rights.map((r) => r.id)).toEqual([id(302), id(303)]);
    const { rows } = await history("right", id(301));
    expect(rows.map((r) => r.version)).toEqual([2]);
    expect(rows[0]!.snapshot).toMatchObject({ id: id(301), version: 2, updatedBy: EDITOR });
    expect(rows[0]!.snapshot.deletedAt).toEqual(expect.any(String));
    // Deleting again answers 204; a deleted right is not edited.
    expect((await call(EDITOR, "DELETE", `/manage/rights/${id(301)}`)).status).toBe(204);
    expect(await call(EDITOR, "DELETE", `/manage/rights/${uuid(99)}`)).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    expect(await put(id(301), right({ parcelId: id(101), partyId: id(201), version: 2 }))).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    expect((await put(uuid(24), right({ parcelId: id(101), partyId: id(204) }))).status).toBe(200);
  });

  it("checks the unit, party and parcel a right names", async () => {
    // Unit 403 lies on parcel 106, which holds all its shares.
    expect(await put(uuid(25), right({ parcelId: id(101), unitId: id(403) }))).toEqual({
      status: 400,
      body: { error: "invalid_input" },
    });
    expect(await put(uuid(25), right({ parcelId: id(106), unitId: id(403), shares: 1 }))).toEqual({
      status: 422,
      body: { error: "shares_exceeded" },
    });
    expect(await put(uuid(25), right({ partyId: uuid(98) }))).toEqual({
      status: 400,
      body: { error: "invalid_input" },
    });
    expect(await put(uuid(25), right({ parcelId: uuid(97) }))).toEqual({
      status: 400,
      body: { error: "invalid_input" },
    });
    await pool.query("UPDATE realestate.parties SET deleted_at = now() WHERE id = $1", [id(205)]);
    expect(await put(uuid(25), right({ partyId: id(205) }))).toEqual({
      status: 400,
      body: { error: "invalid_input" },
    });
    expect(await count("realestate.rights WHERE id = $1", [uuid(25)])).toBe(0);
    expect(await count("realestate.history")).toBe(0);
  });
});

describe("parties", () => {
  const search = async (q?: string) => {
    const path = q === undefined ? "/manage/parties" : `/manage/parties?q=${encodeURIComponent(q)}`;
    const { status, body } = await call(EDITOR, "GET", path);
    expect(status).toBe(200);
    return (body as { parties: unknown[] }).parties.map((p) => partySchema.parse(p));
  };
  const ids = (parties: { id: string }[]) => parties.map((p) => p.id).sort();

  it("folds text like foldName", async () => {
    const samples = [
      "أحمد الإبراهيمي",
      "مُحَمَّد ـ مؤسسة",
      "ٱلوقف ی ک ى ة ء",
      "رقم ٠١٢٣٤٥٦٧٨٩ ۰۱۲۳۴۵۶۷۸۹",
      "Café ÜNAL-SAMPLE 0003",
    ];
    for (const text of samples) {
      const { rows } = await pool.query<{ folded: string }>(
        `SELECT ${foldSql("$1::text")} AS folded`,
        [text],
      );
      expect(rows[0]!.folded, text).toBe(foldName(text));
    }
  });

  it("finds parties by every word of the name or register number", async () => {
    expect(ids(await search("مالك"))).toEqual([201, 202, 203].map((n) => id(n)));
    expect(ids(await search("SAMPLE-0003"))).toEqual([id(208)]);
    expect(ids(await search("٠٠٠٣"))).toEqual([id(208)]);
    expect(ids(await search("sample company"))).toEqual([id(204)]);
    await call(EDITOR, "PUT", `/manage/parties/${uuid(31)}`, {
      kind: "person",
      name: { ar: "أحمد الإبراهيمي" },
      version: 0,
    });
    expect(ids(await search("احمد ابراهيمي"))).toEqual([uuid(31)]);
    // Newest first, without the deleted.
    await pool.query("UPDATE realestate.parties SET deleted_at = now() WHERE id = $1", [id(201)]);
    expect((await search()).map((p) => p.id).slice(0, 1)).toEqual([uuid(31)]);
    expect(ids(await search("مالك"))).toEqual([202, 203].map((n) => id(n)));
  });

  it("answers at most 50", async () => {
    await pool.query(
      `INSERT INTO realestate.parties (id, kind, name_ar, created_by, updated_by)
       SELECT gen_random_uuid(), 'person', 'طرف ' || n, $1, $1 FROM generate_series(1, 60) n`,
      [EDITOR],
    );
    expect(await search()).toHaveLength(50);
    expect(await search("طرف")).toHaveLength(50);
  });

  it("creates and edits parties", async () => {
    const body = {
      kind: "state_body",
      name: { ar: "وزارة المالية", en: "Ministry of Finance" },
      stateBody: "ministry_finance",
      version: 0,
    };
    const created = await call(EDITOR, "PUT", `/manage/parties/${uuid(32)}`, body);
    expect(partySchema.parse(created.body)).toMatchObject({
      id: uuid(32),
      version: 1,
      stateBody: "ministry_finance",
      registrationNo: null,
      createdBy: EDITOR,
    });
    expect(await call(EDITOR, "PUT", `/manage/parties/${uuid(32)}`, body)).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
    const edited = await call(OTHER_EDITOR, "PUT", `/manage/parties/${uuid(32)}`, {
      ...body,
      notes: "المالك المسجّل للقطع العامة",
      version: 1,
    });
    expect(partySchema.parse(edited.body)).toMatchObject({ version: 2, updatedBy: OTHER_EDITOR });
    expect(
      await call(EDITOR, "PUT", `/manage/parties/${uuid(32)}`, { ...body, version: 1 }),
    ).toEqual({ status: 409, body: { error: "conflict" } });
    expect(
      await call(EDITOR, "PUT", `/manage/parties/${uuid(33)}`, { ...body, version: 1 }),
    ).toEqual({ status: 404, body: { error: "not_found" } });
    expect((await history("party", uuid(32))).rows.map((r) => r.actor_id)).toEqual([
      EDITOR,
      OTHER_EDITOR,
    ]);
  });
});

describe("GET /manage/history/:entityType/:id", () => {
  const read = async (path: string) => {
    const { status, body } = await call(EDITOR, "GET", `/manage/history/${path}`);
    expect(status).toBe(200);
    return historySchema.parse(body);
  };

  it("answers a parcel's versions and status changes, oldest first", async () => {
    await call(EDITOR, "PUT", `/manage/parcels/${id(101)}`, inputOf(101));
    await call(SUPERVISOR, "POST", `/manage/parcels/${id(101)}/status`, {
      to: "published",
      version: 2,
    });
    const { history: versions, events: changes } = await read(`parcel/${id(101)}`);
    expect(versions.map((h) => [h.version, h.actorId])).toEqual([
      [2, EDITOR],
      [3, SUPERVISOR],
    ]);
    expect(parcelSchema.parse(versions[1]!.snapshot)).toMatchObject({ status: "published" });
    expect(changes).toMatchObject([
      { entityType: "parcel", fromStatus: "published", toStatus: "in_review", actorId: EDITOR },
      { entityType: "parcel", fromStatus: "in_review", toStatus: "published", actorId: SUPERVISOR },
    ]);
  });

  it("answers other records without events, and empty logs for untouched ones", async () => {
    await call(EDITOR, "DELETE", `/manage/rights/${id(303)}`);
    const deletedRight = await read(`right/${id(303)}`);
    expect(deletedRight.history).toHaveLength(1);
    expect(deletedRight.history[0]!.snapshot).toMatchObject({ type: "mortgage", version: 2 });
    expect(deletedRight.events).toEqual([]);
    expect(await read(`parcel/${id(102)}`)).toEqual({ history: [], events: [] });
  });
});

describe("POST /parcels/:id/owners", () => {
  const owners = (user: string, parcelId: string, reason = "شراء محتمل") =>
    call(user, "POST", `/parcels/${parcelId}/owners`, { reason });
  const views = () =>
    pool.query(
      `SELECT viewer_id, parcel_id, party_ids, reason FROM realestate.owner_name_views ORDER BY id`,
    );

  beforeEach(async () => {
    await pool.query(
      `INSERT INTO realestate.id_verifications
         (id, user_id, document_type, document_keys, status, reviewed_by, reviewed_at, expires_at)
       VALUES (gen_random_uuid(), $1, 'national_id', '{id/x/front.webp}', 'approved', $2, now(),
         now() + interval '1 year')`,
      [CLIENT, SUPERVISOR],
    );
  });

  it("shows a published parcel's current rights and logs the view", async () => {
    const { status, body } = await owners(CLIENT, id(101));
    expect(status).toBe(200);
    expect(parcelOwnersSchema.parse(body)).toEqual({
      parcelId: id(101),
      owners: [
        {
          partyId: id(201),
          kind: "person",
          name: { ar: "مالك تجريبي 1", en: "Sample owner 1" },
          type: "ownership",
          shares: 1200,
        },
        {
          partyId: id(202),
          kind: "person",
          name: { ar: "مالك تجريبي 2", en: "Sample owner 2" },
          type: "ownership",
          shares: 1200,
        },
        {
          partyId: id(208),
          kind: "company",
          name: { ar: "مصرف تجريبي 1", en: "Sample bank 1" },
          type: "mortgage",
          shares: null,
        },
      ],
    });
    expect((await views()).rows).toEqual([
      {
        viewer_id: CLIENT,
        parcel_id: id(101),
        party_ids: [201, 202, 208].map((n) => id(n)),
        reason: "شراء محتمل",
      },
    ]);
    // Ended and deleted rights are not shown.
    await pool.query("UPDATE realestate.rights SET end_date = '2026-01-01' WHERE id = $1", [
      id(303),
    ]);
    await call(EDITOR, "DELETE", `/manage/rights/${id(302)}`);
    const later = parcelOwnersSchema.parse((await owners(CLIENT, id(101))).body);
    expect(later.owners.map((o) => o.partyId)).toEqual([id(201)]);
    expect((await views()).rows[1]).toMatchObject({ party_ids: [id(201)] });
  });

  it("answers only for published parcels, unlogged otherwise", async () => {
    expect(await owners(CLIENT, id(104))).toEqual({ status: 404, body: { error: "not_found" } });
    expect(await owners(CLIENT, uuid(9))).toEqual({ status: 404, body: { error: "not_found" } });
    expect(await count("realestate.owner_name_views")).toBe(0);
  });

  it("limits the different parcels a user sees in a day", async () => {
    // 19 different parcels seen today and 6 two days ago, by way of retired copies of 101.
    await pool.query(
      `INSERT INTO realestate.parcels (id, status, geometry, source, confidence, created_by,
         updated_by)
       SELECT gen_random_uuid(), 'retired', p.geometry, 'team_trace', 'low', p.created_by,
         p.created_by FROM realestate.parcels p, generate_series(1, 25) WHERE p.id = $1`,
      [id(101)],
    );
    await pool.query(
      `INSERT INTO realestate.owner_name_views (viewer_id, parcel_id, party_ids, reason, viewed_at)
       SELECT $1, id, '{}', 'test', CASE WHEN row_number() OVER (ORDER BY id) <= 19 THEN now()
         ELSE now() - interval '2 days' END
       FROM realestate.parcels WHERE status = 'retired'`,
      [CLIENT],
    );
    expect((await owners(CLIENT, id(101))).status).toBe(200);
    expect(await owners(CLIENT, id(102))).toEqual({ status: 429, body: { error: "rate_limited" } });
    // The same parcel again is logged, not counted.
    expect((await owners(CLIENT, id(101))).status).toBe(200);
    expect(await count("realestate.owner_name_views WHERE parcel_id = $1", [id(101)])).toBe(2);
    expect(await count("realestate.owner_name_views WHERE parcel_id = $1", [id(102)])).toBe(0);
  });

  it("asks for an approved ID check, which editors do not have and supervisors do not need", async () => {
    expect(await owners(AGENT, id(101))).toEqual({
      status: 403,
      body: { error: "verification_required" },
    });
    expect(await owners(EDITOR, id(101))).toEqual({
      status: 403,
      body: { error: "verification_required" },
    });
    expect((await owners(SUPERVISOR, id(101))).status).toBe(200);
  });
});
