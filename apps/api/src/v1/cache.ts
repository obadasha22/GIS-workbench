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
 * canonical URL (equal searches written differently share one entry), or null to skip. A
 * client with limited access gets entries of their own, shared with clients of equal access.
 */
export function edgeCache(key: (url: URL) => string | null = (url) => url.href) {
  return createMiddleware<V1Env>(async (c, next) => {
    const cache = edge();
    const canonical = cache ? key(new URL(c.req.url)) : null;
    if (!cache || !canonical) return next();
    const scope = c.get("accessKey");
    const href = scope
      ? `${canonical}${canonical.includes("?") ? "&" : "?"}_access=${scope}`
      : canonical;
    const request = new Request(href);
    const hit = await cache.match(request);
    if (hit) {
      hit.headers.forEach((value, name) => {
        if (name !== "x-client-cache-control") c.header(name, value);
      });
      const clientCc = hit.headers.get("X-Client-Cache-Control") ?? "private, max-age=60";
      c.header("Cache-Control", clientCc);
      return c.body(await hit.arrayBuffer(), 200);
    }
    await next();
    if (c.res.status !== 200) return;
    const copy = new Response(c.res.clone().body, c.res);
    // CORS headers depend on the caller's origin; the outer middleware adds them on a hit.
    for (const name of [...copy.headers.keys()])
      if (name.startsWith("access-control-") || name === "vary") copy.headers.delete(name);
    const clientCc = c.res.headers.get("Cache-Control") ?? "private, max-age=60";
    copy.headers.set("X-Client-Cache-Control", clientCc);
    const edgeCc = clientCc
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && s !== "private" && !s.startsWith("s-maxage="))
      .concat(`s-maxage=${EDGE_SECONDS}`)
      .join(", ");
    copy.headers.set("Cache-Control", `public, ${edgeCc}`);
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
