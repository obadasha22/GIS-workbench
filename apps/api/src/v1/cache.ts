import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { V1Env } from "./app";

// Shared edge caching via the Workers Cache API is restricted strictly to anonymous, truly
// public responses. Member-authenticated routes carry per-member Client Access Package rules
// and must never read from or write to `caches.default`, nor emit `X-Client-Cache-Control` or
// `Cache-Control: public`.

/** How long the edge keeps a truly public anonymous answer. */
export const EDGE_SECONDS = 300;

type EdgeCache = {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
};
const edge = () => (globalThis as { caches?: { default?: EdgeCache } }).caches?.default;

function isAuthenticatedRequest(c: Context<V1Env>): boolean {
  return Boolean(
    c.get("user") ||
      c.get("claims") ||
      c.get("clientAccess") ||
      c.req.header("Authorization"),
  );
}

function isCacheablePublicHeader(cc: string | null): boolean {
  if (!cc) return false;
  const directives = cc
    .toLowerCase()
    .split(",")
    .map((part) => part.trim());
  return (
    directives.includes("public") &&
    !directives.includes("private") &&
    !directives.includes("no-store")
  );
}

/**
 * Serves a truly anonymous, public GET from the Cloudflare edge cache, or stores its 200
 * answer there. Authenticated requests bypass `caches.default` completely and always receive
 * `Cache-Control: private, no-store` with no `X-Client-Cache-Control` header.
 */
export function edgeCache(key: (url: URL) => string | null = (url) => url.href) {
  return createMiddleware<V1Env>(async (c, next) => {
    if (isAuthenticatedRequest(c)) {
      await next();
      c.res.headers.delete("X-Client-Cache-Control");
      c.res.headers.set("Cache-Control", "private, no-store");
      return;
    }
    const cache = edge();
    const canonical = cache ? key(new URL(c.req.url)) : null;
    if (!cache || !canonical) return next();
    const request = new Request(canonical);
    const hit = await cache.match(request);
    if (hit) {
      hit.headers.forEach((value, name) => {
        if (name.toLowerCase() !== "x-client-cache-control") c.header(name, value);
      });
      return c.body(await hit.arrayBuffer(), 200);
    }
    await next();
    c.res.headers.delete("X-Client-Cache-Control");
    if (c.res.status !== 200) return;
    const responseCc = c.res.headers.get("Cache-Control");
    if (!isCacheablePublicHeader(responseCc)) return;
    const copy = new Response(c.res.clone().body, c.res);
    // CORS headers depend on the caller's origin; the outer middleware adds them on a hit.
    for (const name of [...copy.headers.keys()])
      if (name.startsWith("access-control-") || name === "vary") copy.headers.delete(name);
    copy.headers.delete("X-Client-Cache-Control");
    const edgeCc = responseCc!
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && !s.toLowerCase().startsWith("s-maxage="))
      .concat(`s-maxage=${EDGE_SECONDS}`)
      .join(", ");
    copy.headers.set("Cache-Control", edgeCc);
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
