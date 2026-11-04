import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { contactRevealsPageSchema } from "@damascus/shared";
import type { TokenClaims } from "../auth";
import { v1Routes } from "./app";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";

// The interested-clients routes (UX-10) against the local PostGIS (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };

const verify = async (header: string | undefined): Promise<TokenClaims | null> => {
  const [sub, email, verified] = header?.replace("Bearer ", "").split("|") ?? [];
  if (!sub) return null;
  return { sub, name: null, email: email || null, emailVerified: verified !== "no" };
};
const routes = v1Routes({ db: () => pgDb(pool), verify });
const token = (user: string) => `${user}|${user}@example.org|yes`;

async function call(auth: string | null, method: string, path: string, body?: unknown) {
  const res = await routes.request(
    path,
    {
      method,
      headers: {
        ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as unknown) : null };
}

let listingId: string;
const VIEWER = "sample-member-1";

beforeAll(async () => {
  await seedFixtures(pool);
  const { rows } = await pool.query(
    `SELECT id FROM realestate.listings WHERE status = 'active' ORDER BY id LIMIT 1`,
  );
  listingId = rows[0].id as string;
});
beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query(
    `INSERT INTO realestate.contact_reveals (listing_id, viewer_id, revealed_at)
     VALUES ($1, $2, now() - interval '2 days'), ($1, $2, now())`,
    [listingId, VIEWER],
  );
});
afterAll(async () => {
  await pool.end();
});

describe("interested clients", () => {
  it("groups the taps per listing and client for staff", async () => {
    const res = await call(token("sample-observer-1"), "GET", "/contact-reveals");
    expect(res.status).toBe(200);
    const page = contactRevealsPageSchema.parse(res.body);
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({
      listingId,
      viewerId: VIEWER,
      viewerName: "Sample member 1",
      reveals: 2,
      followedUpAt: null,
    });
    expect(page.items[0]!.lastRevealedAt > page.items[0]!.firstRevealedAt).toBe(true);
    expect(page.items[0]!.viewerPhone).toBeTruthy();
  });

  it("hides the list from agents, and the mark from observers", async () => {
    expect(await call(token("sample-agent-1"), "GET", "/contact-reveals")).toEqual({
      status: 403,
      body: { error: "access_denied" },
    });
    expect(
      await call(token("sample-observer-1"), "POST", "/contact-reveals/follow-up", {
        listingId,
        viewerId: VIEWER,
      }),
    ).toEqual({ status: 403, body: { error: "access_denied" } });
  });

  it("marks every tap once, then filters by the mark", async () => {
    const mark = await call(token("sample-editor-1"), "POST", "/contact-reveals/follow-up", {
      listingId,
      viewerId: VIEWER,
    });
    expect(mark.status).toBe(204);
    // Repeating it is harmless and keeps the first marker.
    expect(
      (
        await call(token("sample-editor-1"), "POST", "/contact-reveals/follow-up", {
          listingId,
          viewerId: VIEWER,
        })
      ).status,
    ).toBe(204);

    const open = contactRevealsPageSchema.parse(
      (await call(token("sample-editor-1"), "GET", "/contact-reveals?state=open")).body,
    );
    expect(open.total).toBe(0);
    const done = contactRevealsPageSchema.parse(
      (await call(token("sample-editor-1"), "GET", "/contact-reveals?state=done")).body,
    );
    expect(done.total).toBe(1);
    expect(done.items[0]!.followedUpAt).toBeTruthy();
    expect(done.items[0]!.followedUpBy).toBe("sample-editor-1");
    const rows = await pool.query(
      `SELECT followed_up_at FROM realestate.contact_reveals WHERE listing_id = $1`,
      [listingId],
    );
    expect(rows.rows.every((row) => row.followed_up_at !== null)).toBe(true);
  });
});
