import type { Hono } from "hono";
import { hasAccess, idSchema } from "@damascus/shared";
import { iso } from "../db";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { caller } from "./input";
import { HISTORY_ENTITIES, type HistoryEntity } from "./records";

// A record's stored versions and, for listings and parcels, its status changes (staff read
// and up; party and right versions name owners, so editor and up). Both logs are append-only;
// each answer holds the latest 500 entries, oldest first.

export const HISTORY_LIMIT = 500;

const HISTORY = `SELECT
    COALESCE((SELECT json_agg(json_build_object('version', h.version, 'snapshot', h.snapshot,
        'actorId', h.actor_id, 'createdAt', ${iso("h.created_at")}) ORDER BY h.version)
      FROM (SELECT * FROM realestate.history WHERE entity_type = $1 AND entity_id = $2
        ORDER BY version DESC LIMIT ${HISTORY_LIMIT}) h), '[]'::json) AS history,
    COALESCE((SELECT json_agg(json_build_object('entityType', e.entity_type,
        'entityId', e.entity_id, 'fromStatus', e.from_status, 'toStatus', e.to_status,
        'actorId', e.actor_id, 'note', e.note, 'createdAt', ${iso("e.created_at")}) ORDER BY e.id)
      FROM (SELECT * FROM realestate.status_events WHERE entity_type = $1 AND entity_id = $2
        ORDER BY id DESC LIMIT ${HISTORY_LIMIT}) e), '[]'::json) AS events`;

export function manageHistoryRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/manage/history/:entityType/:id", access("staff_read"), async (c) => {
    const entity = c.req.param("entityType");
    const id = idSchema.safeParse(c.req.param("id"));
    if (!HISTORY_ENTITIES.includes(entity as HistoryEntity) || !id.success)
      return fail(c, "invalid_input", 400);
    if ((entity === "party" || entity === "right") && !hasAccess(caller(c), "editor"))
      return fail(c, "access_denied", 403);
    // Records loaded before the back office (and ids never written) have no entries yet.
    const [row] = await c
      .get("db")
      .query<{ history: unknown[]; events: unknown[] }>(HISTORY, [entity, id.data]);
    return c.json({ history: row?.history ?? [], events: row?.events ?? [] });
  });
}
