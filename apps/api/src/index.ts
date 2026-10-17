import { Hono } from "hono";
import { neon } from "@neondatabase/serverless";
import { DEFAULT_LOCALE } from "@damascus/shared";

type Bindings = {
  DATABASE_URL: string;
};

const app = new Hono<{ Bindings: Bindings }>();

app.get("/healthz", (c) =>
  c.json({ ok: true, service: "damascus-api", locale: DEFAULT_LOCALE, time: new Date().toISOString() }),
);

app.get("/healthz/db", async (c) => {
  try {
    const sql = neon(c.env.DATABASE_URL);
    const rows = await sql`select current_database() as database, version() as version`;
    const row = rows[0];
    return c.json({ ok: true, db: true, database: row?.database ?? null, version: row?.version ?? null });
  } catch (error) {
    console.error("database health check failed", error);
    return c.json({ ok: false, db: false }, 503);
  }
});

export default app;
