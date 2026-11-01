import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import listingsFile from "@damascus/shared/fixtures/listings.json";
import { parcelSchema, selectableParcelsSchema } from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";

// V4-6: the parcels an agent may choose, the outlines agents draw, and what agents may not
// reach (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? { sub: header.slice(7), name: null, email: null, emailVerified: true }
    : null;
const routes = v1Routes({ db: () => pgDb(pool), verify });

const AGENT = "sample-agent-1";
const OTHER_AGENT = "test-agent-2";
const EDITOR = "sample-editor-1";
const CLIENT = "sample-member-1";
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
const uuid = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
// A small square in Eastern Ghouta, away from the sample parcels.
const square = (lon: number, lat: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [lon, lat],
      [lon + 0.001, lat],
      [lon + 0.001, lat + 0.001],
      [lon, lat + 0.001],
      [lon, lat],
    ],
  ],
});
const BOX = "36.0,33.3,36.6,33.8";
const selectable = async (user: string) =>
  selectableParcelsSchema.parse(
    (await call(user, "GET", `/manage/parcels/selectable?bbox=${BOX}`)).body,
  ).parcels;
function listingOn(parcelId: string | null) {
  const listing = listingsFile.listings.find((l) => l.id === id(508))!;
  const {
    id: _id,
    createdAt,
    updatedAt,
    createdBy,
    updatedBy,
    status,
    authorId,
    publishedAt,
    priceUsd,
    adminArea,
    ...fields
  } = listing;
  return { ...fields, parcelId, version: 0 };
}

beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query(
    `INSERT INTO realestate.users (id, role, status, display_name) VALUES ($1, 'agent', 'active', 'Agent 2')`,
    [OTHER_AGENT],
  );
});
afterAll(async () => {
  await pool.end();
});

describe("POST /manage/parcels (agent outline)", () => {
  it("forces the agent source, approximate, low confidence and draft", async () => {
    const res = await call(AGENT, "POST", "/manage/parcels", {
      id: uuid(1),
      geometry: square(36.45, 33.55),
      notes: "Behind the school",
    });
    expect(res.status).toBe(201);
    expect(parcelSchema.parse(res.body)).toMatchObject({
      source: "agent_trace",
      approximate: true,
      confidence: "low",
      status: "draft",
      createdBy: AGENT,
    });
    // The same id again is a conflict, and the body takes no source of its own.
    expect(
      (
        await call(AGENT, "POST", "/manage/parcels", {
          id: uuid(1),
          geometry: square(36.46, 33.55),
          notes: null,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call(AGENT, "POST", "/manage/parcels", {
          id: uuid(2),
          geometry: square(36.47, 33.55),
          notes: null,
          source: "registry",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await call(CLIENT, "POST", "/manage/parcels", {
          id: uuid(3),
          geometry: square(36.48, 33.55),
          notes: null,
        })
      ).status,
    ).toBe(403);
  });
});

describe("GET /manage/parcels/selectable", () => {
  it("lists published parcels and the caller's own outlines, without private fields", async () => {
    await call(AGENT, "POST", "/manage/parcels", {
      id: uuid(1),
      geometry: square(36.45, 33.55),
      notes: "x",
    });
    await call(OTHER_AGENT, "POST", "/manage/parcels", {
      id: uuid(2),
      geometry: square(36.47, 33.55),
      notes: null,
    });

    const mine = await selectable(AGENT);
    const ids = mine.map((p) => p.id);
    expect(ids).toContain(id(101));
    expect(ids).toContain(uuid(1));
    expect(ids).not.toContain(uuid(2));
    // In review, not the agent's: not offered.
    expect(ids).not.toContain(id(104));
    expect(mine.find((p) => p.id === uuid(1))).toMatchObject({ mine: true, source: "agent_trace" });
    expect(mine.find((p) => p.id === id(101))).toMatchObject({ mine: false });
    expect(JSON.stringify(mine)).not.toContain("notes");

    expect((await selectable(OTHER_AGENT)).map((p) => p.id)).toContain(uuid(2));
    expect((await call(AGENT, "GET", "/manage/parcels/selectable")).status).toBe(400);
    expect((await call(CLIENT, "GET", `/manage/parcels/selectable?bbox=${BOX}`)).status).toBe(403);
  });
});

describe("what an agent may not reach", () => {
  it("reads no parcel records, rights or parties", async () => {
    expect((await call(AGENT, "GET", `/manage/parcels/${id(101)}`)).status).toBe(403);
    expect((await call(AGENT, "GET", `/manage/parcels/${id(101)}/rights`)).status).toBe(403);
    expect((await call(AGENT, "GET", "/manage/parties")).status).toBe(403);
  });

  it("puts listings only on published parcels or their own outlines", async () => {
    await call(AGENT, "POST", "/manage/parcels", {
      id: uuid(1),
      geometry: square(36.45, 33.55),
      notes: null,
    });
    await call(OTHER_AGENT, "POST", "/manage/parcels", {
      id: uuid(2),
      geometry: square(36.47, 33.55),
      notes: null,
    });
    expect(
      (await call(AGENT, "PUT", `/manage/listings/${uuid(11)}`, listingOn(uuid(1)))).status,
    ).toBe(200);
    expect(
      (await call(AGENT, "PUT", `/manage/listings/${uuid(12)}`, listingOn(id(101)))).status,
    ).toBe(200);
    expect(await call(AGENT, "PUT", `/manage/listings/${uuid(13)}`, listingOn(uuid(2)))).toEqual({
      status: 422,
      body: { error: "parcel_unavailable" },
    });
    expect(await call(AGENT, "PUT", `/manage/listings/${uuid(14)}`, listingOn(id(104)))).toEqual({
      status: 422,
      body: { error: "parcel_unavailable" },
    });
    // Staff may use any parcel.
    expect(
      (await call(EDITOR, "PUT", `/manage/listings/${uuid(15)}`, listingOn(uuid(2)))).status,
    ).toBe(200);
  });

  it("cannot see another agent's drafts or publish", async () => {
    await call(AGENT, "PUT", `/manage/listings/${uuid(11)}`, listingOn(null));
    expect((await call(OTHER_AGENT, "GET", `/manage/listings/${uuid(11)}`)).status).toBe(404);
    expect(
      (
        await call(AGENT, "POST", `/manage/listings/${uuid(11)}/status`, {
          to: "active",
          version: 1,
        })
      ).status,
    ).toBe(409);
  });
});
