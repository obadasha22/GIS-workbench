import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  idVerificationSchema,
  listingSchema,
  notificationSchema,
  pageOf,
  parcelSchema,
  userSchema,
} from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";

// The supervisor's queue and the ID-check routes against the shared sample data in the local
// PostGIS (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? { sub: header.slice(7), name: null, email: null, emailVerified: true }
    : null;
const routes = v1Routes({ db: () => pgDb(pool), verify, legacyRoutes: true });

const CLIENT = "sample-member-1";
const AGENT = "sample-agent-1";
const SUPERVISOR = "sample-supervisor-1";
const ADMIN = "sample-admin-1";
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
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as unknown) : null };
}
const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const idPage = pageOf(idVerificationSchema);

/** Stores an ID check `days` days old. */
async function idCheck(
  n: number,
  userId: string,
  status: "pending" | "approved" | "rejected",
  days: number,
  expiresInDays: number | null = null,
) {
  await pool.query(
    `INSERT INTO realestate.id_verifications (id, user_id, document_type, document_keys, status,
       rejection_reason, submitted_at, reviewed_by, reviewed_at, expires_at)
     VALUES ($1, $2, 'national_id', ARRAY['id/' || $2 || '/front.jpg'], $3::text,
       CASE WHEN $3::text = 'rejected' THEN 'unreadable' END, now() - make_interval(days => $4),
       CASE WHEN $3::text <> 'pending' THEN $6 END, CASE WHEN $3::text <> 'pending' THEN now() END,
       now() + make_interval(days => $5))`,
    [uuid(n), userId, status, days, expiresInDays ?? 0, ADMIN],
  );
  if (expiresInDays === null)
    await pool.query("UPDATE realestate.id_verifications SET expires_at = NULL WHERE id = $1", [
      uuid(n),
    ]);
}

beforeEach(async () => {
  await seedFixtures(pool);
});
afterAll(async () => {
  await pool.end();
});

describe("GET /manage/review", () => {
  it("lists what is in review, oldest first, in the full shapes", async () => {
    // A second listing sent to review earlier than the sample one.
    await pool.query(
      `UPDATE realestate.listings SET status = 'in_review', updated_at = '2026-10-01T00:00:00Z'
       WHERE id = $1`,
      [id(508)],
    );
    const { status, body } = await call(SUPERVISOR, "GET", "/manage/review");
    expect(status).toBe(200);
    const { listings, parcels } = body as { listings: unknown[]; parcels: unknown[] };
    expect(listings.map((l) => listingSchema.parse(l).id)).toEqual([id(508), id(505)]);
    expect(parcels.map((p) => parcelSchema.parse(p).id)).toEqual([id(104)]);
  });

  it("answers empty lists when nothing waits", async () => {
    await pool.query("UPDATE realestate.listings SET status = 'draft' WHERE status = 'in_review'");
    await pool.query("UPDATE realestate.parcels SET status = 'draft' WHERE status = 'in_review'");
    expect(await call(ADMIN, "GET", "/manage/review")).toEqual({
      status: 200,
      body: { listings: [], parcels: [] },
    });
  });
});

describe("GET /manage/id-verifications", () => {
  beforeEach(async () => {
    await idCheck(1, CLIENT, "pending", 1);
    await idCheck(2, AGENT, "pending", 3);
    await idCheck(3, CLIENT, "rejected", 10);
    await idCheck(4, AGENT, "approved", 20, 300);
    // Approved over a year ago: reads as expired before the daily job stores it.
    await idCheck(5, CLIENT, "approved", 400, -35);
  });

  it("lists pending checks oldest first and the rest newest first", async () => {
    const pending = await call(SUPERVISOR, "GET", "/manage/id-verifications?status=pending");
    expect(pending.status).toBe(200);
    const page = idPage.parse(pending.body);
    expect(page.items.map((v) => v.id)).toEqual([uuid(2), uuid(1)]);
    expect([page.total, page.page, page.pageSize]).toEqual([2, 1, 50]);

    const all = idPage.parse((await call(SUPERVISOR, "GET", "/manage/id-verifications")).body);
    expect(all.items.map((v) => v.id)).toEqual([uuid(1), uuid(2), uuid(3), uuid(4), uuid(5)]);
    expect(all.total).toBe(5);
  });

  it("filters on the status as read, expired included", async () => {
    const statusOf = async (status: string) =>
      idPage
        .parse((await call(SUPERVISOR, "GET", `/manage/id-verifications?status=${status}`)).body)
        .items.map((v) => [v.id, v.status]);
    expect(await statusOf("approved")).toEqual([[uuid(4), "approved"]]);
    expect(await statusOf("expired")).toEqual([[uuid(5), "expired"]]);
    expect(await statusOf("rejected")).toEqual([[uuid(3), "rejected"]]);
  });

  it("pages by 50", async () => {
    for (let n = 10; n < 62; n++) {
      const user = `test-user-${n}`;
      await pool.query(`INSERT INTO realestate.users (id, display_name) VALUES ($1, $1)`, [user]);
      await idCheck(n, user, "rejected", n);
    }
    const second = idPage.parse(
      (await call(SUPERVISOR, "GET", "/manage/id-verifications?status=rejected&page=2")).body,
    );
    expect([second.total, second.page, second.items.length]).toEqual([53, 2, 3]);
    expect(second.items.at(-1)!.id).toBe(uuid(61));
  });
});

describe("POST /manage/id-verifications/:id/decision", () => {
  beforeEach(async () => {
    await idCheck(1, CLIENT, "pending", 1);
  });
  const decide = (user: string, n: number, body: unknown) =>
    call(user, "POST", `/manage/id-verifications/${uuid(n)}/decision`, body);
  const notifications = async () =>
    (
      await pool.query(
        `SELECT user_id, kind, data FROM realestate.notifications
         WHERE kind = 'id_verification_result' ORDER BY created_at`,
      )
    ).rows;

  it("approves for a year, sets idVerified and tells the user", async () => {
    const { status, body } = await decide(SUPERVISOR, 1, {
      decision: "approve",
      rejectionReason: null,
      version: 1,
    });
    expect(status).toBe(200);
    const check = idVerificationSchema.parse(body);
    expect(check).toMatchObject({
      status: "approved",
      rejectionReason: null,
      reviewedBy: SUPERVISOR,
      version: 2,
    });
    const year = new Date(check.expiresAt!).getTime() - new Date(check.reviewedAt!).getTime();
    expect(Math.round(year / 86_400_000)).toBeGreaterThanOrEqual(365);
    expect(Math.round(year / 86_400_000)).toBeLessThanOrEqual(366);

    const me = await call(CLIENT, "GET", "/me");
    expect(userSchema.parse(me.body).idVerified).toBe(true);
    expect(await notifications()).toEqual([
      { user_id: CLIENT, kind: "id_verification_result", data: { status: "approved" } },
    ]);
    const inbox = (await call(CLIENT, "GET", "/me/notifications")).body as {
      notifications: unknown[];
    };
    expect(inbox.notifications.map((n) => notificationSchema.parse(n).kind)).toEqual([
      "id_verification_result",
    ]);
  });

  it("rejects with the reason and tells the user", async () => {
    const { status, body } = await decide(ADMIN, 1, {
      decision: "reject",
      rejectionReason: "mismatch",
      version: 1,
    });
    expect(status).toBe(200);
    expect(idVerificationSchema.parse(body)).toMatchObject({
      status: "rejected",
      rejectionReason: "mismatch",
      reviewedBy: ADMIN,
      expiresAt: null,
      version: 2,
    });
    expect(userSchema.parse((await call(CLIENT, "GET", "/me")).body).idVerified).toBe(false);
    expect(await notifications()).toEqual([
      {
        user_id: CLIENT,
        kind: "id_verification_result",
        data: { status: "rejected", reason: "mismatch" },
      },
    ]);
  });

  it("never lets a supervisor decide their own check", async () => {
    await idCheck(2, SUPERVISOR, "pending", 1);
    const approve = { decision: "approve", rejectionReason: null, version: 1 };
    expect(await decide(SUPERVISOR, 2, approve)).toEqual({
      status: 403,
      body: { error: "self_review" },
    });
    expect((await decide(ADMIN, 2, approve)).status).toBe(200);
  });

  it("refuses a stale version, a decided check and a missing one", async () => {
    const approve = { decision: "approve", rejectionReason: null, version: 1 };
    expect(await decide(SUPERVISOR, 1, { ...approve, version: 2 })).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
    expect((await decide(SUPERVISOR, 1, approve)).status).toBe(200);
    // Decided: the stored version no longer matters.
    expect(
      await decide(ADMIN, 1, { decision: "reject", rejectionReason: "other", version: 2 }),
    ).toEqual({ status: 409, body: { error: "invalid_transition" } });
    expect(await decide(SUPERVISOR, 99, approve)).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    expect(await notifications()).toHaveLength(1);
  });
});
