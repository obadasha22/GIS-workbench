import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { listingSearchResultSchema } from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";
import { interpret, resetSmartSearch } from "./smart";

// Place names read by the smart search, matched against the OCHA areas in the local PostGIS
// (`pnpm db:up`), with a fake Workers AI.
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const db = pgDb(pool);
const routes = v1Routes({
  db: () => db,
  verify: async () => ({ sub: "sample-member-1", name: null, email: null, emailVerified: true }),
});
const answering = (response: unknown) => ({ run: vi.fn(async () => ({ response })) });
const LISTING = "00000000-0000-4000-8000-000000000501";
let area: { pcode: string; name_ar: string; name_en: string };

beforeAll(async () => {
  await seedFixtures(pool);
  [area] = (
    await pool.query(
      `SELECT a.pcode, a.name_ar, a.name_en FROM realestate.listings l
       JOIN realestate.admin_areas a ON a.pcode = l.admin_area WHERE l.id = $1`,
      [LISTING],
    )
  ).rows;
});
beforeEach(() => {
  resetSmartSearch();
});
afterAll(async () => {
  await pool.end();
});

describe("places", () => {
  it("match an area by its Arabic name, with or without the article, or its English name", async () => {
    const bare = area.name_ar.replace(/^ال/, "");
    for (const place of [area.name_ar, bare, area.name_en.toUpperCase()]) {
      resetSmartSearch();
      const filters = await interpret(answering({ place }), db, `بيت في ${place}`);
      expect(filters?.adminArea).toContain(area.pcode);
    }
  });

  it("are left out when no area has the name", async () => {
    expect(await interpret(answering({ place: "أتلانتس" }), db, "أتلانتس")).toBeNull();
    expect(
      await interpret(answering({ place: "أتلانتس", dealType: ["sale"] }), db, "بيع أتلانتس"),
    ).toEqual({ dealType: ["sale"] });
  });
});

describe("GET /listings/search with q", () => {
  it("finds listings in the place read from the text", async () => {
    const AI = answering({ place: area.name_ar, dealType: ["sale"] });
    const env = { DATABASE_URL: url, NEON_AUTH_URL: "x", WEB_ORIGINS: "", AI };
    const q = encodeURIComponent(`للبيع ب${area.name_ar}`);
    const res = await routes.request(`/listings/search?q=${q}`, {}, env);
    const raw = (await res.json()) as { interpreted: { adminArea: string[] } };
    const body = listingSearchResultSchema.parse(raw);
    expect(raw.interpreted.adminArea).toContain(area.pcode);
    expect(body.items.map((item) => item.id)).toContain(LISTING);
    expect(body.items.every((item) => item.dealType === "sale")).toBe(true);
  });

  it("falls back to the text match without the AI", async () => {
    const env = { DATABASE_URL: url, NEON_AUTH_URL: "x", WEB_ORIGINS: "" };
    const res = await routes.request("/listings/search?q=zzzz", {}, env);
    const body = listingSearchResultSchema.parse(await res.json());
    expect(body).toMatchObject({ total: 0, interpreted: null });
  });
});
