import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { authenticate, memberRole, verifyToken, type MapBindings } from "./auth";
import type { Db } from "./db";

describe("Neon identity and map membership", () => {
  let keys: Awaited<ReturnType<typeof generateKeyPair>>;
  let publicKey: Awaited<ReturnType<typeof exportJWK>>;
  const env: MapBindings = {
    DATABASE_URL: "not-used",
    NEON_AUTH_URL: "https://auth.example.test/auth",
    WEB_ORIGINS: "",
  };
  beforeAll(async () => {
    keys = await generateKeyPair("EdDSA");
    publicKey = { ...(await exportJWK(keys.publicKey)), kid: "test", alg: "EdDSA" };
  });
  afterEach(() => vi.unstubAllGlobals());
  async function token(
    subject: string,
    issuer = env.NEON_AUTH_URL,
    expires = "5m",
    extra: Record<string, unknown> = {},
  ) {
    return new SignJWT(extra)
      .setProtectedHeader({ alg: "EdDSA", kid: "test" })
      .setSubject(subject)
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime(expires)
      .sign(keys.privateKey);
  }
  it("maps active roles to editor or viewer, and rejects inactive or unassigned roles", () => {
    expect(memberRole("admin", "active")).toBe("editor");
    expect(memberRole("supervisor", "active")).toBe("editor");
    expect(memberRole("editor", "active")).toBe("editor");
    expect(memberRole("observer", "active")).toBe("viewer");
    expect(memberRole("agent", "active")).toBeNull();
    expect(memberRole("member", "active")).toBeNull();
    expect(memberRole("member", "pending")).toBeNull();
    expect(memberRole("member", "suspended")).toBeNull();
    expect(memberRole("member", "closed")).toBeNull();
    expect(memberRole(null, "active")).toBeNull();
    expect(memberRole(undefined, undefined)).toBeNull();
  });
  it("verifies a signed token; queries user role and status in database", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ keys: [publicKey] })),
    );
    const mockDb: Db = {
      query: vi.fn(async (sql: string, params: unknown[] = []) => {
        const id = params[0];
        if (id === "admin-user") return [{ role: "admin", status: "active" }];
        if (id === "member-user") return [{ role: "member", status: "active" }];
        if (id === "suspended-user") return [];
        return [];
      }) as unknown as Db["query"],
      transaction: vi.fn(),
    };
    expect(await authenticate(`Bearer ${await token("admin-user")}`, env, mockDb)).toEqual({
      id: "admin-user",
      role: "editor",
    });
    expect(await authenticate(`Bearer ${await token("member-user")}`, env, mockDb)).toBeNull();
    expect(await authenticate(`Bearer ${await token("suspended-user")}`, env, mockDb)).toBeNull();
    expect(await authenticate(`Bearer ${await token("stranger")}`, env, mockDb)).toBeNull();
    expect(
      await authenticate(
        `Bearer ${await token("admin-user", "https://attacker.test")}`,
        env,
        mockDb,
      ),
    ).toBeNull();
    expect(
      await authenticate(
        `Bearer ${await token("admin-user", env.NEON_AUTH_URL, "-1s")}`,
        env,
        mockDb,
      ),
    ).toBeNull();
    expect(await authenticate("Bearer invalid", env, mockDb)).toBeNull();
    expect(await authenticate(undefined, env, mockDb)).toBeNull();
  });
  it("accepts Neon Auth's host as the issuer, as live tokens carry it, and no other host", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ keys: [publicKey] })),
    );
    const live = await token("user-1", "https://auth.example.test", "5m", { email: "a@b.test" });
    expect(await verifyToken(`Bearer ${live}`, env.NEON_AUTH_URL)).toMatchObject({
      sub: "user-1",
      email: "a@b.test",
    });
    const other = await token("user-1", "https://auth.example.test.attacker.test");
    expect(await verifyToken(`Bearer ${other}`, env.NEON_AUTH_URL)).toBeNull();
  });
  it("keeps the subject, name, e-mail and emailVerified of any valid token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ keys: [publicKey] })),
    );
    const verifiedToken = await token("user-1", env.NEON_AUTH_URL, "5m", {
      name: " Rania ",
      email: "rania@example.test",
      email_verified: true,
    });
    expect(await verifyToken(`Bearer ${verifiedToken}`, env.NEON_AUTH_URL)).toEqual({
      sub: "user-1",
      name: "Rania",
      email: "rania@example.test",
      emailVerified: true,
    });
    const unverifiedToken = await token("user-2", env.NEON_AUTH_URL, "5m", {
      name: null,
      email: null,
    });
    expect(await verifyToken(`Bearer ${unverifiedToken}`, env.NEON_AUTH_URL)).toEqual({
      sub: "user-2",
      name: null,
      email: null,
      emailVerified: false,
    });
  });
});
