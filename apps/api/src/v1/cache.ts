import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { V1Env } from "./app";

// A copy of each public answer in the Workers Cache API (docs/api/realestate.md, "Request
// budget"). A hit still counts as a Worker request but spares Neon. Cloudflare provides the
// cache on custom domains; elsewhere (workers.dev, the tests) `caches` may be missing or do
// nothing, and the routes answer as before.

/** How long the edge keeps a public answer; browsers keep the route's own max-age. */
export const EDGE_SECONDS = 300;

type EdgeCache = {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
};
const edge = () => (globalThis as { caches?: { default?: EdgeCache } }).caches?.default;

/**
 * Serves a public GET from the edge cache, or stores its 200 answer there. `key` gives the
 * canonical URL (equal searches written differently share one entry), or null to skip.
 */
export function edgeCache(key: (url: URL) => string | null = (url) => url.href) {
  return createMiddleware<V1Env>(async (c, next) => {
    const cache = edge();
    const href = cache ? key(new URL(c.req.url)) : null;
    if (!cache || !href) return next();
    const request = new Request(href);
    const hit = await cache.match(request);
    if (hit) {
      hit.headers.forEach((value, name) => c.header(name, value));
      return c.body(await hit.arrayBuffer(), 200);
    }
    await next();
    if (c.res.status !== 200) return;
    const copy = new Response(c.res.clone().body, c.res);
    // CORS headers depend on the caller's origin; the outer middleware adds them on a hit.
    for (const name of [...copy.headers.keys()])
      if (name.startsWith("access-control-") || name === "vary") copy.headers.delete(name);
    copy.headers.set(
      "Cache-Control",
      `${c.res.headers.get("Cache-Control")}, s-maxage=${EDGE_SECONDS}`,
    );
    await keep(
      c,
      cache.put(request, copy).catch(() => undefined),
    );
  });
}

/** Lets the Worker store the copy after answering. */
async function keep(c: Context, promise: Promise<unknown>) {
  try {
    c.executionCtx.waitUntil(promise);
  } catch {
    // No execution context outside the Worker: the copy is stored before the answer leaves.
    await promise;
  }
}
