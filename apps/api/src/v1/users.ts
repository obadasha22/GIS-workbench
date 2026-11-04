import { userSchema, type AccessRules, type User } from "@damascus/shared";
import type { TokenClaims } from "../auth";
import { iso, type Db } from "../db";
import { CLIENT_ACCESS_SQL, clientAccess } from "./client-access";

// idVerified is derived: an approved ID check that has not expired. The row is named `u`.
export const USER_COLUMNS = `u.id, u.role, u.status, u.email, u.display_name AS "displayName",
  u.phone, u.agency_id AS "agencyId", u.agent_verified AS "agentVerified",
  EXISTS (SELECT 1 FROM realestate.id_verifications v WHERE v.user_id = u.id
    AND v.status = 'approved' AND v.expires_at > now()) AS "idVerified",
  u.version, ${iso("u.created_at")} AS "createdAt", ${iso("u.updated_at")} AS "updatedAt"`;

/** The name a new user starts with: the token's name, else the e-mail's local part. */
export function displayNameFrom(claims: TokenClaims): string {
  const name = claims.name ?? claims.email?.split("@")[0]?.trim() ?? "";
  return name.slice(0, 100) || "user";
}

/**
 * The caller's user row, created on the first signed-in request as pending (no role) with the
 * token's email. Only an invitation or an approved access request makes it active.
 */
export async function signedInUser(db: Db, claims: TokenClaims): Promise<User> {
  return (await signedInCaller(db, claims)).user;
}

/** The caller's user row and, for a client, what their access allows (client-access.ts). */
export async function signedInCaller(
  db: Db,
  claims: TokenClaims,
): Promise<{ user: User; access: AccessRules | null }> {
  const email = claims.email?.trim().toLowerCase() ?? null;
  const rows = await db.query(
    `WITH created AS (
      INSERT INTO realestate.users (id, role, status, email, display_name)
      VALUES ($1, NULL, 'pending', $2, $3)
      ON CONFLICT (id) DO NOTHING RETURNING *
    ), u AS (
      SELECT * FROM created UNION ALL SELECT * FROM realestate.users WHERE id = $1
    ) SELECT ${USER_COLUMNS}, ${CLIENT_ACCESS_SQL} AS "clientAccess" FROM u LIMIT 1`,
    [claims.sub, email, displayNameFrom(claims)],
  );
  if (!rows[0]) throw new Error("user_not_stored");
  const { clientAccess: raw, ...row } = rows[0] as Record<string, unknown>;
  const user = userSchema.parse(row);
  return { user, access: clientAccess(user.role, raw) };
}

/** Saves the caller's name and phone; null when `version` is not the stored one. */
export async function updateProfile(
  db: Db,
  id: string,
  input: { displayName: string; phone: string | null; version: number },
): Promise<User | null> {
  const rows = await db.query(
    `WITH u AS (
      UPDATE realestate.users SET display_name = $2, phone = $3, version = version + 1,
        updated_at = now()
      WHERE id = $1 AND version = $4 RETURNING *
    ) SELECT ${USER_COLUMNS} FROM u`,
    [id, input.displayName, input.phone, input.version],
  );
  return rows[0] ? userSchema.parse(rows[0]) : null;
}
