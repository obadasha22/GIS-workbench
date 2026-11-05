import type { Hono } from "hono";
import {
  agencyInputSchema,
  dateSchema,
  fxRateInputSchema,
  idSchema,
  userAccessChangeSchema,
  userIdSchema,
  userRoleSchema,
} from "@damascus/shared";
import { iso } from "../db";
import type { Access, V1Env } from "./app";
import { priceUsdSql } from "./derived";
import { fail } from "./errors";
import { caller, PAGE_SIZE, pageNumber, readBody, readQuery } from "./input";
import { foldSql } from "./sql";
import { agencyRecord, upsert, valuesCte, withHistory, written } from "./records";
import { textWords } from "./search";
import { day, Params } from "./sql";
import { USER_COLUMNS } from "./users";

// Admin routes: users and their access, agencies, the owner-names audit log and the exchange
// rate. Users have no history entity; an access change keeps only the new version and writes
// one user event with the old and new role and status.

const USER_TEXT = `u.display_name || ' ' || u.id || ' ' || COALESCE(u.phone, '') || ' ' ||
  COALESCE(u.email, '')`;

// $1 id, $2 role, $3 status, $4 agency, $5 agent verified, $6 version read, $7 reason, $8 actor.
const CHANGE_ACCESS = `WITH cur AS (SELECT id, role, status, email FROM realestate.users WHERE id = $1::text),
  u AS (
    UPDATE realestate.users SET role = $2::text, status = $3::text, agency_id = $4::uuid,
      agent_verified = $5::boolean, version = version + 1, updated_at = now()
    WHERE id = $1::text AND version = $6::int AND ($2::text <> 'admin' OR role = 'admin')
    RETURNING *
  ), e AS (
    INSERT INTO realestate.user_events
      (user_id, kind, from_role, to_role, from_status, to_status, reason, actor_id)
    SELECT u.id, 'access_changed', cur.role, u.role, cur.status, u.status, $7::text, $8::text
    FROM u, cur
  ), rev AS (
    UPDATE realestate.invitations SET status = 'revoked', revoked_at = now(), version = version + 1
    WHERE status IN ('open', 'awaiting_approval') AND (invited_by = $1::text OR email = (SELECT email FROM cur))
      AND $3::text IN ('suspended', 'closed') AND EXISTS (SELECT 1 FROM u)
  ) SELECT (SELECT row_to_json(x) FROM (SELECT ${USER_COLUMNS} FROM u) x) AS record,
    EXISTS (SELECT 1 FROM cur) AS found`;

// Newest first. $1 parcel, $2 viewer, $3 offset.
const LIST_OWNER_VIEWS = `WITH f AS (
    SELECT * FROM realestate.owner_name_views o
    WHERE ($1::uuid IS NULL OR o.parcel_id = $1::uuid)
      AND ($2::text IS NULL OR o.viewer_id = $2::text)
  ) SELECT (SELECT count(*)::int FROM f) AS total,
    COALESCE((SELECT json_agg(json_build_object('id', x.id, 'viewerId', x.viewer_id,
        'parcelId', x.parcel_id, 'partyIds', to_json(x.party_ids), 'reason', x.reason,
        'viewedAt', ${iso("x.viewed_at")}) ORDER BY x.viewed_at DESC, x.id DESC)
      FROM (SELECT * FROM f ORDER BY f.viewed_at DESC, f.id DESC
        LIMIT ${PAGE_SIZE} OFFSET $3::int) x), '[]'::json) AS items`;

// A day is set once and may be corrected; the latest day prices every SYP listing.
const SET_FX_RATE = `INSERT INTO realestate.fx_rates (day, syp_per_usd, set_by)
  VALUES ($1::date, $2::numeric, $3::text)
  ON CONFLICT (day) DO UPDATE SET syp_per_usd = EXCLUDED.syp_per_usd,
    set_by = EXCLUDED.set_by, created_at = now()
  RETURNING json_build_object('day', ${day("day")}, 'sypPerUsd', syp_per_usd::float8,
    'setBy', set_by, 'createdAt', ${iso("created_at")}) AS rate`;
// price_usd is derived: refreshing it changes no version and stores no history.
const REFRESH_PRICES = `UPDATE realestate.listings l SET price_usd = n.usd
  FROM (SELECT id, ${priceUsdSql("price_amount", "price_currency", "rent_period")} AS usd
    FROM realestate.listings WHERE price_currency = 'SYP') n
  WHERE l.id = n.id AND l.price_usd IS DISTINCT FROM n.usd`;

/** Today in Damascus, where the rate is read. */
export function damascusToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Damascus" }).format(now);
}

export function manageAdminRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/manage/users", access("admin"), async (c) => {
    const query = readQuery(c, ["role", "q", "page"]);
    const role = query?.role === undefined ? null : userRoleSchema.safeParse(query.role);
    const q = query?.q?.trim();
    const page = pageNumber(query?.page);
    if (!query || role?.success === false || q === "" || (q?.length ?? 0) > 200 || !page)
      return fail(c, "invalid_input", 400);
    // Every word of the query appears in the name, the id or the phone.
    const p = new Params();
    const where = ["true"];
    if (role) where.push(`u.role = ${p.add(role.data)}::text`);
    for (const word of textWords(q)) where.push(`t.folded LIKE ${p.add(`%${word}%`)}`);
    const [row] = await c.get("db").query<{ total: number; items: unknown[] }>(
      `WITH f AS (
        SELECT u.* FROM realestate.users u, LATERAL (SELECT ${foldSql(USER_TEXT)} AS folded) t
        WHERE ${where.join(" AND ")}
      ) SELECT (SELECT count(*)::int FROM f) AS total,
        COALESCE((SELECT json_agg(to_jsonb(x) - 'k' ORDER BY x.k DESC, x.id) FROM (
          SELECT u.created_at AS k, ${USER_COLUMNS} FROM f u
          ORDER BY u.created_at DESC, u.id LIMIT ${PAGE_SIZE} OFFSET ${p.add((page - 1) * PAGE_SIZE)}::int
        ) x), '[]'::json) AS items`,
      p.values,
    );
    return c.json({ items: row?.items ?? [], total: row?.total ?? 0, page, pageSize: PAGE_SIZE });
  });

  app.put("/manage/users/:id/access", access("admin"), async (c) => {
    const user = caller(c);
    const id = userIdSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, userAccessChangeSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    // Only agents belong to an agency or carry the agent check.
    if (input.role !== "agent" && (input.agencyId !== null || input.agentVerified))
      return fail(c, "invalid_input", 400);
    // An admin never changes their own access, so one admin always remains.
    if (id.data === user.id) return fail(c, "self_review", 403);
    // Nobody becomes an admin here: only an admin invitation, approved by a second admin, does
    // (migration 012). The statement checks it again.
    if (input.role === "admin") {
      const [target] = await c
        .get("db")
        .query<{ role: string | null }>(`SELECT role FROM realestate.users WHERE id = $1`, [
          id.data,
        ]);
      if (target && target.role !== "admin") return fail(c, "second_admin_required", 403);
    }
    const [row] = await c
      .get("db")
      .query<{ record: unknown; found: boolean }>(CHANGE_ACCESS, [
        id.data,
        input.role,
        input.status,
        input.agencyId,
        input.agentVerified,
        input.version,
        input.reason,
        user.id,
      ]);
    return written(c, row);
  });

  app.put("/manage/agencies/:id", access("admin"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, agencyInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const values = {
      name_ar: `${p.add(input.name.ar)}::text`,
      name_en: `${p.add(input.name.en ?? null)}::text`,
      license_no: `${p.add(input.licenseNo)}::text`,
      phone: `${p.add(input.phone)}::text`,
      verified: `${p.add(input.verified)}::boolean`,
    };
    const ctes = [valuesCte({ id: `${p.add(id.data)}::uuid`, ...values })];
    if (input.version > 0)
      ctes.push(`cur AS (SELECT a.id FROM realestate.agencies a, v WHERE a.id = v.id)`);
    const version = input.version > 0 ? `${p.add(input.version)}::int` : null;
    ctes.push(upsert("agencies", values, version, actor));
    const sql = `${withHistory("agency", ctes, agencyRecord, actor)}
      SELECT (SELECT record FROM j) AS record
        ${version ? ", EXISTS (SELECT 1 FROM cur) AS found" : ""}`;
    const [row] = await c.get("db").query<{ record: unknown; found?: boolean }>(sql, p.values);
    return written(c, row);
  });

  app.get("/manage/owner-views", access("admin"), async (c) => {
    const query = readQuery(c, ["parcelId", "viewerId", "page"]);
    const parcel = query?.parcelId === undefined ? null : idSchema.safeParse(query.parcelId);
    const viewer = query?.viewerId === undefined ? null : userIdSchema.safeParse(query.viewerId);
    const page = pageNumber(query?.page);
    if (!query || parcel?.success === false || viewer?.success === false || !page)
      return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ total: number; items: unknown[] }>(LIST_OWNER_VIEWS, [
        parcel?.data ?? null,
        viewer?.data ?? null,
        (page - 1) * PAGE_SIZE,
      ]);
    return c.json({ items: row?.items ?? [], total: row?.total ?? 0, page, pageSize: PAGE_SIZE });
  });

  app.put("/manage/fx-rates/:day", access("admin"), async (c) => {
    const user = caller(c);
    const date = dateSchema.safeParse(c.req.param("day"));
    const input = await readBody(c, fxRateInputSchema);
    // A future day would price every listing before its time.
    if (!date.success || !input || date.data > damascusToday())
      return fail(c, "invalid_input", 400);
    const [rates] = await c.get("db").transaction([
      { text: SET_FX_RATE, params: [date.data, input.sypPerUsd, user.id] },
      { text: REFRESH_PRICES, params: [] },
    ]);
    return c.json(rates![0]!.rate);
  });
}
