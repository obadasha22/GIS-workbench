import { listingSearchQuerySchema } from "@damascus/shared";
import type { Db } from "../db";
import { damascusToday } from "./manage-admin";
import { listingRecord } from "./records";
import { newMatchesSql } from "./search";
import { Params } from "./sql";

// The daily Cron Trigger (docs/api/realestate.md, "Scheduled job"). The free plan allows few
// subrequests per run, so the work is a handful of statements: one transaction for the
// expiries and notices, then one statement per chunk of saved searches.

/** Days before `validUntil` when the author hears that a listing is about to expire. */
export const EXPIRING_NOTICE_DAYS = 7;
/**
 * Saved searches matched per statement, and per run. Building the SQL of 1000 searches took
 * about 10 ms of CPU on a laptop, the free plan's whole allowance, so a run takes 300.
 */
export const SAVED_SEARCH_CHUNK = 50;
export const SAVED_SEARCHES_PER_RUN = 300;

// $1 today in Damascus. Published listings past their last valid day expire; the actor is
// `system`, and `updated_by` stays the last person's.
const EXPIRE_LISTINGS = `WITH cur AS (
    SELECT id, status FROM realestate.listings
    WHERE status IN ('active','under_offer') AND valid_until < $1::date
  ), w AS (
    UPDATE realestate.listings l SET status = 'expired', version = l.version + 1,
      updated_at = now()
    FROM cur WHERE l.id = cur.id RETURNING l.*
  ), h AS (
    INSERT INTO realestate.history (entity_type, entity_id, version, snapshot, actor_id)
    SELECT 'listing', w.id, w.version, (${listingRecord("w")})::jsonb, 'system' FROM w
  ), ev AS (
    INSERT INTO realestate.status_events (entity_type, entity_id, from_status, to_status, actor_id)
    SELECT 'listing', w.id, cur.status, 'expired', 'system' FROM w JOIN cur ON cur.id = w.id
  ) SELECT count(*)::int AS n FROM w`;

// Once per last valid day: a listing whose date moves later is announced again.
const EXPIRING_NOTICES = `WITH n AS (
    INSERT INTO realestate.notifications (id, user_id, kind, listing_id, data)
    SELECT gen_random_uuid(), l.author_id, 'listing_expiring', l.id,
      jsonb_build_object('validUntil', to_char(l.valid_until, 'YYYY-MM-DD'))
    FROM realestate.listings l
    WHERE l.status IN ('active','under_offer')
      AND l.valid_until BETWEEN $1::date AND $1::date + ${EXPIRING_NOTICE_DAYS}
      AND NOT EXISTS (SELECT 1 FROM realestate.notifications x
        WHERE x.listing_id = l.id AND x.kind = 'listing_expiring'
          AND x.data->>'validUntil' = to_char(l.valid_until, 'YYYY-MM-DD'))
    RETURNING 1
  ) SELECT count(*)::int AS n FROM n`;

const EXPIRE_ID_APPROVALS = `WITH w AS (
    UPDATE realestate.id_verifications SET status = 'expired', version = version + 1
    WHERE status = 'approved' AND expires_at <= $1::timestamptz RETURNING 1
  ) SELECT count(*)::int AS n FROM w`;

// Instant alerts need Web Push, which is not in the contract yet; they run daily meanwhile.
// The order changes each day, so a run that stops at the limit skips different searches.
const SAVED_SEARCHES = `SELECT id, query,
    to_char(COALESCE(last_notified_at, created_at) AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS since
  FROM realestate.saved_searches WHERE alerts IN ('daily','instant')
  ORDER BY md5(id::text || $1::text) LIMIT ${SAVED_SEARCHES_PER_RUN}`;

type SavedSearchRow = { id: string; query: unknown; since: string };

/** One statement for a chunk: one notification per search with new matches. */
function alertsSql(searches: SavedSearchRow[], now: string) {
  const p = new Params();
  const until = `${p.add(now)}::timestamptz`;
  const matches = searches.flatMap((s) => {
    const query = listingSearchQuerySchema.safeParse(s.query);
    if (!query.success) return [];
    const since = `${p.add(s.since)}::timestamptz`;
    return [
      `SELECT ${p.add(s.id)}::uuid AS search_id, x.n, x.newest
        FROM (${newMatchesSql(query.data, p, since, until)}) x`,
    ];
  });
  if (!matches.length) return null;
  // A search deleted meanwhile is skipped by the join.
  const text = `WITH m AS (${matches.join("\nUNION ALL\n")}),
    n AS (
      INSERT INTO realestate.notifications (id, user_id, kind, listing_id, saved_search_id, data)
      SELECT gen_random_uuid(), s.user_id, 'saved_search_match', m.newest, s.id,
        jsonb_build_object('count', m.n)
      FROM m JOIN realestate.saved_searches s ON s.id = m.search_id WHERE m.n > 0
      RETURNING saved_search_id
    ), u AS (
      UPDATE realestate.saved_searches s SET last_notified_at = ${until}
      FROM n WHERE s.id = n.saved_search_id
    ) SELECT count(*)::int AS n FROM n`;
  return { text, params: p.values };
}

export type DailyResult = {
  expiredListings: number;
  expiringNotices: number;
  expiredIdApprovals: number;
  savedSearches: number;
  savedSearchAlerts: number;
};

export async function dailyJob(db: Db, now = new Date()): Promise<DailyResult> {
  const today = damascusToday(now);
  const [expired, expiring, ids, searches] = (await db.transaction([
    { text: EXPIRE_LISTINGS, params: [today] },
    { text: EXPIRING_NOTICES, params: [today] },
    { text: EXPIRE_ID_APPROVALS, params: [now.toISOString()] },
    { text: SAVED_SEARCHES, params: [today] },
  ])) as [{ n: number }[], { n: number }[], { n: number }[], SavedSearchRow[]];
  let alerts = 0;
  for (let i = 0; i < searches.length; i += SAVED_SEARCH_CHUNK) {
    const sql = alertsSql(searches.slice(i, i + SAVED_SEARCH_CHUNK), now.toISOString());
    if (!sql) continue;
    const [row] = await db.query<{ n: number }>(sql.text, sql.params);
    alerts += row?.n ?? 0;
  }
  return {
    expiredListings: expired[0]?.n ?? 0,
    expiringNotices: expiring[0]?.n ?? 0,
    expiredIdApprovals: ids[0]?.n ?? 0,
    savedSearches: searches.length,
    savedSearchAlerts: alerts,
  };
}
