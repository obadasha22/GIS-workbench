import { describe, expect, it } from "vitest";
import worker, { app } from "./index";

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

    const res = await app.request(
      "/admin/assets/app.js",
      {},
      { ASSETS: mockAssets } as unknown as never,
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("console.log('admin');");
  });

  it("falls back to /admin/index.html for /admin routes", async () => {
    let requestedPath = "";
    const mockAssets = {
      fetch: async (req: Request) => {
        const url = new URL(req.url);
        requestedPath = url.pathname;
        if (url.pathname === "/admin/index.html") {
          return new Response("<html>admin index</html>", { status: 200 });
        }
        return new Response("not found", { status: 404 });
      },
    } as unknown as Fetcher;

    const res = await app.request(
      "/admin/parcels",
      {},
      { ASSETS: mockAssets } as unknown as never,
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<html>admin index</html>");
    expect(requestedPath).toBe("/admin/index.html");

    const resAdmin = await app.request(
      "/admin",
      {},
      { ASSETS: mockAssets } as unknown as never,
    );
    expect(resAdmin.status).toBe(200);
    expect(await resAdmin.text()).toBe("<html>admin index</html>");
    expect(requestedPath).toBe("/admin/index.html");
  });

  it("falls back to /index.html for portal routes", async () => {
    let requestedPath = "";
    const mockAssets = {
      fetch: async (req: Request) => {
        const url = new URL(req.url);
        requestedPath = url.pathname;
        if (url.pathname === "/index.html") {
          return new Response("<html>portal index</html>", { status: 200 });
        }
        return new Response("not found", { status: 404 });
      },
    } as unknown as Fetcher;

    const res = await app.request(
      "/search",
      {},
      { ASSETS: mockAssets } as unknown as never,
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<html>portal index</html>");
    expect(requestedPath).toBe("/index.html");
  });
});

