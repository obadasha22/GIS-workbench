import type { Hono } from "hono";
import {
  accessPackageInputSchema,
  accessRulesSchema,
  effectiveAccess,
  FULL_ACCESS,
  idSchema,
  normalizeAccess,
  userAccessInputSchema,
  userIdSchema,
  type AccessOverrides,
  type AccessRules,
} from "@damascus/shared";
import { iso } from "../db";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { caller, readBody } from "./input";
import { damascusToday } from "./manage-admin";
import { withHistory } from "./records";
import { Params } from "./sql";

// Client access packages (migration 011, docs/plans/client-access-plan.md). Supervisors and
// admins build the packages and set each client's package, overrides and end date; the rules
// themselves are enforced where listings are read (client-access.ts).

/** `accessPackageSchema`, as the routes answer and the history stores it. */
function packageRecord(a: string): string {
  return `json_build_object('id', ${a}.id,
    'name', json_strip_nulls(json_build_object('ar', ${a}.name_ar, 'en', ${a}.name_en)),
    'rules', ${a}.rules, 'isDefault', ${a}.is_default,
    'users', (SELECT count(*)::int FROM realestate.users x WHERE x.package_id = ${a}.id),
    'version', ${a}.version, 'createdAt', ${iso(`${a}.created_at`)},
    'updatedAt', ${iso(`${a}.updated_at`)}, 'createdBy', ${a}.created_by,
    'updatedBy', ${a}.updated_by)`;
}

const LIST = `SELECT COALESCE(json_agg((${packageRecord("a")})
    ORDER BY a.is_default DESC, a.name_ar, a.id), '[]'::json) AS packages
  FROM realestate.access_packages a`;

const DEFAULT_RULES = `SELECT rules FROM realestate.access_packages WHERE is_default`;

type StoredAccess = {
  role: string | null;
  version: number;
  packageId: string | null;
  overrides: AccessOverrides | null;
  until: string | null;
  packageRules: AccessRules | null;
  defaultRules: AccessRules | null;
};

const USER_ACCESS = `SELECT u.role, u.version, u.package_id AS "packageId",
    u.access_overrides AS overrides, to_char(u.access_until, 'YYYY-MM-DD') AS until,
    p.rules AS "packageRules", (${DEFAULT_RULES}) AS "defaultRules"
  FROM realestate.users u LEFT JOIN realestate.access_packages p ON p.id = u.package_id
  WHERE u.id = $1`;

/** `userAccessSchema` from the stored row. */
function userAccess(row: StoredAccess, today = damascusToday()) {
  const parse = (rules: unknown) => {
    const parsed = accessRulesSchema.safeParse(rules);
    return parsed.success ? parsed.data : null;
  };
  return {
    packageId: row.packageId,
    overrides: row.overrides,
    until: row.until,
    expired: row.until !== null && row.until < today,
    effective: effectiveAccess(
      { packageRules: parse(row.packageRules), overrides: row.overrides, until: row.until },
      parse(row.defaultRules),
      today,
    ),
  };
}

const packageValues = (
  p: Params,
  input: { name: { ar: string; en?: string }; rules: AccessRules },
) => ({
  name_ar: `${p.add(input.name.ar)}::text`,
  name_en: `${p.add(input.name.en ?? null)}::text`,
  rules: `${p.add(JSON.stringify(normalizeAccess(input.rules)))}::jsonb`,
});

export function accessPackageRoutes(app: Hono<V1Env>, access: Access) {
  // What the signed-in person may see; the portal hides what is off. Staff and agents: all.
  app.get("/me/access", access("member"), async (c) => {
    const rules = c.get("clientAccess");
    let until: string | null = null;
    if (rules) {
      const [row] = await c
        .get("db")
        .query<{ until: string | null }>(
          `SELECT to_char(access_until, 'YYYY-MM-DD') AS until FROM realestate.users WHERE id = $1`,
          [caller(c).id],
        );
      until = row?.until ?? null;
    }
    return c.json({ restricted: rules !== null, rules: rules ?? FULL_ACCESS, until });
  });

  app.get("/manage/access-packages", access("supervisor"), async (c) => {
    const [row] = await c.get("db").query<{ packages: unknown[] }>(LIST);
    return c.json({ packages: row?.packages ?? [] });
  });

  app.post("/manage/access-packages", access("supervisor"), async (c) => {
    const input = await readBody(c, accessPackageInputSchema);
    if (!input || input.version !== 0) return fail(c, "invalid_input", 400);
    const p = new Params();
    const values = packageValues(p, input);
    const actor = `${p.add(caller(c).id)}::text`;
    const insert = `${withHistory(
      "access_package",
      [
        `w AS (INSERT INTO realestate.access_packages
          (${Object.keys(values).join(", ")}, created_by, updated_by)
          VALUES (${Object.values(values).join(", ")}, ${actor}, ${actor}) RETURNING *)`,
      ],
      packageRecord,
      actor,
    )} SELECT id FROM j`;
    const db = c.get("db");
    const [[created]] = (await db.transaction([{ text: insert, params: p.values }])) as [
      { id: string }[],
    ];
    if (!created) return fail(c, "conflict", 409);
    if (input.isDefault) await makeDefault(db, created.id, caller(c).id);
    const [row] = await db.query<{ record: unknown }>(
      `SELECT ${packageRecord("a")} AS record FROM realestate.access_packages a WHERE a.id = $1`,
      [created.id],
    );
    return c.json(row?.record, 201);
  });

  app.put("/manage/access-packages/:id", access("supervisor"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, accessPackageInputSchema);
    if (!id.success || !input || input.version < 1) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [current] = await db.query<{ isDefault: boolean }>(
      `SELECT is_default AS "isDefault" FROM realestate.access_packages WHERE id = $1`,
      [id.data],
    );
    if (!current) return fail(c, "not_found", 404);
    // There is always one default: another package becomes default instead.
    if (current.isDefault && !input.isDefault) return fail(c, "default_required", 409);
    const p = new Params();
    const values = packageValues(p, input);
    const actor = `${p.add(caller(c).id)}::text`;
    const sql = `${withHistory(
      "access_package",
      [
        `w AS (UPDATE realestate.access_packages SET ${Object.entries(values)
          .map(([column, value]) => `${column} = ${value}`)
          .join(", ")}, version = version + 1, updated_at = now(), updated_by = ${actor}
          WHERE id = ${p.add(id.data)}::uuid AND version = ${p.add(input.version)}::int
          RETURNING *)`,
      ],
      packageRecord,
      actor,
    )} SELECT id FROM j`;
    const [updated] = await db.query<{ id: string }>(sql, p.values);
    if (!updated) return fail(c, "conflict", 409);
    if (input.isDefault && !current.isDefault) await makeDefault(db, id.data, caller(c).id);
    const [row] = await db.query<{ record: unknown }>(
      `SELECT ${packageRecord("a")} AS record FROM realestate.access_packages a WHERE a.id = $1`,
      [id.data],
    );
    return c.json(row?.record);
  });

  app.delete("/manage/access-packages/:id", access("supervisor"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    const version = Number(c.req.query("version"));
    if (!id.success || !Number.isInteger(version) || version < 1)
      return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [current] = await db.query<{ isDefault: boolean; users: number; version: number }>(
      `SELECT a.is_default AS "isDefault", a.version,
        (SELECT count(*)::int FROM realestate.users u WHERE u.package_id = a.id) AS users
       FROM realestate.access_packages a WHERE a.id = $1`,
      [id.data],
    );
    if (!current) return fail(c, "not_found", 404);
    if (current.isDefault) return fail(c, "default_required", 409);
    if (current.users > 0) return fail(c, "package_in_use", 409);
    // The last version is kept in the history, marked deleted.
    const [row] = await db.query<{ id: string }>(
      `WITH w AS (DELETE FROM realestate.access_packages a WHERE a.id = $1 AND a.version = $2
          AND NOT a.is_default
          AND NOT EXISTS (SELECT 1 FROM realestate.users u WHERE u.package_id = a.id)
          RETURNING *
        ), h AS (INSERT INTO realestate.history (entity_type, entity_id, version, snapshot, actor_id)
          SELECT 'access_package', w.id, w.version + 1,
            jsonb_build_object('deleted', true, 'name',
              jsonb_strip_nulls(jsonb_build_object('ar', w.name_ar, 'en', w.name_en)),
              'rules', w.rules), $3::text FROM w)
       SELECT id FROM w`,
      [id.data, version, caller(c).id],
    );
    if (!row) return fail(c, "conflict", 409);
    return c.body(null, 204);
  });

  app.get("/manage/users/:id/client-access", access("supervisor"), async (c) => {
    const id = userIdSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<StoredAccess>(USER_ACCESS, [id.data]);
    if (!row) return fail(c, "not_found", 404);
    if (row.role !== "member") return fail(c, "not_a_client", 409);
    return c.json({ ...userAccess(row), version: row.version });
  });

  app.put("/manage/users/:id/client-access", access("supervisor"), async (c) => {
    const user = caller(c);
    const id = userIdSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, userAccessInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    if (id.data === user.id) return fail(c, "self_review", 403);
    const db = c.get("db");
    const [current] = await db.query<StoredAccess>(USER_ACCESS, [id.data]);
    if (!current) return fail(c, "not_found", 404);
    if (current.role !== "member") return fail(c, "not_a_client", 409);
    if (input.packageId && !(await packageExists(db, input.packageId)))
      return fail(c, "not_found", 404);
    const access = {
      packageId: input.packageId,
      overrides: input.overrides,
      until: input.until,
    };
    const [row] = await db.query<{ id: string }>(
      `WITH u AS (
        UPDATE realestate.users SET package_id = $2::uuid, access_overrides = $3::jsonb,
          access_until = $4::date, version = version + 1, updated_at = now()
        WHERE id = $1 AND version = $5 AND role = 'member' RETURNING *
      ), evt AS (
        INSERT INTO realestate.user_events
          (user_id, kind, from_role, to_role, from_status, to_status, actor_id, access)
        SELECT u.id, 'access_changed', u.role, u.role, u.status, u.status, $6::text, $7::jsonb
        FROM u
      ) SELECT id FROM u`,
      [
        id.data,
        input.packageId,
        input.overrides ? JSON.stringify(input.overrides) : null,
        input.until,
        input.version,
        user.id,
        JSON.stringify(access),
      ],
    );
    if (!row) return fail(c, "conflict", 409);
    const [stored] = await db.query<StoredAccess>(USER_ACCESS, [id.data]);
    return c.json({ ...userAccess(stored!), version: stored!.version });
  });
}

export async function packageExists(db: V1Env["Variables"]["db"], id: string) {
  const rows = await db.query(`SELECT 1 FROM realestate.access_packages WHERE id = $1`, [id]);
  return rows.length > 0;
}

/** Moves the default mark to `id`, in one transaction so there is never none or two. */
async function makeDefault(db: V1Env["Variables"]["db"], id: string, actor: string) {
  await db.transaction([
    {
      text: `UPDATE realestate.access_packages SET is_default = false, version = version + 1,
          updated_at = now(), updated_by = $2 WHERE is_default AND id <> $1`,
      params: [id, actor],
    },
    {
      text: `UPDATE realestate.access_packages SET is_default = true, updated_at = now()
          WHERE id = $1`,
      params: [id],
    },
  ]);
}
