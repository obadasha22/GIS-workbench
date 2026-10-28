import { Hono } from "hono";
import { neon } from "@neondatabase/serverless";
import { DEFAULT_LOCALE } from "@damascus/shared";
import { mapRoutes } from "./map";
import type { MapBindings } from "./auth";
import { v1Routes } from "./v1/app";

type Bindings = MapBindings;

const app = new Hono<{ Bindings: Bindings }>();
// Before the map routes: their middleware covers every path under /api.
app.route("/api/v1", v1Routes());
app.route("/api", mapRoutes);

app.get("/healthz", (c) =>
  c.json({
    ok: true,
    service: "damascus-api",
    locale: DEFAULT_LOCALE,
    time: new Date().toISOString(),
  }),
);

app.get("/healthz/db", async (c) => {
  try {
    const sql = neon(c.env.DATABASE_URL);
    // Public endpoint: say only whether the database answers, never its name or version.
    await sql`select 1`;
    return c.json({ ok: true, db: true });
  } catch {
    console.error(JSON.stringify({ event: "database_health_failed" }));
    return c.json({ ok: false, db: false }, 503);
  }
});

export default app;
