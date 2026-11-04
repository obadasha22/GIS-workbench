import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { app } from "./index";

describe("/api/auth proxy", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const env = { NEON_AUTH_URL: "https://auth.example/neondb/auth" } as never;
  /** Answers every forwarded call with `answer` and keeps the request for the test to read. */
  function upstream(answer: Response) {
    const fetcher = vi.fn(async (_url: string, _init: RequestInit) => answer);
    vi.stubGlobal("fetch", fetcher);
    return fetcher;
  }

  it("answers setup_required without NEON_AUTH_URL", async () => {
    const res = await app.request("/api/auth/token");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "setup_required" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("returns a private, consistent error when the auth upstream is unreachable", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetcher = vi.fn().mockRejectedValue(new Error("upstream details: token=secret"));
    vi.stubGlobal("fetch", fetcher);
    const res = await app.request("https://atlas.example/api/auth/token", {}, env);
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "storage_unavailable" });
    expect(log.mock.calls).toEqual([[JSON.stringify({ event: "auth_upstream_unavailable" })]]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("bounds the upstream wait and handles its cancellation without retrying", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const fetcher = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Timed out", "TimeoutError")),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", fetcher);
    const pending = app.request("https://atlas.example/api/auth/token", {}, env);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(timeout).toHaveBeenCalledWith(10_000);
    controller.abort();
    const res = await pending;
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "storage_unavailable" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  for (const declaredLength of [true, false])
    it(`refuses oversized auth bodies ${declaredLength ? "with" : "without"} Content-Length`, async () => {
      const fetcher = upstream(new Response("{}"));
      const body = "a".repeat(128 * 1024 + 1);
      const res = await app.request(
        "https://atlas.example/api/auth/sign-in/email",
        {
          method: "POST",
          body,
          headers: declaredLength ? { "Content-Length": String(body.length) } : {},
        },
        env,
      );
      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({ error: "payload_too_large" });
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(fetcher).not.toHaveBeenCalled();
    });

  it("forwards the path, query, body and only what Neon Auth needs", async () => {
    const fetcher = upstream(new Response("{}"));
    await app.request(
      "https://atlas.example/api/auth/sign-in/email?x=1",
      {
        method: "POST",
        body: '{"email":"a@example.org"}',
        headers: {
          "content-type": "application/json",
          origin: "https://atlas.example",
          "x-private": "secret",
          cookie: "other=1; __Secure-neon-auth.session_token=abc; tracking=2",
        },
      },
      env,
    );
    const [url, init] = fetcher.mock.calls[0]!;
    const headers = init.headers as Headers;
    expect(url).toBe("https://auth.example/neondb/auth/sign-in/email?x=1");
    expect(init.body).toBe('{"email":"a@example.org"}');
    expect(headers.get("origin")).toBe("https://atlas.example");
    expect(headers.get("x-neon-auth-middleware")).toBe("true");
    expect(headers.get("x-private")).toBeNull();
    expect(headers.get("cookie")).toBe("__Secure-neon-auth.session_token=abc");
  });

  it("sends no body on GET and defaults Origin to this site", async () => {
    const fetcher = upstream(new Response("{}"));
    await app.request("https://atlas.example/api/auth/token", {}, env);
    const init = fetcher.mock.calls[0]![1];
    expect(init.body).toBeUndefined();
    expect((init.headers as Headers).get("origin")).toBe("https://atlas.example");
  });

  it("keeps the cookie on this origin and never lets an answer be cached", async () => {
    const answer = new Response("{}");
    answer.headers.append(
      "set-cookie",
      "__Secure-neon-auth.session_token=abc; Domain=auth.example; Path=/; Secure; HttpOnly",
    );
    answer.headers.append("set-cookie", "__Secure-neon-auth.x=1; Path=/; domain=.example");
    upstream(answer);
    const res = await app.request("https://atlas.example/api/auth/sign-in/email", {}, env);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.getSetCookie()).toEqual([
      "__Secure-neon-auth.session_token=abc; Path=/; Secure; HttpOnly",
      "__Secure-neon-auth.x=1; Path=/",
    ]);
  });

  it("passes a redirect back to the browser instead of following it", async () => {
    const fetcher = upstream(
      new Response(null, {
        status: 302,
        headers: { location: "https://accounts.example/o/oauth2", "cache-control": "max-age=60" },
      }),
    );
    const res = await app.request("https://atlas.example/api/auth/sign-in/social", {}, env);
    expect(fetcher.mock.calls[0]![1].redirect).toBe("manual");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://accounts.example/o/oauth2");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("forwards no cookie at all when the browser has no Neon Auth cookie", async () => {
    const fetcher = upstream(new Response("{}"));
    await app.request(
      "https://atlas.example/api/auth/token",
      { headers: { cookie: "theme=dark; x__Secure-neon-auth=evil" } },
      env,
    );
    expect((fetcher.mock.calls[0]![1].headers as Headers).get("cookie")).toBeNull();
  });
});

describe("GET /healthz", () => {
  it("returns ok", async () => {
    const res = await app.request("/healthz");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; service: string };
    expect(body.ok).toBe(true);
    expect(body.service).toBe("damascus-api");
  });

  it("reports database unavailability without bindings", async () => {
    const res = await app.request("/healthz/db");
    expect(res.status).toBe(503);
  });
});

describe("scheduled", () => {
  it("does nothing without a database", async () => {
    await expect(worker.scheduled({ scheduledTime: Date.now() }, {} as never)).resolves.toBe(
      undefined,
    );
  });
});

describe("asset serving and SPA fallback", () => {
  it("returns 404 for unknown route when ASSETS is not bound", async () => {
    const res = await app.request("/unknown-path");
    expect(res.status).toBe(404);
  });

  it("serves static assets when found", async () => {
    const mockAssets = {
      fetch: async (req: Request) => {
        const url = new URL(req.url);
        if (url.pathname === "/admin/assets/app.js") {
          return new Response("console.log('admin');", { status: 200 });
        }
        return new Response("not found", { status: 404 });
      },
    } as unknown as Fetcher;

    const res = await app.request("/admin/assets/app.js", {}, {
      ASSETS: mockAssets,
    } as unknown as never);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("console.log('admin');");
  });

  // A fake that behaves like Workers Assets: /admin/index.html redirects to /admin/.
  const assets = () => {
    const asked: string[] = [];
    const fetcher = {
      fetch: async (input: Request | URL) => {
        const { pathname } = new URL(input instanceof Request ? input.url : input);
        asked.push(pathname);
        if (pathname === "/admin/index.html") return new Response(null, { status: 307 });
        return new Response(`page ${pathname}`, { status: 200 });
      },
    } as unknown as Fetcher;
    return { asked, env: { ASSETS: fetcher } as unknown as never };
  };

  it("answers back-office deep links with the page at /admin/, never a redirect", async () => {
    for (const path of ["/admin", "/admin/", "/admin/map", "/admin/listings/abc"]) {
      const { asked, env } = assets();
      const res = await app.request(path, {}, env);
      expect(res.status).toBe(200);
      expect(asked).toEqual(["/admin/"]);
    }
  });

  it("keeps unknown API paths out of the pages", async () => {
    const { asked, env } = assets();
    const res = await app.request("/api/v1/nope", {}, env);
    expect(res.status).toBe(404);
    expect(asked).toEqual([]);
  });
});

describe("Turnstile on sign-up (UX-13)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const base = { NEON_AUTH_URL: "https://auth.example/neondb/auth" };
  const guarded = { ...base, TURNSTILE_SECRET: "test-secret" } as never;
  const signUp = (
    env: never,
    headers: Record<string, string> = {},
    body: Record<string, unknown> = { email: "a@b.co", password: "longenough" },
  ) =>
    app.request(
      "https://atlas.example/api/auth/sign-up/email",
      {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      },
      env,
    );

  /** Answers siteverify with `passed` and every forwarded call with a plain 200. */
  function stubFetch(passed = true) {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        if (url.includes("siteverify")) return new Response(JSON.stringify({ success: passed }));
        return new Response(JSON.stringify({ ok: true }), {
          headers: { "content-type": "application/json" },
        });
      }),
    );
    return calls;
  }

  it("checks the token and never forwards it to Neon Auth", async () => {
    const calls = stubFetch();
    const res = await signUp(guarded, { "cf-turnstile-response": "token" }, {
      email: "a@b.co",
      password: "longenough",
      turnstileToken: "token",
    });
    expect(res.status).toBe(200);
    expect(calls.map((call) => call.url)).toEqual([
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      "https://auth.example/neondb/auth/sign-up/email",
    ]);
    expect(String(calls[1]!.init.body)).not.toContain("turnstileToken");
    expect(new Headers(calls[1]!.init.headers).get("cf-turnstile-response")).toBeNull();
  });

  it("refuses a sign-up with no token and calls nothing", async () => {
    const calls = stubFetch();
    const res = await signUp(guarded);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "turnstile_failed" });
    expect(calls).toEqual([]);
  });

  it("refuses a sign-up Cloudflare rejects", async () => {
    const calls = stubFetch(false);
    const res = await signUp(guarded, { "cf-turnstile-response": "token" });
    expect(res.status).toBe(403);
    expect(calls.map((call) => call.url)).toEqual([
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    ]);
  });

  it("answers 503, not 403, when Cloudflare cannot be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        throw new Error("network");
      }),
    );
    const res = await signUp(guarded, { "cf-turnstile-response": "token" });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "storage_unavailable" });
    expect(calls).toHaveLength(1);
  });

  it("checks nothing when no secret is configured", async () => {
    const calls = stubFetch();
    const res = await signUp(base as never);
    expect(res.status).toBe(200);
    expect(calls.map((call) => call.url)).toEqual([
      "https://auth.example/neondb/auth/sign-up/email",
    ]);
  });
});
