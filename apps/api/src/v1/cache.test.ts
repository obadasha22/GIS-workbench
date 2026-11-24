import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogSeed } from "@damascus/shared";
import type { Db } from "../db";
import { v1Routes, type V1Env } from "./app";
import { edgeCache } from "./cache";

// Verifies that member-authenticated read routes never touch Cloudflare's shared `caches.default`,
// always return `Cache-Control: private, no-store`, never emit `X-Client-Cache-Control` or
// `Cache-Control: public`, and that `edgeCache` itself only caches truly anonymous public routes.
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

const makeUser = (id: string, clientAccess: unknown = null) => ({
  id,
  role: "member",
  status: "active",
  email: `${id}@example.test`,
  displayName: id,
  phone: null,
  agencyId: null,
  agentVerified: false,
  idVerified: false,
  version: 1,
  createdAt: "2026-10-28T08:00:00.000Z",
  updatedAt: "2026-10-28T08:00:00.000Z",
  clientAccess,
});

function setup(
  handler: (sql: string, params: unknown[]) => unknown[],
  users: Record<string, ReturnType<typeof makeUser>> = { alice: makeUser("alice") },
) {
  const stored = new Map<string, Response>();
  const match = vi.fn(async (request: Request) => stored.get(request.url)?.clone());
  const put = vi.fn(async (request: Request, response: Response) => {
    stored.set(request.url, response);
  });
  vi.stubGlobal("caches", { default: { match, put } });

  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (typeof sql === "string" && sql.includes("WITH created AS")) {
      const sub = String(params[0] ?? "alice");
      return [users[sub] ?? makeUser(sub)];
    }
    return handler(sql, params);
  });
  const db = { query, transaction: vi.fn() } as unknown as Db;
  const verify = async (header: string | undefined) => {
    if (!header?.startsWith("Bearer ")) return null;
    const sub = header.slice(7);
    return users[sub]
      ? { sub, name: sub, email: `${sub}@example.test`, emailVerified: true }
      : null;
  };
  const routes = v1Routes({
    db: () => db,
    verify,
    catalog: async () => catalogSeed,
  });
  const get = (path: string, headers: Record<string, string> = {}) =>
    routes.request(
      `https://api.example.test${path}`,
      { headers: { Authorization: "Bearer alice", ...headers } },
      env,
    );
  return { stored, match, put, query, get };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("member route cache isolation", () => {
  it("bypasses shared edge cache and returns private, no-store on every member read route", async () => {
    const memberRoutes: [path: string, row: Record<string, unknown>][] = [
      ["/listings/search?dealType=sale&category=residential", SEARCH_ROW],
      ["/listings/pins?category=residential", { pins: [] }],
      ["/listings/map", { pins: [], shapes: [] }],
      ["/listings/shapes?bbox=35.9,33.2,36.7,33.8", { shapes: [] }],
      [`/listings/${ID}`, { listing: { id: ID } }],
      [`/projects/${ID}`, { project: { id: ID } }],
      ["/parcels?bbox=36.246,33.495,36.256,33.503", { parcels: [] }],
      [`/parcels/${ID}`, { parcel: { id: ID } }],
      ["/catalog", {}],
      ["/settings/contact", { phone: "+963110000100", whatsapp: null }],
      ["/named-areas", { areas: [{ id: ID, style: { outline: "solid" } }] }],
    ];

    for (const [path, row] of memberRoutes) {
      const { stored, match, put, get } = setup(() => [row]);
      // Pre-poison the shared edge cache to prove the route ignores it completely.
      stored.set(
        `https://api.example.test${path}`,
        new Response(JSON.stringify({ poisoned: true }), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "public, max-age=300",
            "X-Client-Cache-Control": "private, max-age=300",
          },
        }),
      );

      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("Cache-Control"), path).toBe("private, no-store");
      expect(res.headers.get("X-Client-Cache-Control"), path).toBeNull();
      expect(res.headers.get("Cache-Control")?.includes("public"), path).toBe(false);
      expect(await res.json(), path).not.toEqual({ poisoned: true });
      expect(match, path).not.toHaveBeenCalled();
      expect(put, path).not.toHaveBeenCalled();
    }
  });

  it("re-queries fresh data on repeated member reads so updated access rules never serve stale entries", async () => {
    let price: number | null = 100_000;
    const { stored, match, put, query, get } = setup(() => [{ listing: { id: ID, price } }]);
    const first = await get(`/listings/${ID}`);
    expect(first.status).toBe(200);
    expect(first.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await first.json()).toEqual({ id: ID, price: 100_000 });

    price = null;
    const second = await get(`/listings/${ID}`);
    expect(second.status).toBe(200);
    expect(second.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await second.json()).toEqual({ id: ID, price: null });

    expect(match).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(stored.size).toBe(0);
    // User lookup + listing query ran on both requests.
    expect(query).toHaveBeenCalledTimes(4);
  });

  it("never leaks responses across members with different Client Access Packages", async () => {
    const restricted = {
      categories: ["residential"],
      subtypes: [],
      blockedSubtypes: [],
      dealTypes: ["sale"],
      teamLayers: [],
      contact: false,
      prices: false,
    };
    const { stored, match, put, get } = setup(
      (sql) => {
        const hidesPrices = sql.includes("'price', NULL");
        return [{ listing: { id: ID, price: hidesPrices ? null : { amount: 50_000, currency: "USD" } } }];
      },
      {
        alice: makeUser("alice", null),
        bob: makeUser("bob", restricted),
      },
    );

    const a = await get(`/listings/${ID}`, { Authorization: "Bearer alice" });
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual({ id: ID, price: { amount: 50_000, currency: "USD" } });

    const b = await get(`/listings/${ID}`, { Authorization: "Bearer bob" });
    expect(b.status).toBe(200);
    expect(b.headers.get("Cache-Control")).toBe("private, no-store");
    expect(b.headers.get("X-Client-Cache-Control")).toBeNull();
    expect(await b.json()).toEqual({ id: ID, price: null });

    expect(match).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(stored.size).toBe(0);
  });

  it("rejects unauthenticated requests on member routes with 403", async () => {
    const { get } = setup(() => [{ listing: { id: ID } }]);
    expect((await get(`/listings/${ID}`, { Authorization: "" })).status).toBe(403);
    expect((await get("/named-areas", { Authorization: "" })).status).toBe(403);
    expect((await get("/catalog", { Authorization: "" })).status).toBe(403);
    expect((await get("/settings/contact", { Authorization: "" })).status).toBe(403);
  });
});

describe("edgeCache middleware safety guard", () => {
  it("bypasses caches.default and forces private, no-store on any authenticated request", async () => {
    const stored = new Map<string, Response>();
    const match = vi.fn(async (request: Request) => stored.get(request.url)?.clone());
    const put = vi.fn(async (request: Request, response: Response) => {
      stored.set(request.url, response);
    });
    vi.stubGlobal("caches", { default: { match, put } });

    const app = new Hono<V1Env>();
    app.get("/guarded", edgeCache(), (c) => {
      c.header("Cache-Control", "public, max-age=60");
      c.header("X-Client-Cache-Control", "private, max-age=60");
      return c.json({ ok: true });
    });

    const authRes = await app.request("https://api.example.test/guarded", {
      headers: { Authorization: "Bearer secret" },
    });
    expect(authRes.status).toBe(200);
    expect(authRes.headers.get("Cache-Control")).toBe("private, no-store");
    expect(authRes.headers.get("X-Client-Cache-Control")).toBeNull();
    expect(match).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    expect(stored.size).toBe(0);
  });

  it("caches only truly anonymous responses explicitly marked public, without X-Client-Cache-Control", async () => {
    const stored = new Map<string, Response>();
    const match = vi.fn(async (request: Request) => stored.get(request.url)?.clone());
    const put = vi.fn(async (request: Request, response: Response) => {
      stored.set(request.url, response);
    });
    vi.stubGlobal("caches", { default: { match, put } });

    let calls = 0;
    const app = new Hono<V1Env>();
    app.get("/anon-public", edgeCache(), (c) => {
      calls += 1;
      c.header("Cache-Control", "public, max-age=60");
      return c.json({ calls });
    });
    app.get("/anon-private", edgeCache(), (c) => {
      c.header("Cache-Control", "private, no-store");
      return c.json({ secret: true });
    });

    const first = await app.request("https://api.example.test/anon-public");
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Client-Cache-Control")).toBeNull();
    expect(await first.json()).toEqual({ calls: 1 });
    expect(stored.size).toBe(1);
    const cached = stored.get("https://api.example.test/anon-public")!;
    expect(cached.headers.get("X-Client-Cache-Control")).toBeNull();
    expect(cached.headers.get("Cache-Control")).toBe("public, max-age=60, s-maxage=300");

    const second = await app.request("https://api.example.test/anon-public");
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Client-Cache-Control")).toBeNull();
    expect(await second.json()).toEqual({ calls: 1 });

    // Anonymous route returning private, no-store must never be stored in caches.default.
    const priv = await app.request("https://api.example.test/anon-private");
    expect(priv.status).toBe(200);
    expect(stored.has("https://api.example.test/anon-private")).toBe(false);
  });
});
