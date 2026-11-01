import { describe, expect, it, vi } from "vitest";
import type { Db } from "../db";
import { v1Routes } from "./app";
import { ownIdKey } from "./me";

// Input checks of the signed-in routes, before any write reaches the database. The database
// behaviour is in signed-in.db.test.ts.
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
function setup() {
  // The first query loads the caller; anything after it would be the route's own.
  const query = vi.fn(async () => [alice]);
  const db = { query, transaction: vi.fn() } as unknown as Db;
  const verify = async (header: string | undefined) =>
    header === "Bearer alice"
      ? { sub: "alice", name: "Alice", email: null, emailVerified: true }
      : null;
  const routes = v1Routes({ db: () => db, verify, legacyRoutes: true });
  const send = (method: string, path: string, body?: unknown, signedIn = true) =>
    routes.request(
      path,
      {
        method,
        headers: {
          ...(signedIn ? { Authorization: "Bearer alice" } : {}),
          "Content-Type": "application/json",
        },
        body:
          body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
      },
      env,
    );
  return { query, send };
}
const LISTING = "00000000-0000-4000-8000-000000000501";
const PARCEL = "00000000-0000-4000-8000-000000000101";

describe("signed-in routes", () => {
  it("refuse callers without a valid token", async () => {
    const { query, send } = setup();
    for (const [method, path] of [
      ["PUT", "/me"],
      ["GET", "/me/favourites"],
      ["PUT", `/me/favourites/${LISTING}`],
      ["GET", "/me/saved-searches"],
      ["GET", "/me/notifications"],
      ["GET", "/me/inquiries"],
      ["POST", "/inquiries"],
      ["POST", `/listings/${LISTING}/contact`],
      ["POST", `/parcels/${PARCEL}/owners`],
      ["GET", "/me/id-verification"],
      ["POST", "/me/id-verification"],
    ] as const) {
      const res = await send(method, path, undefined, false);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    }
    expect(query).not.toHaveBeenCalled();
  });

  it("reject bad bodies and ids before writing", async () => {
    const { query, send } = setup();
    const cases: [string, string, unknown][] = [
      ["PUT", "/me", "{not json"],
      ["PUT", "/me", { displayName: "Alice", phone: null, version: 1, role: "admin" }],
      ["PUT", "/me", { displayName: " ", phone: null, version: 1 }],
      ["PUT", "/me/favourites/501", undefined],
      ["DELETE", "/me/favourites/501", undefined],
      [
        "PUT",
        `/me/saved-searches/${LISTING}`,
        { name: "x", query: { rooms: ["nine"] }, alerts: "daily", version: 0 },
      ],
      ["PUT", "/me/saved-searches/1", { name: "x", query: {}, alerts: "daily", version: 0 }],
      ["POST", "/me/notifications/read", { ids: [] }],
      ["POST", "/inquiries", { listingId: LISTING, message: "", preferredContact: "phone" }],
      ["POST", "/listings/501/contact", undefined],
      [
        "POST",
        "/me/id-verification",
        { documentType: "passport", documentKeys: ["id/bob/a.webp"] },
      ],
    ];
    for (const [method, path, body] of cases) {
      query.mockClear();
      const res = await send(method, path, body);
      expect(res.status, `${method} ${path}`).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_input" });
      expect(query).toHaveBeenCalledTimes(1);
    }
  });

  it("show owner names only after an approved ID check", async () => {
    const unverified = setup();
    const refused = await unverified.send("POST", `/parcels/${PARCEL}/owners`, {
      reason: "شراء",
    });
    expect([refused.status, await refused.json()]).toEqual([
      403,
      { error: "verification_required" },
    ]);
    expect(unverified.query).toHaveBeenCalledTimes(1);
    const { query, send } = setup();
    query.mockImplementation(async () => [{ ...alice, idVerified: true }]);
    for (const [path, body] of [
      [`/parcels/${PARCEL}/owners`, { reason: "x" }],
      [`/parcels/${PARCEL}/owners`, { reason: "شراء", parcelId: PARCEL }],
      ["/parcels/101/owners", { reason: "شراء" }],
    ] as const) {
      query.mockClear();
      const res = await send("POST", path, body);
      expect([res.status, await res.json()], path).toEqual([400, { error: "invalid_input" }]);
      expect(query).toHaveBeenCalledTimes(1);
    }
  });
});

describe("ID document keys", () => {
  it("accept only keys under the caller's own folder", () => {
    expect(ownIdKey("alice", "id/alice/front.webp")).toBe(true);
    expect(ownIdKey("alice", "id/alice/2026/back.webp")).toBe(true);
    expect(ownIdKey("alice", "id/alice/")).toBe(false);
    expect(ownIdKey("alice", "id/bob/front.webp")).toBe(false);
    expect(ownIdKey("alice", "id/alicex/front.webp")).toBe(false);
    expect(ownIdKey("alice", "id/alice/../bob/front.webp")).toBe(false);
    expect(ownIdKey("alice", "id/alice//front.webp")).toBe(false);
  });
});
