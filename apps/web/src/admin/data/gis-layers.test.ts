import { describe, expect, it, vi } from "vitest";
vi.mock("../../i18n", () => ({ default: { t: () => "Working layer" } }));
import { ApiGisLayersClient, GisLayersError, LocalGisLayersClient } from "./gis-layers";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const LAYER_ID = "22222222-2222-4222-8222-222222222222";
const FEATURE_ID = "33333333-3333-4333-8333-333333333333";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ApiGisLayersClient", () => {
  it("parses layer catalog, paginated features, batch mutations, history, and restore cleanly", async () => {
    const calls: { url: string; method: string; body?: string; auth?: string }[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method,
        body: typeof init?.body === "string" ? init.body : undefined,
        auth: headers.get("Authorization") ?? undefined,
      });

      if (url.endsWith("/manage/map/layers") && method === "GET") {
        return jsonResponse({
          role: "editor",
          canPublish: true,
          groups: [
            {
              id: GROUP_ID,
              name: "Marota City",
              projectId: null,
              zIndex: 1,
              published: false,
              version: 1,
              updatedAt: "2026-11-24T10:00:00Z",
            },
          ],
          layers: [
            {
              id: LAYER_ID,
              name: "Parcels",
              color: "#1c6b4c",
              kind: "areas",
              published: false,
              groupId: GROUP_ID,
              zIndex: 2,
              style: { fillOpacity: 0.35 },
              crsSource: "EPSG:22780",
              description: "Plan 101",
              fieldSchema: [],
              metadata: {},
              locked: false,
              strictSchema: false,
              minZoom: 12,
              maxZoom: 20,
              reviewStatus: "draft",
              reviewNote: null,
              version: 1,
              updatedAt: "2026-11-24T10:00:00Z",
              updatedBy: "user-1",
              featureCount: 1,
              accessPackageIds: [],
            },
          ],
        });
      }

      if (url.includes("/manage/map/features?") && method === "GET") {
        return jsonResponse({
          features: [
            {
              id: FEATURE_ID,
              layerId: LAYER_ID,
              geometry: { type: "Point", coordinates: [36.27, 33.51] },
              properties: { name: "Point A" },
              published: false,
              version: 1,
              updatedAt: "2026-11-24T10:00:00Z",
            },
          ],
          total: 1,
          nextCursor: null,
          truncated: false,
        });
      }

      if (url.endsWith("/manage/map/features/batch") && method === "PATCH") {
        return jsonResponse({ updated: 1, ids: [FEATURE_ID] });
      }

      if (url.includes("/manage/map/history?") && method === "GET") {
        return jsonResponse({
          entries: [
            {
              id: 7,
              entityType: "layer",
              entityId: LAYER_ID,
              version: 1,
              snapshot: { name: "Parcels", deleted: false },
              actorId: "user-1",
              createdAt: "2026-11-24T10:00:00Z",
            },
          ],
        });
      }

      if (url.endsWith("/manage/map/history/7/restore") && method === "POST") {
        return jsonResponse({ entityType: "layer", record: { id: LAYER_ID, version: 2 } });
      }

      if (url.includes(`/manage/map/groups/${GROUP_ID}`) && method === "DELETE") {
        return jsonResponse(null, 204);
      }

      return jsonResponse({ error: "not_found" }, 404);
    });

    const client = new ApiGisLayersClient("/api/v1", () => "tok-123", fetchMock as typeof fetch);

    const catalog = await client.getCatalog();
    expect(catalog.layers).toHaveLength(1);
    expect(catalog.groups[0]?.name).toBe("Marota City");
    expect(calls[0]?.auth).toBe("Bearer tok-123");

    const page = await client.listFeatures({
      layerId: LAYER_ID,
      q: "Point",
      sort: "name",
      dir: "asc",
      limit: 50,
    });
    expect(page.total).toBe(1);
    expect(calls[1]?.url).toContain("layerId=" + LAYER_ID);
    expect(calls[1]?.url).toContain("q=Point");

    const batch = await client.batchMutateFeatures({
      action: "update_properties",
      ids: [FEATURE_ID],
      set: { status: "checked" },
    });
    expect(batch).toEqual({ updated: 1, ids: [FEATURE_ID] });

    const history = await client.getHistory({ entityType: "layer", entityId: LAYER_ID, limit: 20 });
    expect(history[0]?.id).toBe(7);

    const restored = await client.restoreHistory(7);
    expect(restored.entityType).toBe("layer");

    await client.deleteGroup(GROUP_ID, 1, true);
    expect(calls.at(-1)?.url).toContain("version=1&cascade=1");
  });

  it("surfaces structured GisLayersError codes on HTTP 409 conflict and network failure", async () => {
    const conflictClient = new ApiGisLayersClient(
      "/api/v1",
      () => null,
      vi.fn(async () => jsonResponse({ error: "conflict" }, 409)) as typeof fetch,
    );
    await expect(conflictClient.getCatalog()).rejects.toMatchObject({
      name: "GisLayersError",
      code: "conflict",
      status: 409,
    });

    const offlineClient = new ApiGisLayersClient(
      "/api/v1",
      () => null,
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }) as typeof fetch,
    );
    await expect(offlineClient.getCatalog()).rejects.toBeInstanceOf(GisLayersError);
    await expect(offlineClient.getCatalog()).rejects.toMatchObject({
      code: "storage_unavailable",
    });
  });
});

describe("LocalGisLayersClient (!API_MODE fallback)", () => {
  it("handles groups, catalog, and viewer RBAC cleanly in sample mode without crashing", async () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
    vi.stubGlobal("localStorage", storage);

    const editorClient = new LocalGisLayersClient("editor", true, "dev-admin", storage);
    const savedGroup = await editorClient.saveGroup(GROUP_ID, {
      name: "Test Folder",
      zIndex: 0,
      published: false,
      version: 0,
    });
    expect(savedGroup.version).toBe(1);

    const catalog = await editorClient.getCatalog();
    expect(catalog.groups).toHaveLength(1);
    expect(catalog.layers.length).toBeGreaterThanOrEqual(1);

    const viewerClient = new LocalGisLayersClient("viewer", false, "dev-observer", storage);
    await expect(
      viewerClient.saveGroup(GROUP_ID, {
        name: "Denied",
        zIndex: 0,
        published: false,
        version: 1,
      }),
    ).rejects.toMatchObject({ code: "access_denied", status: 403 });
  });
});
