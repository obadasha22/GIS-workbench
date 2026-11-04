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
const userRow = (
  role: string | null,
  idVerified = false,
  status = "active",
  email: string | null = "alice@example.test",
) => ({
  id: "alice",
  role,
  status,
  email,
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
  header === "Bearer alice"
    ? { sub: "alice", name: "Alice", email: null, emailVerified: true }
    : null;
const signedIn = { headers: { Authorization: "Bearer alice" } };

afterEach(() => vi.restoreAllMocks());

describe("/api/v1 mounting", () => {
  it("answers its own paths, the team map among them (migration 009)", async () => {
    const missing = await app.request("/api/v1/nothing-here");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "not_found" });
    expect(missing.headers.get("Cache-Control")).toBe("private, no-store");
    const map = await app.request("/api/v1/manage/map", {}, {});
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
    const db = fakeDb([userRow("member")]);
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
      null,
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

describe("routes removed by plan v4", () => {
  const ID = "10000000-0000-4000-8000-000000000001";
  const removed: [string, string][] = [
    ["POST", "/inquiries"],
    ["GET", "/me/inquiries"],
    ["GET", "/manage/owner-views"],
    ["GET", `/manage/listings/${ID}/inquiries`],
    ["PUT", `/manage/inquiries/${ID}`],
    ["GET", "/manage/id-verifications"],
    ["GET", `/manage/id-verifications/${ID}/documents/1`],
    ["GET", "/me/favourites"],
    ["PUT", `/me/favourites/${ID}`],
    ["GET", "/me/saved-searches"],
    ["DELETE", `/me/saved-searches/${ID}`],
    ["GET", "/me/notifications"],
    ["PUT", "/me/notifications/read"],
    ["GET", "/me/id-verification"],
    ["GET", `/parcels/${ID}/owners`],
    ["POST", `/parcels/${ID}/owners`],
    ["POST", "/uploads/id"],
  ];

  it("answer 404 before any query, signed in or not", async () => {
    const db = fakeDb([userRow("admin")]);
    const routes = v1Routes({ db: () => db, verify });
    for (const [method, path] of removed) {
      for (const init of [{ method }, { method, ...signedIn }]) {
        const res = await routes.request(path, init, env);
        expect([res.status, await res.json()], `${method} ${path}`).toEqual([
          404,
          { error: "not_found" },
        ]);
      }
    }
    expect(db.query).not.toHaveBeenCalled();
    const mounted = await app.request("/api/v1/me/favourites", {}, env);
    expect(mounted.status).toBe(404);
  });

  it("keep the routes that stay", async () => {
    const db = fakeDb([userRow("member")]);
    const routes = v1Routes({ db: () => db, verify });
    const me = await routes.request("/me", signedIn, env);
    expect(me.status).toBe(200);
  });
});

describe("access levels", () => {
  function guarded(role: string | null, idVerified = false, status = "active") {
    const access = createAccess({ db: () => fakeDb([userRow(role, idVerified, status)]), verify });
    const routes = new Hono<V1Env>();
    for (const level of [
      "public",
      "account",
      "member",
      "verified",
      "agent",
      "editor",
      "supervisor",
      "admin",
      "staff_read",
      "back_office_read",
    ] as const)
      routes.get(`/${level}`, access(level), (c) => c.json({ ok: true, user: c.get("user")?.id }));
    return (level: string, init = signedIn) => routes.request(`/${level}`, init, env);
  }

  it("lets anyone through public routes without reading the token", async () => {
    const res = await guarded("member")("public", { headers: { Authorization: "Bearer bad" } });
    expect(await res.json()).toEqual({ ok: true });
  });

  it("blocks non-active users with not_approved on protected routes, but allows /account", async () => {
    const pending = guarded(null, false, "pending");
    expect((await pending("public")).status).toBe(200);
    expect((await pending("account")).status).toBe(200);
    const memberRes = await pending("member");
    expect(memberRes.status).toBe(403);
    expect(await memberRes.json()).toEqual({ error: "not_approved" });
  });

  it("ranks roles and asks members for an ID check before owner names", async () => {
    const member = guarded("member");
    expect((await member("agent")).status).toBe(403);
    const unverified = await member("verified");
    expect(unverified.status).toBe(403);
    expect(await unverified.json()).toEqual({ error: "verification_required" });
    expect((await guarded("member", true)("verified")).status).toBe(200);
    expect((await guarded("supervisor")("verified")).status).toBe(200);
    expect((await guarded("supervisor")("supervisor")).status).toBe(200);
    const supervisor = await guarded("supervisor")("admin");
    expect(supervisor.status).toBe(403);
    expect(await supervisor.json()).toEqual({ error: "access_denied" });
    expect(await (await guarded("admin")("admin")).json()).toEqual({ ok: true, user: "alice" });
  });
});

describe("displayNameFrom", () => {
  it("uses the name, else the e-mail's local part, within 100 characters", () => {
    expect(
      displayNameFrom({ sub: "x", name: "سامر", email: "s@example.test", emailVerified: true }),
    ).toBe("سامر");
    expect(
      displayNameFrom({ sub: "x", name: null, email: "samer.k@example.test", emailVerified: true }),
    ).toBe("samer.k");
    expect(displayNameFrom({ sub: "x", name: null, email: null, emailVerified: false })).toBe(
      "user",
    );
    expect(
      displayNameFrom({ sub: "x", name: "a".repeat(150), email: null, emailVerified: false }),
    ).toHaveLength(100);
  });
});
