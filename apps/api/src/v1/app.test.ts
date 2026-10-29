import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { app } from "../index";
import type { Db } from "../db";
import { createAccess, v1Routes, type V1Env } from "./app";
import { displayNameFrom } from "./users";

const env = {
  DATABASE_URL: "postgres://not-used",
  NEON_AUTH_URL: "https://auth.example.test/auth",
  WEB_ORIGINS: "https://app.example.test",
};
const userRow = (role: string, idVerified = false) => ({
  id: "alice",
  role,
  displayName: "Alice",
  phone: null,
  agencyId: null,
  agentVerified: false,
  idVerified,
  version: 1,
  createdAt: "2026-10-28T08:00:00.000Z",
  updatedAt: "2026-10-28T08:00:00.000Z",
});
function fakeDb(rows: unknown[] | Error) {
  const query = vi.fn(async () => {
    if (rows instanceof Error) throw rows;
    return rows;
  });
  return { query, transaction: vi.fn() } as unknown as Db & { query: typeof query };
}
const verify = async (header: string | undefined) =>
  header === "Bearer alice" ? { sub: "alice", name: "Alice", email: null } : null;
const signedIn = { headers: { Authorization: "Bearer alice" } };

afterEach(() => vi.restoreAllMocks());

describe("/api/v1 mounting", () => {
  it("answers its own paths and leaves the map routes as they were", async () => {
    const missing = await app.request("/api/v1/nothing-here");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "not_found" });
    expect(missing.headers.get("Cache-Control")).toBe("private, no-store");
    const map = await app.request("/api/map", {}, {});
    expect(map.status).toBe(503);
    expect(await map.json()).toEqual({ error: "setup_required" });
  });

  it("needs the database and auth bindings before signed-in routes", async () => {
    const res = await app.request("/api/v1/me");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "setup_required" });
  });

  it("allows only the listed origins", async () => {
    const routes = v1Routes({ db: () => fakeDb([]), verify });
    const preflight = (origin: string) =>
      routes.request(
        "/me",
        {
          method: "OPTIONS",
          headers: { Origin: origin, "Access-Control-Request-Method": "PUT" },
        },
        env,
      );
    const allowed = await preflight("https://app.example.test");
    expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe("https://app.example.test");
    const other = await preflight("https://attacker.test");
    expect(other.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("GET /me", () => {
  it("refuses a missing or invalid token without touching the database", async () => {
    const db = fakeDb([userRow("client")]);
    const routes = v1Routes({ db: () => db, verify });
    for (const init of [{}, { headers: { Authorization: "Bearer someone-else" } }]) {
      const res = await routes.request("/me", init, env);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "access_denied" });
    }
    expect(db.query).not.toHaveBeenCalled();
  });

  it("returns the stored user, creating it from the token's claims", async () => {
    const db = fakeDb([userRow("agent")]);
    const res = await v1Routes({ db: () => db, verify }).request("/me", signedIn, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await res.json()).toEqual(userRow("agent"));
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT (id) DO NOTHING"), [
      "alice",
      "Alice",
    ]);
  });

  it("passes on trigger codes and hides every other database error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const overlap = v1Routes({ db: () => fakeDb(new Error("parcel_overlap")), verify });
    const res = await overlap.request("/me", signedIn, env);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "parcel_overlap" });

    const secret = new Error('relation "realestate.users" password=hunter2');
    const broken = v1Routes({ db: () => fakeDb(secret), verify });
    const failed = await broken.request("/me", signedIn, env);
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ error: "storage_unavailable" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("hunter2");
  });
});

describe("access levels", () => {
  function guarded(role: string, idVerified = false) {
    const access = createAccess({ db: () => fakeDb([userRow(role, idVerified)]), verify });
    const routes = new Hono<V1Env>();
    for (const level of ["public", "verified", "agent", "reviewer", "admin"] as const)
      routes.get(`/${level}`, access(level), (c) => c.json({ ok: true, user: c.get("user")?.id }));
    return (level: string, init = signedIn) => routes.request(`/${level}`, init, env);
  }

  it("lets anyone through public routes without reading the token", async () => {
    const res = await guarded("client")("public", { headers: { Authorization: "Bearer bad" } });
    expect(await res.json()).toEqual({ ok: true });
  });

  it("ranks roles and asks clients for an ID check before owner names", async () => {
    const client = guarded("client");
    expect((await client("agent")).status).toBe(403);
    const unverified = await client("verified");
    expect(unverified.status).toBe(403);
    expect(await unverified.json()).toEqual({ error: "verification_required" });
    expect((await guarded("client", true)("verified")).status).toBe(200);
    expect((await guarded("data_entry")("verified")).status).toBe(200);
    expect((await guarded("reviewer")("reviewer")).status).toBe(200);
    const reviewer = await guarded("reviewer")("admin");
    expect(reviewer.status).toBe(403);
    expect(await reviewer.json()).toEqual({ error: "access_denied" });
    expect(await (await guarded("admin")("admin")).json()).toEqual({ ok: true, user: "alice" });
  });
});

describe("displayNameFrom", () => {
  it("uses the name, else the e-mail's local part, within 100 characters", () => {
    expect(displayNameFrom({ sub: "x", name: "سامر", email: "s@example.test" })).toBe("سامر");
    expect(displayNameFrom({ sub: "x", name: null, email: "samer.k@example.test" })).toBe(
      "samer.k",
    );
    expect(displayNameFrom({ sub: "x", name: null, email: null })).toBe("user");
    expect(displayNameFrom({ sub: "x", name: "a".repeat(150), email: null })).toHaveLength(100);
  });
});
