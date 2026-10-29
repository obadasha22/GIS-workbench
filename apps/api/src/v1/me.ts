import type { Hono } from "hono";
import {
  idSchema,
  idVerificationInputSchema,
  notificationsReadSchema,
  profileInputSchema,
  PUBLIC_LISTING_STATUSES,
  RATE_LIMITS,
  savedSearchInputSchema,
} from "@damascus/shared";
import { iso } from "../db";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { caller, RATE_WINDOW, readBody } from "./input";
import { updateProfile } from "./users";

const PUBLIC_STATUSES = PUBLIC_LISTING_STATUSES.map((s) => `'${s}'`).join(",");
export const SAVED_SEARCHES_MAX = 20;
export const NOTIFICATIONS_SHOWN = 50;

const favouriteJson = (f: string) =>
  `json_build_object('listingId', ${f}.listing_id, 'createdAt', ${iso(`${f}.created_at`)})`;

const savedSearchJson = (s: string) => `json_build_object('id', ${s}.id, 'userId', ${s}.user_id,
    'name', ${s}.name, 'query', ${s}.query, 'alerts', ${s}.alerts, 'version', ${s}.version,
    'lastNotifiedAt', ${iso(`${s}.last_notified_at`)}, 'createdAt', ${iso(`${s}.created_at`)},
    'updatedAt', ${iso(`${s}.updated_at`)})`;

const notificationJson = (n: string) => `json_build_object('id', ${n}.id, 'userId', ${n}.user_id,
    'kind', ${n}.kind, 'listingId', ${n}.listing_id, 'inquiryId', ${n}.inquiry_id,
    'savedSearchId', ${n}.saved_search_id, 'data', ${n}.data,
    'readAt', ${iso(`${n}.read_at`)}, 'createdAt', ${iso(`${n}.created_at`)})`;

// An approval past expires_at reads as expired before the daily job stores it.
export const idVerificationStatus = (v: string) =>
  `CASE WHEN ${v}.status = 'approved' AND ${v}.expires_at <= now() THEN 'expired'
    ELSE ${v}.status END`;
export const idVerificationJson = (v: string) => `json_build_object('id', ${v}.id,
    'userId', ${v}.user_id, 'documentType', ${v}.document_type,
    'status', ${idVerificationStatus(v)},
    'rejectionReason', ${v}.rejection_reason, 'submittedAt', ${iso(`${v}.submitted_at`)},
    'reviewedBy', ${v}.reviewed_by, 'reviewedAt', ${iso(`${v}.reviewed_at`)},
    'expiresAt', ${iso(`${v}.expires_at`)}, 'version', ${v}.version)`;

// A new favourite needs a public listing; one already saved stays readable after it closes.
const ADD_FAVOURITE = `WITH l AS (
    SELECT id FROM realestate.listings WHERE id = $2 AND status IN (${PUBLIC_STATUSES})
  ), f AS (
    INSERT INTO realestate.favourites (user_id, listing_id) SELECT $1, l.id FROM l
    ON CONFLICT DO NOTHING RETURNING *
  ), found AS (
    SELECT * FROM f UNION ALL
    SELECT * FROM realestate.favourites WHERE user_id = $1 AND listing_id = $2
  ) SELECT ${favouriteJson("found")} AS favourite FROM found LIMIT 1`;

// Creates a saved search while the user has fewer than the maximum. No row back means the id
// is taken (conflict) or the list is full.
const CREATE_SAVED_SEARCH = `WITH n AS (
    SELECT count(*)::int AS n FROM realestate.saved_searches WHERE user_id = $2
  ), s AS (
    INSERT INTO realestate.saved_searches (id, user_id, name, query, alerts)
    SELECT $1, $2, $3, $4::jsonb, $5 FROM n WHERE n.n < ${SAVED_SEARCHES_MAX}
    ON CONFLICT (id) DO NOTHING RETURNING *
  ) SELECT n.n AS count, (SELECT ${savedSearchJson("s")} FROM s) AS saved FROM n`;

const UPDATE_SAVED_SEARCH = `WITH s AS (
    UPDATE realestate.saved_searches SET name = $3, query = $4::jsonb, alerts = $5,
      version = version + 1, updated_at = now()
    WHERE id = $1 AND user_id = $2 AND version = $6 RETURNING *
  ) SELECT (SELECT ${savedSearchJson("s")} FROM s) AS saved,
    EXISTS (SELECT 1 FROM realestate.saved_searches WHERE id = $1 AND user_id = $2) AS found`;

// One pending check at a time and none while an approval is valid; the partial unique index
// settles a race between two submissions.
const SUBMIT_ID_CHECK = `WITH recent AS (
    SELECT count(*)::int AS n FROM realestate.id_verifications
    WHERE user_id = $1 AND submitted_at > now() - ${RATE_WINDOW}
  ), open AS (
    SELECT EXISTS (SELECT 1 FROM realestate.id_verifications WHERE user_id = $1
      AND (status = 'pending' OR (status = 'approved' AND expires_at > now()))) AS open
  ), v AS (
    INSERT INTO realestate.id_verifications (id, user_id, document_type, document_keys)
    SELECT gen_random_uuid(), $1, $2, $3::text[] FROM recent, open
    WHERE NOT open.open AND recent.n < ${RATE_LIMITS.idVerificationSubmissions}
    ON CONFLICT (user_id) WHERE status = 'pending' DO NOTHING RETURNING *
  ) SELECT open.open, recent.n < ${RATE_LIMITS.idVerificationSubmissions} AS allowed,
    (SELECT ${idVerificationJson("v")} FROM v) AS verification FROM recent, open`;

/** Only images the caller uploaded: the upload route keys them under id/<user id>/. */
export function ownIdKey(userId: string, key: string): boolean {
  const own = `id/${userId}/`;
  return key.startsWith(own) && key.length > own.length && !/\.\.|\/\//.test(key);
}

export function meRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/me", access("signed_in"), (c) => c.json(caller(c)));

  app.put("/me", access("signed_in"), async (c) => {
    const input = await readBody(c, profileInputSchema);
    if (!input) return fail(c, "invalid_input", 400);
    const user = await updateProfile(c.get("db"), caller(c).id, input);
    return user ? c.json(user) : fail(c, "conflict", 409);
  });

  app.get("/me/favourites", access("signed_in"), async (c) => {
    const [row] = await c.get("db").query<{ favourites: unknown[] }>(
      `SELECT COALESCE(json_agg(${favouriteJson("f")} ORDER BY f.created_at DESC, f.listing_id),
         '[]'::json) AS favourites
       FROM realestate.favourites f WHERE f.user_id = $1`,
      [caller(c).id],
    );
    return c.json({ favourites: row?.favourites ?? [] });
  });

  app.put("/me/favourites/:listingId", access("signed_in"), async (c) => {
    const id = idSchema.safeParse(c.req.param("listingId"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ favourite: unknown }>(ADD_FAVOURITE, [caller(c).id, id.data]);
    return row ? c.json(row.favourite) : fail(c, "not_found", 404);
  });

  app.delete("/me/favourites/:listingId", access("signed_in"), async (c) => {
    const id = idSchema.safeParse(c.req.param("listingId"));
    if (!id.success) return fail(c, "invalid_input", 400);
    await c
      .get("db")
      .query("DELETE FROM realestate.favourites WHERE user_id = $1 AND listing_id = $2", [
        caller(c).id,
        id.data,
      ]);
    return c.body(null, 204);
  });

  app.get("/me/saved-searches", access("signed_in"), async (c) => {
    const [row] = await c.get("db").query<{ savedSearches: unknown[] }>(
      `SELECT COALESCE(json_agg(${savedSearchJson("s")} ORDER BY s.created_at, s.id), '[]'::json)
         AS "savedSearches"
       FROM realestate.saved_searches s WHERE s.user_id = $1`,
      [caller(c).id],
    );
    return c.json({ savedSearches: row?.savedSearches ?? [] });
  });

  app.put("/me/saved-searches/:id", access("signed_in"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, savedSearchInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    // The parsed query is stored, so equal searches are stored alike.
    const values = [id.data, caller(c).id, input.name, JSON.stringify(input.query), input.alerts];
    if (input.version === 0) {
      const [row] = await c
        .get("db")
        .query<{ count: number; saved: unknown }>(CREATE_SAVED_SEARCH, values);
      if (row?.saved) return c.json(row.saved);
      return (row?.count ?? 0) >= SAVED_SEARCHES_MAX
        ? fail(c, "invalid_input", 400)
        : fail(c, "conflict", 409);
    }
    const [row] = await c
      .get("db")
      .query<{ saved: unknown; found: boolean }>(UPDATE_SAVED_SEARCH, [...values, input.version]);
    if (row?.saved) return c.json(row.saved);
    return row?.found ? fail(c, "conflict", 409) : fail(c, "not_found", 404);
  });

  app.delete("/me/saved-searches/:id", access("signed_in"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const params = [id.data, caller(c).id];
    // Saved searches have no soft delete; their alerts stay in the inbox without the link.
    await c.get("db").transaction([
      {
        text: `UPDATE realestate.notifications SET saved_search_id = NULL
          WHERE saved_search_id = $1 AND user_id = $2`,
        params,
      },
      { text: "DELETE FROM realestate.saved_searches WHERE id = $1 AND user_id = $2", params },
    ]);
    return c.body(null, 204);
  });

  app.get("/me/notifications", access("signed_in"), async (c) => {
    const [row] = await c.get("db").query<{ notifications: unknown[] }>(
      `SELECT COALESCE(json_agg(${notificationJson("n")} ORDER BY n.created_at DESC, n.id),
         '[]'::json) AS notifications
       FROM (SELECT * FROM realestate.notifications WHERE user_id = $1
         ORDER BY created_at DESC, id LIMIT ${NOTIFICATIONS_SHOWN}) n`,
      [caller(c).id],
    );
    return c.json({ notifications: row?.notifications ?? [] });
  });

  app.post("/me/notifications/read", access("signed_in"), async (c) => {
    const input = await readBody(c, notificationsReadSchema);
    if (!input) return fail(c, "invalid_input", 400);
    await c.get("db").query(
      `UPDATE realestate.notifications SET read_at = now()
       WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL`,
      [caller(c).id, input.ids],
    );
    return c.body(null, 204);
  });

  app.get("/me/id-verification", access("signed_in"), async (c) => {
    const [row] = await c.get("db").query<{ verification: unknown }>(
      `SELECT ${idVerificationJson("v")} AS verification FROM realestate.id_verifications v
       WHERE v.user_id = $1 ORDER BY v.submitted_at DESC, v.id LIMIT 1`,
      [caller(c).id],
    );
    return c.json(row?.verification ?? null);
  });

  app.post("/me/id-verification", access("signed_in"), async (c) => {
    const user = caller(c);
    const input = await readBody(c, idVerificationInputSchema);
    if (!input || !input.documentKeys.every((key) => ownIdKey(user.id, key)))
      return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ open: boolean; allowed: boolean; verification: unknown }>(SUBMIT_ID_CHECK, [
        user.id,
        input.documentType,
        input.documentKeys,
      ]);
    if (row?.verification) return c.json(row.verification);
    return row && !row.open && !row.allowed
      ? fail(c, "rate_limited", 429)
      : fail(c, "conflict", 409);
  });
}
