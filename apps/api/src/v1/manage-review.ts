import type { Hono } from "hono";
import { idSchema, idVerificationDecisionSchema, ID_VERIFICATION_STATUSES } from "@damascus/shared";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { caller, PAGE_SIZE, pageNumber, readBody, readQuery } from "./input";
import { idVerificationJson, idVerificationStatus } from "./me";
import { listingRecord, parcelRecord } from "./records";

// The supervisor's queue and the ID checks (supervisor and up). Listing and parcel decisions go
// through their status routes; an ID check is decided here, never by its own user.

export const REVIEW_LIMIT = 500;
/** An approved ID check lasts a year. */
export const ID_APPROVAL_LASTS = "interval '1 year'";

// What waits longest comes first: the last edit is when it was sent to review.
const inReview = (table: string, record: (row: string) => string) => `COALESCE((
    SELECT json_agg(x.record ORDER BY x.updated_at, x.id) FROM (
      SELECT r.id, r.updated_at, ${record("r")} AS record FROM realestate.${table} r
      WHERE r.status = 'in_review' ORDER BY r.updated_at, r.id LIMIT ${REVIEW_LIMIT}
    ) x), '[]'::json)`;
const REVIEW = `SELECT ${inReview("listings", listingRecord)} AS listings,
  ${inReview("parcels", parcelRecord)} AS parcels`;

// Pending checks oldest first (a queue); the rest newest first. $1 status, $2 offset.
const LIST_ID_CHECKS = `WITH f AS (
    SELECT v.*, CASE WHEN $1::text = 'pending' THEN 1 ELSE -1 END
      * extract(epoch FROM v.submitted_at) AS k
    FROM realestate.id_verifications v
    WHERE $1::text IS NULL OR ${idVerificationStatus("v")} = $1::text
  ) SELECT (SELECT count(*)::int FROM f) AS total,
    COALESCE((SELECT json_agg(x.record ORDER BY x.k, x.id) FROM (
      SELECT f.id, f.k, ${idVerificationJson("f")} AS record FROM f
      ORDER BY f.k, f.id LIMIT ${PAGE_SIZE} OFFSET $2::int
    ) x), '[]'::json) AS items`;

// $1 id, $2 version read, $3 supervisor, $4 new status, $5 rejection reason. Only a pending check
// of someone else changes; the user hears of the result in the inbox.
const DECIDE = `WITH cur AS (
    SELECT v.id, v.user_id, v.status, v.version FROM realestate.id_verifications v
    WHERE v.id = $1::uuid
  ), w AS (
    UPDATE realestate.id_verifications v SET status = $4::text, rejection_reason = $5::text,
      reviewed_by = $3::text, reviewed_at = now(),
      expires_at = CASE WHEN $4::text = 'approved' THEN now() + ${ID_APPROVAL_LASTS} END,
      version = v.version + 1
    FROM cur WHERE v.id = cur.id AND v.version = $2::int AND v.status = 'pending'
      AND v.user_id <> $3::text
    RETURNING v.*
  ), n AS (
    INSERT INTO realestate.notifications (id, user_id, kind, data)
    SELECT gen_random_uuid(), w.user_id, 'id_verification_result',
      jsonb_strip_nulls(jsonb_build_object('status', w.status, 'reason', w.rejection_reason))
    FROM w
  ) SELECT (SELECT ${idVerificationJson("w")} FROM w) AS record,
    cur.user_id, cur.status, cur.version
  FROM (SELECT 1) one LEFT JOIN cur ON true`;

export function manageReviewRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/manage/review", access("supervisor"), async (c) => {
    const [row] = await c.get("db").query<{ listings: unknown[]; parcels: unknown[] }>(REVIEW);
    return c.json({ listings: row?.listings ?? [], parcels: row?.parcels ?? [] });
  });

  app.get("/manage/id-verifications", access("supervisor"), async (c) => {
    const query = readQuery(c, ["status", "page"]);
    const status = query?.status ?? null;
    const page = pageNumber(query?.page);
    if (
      !query ||
      (status !== null && !(ID_VERIFICATION_STATUSES as readonly string[]).includes(status)) ||
      !page
    )
      return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ total: number; items: unknown[] }>(LIST_ID_CHECKS, [status, (page - 1) * PAGE_SIZE]);
    return c.json({ items: row?.items ?? [], total: row?.total ?? 0, page, pageSize: PAGE_SIZE });
  });

  app.post("/manage/id-verifications/:id/decision", access("supervisor"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, idVerificationDecisionSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{
      record: unknown;
      user_id: string | null;
      status: string | null;
      version: number | null;
    }>(DECIDE, [id.data, input.version, user.id, input.decision === "approve" ? "approved" : "rejected", input.rejectionReason]);
    if (row?.record) return c.json(row.record);
    if (!row?.user_id) return fail(c, "not_found", 404);
    // Nobody decides their own check, and a decided check stays decided.
    if (row.user_id === user.id) return fail(c, "self_review", 403);
    if (row.version !== input.version) return fail(c, "conflict", 409);
    return fail(c, "invalid_transition", 409);
  });
}
