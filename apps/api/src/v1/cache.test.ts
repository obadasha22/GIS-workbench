import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../db";
import { v1Routes } from "./app";

// The edge cache of the public routes, with the Workers Cache API in memory.
const env = {
  DATABASE_URL: "postgres://not-used",
  NEON_AUTH_URL: "https://auth.example.test/auth",
  WEB_ORIGINS: "https://portal.example.test",
};
const ID = "00000000-0000-4000-8000-000000000501";
const SEARCH_ROW = {
  total: 0,
  items: [],
  category: {},
  subtype: {},
  dealType: {},
  legalClass: {},
  adminArea: {},
  amenities: {},
  rooms: {},
  priceEdges: null,
  priceCounts: {},
};

function setup(rows: unknown[]) {
  const stored = new Map<string, Response>();
  vi.stubGlobal("caches", {
    default: {
      match: async (request: Request) => stored.get(request.url)?.clone(),
      put: async (request: Request, response: Response) => {
        stored.set(request.url, response);
      },
    },
  });
  const query = vi.fn(async () => rows);
  const db = { query, transaction: vi.fn() } as unknown as Db;
  const routes = v1Routes({ db: () => db, verify: async () => null });
  const get = (path: string, headers: Record<string, string> = {}) =>
    routes.request(`https://api.example.test${path}`, { headers }, env);
  return { stored, query, get };
}
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("edge cache", () => {
  it("answers a repeated listing page from the cache", async () => {
    const { stored, query, get } = setup([{ listing: { id: ID } }]);
    const first = await get(`/listings/${ID}`);
    expect(first.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(await first.json()).toEqual({ id: ID });
    const copy = stored.get(`https://api.example.test/listings/${ID}`)!;
    expect(copy.headers.get("Cache-Control")).toBe("public, max-age=300, s-maxage=300");
    const second = await get(`/listings/${ID}`);
    expect(await second.json()).toEqual({ id: ID });
    expect(second.headers.get("Content-Type")).toMatch(/^application\/json/);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("keeps CORS headers out of the copy and adds the caller's on a hit", async () => {
    const { stored, get } = setup([{ listing: { id: ID } }]);
    const origin = { Origin: "https://portal.example.test" };
    const first = await get(`/listings/${ID}`, origin);
    expect(first.headers.get("Access-Control-Allow-Origin")).toBe(origin.Origin);
    const copy = stored.get(`https://api.example.test/listings/${ID}`)!;
    expect(copy.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const second = await get(`/listings/${ID}`, origin);
    expect(second.headers.get("Access-Control-Allow-Origin")).toBe(origin.Origin);
    expect((await get(`/listings/${ID}`)).headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("shares one entry between equal searches written differently", async () => {
    const { stored, query, get } = setup([SEARCH_ROW]);
    const a = await get("/listings/search?dealType=sale&category=residential");
    const b = await get("/listings/search?category=residential&dealType=sale&page=1");
    expect(a.status).toBe(200);
    expect(await b.json()).toEqual(await a.json());
    expect(query).toHaveBeenCalledTimes(1);
    expect(stored.size).toBe(1);
  });

  it("stores no errors and no invalid searches", async () => {
    const { stored, get } = setup([]);
    expect((await get(`/listings/${ID}`)).status).toBe(404);
    expect((await get("/listings/search?sort=nope")).status).toBe(400);
    expect((await get("/parcels/x")).status).toBe(400);
    expect(stored.size).toBe(0);
  });
});
