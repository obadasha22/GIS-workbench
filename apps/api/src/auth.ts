import { createRemoteJWKSet, jwtVerify } from "jose";
import { neonDb, type Db } from "./db";

export type MapBindings = {
  [K in keyof Pick<Cloudflare.Env, "NEON_AUTH_URL" | "WEB_ORIGINS">]: string;
} & { DATABASE_URL: string };
export type Identity = { id: string; role: "editor" | "viewer" };
/** What the API keeps from a verified Neon Auth token. */
export type TokenClaims = {
  sub: string;
  name: string | null;
  email: string | null;
  emailVerified: boolean;
};

export function memberRole(
  role: string | null | undefined,
  status: string | null | undefined,
): Identity["role"] | null {
  if (status !== "active" || !role) return null;
  if (role === "admin" || role === "supervisor" || role === "editor") return "editor";
  if (role === "observer") return "viewer";
  return null;
}

// Cache only immutable JWKS resolvers, never requests, identities, or database clients.
let verifier: { issuer: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;
export async function verifyToken(
  header: string | undefined,
  authUrl: string,
): Promise<TokenClaims | null> {
  if (!header?.startsWith("Bearer ")) return null;
  const issuer = authUrl.replace(/\/$/, "");
  const url = new URL(issuer);
  if (url.protocol !== "https:") throw new Error("invalid_auth_configuration");
  if (verifier?.issuer !== issuer) {
    verifier = {
      issuer,
      keys: createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), {
        timeoutDuration: 5000,
      }),
    };
  }
  try {
    const { payload } = await jwtVerify(header.slice(7), verifier.keys, {
      // Neon Auth signs with its host as `iss`, without the /neondb/auth path of the JWKS.
      issuer: [issuer, url.origin],
      algorithms: ["EdDSA"],
      requiredClaims: ["sub", "exp", "iat"],
      maxTokenAge: "20m",
    });
    if (!payload.sub) return null;
    const text = (value: unknown) => (typeof value === "string" && value.trim()) || null;
    const emailVerified = payload.email_verified === true || payload.emailVerified === true;
    return {
      sub: payload.sub,
      name: text(payload.name),
      email: text(payload.email),
      emailVerified,
    };
  } catch {
    return null;
  }
}

export async function authenticate(
  header: string | undefined,
  env: MapBindings,
  db?: Db,
): Promise<Identity | null> {
  const claims = await verifyToken(header, env.NEON_AUTH_URL);
  if (!claims) return null;
  const client = db ?? neonDb(env.DATABASE_URL);
  const rows = await client.query<{ role: string | null; status: string }>(
    `SELECT role, status FROM realestate.users WHERE id = $1 AND status = 'active' LIMIT 1`,
    [claims.sub],
  );
  if (!rows[0]) return null;
  const role = memberRole(rows[0].role, rows[0].status);
  return role ? { id: claims.sub, role } : null;
}
