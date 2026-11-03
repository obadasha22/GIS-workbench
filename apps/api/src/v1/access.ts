import type { Hono } from "hono";
import {
  accessRequestDecisionSchema,
  accessRequestInputSchema,
  accessRequestSchema,
  agencySchema,
  idSchema,
  invitationCreatedSchema,
  invitationInputSchema,
  invitationPreviewSchema,
  invitationSchema,
  INVITATION_DAYS,
  INVITER_ROLES,
  RATE_LIMITS,
  userEventSchema,
  userIdSchema,
  userSchema,
} from "@damascus/shared";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { caller, RATE_WINDOW, readBody } from "./input";
import { accessRequestRecord, agencyRecord, invitationRecord, userEventRecord } from "./records";
import { USER_COLUMNS } from "./users";
import { iso } from "../db";

const PAGE_SIZE = 20;

export function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("base64url");
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function accessRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/invitations/:token", access("public"), async (c) => {
    const token = c.req.param("token");
    const tokenHash = await sha256Hex(token);
    const [row] = await c.get("db").query<{
      role: string;
      inviterName: string;
      expiresAt: string;
      status: string;
    }>(
      `SELECT i.role, u.display_name AS "inviterName", ${iso("i.expires_at")} AS "expiresAt",
         CASE WHEN i.status = 'open' AND i.expires_at <= now() THEN 'expired' ELSE i.status END AS status
       FROM realestate.invitations i
       JOIN realestate.users u ON u.id = i.invited_by
       WHERE i.token_hash = $1`,
      [tokenHash],
    );
    if (!row) return fail(c, "invitation_invalid", 410);
    c.header("Cache-Control", "private, no-store");
    return c.json(invitationPreviewSchema.parse(row));
  });

  app.post("/invitations/:token/accept", access("account"), async (c) => {
    const user = caller(c);
    const claims = c.get("claims");
    // The token's email, not the stored one. Neon Auth does not verify emails on this platform
    // (owner, 2026-11-03): the invitation itself is the team's approval of this address.
    const email = claims?.email?.toLowerCase() ?? null;
    if (!email) return fail(c, "access_denied", 403);
    if (user.status !== "pending") return fail(c, "conflict", 409);

    const token = c.req.param("token");
    const tokenHash = await sha256Hex(token);
    const [inv] = await c.get("db").query<{
      email: string;
      status: string;
      inviterActive: boolean;
    }>(
      `SELECT i.email,
         CASE WHEN i.status = 'open' AND i.expires_at <= now() THEN 'expired' ELSE i.status END AS status,
         (u.status = 'active') AS "inviterActive"
       FROM realestate.invitations i
       JOIN realestate.users u ON u.id = i.invited_by
       WHERE i.token_hash = $1`,
      [tokenHash],
    );
    if (!inv || inv.status !== "open" || !inv.inviterActive)
      return fail(c, "invitation_invalid", 410);
    if (email !== inv.email) return fail(c, "access_denied", 403);

    // Every rule again in the one statement: a data-modifying CTE runs whether or not another
    // reads it, so each write hangs on `inv` having claimed the invitation.
    const ACCEPT_SQL = `WITH inv AS (
      UPDATE realestate.invitations i
      SET status = 'accepted', accepted_by = $1::text, accepted_at = now()
      FROM realestate.users inviter
      WHERE i.token_hash = $2 AND i.status = 'open' AND i.expires_at > now()
        AND i.email = $3::text
        AND inviter.id = i.invited_by AND inviter.status = 'active'
        AND EXISTS (SELECT 1 FROM realestate.users me
                    WHERE me.id = $1::text AND me.status = 'pending')
      RETURNING i.role, i.agency_id, i.invited_by
    ), u AS (
      UPDATE realestate.users target
      SET role = inv.role, agency_id = inv.agency_id, status = 'active',
          updated_at = now(), version = target.version + 1
      FROM inv
      WHERE target.id = $1::text
      RETURNING target.*
    ), closed AS (
      UPDATE realestate.access_requests
      SET status = 'withdrawn', version = version + 1, updated_at = now()
      WHERE user_id = $1::text AND status = 'pending' AND EXISTS (SELECT 1 FROM inv)
    ), evt AS (
      INSERT INTO realestate.user_events
        (user_id, kind, from_role, to_role, from_status, to_status, actor_id)
      SELECT $1::text, 'invitation_accepted', NULL, inv.role, 'pending', 'active', inv.invited_by
      FROM inv
    ) SELECT ${USER_COLUMNS} FROM u`;

    const [updated] = await c.get("db").query(ACCEPT_SQL, [user.id, tokenHash, email]);
    if (!updated) return fail(c, "invitation_invalid", 410);
    return c.json(userSchema.parse(updated));
  });

  app.post("/access-requests", access("account"), async (c) => {
    const user = caller(c);
    const claims = c.get("claims");
    // Unverified: a supervisor or admin approves every request, which is the check.
    const email = claims?.email?.toLowerCase() ?? null;
    if (!email) return fail(c, "access_denied", 403);
    if (user.status !== "pending") return fail(c, "conflict", 409);
    const input = await readBody(c, accessRequestInputSchema);
    if (!input) return fail(c, "invalid_input", 400);

    const [existing] = await c
      .get("db")
      .query(`SELECT 1 FROM realestate.access_requests WHERE user_id = $1 AND status = 'pending'`, [
        user.id,
      ]);
    if (existing) return fail(c, "conflict", 409);

    const [rate] = await c.get("db").query<{ count: number }>(
      `SELECT count(*)::int AS count FROM realestate.access_requests
       WHERE user_id = $1 AND created_at > now() - ${RATE_WINDOW}`,
      [user.id],
    );
    if ((rate?.count ?? 0) >= RATE_LIMITS.accessRequests) {
      return fail(c, "rate_limited", 429);
    }

    const id = crypto.randomUUID();
    const INSERT_REQ = `WITH req AS (
      INSERT INTO realestate.access_requests
        (id, user_id, email, kind, display_name, phone, reason, agency_name, license_no, status, version)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', 1)
      RETURNING *
    ), evt AS (
      INSERT INTO realestate.user_events
        (user_id, kind, from_role, to_role, from_status, to_status, actor_id)
      VALUES ($2, 'request_submitted', NULL, $4, 'pending', 'pending', $2)
    ) SELECT ${accessRequestRecord("req")} AS record FROM req`;

    const [row] = await c
      .get("db")
      .query<{ record: unknown }>(INSERT_REQ, [
        id,
        user.id,
        email,
        input.kind,
        input.displayName,
        input.phone,
        input.reason,
        input.agencyName ?? null,
        input.licenseNo ?? null,
      ]);
    if (!row) throw new Error("request_not_created");
    return c.json(accessRequestSchema.parse(row.record), 201);
  });

  app.get("/me/access-request", access("account"), async (c) => {
    const user = caller(c);
    const [row] = await c.get("db").query<{ record: unknown }>(
      `SELECT ${accessRequestRecord("r")} AS record
       FROM realestate.access_requests r
       WHERE user_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [user.id],
    );
    return c.json(row ? accessRequestSchema.parse(row.record) : null);
  });

  app.delete("/me/access-request", access("account"), async (c) => {
    const user = caller(c);
    await c.get("db").query(
      `UPDATE realestate.access_requests
       SET status = 'withdrawn', version = version + 1, updated_at = now()
       WHERE user_id = $1 AND status = 'pending'`,
      [user.id],
    );
    return c.body(null, 204);
  });

  app.post("/manage/invitations", access("supervisor"), async (c) => {
    const user = caller(c);
    const input = await readBody(c, invitationInputSchema);
    if (!input) return fail(c, "invalid_input", 400);
    if (user.role === "supervisor" && !INVITER_ROLES.supervisor.includes(input.role))
      return fail(c, "access_denied", 403);
    if (input.agencyId && input.role !== "agent") return fail(c, "invalid_input", 400);

    const [existing] = await c.get("db").query(
      `SELECT 1 FROM realestate.invitations
       WHERE lower(email) = lower($1) AND status = 'open' AND expires_at > now()`,
      [input.email],
    );
    if (existing) return fail(c, "conflict", 409);

    const [rate] = await c.get("db").query<{ count: number }>(
      `SELECT count(*)::int AS count FROM realestate.invitations
       WHERE invited_by = $1 AND created_at > now() - ${RATE_WINDOW}`,
      [user.id],
    );
    if ((rate?.count ?? 0) >= RATE_LIMITS.invitations) {
      return fail(c, "rate_limited", 429);
    }

    const token = generateToken();
    const tokenHash = await sha256Hex(token);
    const id = crypto.randomUUID();

    const INSERT_INV = `INSERT INTO realestate.invitations
        (id, token_hash, email, role, agency_id, note, status, invited_by, expires_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, now() + interval '${INVITATION_DAYS} days')
      RETURNING ${invitationRecord("realestate.invitations")} AS record`;

    const [row] = await c
      .get("db")
      .query<{ record: unknown }>(INSERT_INV, [
        id,
        tokenHash,
        input.email,
        input.role,
        input.agencyId ?? null,
        input.note ?? null,
        user.id,
      ]);
    if (!row) throw new Error("invitation_not_created");
    return c.json(
      invitationCreatedSchema.parse({
        ...(row.record as Record<string, unknown>),
        token,
      }),
      201,
    );
  });

  app.get("/manage/invitations", access("supervisor"), async (c) => {
    const user = caller(c);
    const page = Math.max(1, Number(c.req.query("page")) || 1);
    const status = c.req.query("status");
    const [row] = await c.get("db").query<{ total: number; items: unknown[] }>(
      `WITH f AS (
        SELECT * FROM realestate.invitations i
        WHERE ($1::text IS NULL OR i.invited_by = $1::text)
          AND ($2::text IS NULL OR (CASE WHEN i.status = 'open' AND i.expires_at <= now() THEN 'expired' ELSE i.status END) = $2::text)
      ) SELECT (SELECT count(*)::int FROM f) AS total,
        COALESCE((SELECT json_agg(x.record ORDER BY x.created_at DESC, x.id) FROM (
          SELECT f.id, f.created_at, ${invitationRecord("f")} AS record FROM f
          ORDER BY f.created_at DESC, f.id LIMIT ${PAGE_SIZE} OFFSET $3::int
        ) x), '[]'::json) AS items`,
      [user.role === "admin" ? null : user.id, status ?? null, (page - 1) * PAGE_SIZE],
    );
    return c.json({
      items: row?.items ?? [],
      total: row?.total ?? 0,
      page,
      pageSize: PAGE_SIZE,
    });
  });

  app.post("/manage/invitations/:id/revoke", access("supervisor"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ record: unknown }>(
      `UPDATE realestate.invitations
       SET status = 'revoked', revoked_at = now()
       WHERE id = $1 AND status = 'open' AND ($2::text IS NULL OR invited_by = $2)
       RETURNING ${invitationRecord("realestate.invitations")} AS record`,
      [id.data, user.role === "admin" ? null : user.id],
    );
    if (!row) return fail(c, "not_found", 404);
    return c.json(invitationSchema.parse(row.record));
  });

  app.get("/manage/access-requests", access("supervisor"), async (c) => {
    const page = Math.max(1, Number(c.req.query("page")) || 1);
    const status = c.req.query("status");
    const [row] = await c.get("db").query<{ total: number; items: unknown[] }>(
      `WITH f AS (
        SELECT * FROM realestate.access_requests r
        WHERE ($1::text IS NULL OR r.status = $1::text)
      ) SELECT (SELECT count(*)::int FROM f) AS total,
        COALESCE((SELECT json_agg(x.record ORDER BY x.created_at DESC, x.id) FROM (
          SELECT f.id, f.created_at, ${accessRequestRecord("f")} AS record FROM f
          ORDER BY f.created_at DESC, f.id LIMIT ${PAGE_SIZE} OFFSET $2::int
        ) x), '[]'::json) AS items`,
      [status ?? null, (page - 1) * PAGE_SIZE],
    );
    return c.json({
      items: row?.items ?? [],
      total: row?.total ?? 0,
      page,
      pageSize: PAGE_SIZE,
    });
  });

  app.post("/manage/access-requests/:id/decision", access("supervisor"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const input = await readBody(c, accessRequestDecisionSchema);
    if (!input) return fail(c, "invalid_input", 400);
    if (input.agencyId && input.role !== "agent") return fail(c, "invalid_input", 400);

    const [req] = await c.get("db").query<{
      id: string;
      userId: string;
      status: string;
      version: number;
    }>(`SELECT id, user_id AS "userId", status, version FROM realestate.access_requests WHERE id = $1`, [id.data]);
    if (!req) return fail(c, "not_found", 404);
    if (req.userId === user.id) return fail(c, "self_review", 403);
    if (req.status !== "pending") return fail(c, "invalid_transition", 409);
    if (req.version !== input.version) return fail(c, "conflict", 409);

    if (input.decision === "approve") {
      const APPROVE_SQL = `WITH req AS (
        UPDATE realestate.access_requests
        SET status = 'approved', decided_by = $2::text, decided_at = now(), version = version + 1, updated_at = now()
        WHERE id = $1 AND version = $3 AND status = 'pending'
          AND EXISTS (SELECT 1 FROM realestate.users p
                      WHERE p.id = user_id AND p.status = 'pending')
        RETURNING *
      ), u AS (
        UPDATE realestate.users
        SET role = $4::text, agency_id = $5::uuid, status = 'active', updated_at = now(), version = version + 1
        WHERE id = (SELECT user_id FROM req) RETURNING *
      ), evt AS (
        INSERT INTO realestate.user_events
          (user_id, kind, from_role, to_role, from_status, to_status, actor_id)
        SELECT req.user_id, 'request_approved', NULL, $4::text, 'pending', 'active', $2::text
        FROM req
      ) SELECT ${accessRequestRecord("req")} AS record FROM req`;

      const [row] = await c
        .get("db")
        .query<{ record: unknown }>(APPROVE_SQL, [
          id.data,
          user.id,
          input.version,
          input.role,
          input.agencyId ?? null,
        ]);
      // Decided by someone else meanwhile, or the person's status changed.
      if (!row) return fail(c, "conflict", 409);
      return c.json(accessRequestSchema.parse(row.record));
    } else {
      const REJECT_SQL = `WITH req AS (
        UPDATE realestate.access_requests
        SET status = 'rejected', decided_by = $2::text, decided_at = now(), rejection_reason = $4::text,
          version = version + 1, updated_at = now()
        WHERE id = $1 AND version = $3 AND status = 'pending' RETURNING *
      ), evt AS (
        INSERT INTO realestate.user_events
          (user_id, kind, from_role, to_role, from_status, to_status, reason, actor_id)
        SELECT req.user_id, 'request_rejected', NULL, NULL, 'pending', 'pending', $4::text, $2::text
        FROM req
      ) SELECT ${accessRequestRecord("req")} AS record FROM req`;

      const [row] = await c
        .get("db")
        .query<{ record: unknown }>(REJECT_SQL, [id.data, user.id, input.version, input.reason]);
      // Decided by someone else meanwhile, or the person's status changed.
      if (!row) return fail(c, "conflict", 409);
      return c.json(accessRequestSchema.parse(row.record));
    }
  });

  app.get("/manage/users/:id/events", access("admin"), async (c) => {
    const id = userIdSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const rows = await c.get("db").query<{ event: unknown }>(
      `SELECT ${userEventRecord("e")} AS event
       FROM realestate.user_events e
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 200`,
      [id.data],
    );
    return c.json({ events: rows.map((r) => userEventSchema.parse(r.event)) });
  });

  app.get("/manage/agencies", access("supervisor"), async (c) => {
    const rows = await c.get("db").query<{ agency: unknown }>(
      `SELECT ${agencyRecord("a")} AS agency
       FROM realestate.agencies a
       ORDER BY a.name_ar, a.id`,
    );
    return c.json({ agencies: rows.map((r) => agencySchema.parse(r.agency)) });
  });
}
