import { describe, expect, it, vi } from "vitest";
import { listingSearchQuerySchema, PINS_LIMIT } from "@damascus/shared";
import type { Db } from "../db";
import { v1Routes } from "./app";
import { priceUsd, searchFolded } from "./derived";
import { parcelBbox } from "./parcels";
import { PRICE_EDGES_USD, priceBuckets, priceEdges, searchSql, textWords } from "./search";

const env = {
  DATABASE_URL: "postgres://not-used",
  NEON_AUTH_URL: "https://auth.example.test/auth",
  WEB_ORIGINS: "",
};
const alice = {
  id: "alice",
  role: "member",
  status: "active",
  email: "alice@example.test",
  displayName: "Alice",
  phone: null,
  agencyId: null,
  agentVerified: false,
  idVerified: false,
  version: 1,
  createdAt: "2026-10-28T08:00:00.000Z",
  updatedAt: "2026-10-28T08:00:00.000Z",
};
function fakeDb(rows: unknown[]) {
  const query = vi.fn(async (sql: string) => {
    if (typeof sql === "string" && sql.includes("WITH created AS")) return [alice];
    return rows;
  });
  return { query, transaction: vi.fn() } as unknown as Db & { query: typeof query };
}
const verify = async (header: string | undefined) =>
  header === "Bearer alice"
    ? { sub: "alice", name: "Alice", email: "alice@example.test", emailVerified: true }
    : null;
const query = (input: object) => listingSearchQuerySchema.parse(input);

describe("search helpers", () => {
  it("folds the free text into words of two letters or more", () => {
    expect(textWords("شقّة في المزّة، ٣ غرف")).toEqual(["شقه", "في", "المزه", "غرف"]);
    expect(textWords("  و  ")).toEqual([]);
    expect(textWords(undefined)).toEqual([]);
  });

  it("picks rent buckets only for rent alone", () => {
    expect(priceEdges(query({ dealType: ["rent"] }))).toBe(PRICE_EDGES_USD.rent);
    expect(priceEdges(query({ dealType: ["rent", "sale"] }))).toBe(PRICE_EDGES_USD.sale);
    expect(priceEdges(query({}))).toBe(PRICE_EDGES_USD.sale);
  });

  it("turns edges and bucket counts into the price facet", () => {
    expect(priceBuckets([0, 100, 250.4], { "1": 2, "3": 1 })).toEqual([
      { min: 0, max: 100, count: 2 },
      { min: 100, max: 250, count: 0 },
      { min: 250, max: null, count: 1 },
    ]);
    expect(priceBuckets(null, {})).toEqual([]);
  });

  it("adds only the parameters the SQL uses", () => {
    const { text, params } = searchSql(query({ category: ["residential"], q: "مزة" }));
    const used = new Set([...text.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));
    expect([...used].sort((a, b) => a - b)).toEqual(params.map((_, i) => i + 1));
  });
});

describe("derived listing columns", () => {
  it("stores USD prices, monthly for rent", () => {
    expect(priceUsd({ amount: 95_000, currency: "USD" }, null, null)).toBe(95_000);
    expect(priceUsd({ amount: 2_600_000, currency: "SYP" }, "month", 13_000)).toBe(200);
    expect(priceUsd({ amount: 1_200, currency: "USD" }, "year", null)).toBe(100);
    expect(priceUsd({ amount: 2_600_000, currency: "SYP" }, null, null)).toBeNull();
    expect(priceUsd(null, null, 13_000)).toBeNull();
  });

  it("folds title and description in both languages", () => {
    expect(searchFolded({ title: { ar: "شقّة", en: "Flat" }, description: { ar: "إطلالة" } })).toBe(
      "شقه flat اطلاله",
    );
  });
});

describe("parcel boxes", () => {
  it("accepts up to about 3 km a side", () => {
    expect(parcelBbox("36.246,33.495,36.278,33.503")).toEqual([36.246, 33.495, 36.278, 33.503]);
    expect(parcelBbox("36.2,33.4,36.3,33.5")).toBeNull();
    expect(parcelBbox("36.278,33.495,36.246,33.503")).toBeNull();
    expect(parcelBbox(undefined)).toBeNull();
  });
});

describe("member routes", () => {
  it("refuses unauthenticated callers and invalid queries", async () => {
    const db = fakeDb([]);
    const verifyFn = vi.fn(async (header: string | undefined) =>
      header === "Bearer alice"
        ? { sub: "alice", name: "Alice", email: null, emailVerified: true }
        : null,
    );
    const routes = v1Routes({ db: () => db, verify: verifyFn });
    const unauth = await routes.request("/listings/search?page=1", {}, env);
    expect(unauth.status).toBe(403);
    const res = await routes.request(
      "/listings/search?sort=distance",
      { headers: { Authorization: "Bearer alice" } },
      env,
    );
    expect(res.status).toBe(400);
  });

  it("assembles the search answer from the one row", async () => {
    const row = {
      total: 1,
      items: [],
      category: { residential: 1 },
      subtype: {},
      dealType: {},
      legalClass: {},
      adminArea: {},
      amenities: {},
      rooms: {},
      priceEdges: [0, 10_000],
      priceCounts: { "2": 1 },
    };
    const routes = v1Routes({ db: () => fakeDb([row]), verify });
    const res = await routes.request(
      "/listings/search?page=2",
      { headers: { Authorization: "Bearer alice" } },
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("X-Client-Cache-Control")).toBeNull();
    expect(await res.json()).toMatchObject({
      total: 1,
      page: 2,
      pageSize: 20,
      facets: { category: { residential: 1 }, price: [{ min: 0 }, { min: 10_000, count: 1 }] },
      interpreted: null,
    });
  });

  it("cuts pins at the limit and says so", async () => {
    const pins = Array.from({ length: PINS_LIMIT + 1 }, (_, i) => ({ id: String(i) }));
    const routes = v1Routes({ db: () => fakeDb([{ pins }]), verify });
    const body = (await (
      await routes.request("/listings/pins", { headers: { Authorization: "Bearer alice" } }, env)
    ).json()) as {
      pins: unknown[];
      truncated: boolean;
    };
    expect(body.pins).toHaveLength(PINS_LIMIT);
    expect(body.truncated).toBe(true);
  });
});
