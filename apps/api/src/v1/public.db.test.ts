import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  listingMapSchema,
  listingPinsSchema,
  listingShapesSchema,
  listingPublicSchema,
  listingQueryToParams,
  listingSearchResultSchema,
  parcelPublicSchema,
  projectPublicSchema,
  type ListingSearchQueryInput,
} from "@damascus/shared";
import listingsFile from "@damascus/shared/fixtures/listings.json";
import { pgDb, testDbPool } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";
import { APPROXIMATE_GRID_DEG } from "./sql";

// The public routes against the shared sample data in the local PostGIS (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = testDbPool(url);
const env = { DATABASE_URL: url, NEON_AUTH_URL: "x", WEB_ORIGINS: "" };
const routes = v1Routes({
  db: () => pgDb(pool),
  verify: async () => ({ sub: "sample-member-1", name: null, email: null, emailVerified: true }),
});
const get = (path: string) => routes.request(path, {}, env);

const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const short = (items: { id: string }[]) => items.map((item) => Number(item.id.slice(-3)));
async function search(query: ListingSearchQueryInput = {}) {
  const res = await get(`/listings/search?${listingQueryToParams(query)}`);
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("private, max-age=60");
  return listingSearchResultSchema.parse(await res.json());
}
const sample = (n: number) => listingsFile.listings.find((l) => l.id === id(n))!;

beforeAll(async () => {
  await seedFixtures(pool);
  // A public cover photo and a staff document on the Mezzeh apartment.
  await pool.query(
    `INSERT INTO realestate.media (id, owner_type, owner_id, kind, position, visibility, key,
       content_type, bytes, created_by, updated_by)
     VALUES (gen_random_uuid(), 'listing', $1, 'photo', 0, 'public', 'listings/501/cover.webp',
       'image/webp', 1000, 'sample-agent-1', 'sample-agent-1'),
       (gen_random_uuid(), 'listing', $1, 'document', 1, 'staff', 'staff/501/deed.pdf',
       'application/pdf', 1000, 'sample-agent-1', 'sample-agent-1')`,
    [id(501)],
  );
});
afterAll(async () => {
  await pool.end();
});

describe("GET /listings/search", () => {
  it("lists only active and under-offer listings, newest first", async () => {
    const result = await search();
    expect(result.total).toBe(6);
    expect(short(result.items).sort()).toEqual([501, 502, 503, 504, 506, 507]);
    const published = result.items.map((item) => item.publishedAt);
    expect(published).toEqual([...published].sort().reverse());
    expect(result.interpreted).toBeNull();
    const apartment = result.items.find((item) => item.id === id(501))!;
    expect(apartment).toMatchObject({
      coverKey: "listings/501/cover.webp",
      agentVerified: true,
      distanceM: null,
    });
  });

  it("counts each facet over every filter except its own", async () => {
    const all = await search();
    expect(all.facets.category).toEqual({
      residential: 2,
      land_agricultural: 1,
      commercial: 1,
      projects_investment: 2,
    });
    expect(all.facets.legalClass).toEqual({ amiri: 1, mulk: 1, waqf: 1 });
    expect(all.facets.rooms).toEqual({ "2": 1, "3": 1 });
    expect(all.facets.amenities).toEqual({
      elevator: 1,
      solar_power: 1,
      furnished: 1,
      water_well: 1,
    });

    const residential = await search({ category: ["residential"] });
    expect(short(residential.items).sort()).toEqual([501, 502]);
    // Its own facet still shows every category; the others narrow to residential.
    expect(residential.facets.category).toEqual(all.facets.category);
    expect(residential.facets.dealType).toEqual({ sale: 1, rent: 1 });
  });

  it("matches an area and every area inside it", async () => {
    const { rows } = await pool.query(
      "SELECT id, admin_area FROM realestate.listings WHERE id = ANY($1)",
      [[id(501), id(504), id(507)]],
    );
    expect(rows.map((r) => r.admin_area).sort()).toEqual(["N0010", "N0064", "N0070"]);
    const damascusCity = await search({ adminArea: ["SY010000"] });
    expect(short(damascusCity.items).sort()).toEqual([501, 504, 507]);
    expect(damascusCity.facets.adminArea).toMatchObject({ SY01: 3, SY010000: 3, N0064: 1 });
    const neighbourhood = await search({ adminArea: ["N0064"] });
    expect(short(neighbourhood.items)).toEqual([501]);
  });

  it("filters and sorts prices in USD, rent per month, price on request last", async () => {
    const byPrice = await search({ sort: "price_asc" });
    // 502 and 504 are SYP rents (2.5M and 6M at 13,000 SYP per USD).
    expect(short(byPrice.items)).toEqual([502, 504, 503, 507, 501, 506]);
    const cheap = await search({ priceMax: 1_000 });
    expect(short(cheap.items).sort()).toEqual([502, 504]);
    expect(cheap.facets.price.find((b) => b.min === 0)?.count).toBe(2);
    // The price facet ignores the price filter.
    expect(cheap.facets.price.reduce((sum, b) => sum + b.count, 0)).toBe(5);
  });

  it("compares in SYP at the latest rate, with SYP buckets", async () => {
    const result = await search({ currency: "SYP", priceMin: 3_000_000, priceMax: 10_000_000 });
    expect(short(result.items)).toEqual([504]);
    const edges = result.facets.price.map((b) => b.min);
    expect(edges.slice(0, 3)).toEqual([0, 130_000_000, 330_000_000]);
  });

  it("uses monthly-rent buckets when only rent is chosen", async () => {
    const rent = await search({ dealType: ["rent"] });
    expect(rent.facets.price.map((b) => b.min)).toEqual([0, 100, 250, 500, 1000, 2500, 5000]);
    expect(rent.facets.price.find((b) => b.min === 100)?.count).toBe(1);
    expect(rent.facets.price.find((b) => b.min === 250)?.count).toBe(1);
  });

  it("filters by rooms, amenities, legal class and folded text", async () => {
    expect(short((await search({ roomsMin: 3 })).items)).toEqual([501]);
    expect(short((await search({ amenities: ["elevator", "solar_power"] })).items)).toEqual([501]);
    expect(short((await search({ legalClass: ["amiri"] })).items)).toEqual([503]);
    // "مزة" finds "المزة"; hamza and taa marbuta spellings fold together.
    expect(short((await search({ q: "شقه مزة" })).items)).toEqual([501]);
    expect(short((await search({ q: "Mezzeh apartment" })).items)).toEqual([501]);
    expect((await search({ q: "غير موجود" })).total).toBe(0);
  });

  it("reads a cadastral reference before the smart search", async () => {
    const result = await search({ q: "الزبداني 9105" });
    expect(short(result.items)).toEqual([506]);
    expect(result.interpreted).toMatchObject({
      cadastralZone: "الزبداني",
      parcelNumber: "9105",
    });
  });

  it("matches Arabic spelling variants and keeps draft parcels out", async () => {
    // Alef maqsura for the final ي of the zone name.
    expect(short((await search({ q: "الزبدانى 9105" })).items)).toEqual([506]);
    // Zone 104 is in review, so no published listing can be found through it.
    expect((await search({ q: "داريا 9104" })).total).toBe(0);
  });

  it("searches the map bounds, a drawn area and a distance", async () => {
    // A box over Mezzeh and Kafr Sousa.
    const box = await search({ bbox: [36.23, 33.49, 36.29, 33.51] });
    expect(short(box.items).sort()).toEqual([501, 504]);
    const ring: [number, number][] = [
      [36.24, 33.495],
      [36.255, 33.495],
      [36.255, 33.505],
      [36.24, 33.505],
      [36.24, 33.495],
    ];
    expect(short((await search({ polygon: ring })).items)).toEqual([501]);

    const near = await search({ near: [36.247314, 33.500493], radiusM: 3_000, sort: "distance" });
    expect(short(near.items)).toEqual([501, 504]);
    expect(near.items[0]!.distanceM).toBeLessThan(1);
    expect(near.items[1]!.distanceM).toBeGreaterThan(2_000);
  });

  it("shows approximate listings only at the rounded point", async () => {
    const exact = sample(503).location.coordinates;
    const result = await search({ near: exact as [number, number], radiusM: 100 });
    expect(short(result.items)).toEqual([503]);
    const card = result.items[0]!;
    expect(card.location.coordinates).not.toEqual(exact);
    card.location.coordinates.forEach((v, i) =>
      expect(Math.abs(v - exact[i]!)).toBeLessThanOrEqual(APPROXIMATE_GRID_DEG / 2 + 1e-9),
    );
    expect(card.distanceM).toBeGreaterThan(1);
  });

  it("pages the results", async () => {
    const first = await search({ pageSize: 4 });
    const second = await search({ pageSize: 4, page: 2 });
    expect(first.items).toHaveLength(4);
    expect(second.items).toHaveLength(2);
    expect(second.total).toBe(6);
    expect(new Set(short([...first.items, ...second.items])).size).toBe(6);
  });

  it("refuses an invalid query", async () => {
    for (const query of ["sort=distance", "priceMin=5&priceMax=1", "bbox=1,2,3", "nope=1"]) {
      const res = await get(`/listings/search?${query}`);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_input" });
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    }
  });
});

describe("plan v4 search fields", () => {
  it("filters and counts the offer method, owner kind and availability", async () => {
    const all = await search();
    expect(all.facets.offerMethod).toEqual({ direct: 4, auction: 1, tender: 1 });
    expect(all.facets.ownerKind).toEqual({ private: 4, state: 1, waqf: 1 });
    expect(all.facets.availability).toEqual({ available: 6 });
    const auctions = await search({ offerMethod: ["auction", "tender"] });
    expect(short(auctions.items).sort()).toEqual([503, 506]);
    expect(auctions.items.find((i) => i.id === id(503))).toMatchObject({
      offerMethod: "auction",
      offerDeadline: "2026-11-30T09:00:00.000Z",
      ownerKind: "state",
      availability: "available",
    });
    const publicLand = await search({ ownerKind: ["state", "waqf"] });
    expect(short(publicLand.items).sort()).toEqual([503, 506]);
    expect(publicLand.facets.ownerKind).toEqual(all.facets.ownerKind);
  });

  it("finds offers whose deadline is still open by a day", async () => {
    // Deadlines relative to today, so the test does not age.
    await pool.query(
      `UPDATE realestate.listings SET offer_deadline = date_trunc('day', now()) + $2::interval
         WHERE id = $1`,
      [id(503), "5 days 9 hours"],
    );
    await pool.query(
      `UPDATE realestate.listings SET offer_deadline = date_trunc('day', now()) + $2::interval
         WHERE id = $1`,
      [id(506), "40 days 9 hours"],
    );
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    expect(short((await search({ deadlineBefore: day(10) })).items)).toEqual([503]);
    expect(short((await search({ deadlineBefore: day(60) })).items).sort()).toEqual([503, 506]);
    expect((await search({ deadlineBefore: day(1) })).total).toBe(0);
  });
});

describe("GET /listings/shapes", () => {
  it("draws the published parcels of exact listings in the box", async () => {
    const res = await get("/listings/shapes?bbox=35.9,33.2,36.7,33.8");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=60");
    const { shapes, truncated } = listingShapesSchema.parse(await res.json());
    expect(truncated).toBe(false);
    // 503 is approximate, so its parcel is never drawn.
    expect(shapes.map((s) => Number(s.listingId.slice(-3))).sort()).toEqual([504, 506]);
    expect(shapes.find((s) => s.listingId === id(506))).toMatchObject({
      parcelId: id(105),
      ownerKind: "waqf",
      dealType: "investment",
      geometry: { type: expect.stringMatching(/Polygon/) },
    });
    const filtered = listingShapesSchema.parse(
      await (await get("/listings/shapes?bbox=35.9,33.2,36.7,33.8&ownerKind=waqf")).json(),
    );
    expect(filtered.shapes.map((s) => s.listingId)).toEqual([id(506)]);
  });

  it("needs a box", async () => {
    const res = await get("/listings/shapes");
    expect(res.status).toBe(400);
  });
});

describe("GET /listings/pins", () => {
  it("returns light pins with the same filters", async () => {
    const res = await get("/listings/pins?category=residential&sort=price_desc&page=3");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=60");
    const { pins, truncated } = listingPinsSchema.parse(await res.json());
    expect(truncated).toBe(false);
    expect(short(pins).sort()).toEqual([501, 502]);
  });

  it("honours the map box like the list", async () => {
    const res = await get("/listings/pins?bbox=36.23,33.49,36.29,33.51");
    expect(res.status).toBe(200);
    const { pins } = listingPinsSchema.parse(await res.json());
    expect(short(pins).sort()).toEqual([501, 504]);
  });
});

describe("GET /listings/map", () => {
  it("returns the pins and outlines of one box in a single answer", async () => {
    const res = await get("/listings/map?bbox=35.9,33.2,36.7,33.8");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=60");
    const map = listingMapSchema.parse(await res.json());
    expect(map.pins.length).toBe(6);
    // Two sample listings sit on published parcels (record V4-4).
    expect(map.shapes.length).toBe(2);
  });

  it("sends pins as compact rows that read back as the pins of /listings/pins", async () => {
    const box = "bbox=35.9,33.2,36.7,33.8";
    const raw = (await (await get(`/listings/map?${box}`)).json()) as { pins: unknown[] };
    expect(raw.pins.every((pin) => Array.isArray(pin) && pin.length === 10)).toBe(true);
    const map = listingMapSchema.parse(raw);
    const { pins } = listingPinsSchema.parse(await (await get(`/listings/pins?${box}`)).json());
    expect(map.pins.map((pin) => ({ ...pin, position: null }))).toEqual(
      pins.map((pin) => ({ ...pin, position: null })),
    );
    map.pins.forEach((pin, i) => {
      expect(pin.position[0]).toBeCloseTo(pins[i]!.position[0], 4);
      expect(pin.position[1]).toBeCloseTo(pins[i]!.position[1], 4);
    });
    expect(map.pins.some((pin) => pin.price !== null)).toBe(true);
  });

  it("keeps the shapes on the region box when the query has none", async () => {
    const res = await get("/listings/map");
    expect(res.status).toBe(200);
    const map = listingMapSchema.parse(await res.json());
    expect(map.shapes.length).toBe(2);
  });
});

describe("GET /listings/:id", () => {
  it("returns the public page without the phone, author or staff media", async () => {
    const res = await get(`/listings/${id(501)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=300");
    const text = await res.text();
    expect(text).not.toContain("+963");
    expect(text).not.toContain("sample-agent-1");
    expect(text).not.toContain("deed.pdf");
    const page = listingPublicSchema.parse(JSON.parse(text));
    expect(page).toMatchObject({
      status: "active",
      contactName: "Sample agent 1",
      contactWhatsapp: true,
      agentVerified: true,
      agency: { id: id(801), verified: expect.any(Boolean) },
      amenities: ["elevator", "solar_power"],
      validFrom: "2026-10-21",
    });
    expect(page.media.map((m) => m.key)).toEqual(["listings/501/cover.webp"]);
    expect(page.owner).toEqual({ kind: "private", name: null });
    expect(text).not.toContain("ownerPartyId");
  });

  it("names a public owner, with the offer and its terms", async () => {
    const page = listingPublicSchema.parse(await (await get(`/listings/${id(506)}`)).json());
    expect(page).toMatchObject({
      owner: { kind: "waqf", name: { ar: expect.any(String) } },
      offerMethod: "tender",
      announcementRef: "SAMPLE-2",
      investmentForm: "usufruct_lease",
      investmentYears: 25,
      terms: { ar: expect.any(String) },
    });
  });

  it("includes the published parcel, but not for approximate listings", async () => {
    const shop = listingPublicSchema.parse(await (await get(`/listings/${id(504)}`)).json());
    expect(shop.parcel?.id).toBe(id(106));
    const text = JSON.stringify(shop);
    expect(text).not.toContain("notes");
    expect(text).not.toContain("sourceNote");

    const land = listingPublicSchema.parse(await (await get(`/listings/${id(503)}`)).json());
    expect(land).toMatchObject({ parcel: null, parcelId: null, unitId: null });
    expect(land.location.coordinates).not.toEqual(sample(503).location.coordinates);
  });

  it("hides listings that are not public", async () => {
    for (const n of [505, 508, 599]) {
      const res = await get(`/listings/${id(n)}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
    expect((await get("/listings/not-a-uuid")).status).toBe(400);
  });
});

describe("GET /projects/:id", () => {
  it("returns a project with an active project listing", async () => {
    const res = await get(`/projects/${id(601)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=300");
    const project = projectPublicSchema.parse(await res.json());
    expect(project.units.map((u) => u.label)).toEqual(["A-1", "A-2", "B-5", "B-6"]);
    expect(project.media).toEqual([]);
  });

  it("is hidden once its listing is not public", async () => {
    await pool.query("UPDATE realestate.listings SET status = 'withdrawn' WHERE id = $1", [
      id(507),
    ]);
    try {
      expect((await get(`/projects/${id(601)}`)).status).toBe(404);
    } finally {
      await pool.query("UPDATE realestate.listings SET status = 'active' WHERE id = $1", [id(507)]);
    }
  });
});

describe("GET /parcels", () => {
  it("returns published parcels in a box", async () => {
    // Mezzeh, around parcels 101, 102 and 106.
    const res = await get("/parcels?bbox=36.246,33.495,36.278,33.503");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=60");
    const body = (await res.json()) as { parcels: unknown[]; truncated: boolean };
    const parcels = body.parcels.map((p) => parcelPublicSchema.parse(p));
    expect(short(parcels)).toEqual([101, 102, 106]);
    expect(body.truncated).toBe(false);
    expect(JSON.stringify(body)).not.toMatch(/notes|sourceNote|createdBy/);
  });

  it("refuses boxes over about 3 km and bad boxes", async () => {
    for (const bbox of ["36.2,33.4,36.3,33.5", "36.28,33.49,36.24,33.51", "x", ""]) {
      const res = await get(`/parcels?bbox=${bbox}`);
      expect(res.status).toBe(400);
    }
    expect((await get("/parcels")).status).toBe(400);
  });

  it("returns one published parcel and hides the rest", async () => {
    const res = await get(`/parcels/${id(101)}`);
    expect(res.status).toBe(200);
    expect(parcelPublicSchema.parse(await res.json()).id).toBe(id(101));
    expect((await get(`/parcels/${id(104)}`)).status).toBe(404);
  });
});
