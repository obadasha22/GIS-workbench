import { describe, expect, it, vi } from "vitest";
import type { Db } from "../db";
import { v1Routes } from "./app";

const env = {
  DATABASE_URL: "postgres://not-used",
  NEON_AUTH_URL: "https://auth.example.test/auth",
  WEB_ORIGINS: "https://app.example.test",
};
const user = (role: string) => ({
  id: "alice",
  role,
  status: "active",
  email: "alice@example.test",
  displayName: "Alice",
  phone: null,
  agencyId: null,
  agentVerified: false,
  idVerified: true,
  version: 1,
  createdAt: "2026-11-22T08:00:00.000Z",
  updatedAt: "2026-11-22T08:00:00.000Z",
});
const db = (role: string) =>
  ({ query: vi.fn(async () => [user(role)]), transaction: vi.fn() }) as unknown as Db;
const verify = async (header: string | undefined) =>
  header === "Bearer alice"
    ? { sub: "alice", name: "Alice", email: null, emailVerified: true }
    : null;
const signedIn = { headers: { Authorization: "Bearer alice" } };

describe("GET /manage/zoning", () => {
  it("gives staff the zoning plans, uncached", async () => {
    for (const role of ["observer", "editor", "supervisor", "admin"]) {
      const res = await v1Routes({ db: () => db(role), verify }).request(
        "/manage/zoning",
        signedIn,
        env,
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      const body = (await res.json()) as {
        plans: { id: string; status: string; features: unknown[] }[];
      };
      expect(body.plans.map((p) => [p.id, p.status])).toEqual([["plan-101", "draft"]]);
      expect(body.plans[0]!.features.length).toBeGreaterThan(0);
    }
  });

  it("refuses members, agents and anyone signed out", async () => {
    for (const role of ["member", "agent"]) {
      const res = await v1Routes({ db: () => db(role), verify }).request(
        "/manage/zoning",
        signedIn,
        env,
      );
      expect(res.status).toBe(403);
    }
    const res = await v1Routes({ db: () => db("admin"), verify }).request(
      "/manage/zoning",
      {},
      env,
    );
    expect(res.status).toBe(403);
  });
});
