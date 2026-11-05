import { describe, expect, it, vi } from "vitest";
import type { User } from "@damascus/shared";
import type { Db } from "../db";
import { v1Routes } from "./app";
import { sha256Hex } from "./access";

const env = {
  DATABASE_URL: "postgres://not-used",
  NEON_AUTH_URL: "https://auth.example.test/auth",
  WEB_ORIGINS: "",
};

const adminUser: User = {
  id: "admin-1",
  role: "admin",
  status: "active",
  email: "admin@example.test",
  displayName: "Admin",
  phone: null,
  agencyId: null,
  agentVerified: false,
  idVerified: true,
  version: 1,
  createdAt: "2026-10-28T08:00:00.000Z",
  updatedAt: "2026-10-28T08:00:00.000Z",
};

const supervisorUser: User = {
  id: "supervisor-1",
  role: "supervisor",
  status: "active",
  email: "supervisor@example.test",
  displayName: "Supervisor",
  phone: null,
  agencyId: null,
  agentVerified: false,
  idVerified: true,
  version: 1,
  createdAt: "2026-10-28T08:00:00.000Z",
  updatedAt: "2026-10-28T08:00:00.000Z",
};

const pendingUser: User = {
  id: "pending-1",
  role: null,
  status: "pending",
  email: "pending@example.test",
  displayName: "Pending",
  phone: "+963110000099",
  agencyId: null,
  agentVerified: false,
  idVerified: false,
  version: 1,
  createdAt: "2026-10-28T08:00:00.000Z",
  updatedAt: "2026-10-28T08:00:00.000Z",
};

function setupTest(
  currentUser: User = adminUser,
  queryHandler?: (sql: string, params: unknown[]) => Promise<unknown[]>,
) {
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (typeof sql === "string" && sql.includes("WITH created AS")) {
      return [currentUser];
    }
    if (queryHandler) return queryHandler(sql, params);
    return [];
  });
  const db = { query, transaction: vi.fn() } as unknown as Db;
  const verify = async (header: string | undefined) => {
    if (header === "Bearer " + currentUser.id) {
      return {
        sub: currentUser.id,
        name: currentUser.displayName,
        email: currentUser.email,
        emailVerified: true,
      };
    }
    return null;
  };
  const routes = v1Routes({ db: () => db, verify });
  const send = (
    method: string,
    path: string,
    body?: unknown,
    authHeader = `Bearer ${currentUser.id}`,
  ) =>
    routes.request(
      path,
      {
        method,
        headers: {
          ...(authHeader ? { Authorization: authHeader } : {}),
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    );
  return { query, send, routes };
}

describe("access & invitation routes", () => {
  it("allows public preview of invitation and rejects invalid token", async () => {
    const { send } = setupTest(adminUser, async (sql) => {
      if (sql.includes("realestate.invitations i")) {
        return [
          {
            email: "invitee@example.test",
            role: "agent",
            inviterName: "Admin",
            expiresAt: "2026-11-05T08:00:00.000Z",
            status: "open",
          },
        ];
      }
      return [];
    });

    const res = await send("GET", "/invitations/valid-token", undefined, "");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      email: "invitee@example.test",
      role: "agent",
      inviterName: "Admin",
      expiresAt: "2026-11-05T08:00:00.000Z",
      status: "open",
    });

    const { send: sendNotFound } = setupTest(adminUser, async () => []);
    const notFound = await sendNotFound("GET", "/invitations/invalid-token", undefined, "");
    expect(notFound.status).toBe(410);
    expect(notFound.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("accepts an invitation with any email: the link is the key", async () => {
    const { send } = setupTest(pendingUser, async (sql) => {
      if (
        sql.includes("FROM realestate.invitations i") &&
        sql.includes("JOIN realestate.users u")
      ) {
        return [
          {
            id: "00000000-0000-4000-8000-000000000901",
            email: "someone-else@example.test",
            role: "agent",
            agencyId: null,
            status: "open",
            invitedBy: "supervisor-1",
            inviterActive: true,
            expiresAt: "2026-11-05T08:00:00.000Z",
          },
        ];
      }
      if (sql.includes("WITH inv AS")) {
        return [
          {
            ...pendingUser,
            role: "agent",
            status: "active",
            version: 2,
          },
        ];
      }
      return [];
    });

    const res = await send("POST", "/invitations/test-token/accept");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { role: string; status: string };
    expect(body.role).toBe("agent");
    expect(body.status).toBe("active");
  });

  it("refuses an active account unless the invitation makes them an admin", async () => {
    const { send } = setupTest(adminUser, async (sql) => {
      if (
        sql.includes("FROM realestate.invitations i") &&
        sql.includes("JOIN realestate.users u")
      ) {
        return [
          {
            id: "00000000-0000-4000-8000-000000000901",
            email: "other@example.test",
            role: "agent",
            agencyId: null,
            status: "open",
            invitedBy: "supervisor-1",
            inviterActive: true,
            expiresAt: "2026-11-05T08:00:00.000Z",
          },
        ];
      }
      return [];
    });

    const res = await send("POST", "/invitations/test-token/accept");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "already_member" });
  });

  it("submits an access request for pending user and prevents duplicates", async () => {
    let pendingExists = false;
    const { send } = setupTest(pendingUser, async (sql) => {
      if (sql.includes("SELECT 1 FROM realestate.access_requests WHERE user_id")) {
        return pendingExists ? [{ 1: 1 }] : [];
      }
      if (sql.includes("WITH req AS")) {
        return [
          {
            record: {
              id: "00000000-0000-4000-8000-000000000951",
              userId: pendingUser.id,
              email: pendingUser.email,
              kind: "member",
              displayName: pendingUser.displayName,
              phone: pendingUser.phone,
              reason: "Looking to buy property in Damascus center.",
              agencyName: null,
              licenseNo: null,
              status: "pending",
              decidedBy: null,
              decidedAt: null,
              rejectionReason: null,
              version: 1,
              createdAt: "2026-10-28T08:00:00.000Z",
              updatedAt: "2026-10-28T08:00:00.000Z",
            },
          },
        ];
      }
      return [];
    });

    const reqBody = {
      kind: "member",
      displayName: "Pending User",
      phone: "+963110000099",
      reason: "Looking to buy property in Damascus center.",
      agencyName: null,
      licenseNo: null,
    };
    const res = await send("POST", "/access-requests", reqBody);
    expect(res.status).toBe(201);
    const data = (await res.json()) as { status: string };
    expect(data.status).toBe("pending");

    // Second submission with pending request
    pendingExists = true;
    const res2 = await send("POST", "/access-requests", reqBody);
    expect(res2.status).toBe(409);
    expect(await res2.json()).toEqual({ error: "conflict" });
  });

  it("allows supervisors to invite agent/member, and rejects higher roles", async () => {
    const { send } = setupTest(supervisorUser, async (sql) => {
      if (sql.includes("INSERT INTO realestate.invitations")) {
        return [
          {
            record: {
              id: "00000000-0000-4000-8000-000000000901",
              email: "newagent@example.test",
              role: "agent",
              agencyId: null,
              note: "Agent invitation",
              status: "open",
              invitedBy: supervisorUser.id,
              expiresAt: "2026-11-05T08:00:00.000Z",
              acceptedBy: null,
              acceptedAt: null,
              revokedAt: null,
              version: 1,
              createdAt: "2026-10-28T08:00:00.000Z",
            },
          },
        ];
      }
      return [];
    });

    // Supervisor inviting an editor should fail
    const forbidden = await send("POST", "/manage/invitations", {
      email: "neweditor@example.test",
      role: "editor",
      agencyId: null,
      note: null,
    });
    expect(forbidden.status).toBe(403);

    // Supervisor inviting an agent should succeed
    const allowed = await send("POST", "/manage/invitations", {
      email: "newagent@example.test",
      role: "agent",
      agencyId: null,
      note: "Agent invitation",
    });
    expect(allowed.status).toBe(201);
    const inv = (await allowed.json()) as { token: string; role: string };
    expect(inv.token).toBeDefined();
    expect(inv.role).toBe("agent");
  });

  it("revokes invitation by supervisor/admin", async () => {
    const { send } = setupTest(supervisorUser, async (sql) => {
      if (sql.includes("UPDATE realestate.invitations") && sql.includes("status = 'revoked'")) {
        return [
          {
            record: {
              id: "00000000-0000-4000-8000-000000000901",
              email: "agent@example.test",
              role: "agent",
              agencyId: null,
              note: null,
              status: "revoked",
              invitedBy: supervisorUser.id,
              expiresAt: "2026-11-05T08:00:00.000Z",
              acceptedBy: null,
              acceptedAt: null,
              revokedAt: "2026-10-28T09:00:00.000Z",
              version: 2,
              createdAt: "2026-10-28T08:00:00.000Z",
            },
          },
        ];
      }
      return [];
    });

    const res = await send(
      "POST",
      "/manage/invitations/00000000-0000-4000-8000-000000000901/revoke",
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { status: string };
    expect(data.status).toBe("revoked");
  });

  it("handles access request decision: approve, reject, and prevents self-review", async () => {
    const reqId = "00000000-0000-4000-8000-000000000951";
    const { send } = setupTest(supervisorUser, async (sql, params) => {
      if (sql.includes('SELECT id, user_id AS "userId"')) {
        return [
          {
            id: reqId,
            userId: "applicant-1",
            status: "pending",
            version: 1,
          },
        ];
      }
      if (sql.includes("WITH req AS")) {
        const isApprove = sql.includes("'request_approved'");
        return [
          {
            record: {
              id: reqId,
              userId: "applicant-1",
              email: "applicant@example.test",
              kind: "agent",
              displayName: "Applicant",
              phone: "+963110000001",
              reason: "Real estate broker with 10 years experience.",
              agencyName: "Al-Sham Real Estate",
              licenseNo: "LIC-1234",
              status: isApprove ? "approved" : "rejected",
              decidedBy: supervisorUser.id,
              decidedAt: "2026-10-28T09:00:00.000Z",
              rejectionReason: isApprove ? null : "Incomplete documentation",
              version: 2,
              createdAt: "2026-10-28T08:00:00.000Z",
              updatedAt: "2026-10-28T09:00:00.000Z",
            },
          },
        ];
      }
      return [];
    });

    // Approve
    const approveRes = await send("POST", `/manage/access-requests/${reqId}/decision`, {
      decision: "approve",
      role: "agent",
      agencyId: null,
      reason: null,
      version: 1,
    });
    expect(approveRes.status).toBe(200);
    expect(((await approveRes.json()) as { status: string }).status).toBe("approved");

    // Reject
    const rejectRes = await send("POST", `/manage/access-requests/${reqId}/decision`, {
      decision: "reject",
      role: null,
      agencyId: null,
      reason: "Incomplete documentation",
      version: 1,
    });
    expect(rejectRes.status).toBe(200);
    expect(((await rejectRes.json()) as { status: string }).status).toBe("rejected");

    // Self-review prevention
    const { send: selfSend } = setupTest(supervisorUser, async (sql) => {
      if (sql.includes('SELECT id, user_id AS "userId"')) {
        return [
          {
            id: reqId,
            userId: supervisorUser.id,
            status: "pending",
            version: 1,
          },
        ];
      }
      return [];
    });

    const selfRes = await selfSend("POST", `/manage/access-requests/${reqId}/decision`, {
      decision: "approve",
      role: "agent",
      agencyId: null,
      reason: null,
      version: 1,
    });
    expect(selfRes.status).toBe(403);
    expect(await selfRes.json()).toEqual({ error: "self_review" });
  });

  it("lists agencies for back office users", async () => {
    const { send } = setupTest(supervisorUser, async (sql) => {
      if (sql.includes("realestate.agencies a")) {
        return [
          {
            agency: {
              id: "00000000-0000-4000-8000-000000000801",
              name: { ar: "مكتب عقاري", en: "Agency 1" },
              licenseNo: "LIC-1",
              phone: "+963110000001",
              verified: true,
              version: 1,
              createdAt: "2026-10-20T08:00:00.000Z",
              updatedAt: "2026-10-20T08:00:00.000Z",
              createdBy: "admin-1",
              updatedBy: "admin-1",
            },
          },
        ];
      }
      return [];
    });

    const res = await send("GET", "/manage/agencies");
    expect(res.status).toBe(200);
    const data = (await res.json()) as { agencies: unknown[] };
    expect(data.agencies).toHaveLength(1);
  });

  it("refuses invitation accept if inviter is not active", async () => {
    const { send } = setupTest(pendingUser, async (sql) => {
      if (
        sql.includes("FROM realestate.invitations i") &&
        sql.includes("JOIN realestate.users u")
      ) {
        return [
          {
            id: "00000000-0000-4000-8000-000000000901",
            email: "pending@example.test",
            role: "agent",
            agencyId: null,
            status: "open",
            invitedBy: "supervisor-1",
            inviterActive: false, // Inactive inviter
            expiresAt: "2026-11-05T08:00:00.000Z",
          },
        ];
      }
      return [];
    });

    const res = await send("POST", "/invitations/test-token/accept");
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: "invitation_invalid" });
  });

  it("refuses creating invitation with agencyId for non-agent role or duplicate open invitation", async () => {
    const { send } = setupTest(supervisorUser, async (sql) => {
      if (sql.includes("SELECT 1 FROM realestate.invitations")) {
        return [{ 1: 1 }]; // Duplicate exists
      }
      return [];
    });

    // Non-agent with agencyId
    const badRole = await send("POST", "/manage/invitations", {
      email: "newmember@example.test",
      role: "member",
      agencyId: "00000000-0000-4000-8000-000000000801",
      note: null,
    });
    expect(badRole.status).toBe(400);

    // Duplicate open invitation for email
    const duplicate = await send("POST", "/manage/invitations", {
      email: "existing@example.test",
      role: "member",
      agencyId: null,
      note: null,
    });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toEqual({ error: "conflict" });
  });
});
