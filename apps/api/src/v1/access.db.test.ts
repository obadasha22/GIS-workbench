import { createHash } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  accessRequestSchema,
  invitationCreatedSchema,
  invitationPreviewSchema,
  RATE_LIMITS,
  userSchema,
} from "@damascus/shared";
import type { TokenClaims } from "../auth";
import { v1Routes } from "./app";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";

// The invitation and access-request routes against the local PostGIS (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };

// The bearer token is `<user id>|<email>|<verified>`, so each call states its own claims.
const verify = async (header: string | undefined): Promise<TokenClaims | null> => {
  const [sub, email, verified] = header?.replace("Bearer ", "").split("|") ?? [];
  if (!sub) return null;
  return { sub, name: null, email: email || null, emailVerified: verified !== "no" };
};
const routes = v1Routes({ db: () => pgDb(pool), verify });

const ADMIN = "sample-admin-1";
const SUPERVISOR = "sample-supervisor-1";
const OTHER_SUPERVISOR = "test-supervisor-2";
const MEMBER = "sample-member-1";
const NEWCOMER = "test-newcomer-1";
const NEWCOMER_EMAIL = "newcomer@example.org";
const token = (user: string, email = `${user}@example.org`, verified = "yes") =>
  `${user}|${email}|${verified}`;
const AS_NEWCOMER = token(NEWCOMER, NEWCOMER_EMAIL);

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
const errorOf = (code: string, status: number) => ({ status, body: { error: code } });

const invite = (auth: string, input: Record<string, unknown> = {}) =>
  call(auth, "POST", "/manage/invitations", { email: NEWCOMER_EMAIL, role: "member", ...input });
async function invited(auth = token(SUPERVISOR), input: Record<string, unknown> = {}) {
  const res = await invite(auth, input);
  expect(res.status).toBe(201);
  return invitationCreatedSchema.parse(res.body);
}
const REQUEST = {
  kind: "member",
  displayName: "Sample Newcomer",
  phone: "+963110000123",
  reason: "I am looking for land in Damascus.",
};
async function requested() {
  const res = await call(AS_NEWCOMER, "POST", "/access-requests", REQUEST);
  expect(res.status).toBe(201);
  return accessRequestSchema.parse(res.body);
}
const events = async (user: string) =>
  (
    await pool.query(
      `SELECT kind, to_role, to_status, actor_id FROM realestate.user_events
       WHERE user_id = $1 ORDER BY id`,
      [user],
    )
  ).rows;
const userRow = async (user: string) =>
  (await pool.query(`SELECT role, status FROM realestate.users WHERE id = $1`, [user])).rows[0];

beforeAll(async () => {
  await seedFixtures(pool);
});
beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query(
    `INSERT INTO realestate.users (id, role, status, display_name)
     VALUES ($1, 'supervisor', 'active', 'Supervisor 2')`,
    [OTHER_SUPERVISOR],
  );
  // The newcomer's first signed-in request creates their pending row.
  expect((await call(AS_NEWCOMER, "GET", "/me")).status).toBe(200);
});
afterAll(async () => {
  await pool.end();
});

describe("invitations", () => {
  it("previews with the label email, and refuses unknown tokens", async () => {
    const created = await invited();
    const preview = await call(null, "GET", `/invitations/${created.token}`);
    expect(preview.status).toBe(200);
    expect(invitationPreviewSchema.parse(preview.body)).toMatchObject({
      email: NEWCOMER_EMAIL,
      role: "member",
      status: "open",
    });
    expect(await call(null, "GET", "/invitations/nope")).toEqual(
      errorOf("invitation_invalid", 410),
    );
  });

  it("stores only the token's hash", async () => {
    const created = await invited();
    const { rows } = await pool.query(
      `SELECT token_hash FROM realestate.invitations WHERE id = $1`,
      [created.id],
    );
    expect(rows[0].token_hash).toBe(createHash("sha256").update(created.token).digest("hex"));
    expect(rows[0].token_hash).not.toBe(created.token);
  });

  it("lets a supervisor invite only agents and members, one live invitation per email", async () => {
    expect(await invite(token(SUPERVISOR), { role: "editor" })).toEqual(
      errorOf("access_denied", 403),
    );
    expect((await invite(token(ADMIN), { role: "editor" })).status).toBe(201);
    expect(await invite(token(SUPERVISOR))).toEqual(errorOf("conflict", 409));
    expect(await invite(token(MEMBER))).toEqual(errorOf("access_denied", 403));
  });

  it("refuses an invitation for an email whose account is already active", async () => {
    await pool.query(`UPDATE realestate.users SET email = $2 WHERE id = $1`, [
      MEMBER,
      "active-member@example.org",
    ]);
    expect(await invite(token(SUPERVISOR), { email: "active-member@example.org" })).toEqual(
      errorOf("already_member", 409),
    );
  });

  it("accepts once, with any email, makes the user active and logs it", async () => {
    const created = await invited();
    // The link is the key: the email is only the team's label.
    const asOther = token(NEWCOMER, "a-different-address@example.org");
    const accepted = await call(asOther, "POST", `/invitations/${created.token}/accept`);
    expect(accepted.status).toBe(200);
    expect(userSchema.parse(accepted.body)).toMatchObject({ role: "member", status: "active" });
    expect(await events(NEWCOMER)).toEqual([
      {
        kind: "invitation_accepted",
        to_role: "member",
        to_status: "active",
        actor_id: SUPERVISOR,
      },
    ]);
    // Used now: nobody else can take it.
    expect(await call(AS_NEWCOMER, "POST", `/invitations/${created.token}/accept`)).toEqual(
      errorOf("invitation_invalid", 410),
    );
    const other = token("test-newcomer-2", NEWCOMER_EMAIL);
    expect(await call(other, "POST", `/invitations/${created.token}/accept`)).toEqual(
      errorOf("invitation_invalid", 410),
    );
  });

  it("refuses a revoked or expired invitation, and an active account", async () => {
    const created = await invited();
    const path = `/invitations/${created.token}/accept`;
    expect(await call(token(MEMBER), "POST", path)).toEqual(errorOf("already_member", 409));

    await pool.query(
      `UPDATE realestate.invitations SET expires_at = now() - interval '1 s' WHERE id = $1`,
      [created.id],
    );
    expect(await call(AS_NEWCOMER, "POST", path)).toEqual(errorOf("invitation_invalid", 410));
    await pool.query(
      `UPDATE realestate.invitations SET expires_at = now() + interval '1 day' WHERE id = $1`,
      [created.id],
    );

    // Only the inviter or the admin revokes.
    const revoke = `/manage/invitations/${created.id}/revoke`;
    expect(await call(token(OTHER_SUPERVISOR), "POST", revoke)).toEqual(errorOf("not_found", 404));
    expect((await call(token(SUPERVISOR), "POST", revoke)).status).toBe(200);
    expect(await call(AS_NEWCOMER, "POST", path)).toEqual(errorOf("invitation_invalid", 410));
    expect((await userRow(NEWCOMER)).status).toBe("pending");
  });

  it("gives a lost or lapsed invitation a new link; the old one stops working", async () => {
    const created = await invited();
    await pool.query(
      `UPDATE realestate.invitations SET expires_at = now() - interval '1 s' WHERE id = $1`,
      [created.id],
    );
    const renew = `/manage/invitations/${created.id}/renew`;
    expect(await call(token(OTHER_SUPERVISOR), "POST", renew)).toEqual(errorOf("not_found", 404));
    const renewed = await call(token(SUPERVISOR), "POST", renew);
    expect(renewed.status).toBe(200);
    const fresh = invitationCreatedSchema.parse(renewed.body);
    expect(fresh).toMatchObject({ id: created.id, status: "open" });
    expect(fresh.token).not.toBe(created.token);

    expect(await call(AS_NEWCOMER, "POST", `/invitations/${created.token}/accept`)).toEqual(
      errorOf("invitation_invalid", 410),
    );
    expect((await call(AS_NEWCOMER, "POST", `/invitations/${fresh.token}/accept`)).status).toBe(
      200,
    );
    // Used: no more new links.
    expect(await call(token(SUPERVISOR), "POST", renew)).toEqual(errorOf("not_found", 404));
  });

  it("lets a new invitation replace a lapsed one for the same email", async () => {
    const first = await invited();
    await pool.query(
      `UPDATE realestate.invitations SET expires_at = now() - interval '1 s' WHERE id = $1`,
      [first.id],
    );
    expect((await invite(token(SUPERVISOR))).status).toBe(201);
  });

  it("carries a client's access package to the account", async () => {
    const [pkg] = (
      await pool.query(`SELECT id FROM realestate.access_packages WHERE is_default LIMIT 1`)
    ).rows;
    const created = await invited(token(SUPERVISOR), {
      access: { packageId: pkg.id, overrides: null, until: "2027-01-31" },
    });
    expect(
      await invite(token(ADMIN), {
        email: "agent-with-package@example.org",
        role: "agent",
        access: { packageId: pkg.id, overrides: null, until: null },
      }),
    ).toEqual(errorOf("invalid_input", 400));
    expect((await call(AS_NEWCOMER, "POST", `/invitations/${created.token}/accept`)).status).toBe(
      200,
    );
    const { rows } = await pool.query(
      `SELECT package_id, access_until::text AS until FROM realestate.users WHERE id = $1`,
      [NEWCOMER],
    );
    expect(rows[0]).toEqual({ package_id: pkg.id, until: "2027-01-31" });
  });

  it("closes the doors of a suspended inviter, but not on a stale request", async () => {
    const created = await invited(token(OTHER_SUPERVISOR));
    const change = (version: number) =>
      call(token(ADMIN), "PUT", `/manage/users/${OTHER_SUPERVISOR}/access`, {
        role: "supervisor",
        status: "suspended",
        agencyId: null,
        agentVerified: false,
        reason: "Left the team",
        version,
      });
    const status = async () =>
      (await pool.query(`SELECT status FROM realestate.invitations WHERE id = $1`, [created.id]))
        .rows[0].status;

    expect(await change(99)).toEqual(errorOf("conflict", 409));
    expect(await status()).toBe("open");
    expect((await change(1)).status).toBe(200);
    expect(await status()).toBe("revoked");
  });

  it("refuses an open invitation whose inviter stopped being active", async () => {
    const created = await invited(token(OTHER_SUPERVISOR));
    await pool.query(`UPDATE realestate.users SET status = 'suspended' WHERE id = $1`, [
      OTHER_SUPERVISOR,
    ]);
    expect(await call(AS_NEWCOMER, "POST", `/invitations/${created.token}/accept`)).toEqual(
      errorOf("invitation_invalid", 410),
    );
  });

  it("lists a supervisor's own invitations, all for the admin, with expired derived", async () => {
    const mine = await invited();
    const theirs = await invited(token(OTHER_SUPERVISOR), { email: "second@example.org" });
    await pool.query(
      `UPDATE realestate.invitations SET expires_at = now() - interval '1 s' WHERE id = $1`,
      [theirs.id],
    );
    const ids = async (auth: string, query = "") => {
      const res = await call(auth, "GET", `/manage/invitations${query}`);
      expect(res.status).toBe(200);
      return (res.body as { items: { id: string }[] }).items.map((item) => item.id);
    };
    expect(await ids(token(OTHER_SUPERVISOR))).toEqual([theirs.id]);
    expect(await ids(token(ADMIN))).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    expect(await ids(token(ADMIN), "?status=expired")).toContain(theirs.id);
    expect(await ids(token(ADMIN), "?status=expired")).not.toContain(mine.id);
    expect(await call(token(ADMIN), "GET", "/manage/invitations?status=nope")).toEqual(
      errorOf("invalid_input", 400),
    );
    expect(await call(token(ADMIN), "GET", "/manage/invitations?page=abc")).toEqual(
      errorOf("invalid_input", 400),
    );
    expect(await call(token(ADMIN), "GET", "/manage/access-requests?status=nope")).toEqual(
      errorOf("invalid_input", 400),
    );
  });
});

describe("only a second admin makes someone an admin", () => {
  const ADMIN_2 = "test-admin-2";
  const secondAdmin = () =>
    pool.query(
      `INSERT INTO realestate.users (id, role, status, display_name)
       VALUES ($1, 'admin', 'active', 'Admin 2')`,
      [ADMIN_2],
    );
  const approve = (auth: string, id: string, version: number) =>
    call(auth, "POST", `/invitations/${id}/approve`, { version });

  it("works at once for other staff roles", async () => {
    const created = await invited(token(ADMIN), { role: "editor" });
    expect(created.status).toBe("open");
    const accepted = await call(AS_NEWCOMER, "POST", `/invitations/${created.token}/accept`);
    expect(userSchema.parse(accepted.body)).toMatchObject({ role: "editor", status: "active" });
  });

  it("holds an admin invitation until a different admin approves it", async () => {
    await secondAdmin();
    const created = await invited(token(ADMIN), { role: "admin" });
    expect(created).toMatchObject({ status: "awaiting_approval", version: 1 });
    const accept = `/invitations/${created.token}/accept`;
    expect(await call(AS_NEWCOMER, "POST", accept)).toEqual(errorOf("invitation_invalid", 410));

    expect(await approve(token(ADMIN), created.id, 1)).toEqual(errorOf("self_review", 403));
    expect(await approve(token(SUPERVISOR), created.id, 1)).toEqual(errorOf("access_denied", 403));
    expect(await approve(token(ADMIN_2), created.id, 9)).toEqual(errorOf("conflict", 409));
    const approved = await approve(token(ADMIN_2), created.id, 1);
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ status: "open", approvedBy: ADMIN_2, version: 2 });
    expect(await approve(token(ADMIN_2), created.id, 2)).toEqual(errorOf("conflict", 409));

    const accepted = await call(AS_NEWCOMER, "POST", accept);
    expect(userSchema.parse(accepted.body)).toMatchObject({ role: "admin", status: "active" });
  });

  it("lets the second admin reject it", async () => {
    await secondAdmin();
    const created = await invited(token(ADMIN), { role: "admin" });
    const rejected = await call(token(ADMIN_2), "POST", `/invitations/${created.id}/reject`, {
      version: 1,
    });
    expect((rejected.body as { status: string }).status).toBe("revoked");
  });

  it("works at once when there is no other active admin", async () => {
    const created = await invited(token(ADMIN), { role: "admin" });
    expect(created.status).toBe("open");
  });

  it("promotes an active account through an admin invitation only", async () => {
    await secondAdmin();
    await pool.query(`UPDATE realestate.users SET email = $2 WHERE id = $1`, [
      SUPERVISOR,
      "sup@example.org",
    ]);
    const created = await invited(token(ADMIN), { email: "sup@example.org", role: "admin" });
    expect((await approve(token(ADMIN_2), created.id, 1)).status).toBe(200);
    const accepted = await call(token(SUPERVISOR), "POST", `/invitations/${created.token}/accept`);
    expect(userSchema.parse(accepted.body)).toMatchObject({ role: "admin", status: "active" });
    expect((await events(SUPERVISOR)).at(-1)).toMatchObject({
      kind: "invitation_accepted",
      to_role: "admin",
    });
  });

  it("refuses making an admin on the users page", async () => {
    const { rows } = await pool.query(`SELECT version FROM realestate.users WHERE id = $1`, [
      SUPERVISOR,
    ]);
    const res = await call(token(ADMIN), "PUT", `/manage/users/${SUPERVISOR}/access`, {
      role: "admin",
      status: "active",
      agencyId: null,
      agentVerified: false,
      reason: null,
      version: rows[0].version,
    });
    expect(res).toEqual(errorOf("second_admin_required", 403));
    expect((await userRow(SUPERVISOR)).role).toBe("supervisor");
  });
});

describe("access requests", () => {
  it("takes the email from the token, in lower case, and logs the request", async () => {
    const res = await call(token(NEWCOMER, "NewComer@Example.org"), "POST", "/access-requests", {
      ...REQUEST,
    });
    expect(res.status).toBe(201);
    expect(accessRequestSchema.parse(res.body).email).toBe(NEWCOMER_EMAIL);
    expect((await events(NEWCOMER)).map((e) => e.kind)).toEqual(["request_submitted"]);
  });

  it("takes an unverified email: the team's approval is the check", async () => {
    const res = await call(
      token(NEWCOMER, NEWCOMER_EMAIL, "no"),
      "POST",
      "/access-requests",
      REQUEST,
    );
    expect(res.status).toBe(201);
  });

  it("needs an email and a pending caller; one pending request each", async () => {
    expect(await call(token(NEWCOMER, ""), "POST", "/access-requests", REQUEST)).toEqual(
      errorOf("access_denied", 403),
    );
    expect(await call(token(MEMBER), "POST", "/access-requests", REQUEST)).toEqual(
      errorOf("conflict", 409),
    );
    await requested();
    expect(await call(AS_NEWCOMER, "POST", "/access-requests", REQUEST)).toEqual(
      errorOf("conflict", 409),
    );
  });

  it("limits requests per day", async () => {
    for (let n = 0; n < RATE_LIMITS.accessRequests; n++) {
      await requested();
      expect((await call(AS_NEWCOMER, "DELETE", "/me/access-request")).status).toBe(204);
    }
    expect(await call(AS_NEWCOMER, "POST", "/access-requests", REQUEST)).toEqual(
      errorOf("rate_limited", 429),
    );
  });

  it("shows and withdraws the caller's latest request", async () => {
    expect((await call(AS_NEWCOMER, "GET", "/me/access-request")).body).toBeNull();
    const request = await requested();
    const read = await call(AS_NEWCOMER, "GET", "/me/access-request");
    expect(accessRequestSchema.parse(read.body).id).toBe(request.id);
    expect((await call(AS_NEWCOMER, "DELETE", "/me/access-request")).status).toBe(204);
    const after = await call(AS_NEWCOMER, "GET", "/me/access-request");
    expect(accessRequestSchema.parse(after.body).status).toBe("withdrawn");
  });

  const decide = (auth: string, id: string, body: Record<string, unknown>) =>
    call(auth, "POST", `/manage/access-requests/${id}/decision`, body);

  it("approves: role, status and event, once", async () => {
    const request = await requested();
    const approve = { decision: "approve", role: "member", version: request.version };
    expect(await decide(token(MEMBER), request.id, approve)).toEqual(errorOf("access_denied", 403));
    expect(await decide(token(SUPERVISOR), request.id, { ...approve, version: 99 })).toEqual(
      errorOf("conflict", 409),
    );
    const res = await decide(token(SUPERVISOR), request.id, approve);
    expect(res.status).toBe(200);
    expect(accessRequestSchema.parse(res.body)).toMatchObject({
      status: "approved",
      decidedBy: SUPERVISOR,
    });
    expect(await userRow(NEWCOMER)).toEqual({ role: "member", status: "active" });
    expect((await events(NEWCOMER)).map((e) => e.kind)).toEqual([
      "request_submitted",
      "request_approved",
    ]);
    expect(await decide(token(SUPERVISOR), request.id, approve)).toEqual(
      errorOf("invalid_transition", 409),
    );
  });

  it("rejects with a reason and leaves the user pending", async () => {
    const request = await requested();
    const reject = { decision: "reject", version: request.version };
    expect((await decide(token(SUPERVISOR), request.id, reject)).status).toBe(400);
    const res = await decide(token(SUPERVISOR), request.id, { ...reject, reason: "Unknown" });
    expect(accessRequestSchema.parse(res.body)).toMatchObject({
      status: "rejected",
      rejectionReason: "Unknown",
    });
    expect(await userRow(NEWCOMER)).toEqual({ role: null, status: "pending" });
  });

  it("gives an agency only to agents", async () => {
    const request = await requested();
    const { rows } = await pool.query(`SELECT id FROM realestate.agencies LIMIT 1`);
    expect(
      await decide(token(SUPERVISOR), request.id, {
        decision: "approve",
        role: "member",
        agencyId: rows[0].id,
        version: request.version,
      }),
    ).toEqual(errorOf("invalid_input", 400));
  });

  it("refuses one's own request, and a person who is no longer pending", async () => {
    const request = await requested();
    await pool.query(
      `UPDATE realestate.users SET role = 'supervisor', status = 'active' WHERE id = $1`,
      [NEWCOMER],
    );
    const approve = { decision: "approve", role: "member", version: request.version };
    expect(await decide(AS_NEWCOMER, request.id, approve)).toEqual(errorOf("self_review", 403));
    // An approval must not replace the role of someone who has become active or been suspended.
    expect(await decide(token(SUPERVISOR), request.id, approve)).toEqual(errorOf("conflict", 409));
    expect(await userRow(NEWCOMER)).toEqual({ role: "supervisor", status: "active" });
  });

  it("closes a pending request when its person accepts an invitation", async () => {
    const request = await requested();
    const created = await invited();
    await call(AS_NEWCOMER, "POST", `/invitations/${created.token}/accept`);
    const { rows } = await pool.query(
      `SELECT status FROM realestate.access_requests WHERE id = $1`,
      [request.id],
    );
    expect(rows[0].status).toBe("withdrawn");
  });
});

describe("user events and read routes", () => {
  it("gives the events to the admin only", async () => {
    await requested();
    const path = `/manage/users/${NEWCOMER}/events`;
    expect(await call(token(SUPERVISOR), "GET", path)).toEqual(errorOf("access_denied", 403));
    const res = await call(token(ADMIN), "GET", path);
    expect((res.body as { events: unknown[] }).events).toHaveLength(1);
  });

  it("lists agencies for supervisors", async () => {
    const res = await call(token(SUPERVISOR), "GET", "/manage/agencies");
    expect(res.status).toBe(200);
    expect(await call(token(MEMBER), "GET", "/manage/agencies")).toEqual(
      errorOf("access_denied", 403),
    );
  });

  it("refuses a pending user on member routes, and at once for a suspended one", async () => {
    expect(await call(AS_NEWCOMER, "GET", "/listings/search")).toEqual(
      errorOf("not_approved", 403),
    );
    expect((await call(token(MEMBER), "GET", "/listings/search")).status).toBe(200);
    await pool.query(`UPDATE realestate.users SET status = 'suspended' WHERE id = $1`, [MEMBER]);
    expect(await call(token(MEMBER), "GET", "/listings/search")).toEqual(
      errorOf("not_approved", 403),
    );
  });

  it("refuses signed-out callers on member routes", async () => {
    expect(await call(null, "GET", "/listings/search")).toEqual(errorOf("access_denied", 403));
  });
});
