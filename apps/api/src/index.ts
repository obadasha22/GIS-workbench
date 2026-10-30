import { Hono } from "hono";
import { neon } from "@neondatabase/serverless";
import { DEFAULT_LOCALE } from "@damascus/shared";
import { mapRoutes } from "./map";
import type { MapBindings } from "./auth";
import { v1Routes } from "./v1/app";
import { neonDb } from "./db";
import { dailyJob } from "./v1/daily";

type Bindings = MapBindings & { ASSETS?: Fetcher };

export const app = new Hono<{ Bindings: Bindings }>();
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

// The daily Cron Trigger (wrangler.jsonc): expiries, notices and saved-search alerts.
async function scheduled(controller: { scheduledTime: number }, env: Bindings) {
  if (!env.DATABASE_URL) return;
  try {
    const result = await dailyJob(neonDb(env.DATABASE_URL), new Date(controller.scheduledTime));
    console.log(JSON.stringify({ event: "daily_job", ...result }));
  } catch {
    // Never log database errors: they can contain queries, credentials, or private attributes.
    console.error(JSON.stringify({ event: "daily_job_failed" }));
  }
}

// Back office (/admin, /admin/*) and members portal (/*) with SPA fallback.
app.get("*", async (c) => {
  const assets = c.env?.ASSETS;
  if (!assets) return c.notFound();

  const url = new URL(c.req.url);
  const isAdmin = url.pathname === "/admin" || url.pathname.startsWith("/admin/");
  const hasExt = url.pathname.slice(url.pathname.lastIndexOf("/")).includes(".");

  if (isAdmin && !hasExt) {
    const fallbackUrl = new URL("/admin/index.html", url.origin);
    return assets.fetch(new Request(fallbackUrl.toString(), c.req.raw));
  }

  const assetRes = await assets.fetch(c.req.raw);
  if (assetRes.status !== 404) return assetRes;

  const fallbackPath = isAdmin ? "/admin/index.html" : "/index.html";
  const fallbackUrl = new URL(fallbackPath, url.origin);
  return assets.fetch(new Request(fallbackUrl.toString(), c.req.raw));
});


export default { fetch: app.fetch, scheduled };
