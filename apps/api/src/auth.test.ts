import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { authenticate, memberRole, verifyToken, type MapBindings } from "./auth";

describe("Neon identity and map membership", () => {
  let keys: Awaited<ReturnType<typeof generateKeyPair>>;
  let publicKey: Awaited<ReturnType<typeof exportJWK>>;
  const env: MapBindings = {
    DATABASE_URL: "not-used",
    NEON_AUTH_URL: "https://auth.example.test/auth",
    GIS_EDITOR_IDS: "editor",
    GIS_VIEWER_IDS: "viewer",
    WEB_ORIGINS: "",
  };
  beforeAll(async () => {
    keys = await generateKeyPair("EdDSA");
    publicKey = { ...(await exportJWK(keys.publicKey)), kid: "test", alg: "EdDSA" };
  });
  afterEach(() => vi.unstubAllGlobals());
  async function token(subject: string, issuer = env.NEON_AUTH_URL, expires = "5m") {
    return new SignJWT({})
      .setProtectedHeader({ alg: "EdDSA", kid: "test" })
      .setSubject(subject)
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime(expires)
      .sign(keys.privateKey);
  }
  it("denies everyone unless explicitly listed, and matches full IDs", () => {
    expect(memberRole("editor", env)).toBe("editor");
    expect(memberRole("viewer", env)).toBe("viewer");
    expect(memberRole("edit", env)).toBeNull();
    expect(memberRole("editor", { GIS_EDITOR_IDS: "", GIS_VIEWER_IDS: "" })).toBeNull();
  });
  it("verifies a signed token; rejects an unlisted user, wrong issuer and expired token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ keys: [publicKey] })),
    );
    expect(await authenticate(`Bearer ${await token("editor")}`, env)).toEqual({
      id: "editor",
      role: "editor",
    });
    expect(await authenticate(`Bearer ${await token("viewer")}`, env)).toEqual({
      id: "viewer",
      role: "viewer",
    });
    expect(await authenticate(`Bearer ${await token("stranger")}`, env)).toBeNull();
    expect(
      await authenticate(`Bearer ${await token("editor", "https://attacker.test")}`, env),
    ).toBeNull();
    expect(
      await authenticate(`Bearer ${await token("editor", env.NEON_AUTH_URL, "-1s")}`, env),
    ).toBeNull();
    expect(await authenticate("Bearer invalid", env)).toBeNull();
    expect(await authenticate(undefined, env)).toBeNull();
  });
  it("keeps the subject, name and e-mail of any valid token for the real-estate API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ keys: [publicKey] })),
    );
    const named = await new SignJWT({ name: " Rania ", email: "rania@example.test" })
      .setProtectedHeader({ alg: "EdDSA", kid: "test" })
      .setSubject("stranger")
      .setIssuer(env.NEON_AUTH_URL)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(keys.privateKey);
    expect(await verifyToken(`Bearer ${named}`, env.NEON_AUTH_URL)).toEqual({
      sub: "stranger",
      name: "Rania",
      email: "rania@example.test",
    });
    expect(await verifyToken(`Bearer ${await token("other")}`, env.NEON_AUTH_URL)).toEqual({
      sub: "other",
      name: null,
      email: null,
    });
  });
});
