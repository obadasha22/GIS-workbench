import { createRemoteJWKSet, jwtVerify } from "jose";

export type MapBindings = {
  [
    K in keyof Pick<
      Cloudflare.Env,
      "NEON_AUTH_URL" | "GIS_EDITOR_IDS" | "GIS_VIEWER_IDS" | "WEB_ORIGINS"
    >
  ]: string;
} & { DATABASE_URL: string };
export type Identity = { id: string; role: "editor" | "viewer" };

export function memberRole(
  id: string,
  env: Pick<MapBindings, "GIS_EDITOR_IDS" | "GIS_VIEWER_IDS">,
): Identity["role"] | null {
  const includes = (list: string | undefined) =>
    (list ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .includes(id);
  return includes(env.GIS_EDITOR_IDS) ? "editor" : includes(env.GIS_VIEWER_IDS) ? "viewer" : null;
}

// Cache only immutable JWKS resolvers, never requests, identities, or database clients.
let verifier: { issuer: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;
export async function authenticate(
  header: string | undefined,
  env: MapBindings,
): Promise<Identity | null> {
  if (!header?.startsWith("Bearer ")) return null;
  const issuer = env.NEON_AUTH_URL.replace(/\/$/, "");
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
      issuer,
      algorithms: ["EdDSA"],
      requiredClaims: ["sub", "exp", "iat"],
      maxTokenAge: "20m",
    });
    if (!payload.sub) return null;
    const role = memberRole(payload.sub, env);
    return role ? { id: payload.sub, role } : null;
  } catch {
    return null;
  }
}
