import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ auth: vi.fn(), sql: vi.fn(), transaction: vi.fn() }));
vi.mock("./auth", () => ({ authenticate: mock.auth }));
vi.mock("@neondatabase/serverless", () => ({
  neon: () => Object.assign(mock.sql, { transaction: mock.transaction }),
}));
import { mapRoutes } from "./map";

const env = {
  DATABASE_URL: "not-a-real-database",
  NEON_AUTH_URL: "https://auth.example.test/auth",
  GIS_EDITOR_IDS: "editor",
  GIS_VIEWER_IDS: "viewer",
  WEB_ORIGINS: "https://app.example.test",
};
const id = "fdb33491-e418-437a-af74-7ad5b6f0399b";
const layer = {
  id,
  name: "Test layer",
  color: "#33512e",
  version: 1,
  updatedAt: "2026-10-18T00:00:00Z",
};
const write = (path: string, body: unknown) =>
  mapRoutes.request(
    path,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test" },
      body: JSON.stringify(body),
    },
    env,
  );
beforeEach(() => {
  vi.clearAllMocks();
  mock.auth.mockResolvedValue({ id: "editor", role: "editor" });
});
describe("shared map access and safe writes", () => {
  it("returns a visible setup error without connecting to a database", async () => {
    const response = await mapRoutes.request("/map", {}, {});
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "setup_required" });
    expect(mock.sql).not.toHaveBeenCalled();
  });
  it("blocks unapproved accounts and viewer writes before SQL", async () => {
    mock.auth.mockResolvedValueOnce(null);
    expect((await mapRoutes.request("/map", {}, env)).status).toBe(403);
    mock.auth.mockResolvedValueOnce({ id: "viewer", role: "viewer" });
    expect((await write(`/layers/${id}`, { name: "x", color: "#33512e", version: 0 })).status).toBe(
      403,
    );
    expect(mock.sql).not.toHaveBeenCalled();
  });
  it("rejects malformed IDs, inputs and oversized bodies", async () => {
    expect((await write("/layers/not-a-uuid", {})).status).toBe(400);
    expect((await write(`/layers/${id}`, { name: "", color: "red", version: 0 })).status).toBe(400);
    expect(
      (
        await write(`/features/${id}`, {
          layerId: id,
          geometry: { type: "Point", coordinates: [999, 33] },
          properties: {},
          version: 0,
        })
      ).status,
    ).toBe(400);
    expect((await write(`/layers/${id}`, { name: "x".repeat(140000) })).status).toBe(413);
    expect(mock.sql).not.toHaveBeenCalled();
  });
  it("returns conflict rather than claiming a stale save succeeded", async () => {
    mock.sql.mockResolvedValueOnce([]);
    const response = await write(`/layers/${id}`, { name: "x", color: "#33512e", version: 1 });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "conflict" });
  });
  it("returns the committed server version and uses parameterized SQL", async () => {
    mock.sql.mockResolvedValueOnce([layer]);
    const response = await write(`/layers/${id}`, {
      name: "'); DROP TABLE gis.layers; --",
      color: "#33512e",
      version: 0,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(layer);
    expect(mock.sql.mock.calls[0]?.[0].join("")).not.toContain("DROP TABLE");
  });
  it("returns one bounded snapshot and refuses silent truncation", async () => {
    mock.transaction.mockResolvedValueOnce([[layer], []]);
    const response = await mapRoutes.request("/map", {}, env);
    expect(await response.json()).toEqual({ role: "editor", layers: [layer], features: [] });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    mock.transaction.mockResolvedValueOnce([Array(101).fill(layer), []]);
    expect((await mapRoutes.request("/map", {}, env)).status).toBe(413);
  });
  it("does not grant cross-origin access to an unknown website", async () => {
    const response = await mapRoutes.request(
      "/map",
      {
        method: "OPTIONS",
        headers: { Origin: "https://attacker.test", "Access-Control-Request-Method": "PUT" },
      },
      env,
    );
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});
