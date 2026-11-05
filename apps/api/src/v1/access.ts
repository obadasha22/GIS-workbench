import type { Hono } from "hono";
import {
  accessRequestDecisionSchema,
  accessRequestInputSchema,
  accessRequestSchema,
  accessRequestStatusSchema,
  agencySchema,
  idSchema,
  invitationCreatedSchema,
  invitationDecisionSchema,
  invitationInputSchema,
  invitationPreviewSchema,
  invitationSchema,
  invitationStatusSchema,
  INVITATION_DAYS,
  INVITER_ROLES,
  RATE_LIMITS,
  userEventSchema,
  userIdSchema,
  userSchema,
} from "@damascus/shared";
import type { Access, V1Env } from "./app";
import { packageExists } from "./access-packages";
import { fail } from "./errors";
import { caller, pageNumber, RATE_WINDOW, readBody, readQuery } from "./input";
import {
  accessRequestRecord,
  agencyRecord,
  invitationRecord,
  invitationStatus,
  userEventRecord,
} from "./records";
import { USER_COLUMNS } from "./users";
import { iso } from "../db";

const PAGE_SIZE = 20;
const LIFETIME = `interval '${INVITATION_DAYS} days'`;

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

// Accepting: every rule again in the one statement, since a data-modifying CTE runs whether or
// not another reads it, so each write hangs on `inv` having claimed the invitation. A pending
// account takes any role; an active one only an admin invitation (the one way to become an
// admin). `cur` reads the account as it was before the statement. A client invitation brings
// the client's access package. $1 user, $2 token hash.
const ACCEPT_SQL = `WITH inv AS (
    UPDATE realestate.invitations i
    SET status = 'accepted', accepted_by = $1::text, accepted_at = now(), version = i.version + 1
    FROM realestate.users inviter
    WHERE i.token_hash = $2 AND i.status = 'open' AND i.expires_at > now()
      AND inviter.id = i.invited_by AND inviter.status = 'active'
      AND EXISTS (SELECT 1 FROM realestate.users me WHERE me.id = $1::text
        AND (me.status = 'pending'
          OR (me.status = 'active' AND i.role = 'admin' AND me.role <> 'admin')))
    RETURNING i.role, i.agency_id, i.invited_by, i.package_id, i.access_overrides, i.access_until
  ), cur AS (
    SELECT role, status FROM realestate.users WHERE id = $1::text
  ), u AS (
    UPDATE realestate.users target
    SET role = inv.role, agency_id = inv.agency_id, status = 'active',
        package_id = inv.package_id, access_overrides = inv.access_overrides,
        access_until = inv.access_until, updated_at = now(), version = target.version + 1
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
    SELECT $1::text, 'invitation_accepted', cur.role, inv.role, cur.status, 'active', inv.invited_by
    FROM inv, cur
  ) SELECT ${USER_COLUMNS} FROM u`;

export function accessRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/invitations/:token", access("public"), async (c) => {
    const tokenHash = await sha256Hex(c.req.param("token"));
    const [row] = await c.get("db").query<Record<string, unknown>>(
      `SELECT i.email, i.role, u.display_name AS "inviterName",
         ${iso("i.expires_at")} AS "expiresAt", ${invitationStatus("i")} AS status
       FROM realestate.invitations i
       JOIN realestate.users u ON u.id = i.invited_by
       WHERE i.token_hash = $1`,
      [tokenHash],
    );
    if (!row) return fail(c, "invitation_invalid", 410);
    c.header("Cache-Control", "private, no-store");
    return c.json(invitationPreviewSchema.parse(row));
  });

  // The link is the key: no email check, since emails are not verified on this platform (owner,
  // 2026-11-03) and a check would only stop the real invitee using another address.
  app.post("/invitations/:token/accept", access("account"), async (c) => {
    const user = caller(c);
    const tokenHash = await sha256Hex(c.req.param("token"));
    const [inv] = await c.get("db").query<{ role: string; status: string; inviterActive: boolean }>(
      `SELECT i.role, ${invitationStatus("i")} AS status, (u.status = 'active') AS "inviterActive"
       FROM realestate.invitations i
       JOIN realestate.users u ON u.id = i.invited_by
       WHERE i.token_hash = $1`,
      [tokenHash],
    );
    if (!inv || inv.status !== "open" || !inv.inviterActive)
      return fail(c, "invitation_invalid", 410);
    if (user.status === "suspended" || user.status === "closed")
      return fail(c, "not_approved", 403);
    if (user.status === "active" && (inv.role !== "admin" || user.role === "admin"))
      return fail(c, "already_member", 409);

    const [updated] = await c.get("db").query(ACCEPT_SQL, [user.id, tokenHash]);
    if (!updated) return fail(c, "invitation_invalid", 410);
    return c.json(userSchema.parse(updated));
  });

  // The second admin's yes on an admin invitation: its link starts working. Never the inviter.
  app.post("/invitations/:id/approve", access("admin"), async (c) => {
    const admin = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, invitationDecisionSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ record: unknown }>(
      `UPDATE realestate.invitations
       SET status = 'open', approved_by = $2, approved_at = now(), version = version + 1
       WHERE id = $1 AND status = 'awaiting_approval' AND expires_at > now()
         AND version = $3 AND invited_by <> $2
       RETURNING ${invitationRecord("realestate.invitations")} AS record`,
      [id.data, admin.id, input.version],
    );
    if (row) return c.json(invitationSchema.parse(row.record));
    const [own] = await c
      .get("db")
      .query(`SELECT 1 FROM realestate.invitations WHERE id = $1 AND invited_by = $2`, [
        id.data,
        admin.id,
      ]);
    // Approved or revoked by someone else meanwhile, or lapsed.
    return own ? fail(c, "self_review", 403) : fail(c, "conflict", 409);
  });

  // The second admin's no: the admin invitation closes.
  app.post("/invitations/:id/reject", access("admin"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, invitationDecisionSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ record: unknown }>(
      `UPDATE realestate.invitations
       SET status = 'revoked', revoked_at = now(), version = version + 1
       WHERE id = $1 AND status = 'awaiting_approval' AND version = $2
       RETURNING ${invitationRecord("realestate.invitations")} AS record`,
      [id.data, input.version],
    );
    if (!row) return fail(c, "conflict", 409);
    return c.json(invitationSchema.parse(row.record));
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
    // Access packages apply to clients only (migration 011).
    const clientAccess = input.access ?? null;
    if (clientAccess && input.role !== "member") return fail(c, "invalid_input", 400);
    if (clientAccess?.packageId && !(await packageExists(c.get("db"), clientAccess.packageId)))
      return fail(c, "not_found", 404);
    const db = c.get("db");

    // An active account needs no invitation, except to become an admin; the Users page changes
    // the others.
    const [member] = await db.query<{ role: string }>(
      `SELECT role FROM realestate.users WHERE email = $1 AND status = 'active' LIMIT 1`,
      [input.email],
    );
    if (member && (input.role !== "admin" || member.role === "admin"))
      return fail(c, "already_member", 409);

    // Lapsed invitations get their stored status, so only a live one blocks a new link. The
    // unique index answers a double click with `conflict` too.
    await db.query(
      `UPDATE realestate.invitations SET status = 'expired'
       WHERE email = $1 AND status = 'open' AND expires_at <= now()`,
      [input.email],
    );
    const [existing] = await db.query(
      `SELECT 1 FROM realestate.invitations
       WHERE email = $1 AND status IN ('open', 'awaiting_approval')`,
      [input.email],
    );
    if (existing) return fail(c, "conflict", 409);

    const [rate] = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM realestate.invitations
       WHERE invited_by = $1 AND created_at > now() - ${RATE_WINDOW}`,
      [user.id],
    );
    if ((rate?.count ?? 0) >= RATE_LIMITS.invitations) {
      return fail(c, "rate_limited", 429);
    }

    const token = generateToken();
    const tokenHash = await sha256Hex(token);
    // An admin invitation waits for another active admin, if there is one.
    const INSERT_INV = `INSERT INTO realestate.invitations
        (id, token_hash, email, role, agency_id, note, status, invited_by, expires_at,
         package_id, access_overrides, access_until)
      VALUES ($1, $2, $3, $4, $5, $6,
        CASE WHEN $4::text = 'admin' AND EXISTS (SELECT 1 FROM realestate.users a
          WHERE a.role = 'admin' AND a.status = 'active' AND a.id <> $7::text)
          THEN 'awaiting_approval' ELSE 'open' END,
        $7, now() + ${LIFETIME}, $8::uuid, $9::jsonb, $10::date)
      RETURNING ${invitationRecord("realestate.invitations")} AS record`;

    const [row] = await db.query<{ record: unknown }>(INSERT_INV, [
      crypto.randomUUID(),
      tokenHash,
      input.email,
      input.role,
      input.agencyId ?? null,
      input.note ?? null,
      user.id,
      clientAccess?.packageId ?? null,
      clientAccess?.overrides ? JSON.stringify(clientAccess.overrides) : null,
      clientAccess?.until ?? null,
    ]);
    if (!row) throw new Error("invitation_not_created");
    return c.json(
      invitationCreatedSchema.parse({ ...(row.record as Record<string, unknown>), token }),
      201,
    );
  });

  app.get("/manage/invitations", access("supervisor"), async (c) => {
    const user = caller(c);
    const query = readQuery(c, ["status", "page"]);
    const status =
      query?.status === undefined ? null : invitationStatusSchema.safeParse(query.status);
    const page = pageNumber(query?.page);
    if (!query || status?.success === false || !page) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ total: number; items: unknown[] }>(
      `WITH f AS (
        SELECT * FROM realestate.invitations i
        WHERE ($1::text IS NULL OR i.invited_by = $1::text)
          AND ($2::text IS NULL OR ${invitationStatus("i")} = $2::text)
      ) SELECT (SELECT count(*)::int FROM f) AS total,
        COALESCE((SELECT json_agg(x.record ORDER BY x.created_at DESC, x.id) FROM (
          SELECT f.id, f.created_at, ${invitationRecord("f")} AS record FROM f
          ORDER BY f.created_at DESC, f.id LIMIT ${PAGE_SIZE} OFFSET $3::int
        ) x), '[]'::json) AS items`,
      [user.role === "admin" ? null : user.id, status?.data ?? null, (page - 1) * PAGE_SIZE],
    );
    return c.json({
      items: row?.items ?? [],
      total: row?.total ?? 0,
      page,
      pageSize: PAGE_SIZE,
    });
  });

  // A fresh link for a lost or lapsed invitation: the old link stops working, and the new one
  // lasts the full lifetime. An admin invitation still waiting keeps waiting.
  app.post("/manage/invitations/:id/renew", access("supervisor"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const token = generateToken();
    const [row] = await c.get("db").query<{ record: unknown }>(
      `UPDATE realestate.invitations
       SET token_hash = $3, expires_at = now() + ${LIFETIME}, version = version + 1,
         status = CASE WHEN status = 'awaiting_approval' THEN status ELSE 'open' END
       WHERE id = $1 AND status IN ('open', 'expired', 'awaiting_approval')
         AND ($2::text IS NULL OR invited_by = $2)
       RETURNING ${invitationRecord("realestate.invitations")} AS record`,
      [id.data, user.role === "admin" ? null : user.id, await sha256Hex(token)],
    );
    if (!row) return fail(c, "not_found", 404);
    return c.json(
      invitationCreatedSchema.parse({ ...(row.record as Record<string, unknown>), token }),
    );
  });

  app.post("/manage/invitations/:id/revoke", access("supervisor"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ record: unknown }>(
      `UPDATE realestate.invitations
       SET status = 'revoked', revoked_at = now(), version = version + 1
       WHERE id = $1 AND status IN ('open', 'awaiting_approval')
         AND ($2::text IS NULL OR invited_by = $2)
       RETURNING ${invitationRecord("realestate.invitations")} AS record`,
      [id.data, user.role === "admin" ? null : user.id],
    );
    if (!row) return fail(c, "not_found", 404);
    return c.json(invitationSchema.parse(row.record));
  });

  app.get("/manage/access-requests", access("supervisor"), async (c) => {
    const query = readQuery(c, ["status", "page"]);
    const parsed =
      query?.status === undefined ? null : accessRequestStatusSchema.safeParse(query.status);
    const page = pageNumber(query?.page);
    if (!query || parsed?.success === false || !page) return fail(c, "invalid_input", 400);
    const status = parsed?.data;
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
    // Access packages apply to clients only (migration 011).
    const clientAccess = input.access ?? null;
    if (clientAccess && (input.decision !== "approve" || input.role !== "member"))
      return fail(c, "invalid_input", 400);
    if (clientAccess?.packageId && !(await packageExists(c.get("db"), clientAccess.packageId)))
      return fail(c, "not_found", 404);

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
        SET role = $4::text, agency_id = $5::uuid, status = 'active', updated_at = now(), version = version + 1,
          package_id = $6::uuid, access_overrides = $7::jsonb, access_until = $8::date
        WHERE id = (SELECT user_id FROM req) RETURNING *
      ), evt AS (
        INSERT INTO realestate.user_events
          (user_id, kind, from_role, to_role, from_status, to_status, actor_id, access)
        SELECT req.user_id, 'request_approved', NULL, $4::text, 'pending', 'active', $2::text,
          $9::jsonb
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
          clientAccess?.packageId ?? null,
          clientAccess?.overrides ? JSON.stringify(clientAccess.overrides) : null,
          clientAccess?.until ?? null,
          clientAccess ? JSON.stringify(clientAccess) : null,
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
