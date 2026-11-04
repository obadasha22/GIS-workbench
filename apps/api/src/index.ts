import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { neon } from "@neondatabase/serverless";
import { DEFAULT_LOCALE } from "@damascus/shared";
import { mapRoutes } from "./map";
import type { MapBindings } from "./auth";
import { v1Routes } from "./v1/app";
import { neonDb } from "./db";
import { dailyJob } from "./v1/daily";
import type { Bucket } from "./v1/media";
import { withObjectStorage, type S3Settings } from "./v1/s3-bucket";

type Bindings = MapBindings &
  S3Settings & {
    ASSETS?: Fetcher;
    MEDIA?: Bucket;
    PRIVATE_MEDIA?: Bucket;
    /** Cloudflare Turnstile secret for sign-up (UX-13); unset turns the check off. */
    TURNSTILE_SECRET?: string;
  };

/** Tells Neon Auth a request came through a trusted proxy (the SDK sends the same). */
const NEON_AUTH_PROXY_HEADER = "x-neon-auth-middleware";

export const app = new Hono<{ Bindings: Bindings }>();

// Neon Auth behind our own origin, as its Next.js handler does: on Neon's domain the session
// cookie is a third-party cookie, which Safari blocks. Only what Neon Auth needs is forwarded.
const AUTH_HEADERS = [
  "user-agent",
  "authorization",
  "referer",
  "content-type",
  "x-neon-client-info",
];

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Checks a Turnstile token when the owner set TURNSTILE_SECRET (UX-13). Answers null when
 * Cloudflare can't be reached: an unverified sign-up must never be let through.
 */
async function turnstilePasses(
  token: string | null,
  secret: string,
  ip: string | undefined,
): Promise<boolean | null> {
  if (!token) return false;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    const answer = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
    const { success } = (await answer.json()) as { success?: boolean };
    return success === true;
  } catch {
    console.error(JSON.stringify({ event: "turnstile_unavailable" }));
    return null;
  }
}
app.use(
  "/api/auth/*",
  bodyLimit({
    maxSize: 128 * 1024,
    onError: (c) => c.json({ error: "payload_too_large" }, 413, { "Cache-Control": "no-store" }),
  }),
);
app.all("/api/auth/*", async (c) => {
  c.header("Cache-Control", "no-store");
  if (!c.env?.NEON_AUTH_URL) return c.json({ error: "setup_required" }, 503);
  const url = new URL(c.req.url);
  const headers = new Headers({ Origin: c.req.header("origin") ?? url.origin });
  headers.set(NEON_AUTH_PROXY_HEADER, "true");
  for (const name of AUTH_HEADERS) {
    const value = c.req.header(name);
    if (value) headers.set(name, value);
  }
  const cookies = (c.req.header("cookie") ?? "")
    .split(/;\s*/)
    .filter((cookie) => cookie.startsWith("__Secure-neon-auth"));
  if (cookies.length) headers.set("Cookie", cookies.join("; "));
  const hasBody = c.req.method !== "GET" && c.req.method !== "HEAD";
  const body = hasBody ? await c.req.text() : undefined;
  // Sign-up carries a Turnstile token when the owner configured a secret (UX-13). The token is
  // read here and never forwarded to Neon Auth.
  let forwardedBody = body;
  const turnstileSecret = c.env.TURNSTILE_SECRET;
  if (turnstileSecret && c.req.method === "POST" && url.pathname.endsWith("/sign-up/email")) {
    let token = c.req.header("cf-turnstile-response") ?? null;
    if (body) {
      try {
        const parsed = JSON.parse(body) as Record<string, unknown>;
        if (!token && typeof parsed.turnstileToken === "string") token = parsed.turnstileToken;
        if ("turnstileToken" in parsed) {
          delete parsed.turnstileToken;
          forwardedBody = JSON.stringify(parsed);
        }
      } catch {
        // Not JSON: Neon Auth answers that on its own.
      }
    }
    const passed = await turnstilePasses(token, turnstileSecret, c.req.header("cf-connecting-ip"));
    if (passed === null) return c.json({ error: "storage_unavailable" }, 503);
    if (!passed) return c.json({ error: "turnstile_failed" }, 403);
  }
  let upstream: Response;
  try {
    upstream = await fetch(
      `${c.env.NEON_AUTH_URL}${url.pathname.slice("/api/auth".length)}${url.search}`,
      {
        method: c.req.method,
        headers,
        body: forwardedBody,
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    console.error(JSON.stringify({ event: "auth_upstream_unavailable" }));
    return c.json({ error: "storage_unavailable" }, 503);
  }
  const response = new Response(upstream.body, upstream);
  response.headers.set("Cache-Control", "no-store");
  // The cookie must belong to this origin, whatever domain Neon Auth names.
  response.headers.delete("set-cookie");
  for (const cookie of upstream.headers.getSetCookie())
    response.headers.append("set-cookie", cookie.replace(/;\s*domain=[^;]*/i, ""));
  return response;
});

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

// Deep links into the back office. Asks for `/admin/`, not `/admin/index.html`: Workers Assets
// answers the latter with a redirect to the former, which comes back here and never ends.
app.get("*", async (c) => {
  const assets = c.env?.ASSETS;
  const url = new URL(c.req.url);
  if (!assets || url.pathname.startsWith("/api/")) return c.notFound();
  const isFile = url.pathname.slice(url.pathname.lastIndexOf("/")).includes(".");
  const isAdmin = url.pathname === "/admin" || url.pathname.startsWith("/admin/");
  return assets.fetch(isAdmin && !isFile ? new URL("/admin/", url.origin) : c.req.raw);
});

// Media buckets: the R2 bindings when the account has R2, otherwise Neon Object Storage.
export default {
  fetch: (request: Request, env: Bindings, ctx: ExecutionContext) =>
    app.fetch(request, withObjectStorage(env), ctx),
  scheduled,
};
