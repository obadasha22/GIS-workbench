import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { listingSchema, listingSearchQuerySchema } from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { dailyJob } from "./daily";

// The daily job against the shared sample data in the local PostGIS (`pnpm db:up`). Every
// sample listing's last valid day is 2027-01-19; the published ones went live 2026-10-21.
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const db = pgDb(pool);

const AGENT = "sample-agent-1";
const CLIENT = "sample-member-1";
const SUPERVISOR = "sample-supervisor-1";
const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PUBLISHED = [501, 502, 503, 504, 506, 507].map(id);
// Damascus is UTC+3: 03:00 UTC is 06:00 there.
const at = (day: string) => new Date(`${day}T03:00:00Z`);

const rows = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) =>
  (await pool.query<T>(sql, params)).rows;
const notices = (kind: string) =>
  rows<{ user_id: string; listing_id: string; saved_search_id: string; data: object }>(
    `SELECT user_id, listing_id, saved_search_id, data FROM realestate.notifications
     WHERE kind = $1 ORDER BY listing_id`,
    [kind],
  );
async function saveSearch(n: number, query: object, alerts = "daily", createdAt = "2026-10-01") {
  await pool.query(
    `INSERT INTO realestate.saved_searches (id, user_id, name, query, alerts, created_at)
     VALUES ($1, $2, 'بحث', $3, $4, $5)`,
    [uuid(n), CLIENT, JSON.stringify(listingSearchQuerySchema.parse(query)), alerts, createdAt],
  );
}

beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query("DELETE FROM realestate.saved_searches");
});
afterAll(async () => {
  await pool.end();
});

describe("listing expiry", () => {
  it("expires published listings after their last valid day, as the system", async () => {
    expect((await dailyJob(db, at("2027-01-19"))).expiredListings).toBe(0);
    const result = await dailyJob(db, at("2027-01-20"));
    expect(result.expiredListings).toBe(PUBLISHED.length);
    const listings = await rows<{
      id: string;
      status: string;
      version: number;
      updated_by: string;
    }>("SELECT id, status, version, updated_by FROM realestate.listings ORDER BY id");
    expect(listings.filter((l) => l.status === "expired").map((l) => l.id)).toEqual(PUBLISHED);
    // Drafts and listings in review keep their status; `updated_by` stays the last person's.
    expect(listings.find((l) => l.id === id(505))?.status).toBe("in_review");
    expect(listings.find((l) => l.id === id(501))).toMatchObject({ version: 2, updated_by: AGENT });
    const events = await rows(
      `SELECT from_status, to_status, actor_id FROM realestate.status_events
       WHERE entity_id = $1`,
      [id(504)],
    );
    expect(events).toEqual([
      { from_status: "under_offer", to_status: "expired", actor_id: "system" },
    ]);
    const [history] = await rows<{ version: number; snapshot: unknown; actor_id: string }>(
      `SELECT version, snapshot, actor_id FROM realestate.history
       WHERE entity_type = 'listing' AND entity_id = $1`,
      [id(501)],
    );
    expect(history).toMatchObject({ version: 2, actor_id: "system" });
    expect(listingSchema.parse(history!.snapshot).status).toBe("expired");
    // A second run finds nothing left.
    expect((await dailyJob(db, at("2027-01-20"))).expiredListings).toBe(0);
  });

  it("uses the day in Damascus", async () => {
    // 22:00 UTC on the 19th is already the 20th in Damascus.
    const result = await dailyJob(db, new Date("2027-01-19T22:00:00Z"));
    expect(result.expiredListings).toBe(PUBLISHED.length);
  });
});

describe("expiry notices", () => {
  it("tells the author once, seven days before", async () => {
    expect((await dailyJob(db, at("2027-01-11"))).expiringNotices).toBe(0);
    expect((await dailyJob(db, at("2027-01-12"))).expiringNotices).toBe(PUBLISHED.length);
    const sent = await notices("listing_expiring");
    expect(sent.map((n) => n.listing_id)).toEqual(PUBLISHED);
    expect(sent[0]).toMatchObject({ user_id: AGENT, data: { validUntil: "2027-01-19" } });
    expect((await dailyJob(db, at("2027-01-12"))).expiringNotices).toBe(0);
    expect((await dailyJob(db, at("2027-01-15"))).expiringNotices).toBe(0);
    // A listing whose date moves gets a notice for the new date.
    await pool.query("UPDATE realestate.listings SET valid_until = '2027-01-21' WHERE id = $1", [
      id(501),
    ]);
    expect((await dailyJob(db, at("2027-01-15"))).expiringNotices).toBe(1);
  });

  it("catches up on a missed day", async () => {
    expect((await dailyJob(db, at("2027-01-16"))).expiringNotices).toBe(PUBLISHED.length);
  });
});

describe("ID approvals", () => {
  it("expire after a year", async () => {
    await pool.query(
      `INSERT INTO realestate.id_verifications
         (id, user_id, document_type, document_keys, status, reviewed_by, reviewed_at, expires_at)
       VALUES ($1, $3, 'national_id', ARRAY['id/a/1.jpg'], 'approved', $4, now(), '2027-01-10'),
              ($2, $4, 'passport', ARRAY['id/b/1.jpg'], 'approved', $3, now(), '2027-03-01')`,
      [uuid(1), uuid(2), CLIENT, SUPERVISOR],
    );
    expect((await dailyJob(db, at("2027-01-12"))).expiredIdApprovals).toBe(1);
    const checks = await rows(
      "SELECT id, status, version FROM realestate.id_verifications ORDER BY id",
    );
    expect(checks).toEqual([
      { id: uuid(1), status: "expired", version: 2 },
      { id: uuid(2), status: "approved", version: 1 },
    ]);
  });
});

describe("saved-search alerts", () => {
  it("send one notice per search with the count and the newest match", async () => {
    await saveSearch(1, { dealType: ["sale"] });
    await saveSearch(2, { category: ["residential"] }, "instant");
    await saveSearch(3, { dealType: ["sale"] }, "off");
    await saveSearch(4, { category: ["commercial"], dealType: ["sale"] });
    const result = await dailyJob(db, at("2026-10-22"));
    expect(result).toMatchObject({ savedSearches: 3, savedSearchAlerts: 2 });
    const sent = await notices("saved_search_match");
    expect(sent.map((n) => [n.saved_search_id, n.data, n.user_id]).sort()).toEqual([
      [uuid(1), { count: 2 }, CLIENT],
      [uuid(2), { count: 2 }, CLIENT],
    ]);
    expect(sent.find((n) => n.saved_search_id === uuid(1))?.listing_id).toBe(id(501));
    const [saved] = await rows<{ last_notified_at: Date | null }>(
      "SELECT last_notified_at FROM realestate.saved_searches WHERE id = $1",
      [uuid(1)],
    );
    expect(saved!.last_notified_at?.toISOString()).toBe("2026-10-22T03:00:00.000Z");
    // Nothing new: no notice.
    await dailyJob(db, at("2026-10-23"));
    expect((await notices("saved_search_match")).length).toBe(2);
    // A listing published since the last notice.
    await pool.query(
      `UPDATE realestate.listings SET status = 'active', published_at = '2026-10-23T10:00:00Z'
       WHERE id = $1`,
      [id(505)],
    );
    expect((await dailyJob(db, at("2026-10-24"))).savedSearchAlerts).toBe(1);
    const latest = await rows(
      `SELECT listing_id, data FROM realestate.notifications
       WHERE saved_search_id = $1 ORDER BY created_at DESC, id LIMIT 1`,
      [uuid(1)],
    );
    expect(latest).toEqual([{ listing_id: id(505), data: { count: 1 } }]);
  });

  it("counts only listings published after the search was saved", async () => {
    await saveSearch(1, { dealType: ["sale"] }, "daily", "2026-10-21T12:00:00Z");
    expect((await dailyJob(db, at("2026-10-22"))).savedSearchAlerts).toBe(0);
  });

  it("skips a stored query the schema no longer accepts", async () => {
    await saveSearch(1, { dealType: ["sale"] });
    await pool.query(
      `INSERT INTO realestate.saved_searches (id, user_id, name, query, alerts, created_at)
       VALUES ($1, $2, 'قديم', '{"oldField": 1}', 'daily', '2026-10-01')`,
      [uuid(2), CLIENT],
    );
    expect(await dailyJob(db, at("2026-10-22"))).toMatchObject({
      savedSearches: 2,
      savedSearchAlerts: 1,
    });
  });
});
