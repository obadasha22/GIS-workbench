import type { Hono } from "hono";
import { settingInputSchema, settingKeySchema } from "@damascus/shared";
import type { Access, V1Env } from "./app";
import { edgeCache } from "./cache";
import { fail } from "./errors";
import { caller, readBody } from "./input";
import { memberCache } from "./listings";
import { settingRecord, withHistory, written } from "./records";

// The team's contact numbers: listings without an agent's number show these.

const TEAM_CONTACT = `SELECT
    (SELECT value FROM realestate.settings WHERE key = 'team_phone') AS phone,
    (SELECT value FROM realestate.settings WHERE key = 'team_whatsapp') AS whatsapp`;

const LIST_SETTINGS = `SELECT COALESCE(json_agg(${settingRecord("s")} ORDER BY s.key), '[]'::json)
  AS settings FROM realestate.settings s`;

// $1 key, $2 value, $3 version read (0 = the first value), $4 actor.
const PUT_SETTING = `${withHistory(
  "setting",
  [
    `ins AS (INSERT INTO realestate.settings (key, value, updated_by)
      SELECT $1::text, $2::text, $4::text WHERE $3::int = 0
      ON CONFLICT (key) DO NOTHING RETURNING *)`,
    `upd AS (UPDATE realestate.settings SET value = $2::text, version = version + 1,
        updated_at = now(), updated_by = $4::text
      WHERE key = $1::text AND version = $3::int AND $3::int > 0 RETURNING *)`,
    `w AS (SELECT * FROM ins UNION ALL SELECT * FROM upd)`,
  ],
  settingRecord,
  "$4::text",
)} SELECT (SELECT record FROM j) AS record`;

export function settingRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/settings/contact", access("member"), edgeCache(), async (c) => {
    const [row] = await c
      .get("db")
      .query<{ phone: string | null; whatsapp: string | null }>(TEAM_CONTACT);
    memberCache(c, 300);
    return c.json({ phone: row?.phone ?? null, whatsapp: row?.whatsapp ?? null });
  });

  app.get("/manage/settings", access("admin"), async (c) => {
    const [row] = await c.get("db").query<{ settings: unknown[] }>(LIST_SETTINGS);
    return c.json({ settings: row?.settings ?? [] });
  });

  app.put("/manage/settings/:key", access("admin"), async (c) => {
    const key = settingKeySchema.safeParse(c.req.param("key"));
    const input = await readBody(c, settingInputSchema);
    if (!key.success || !input) return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ record: unknown }>(PUT_SETTING, [
        key.data,
        input.value,
        input.version,
        caller(c).id,
      ]);
    return written(c, row);
  });
}
