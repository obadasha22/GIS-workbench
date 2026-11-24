import { describe, expect, it, vi } from "vitest";
import { listingSearchQuerySchema } from "@damascus/shared";
import { ApiPortalData } from "./api";

describe("ApiPortalData", () => {
  it("bypasses previously cached area styles while keeping the member token", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () => Response.json({ areas: [] }));
    vi.stubGlobal("fetch", fetchSpy);
    const api = new ApiPortalData("/api/v1", () => "member-token");
    await expect(api.namedAreas()).resolves.toEqual({ areas: [] });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("/api/v1/named-areas");
    expect(init?.cache).toBe("no-store");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer member-token");
  });

  it("passes Bearer token and parses search result", async () => {
    const mockResult = {
      total: 1,
      page: 1,
      pageSize: 20,
      items: [],
      facets: {
        category: {},
        subtype: {},
        dealType: {},
        offerMethod: {},
        ownerKind: {},
        availability: {},
        legalClass: {},
        adminArea: {},
        amenities: {},
        rooms: {},
        price: [],
      },
      interpreted: null,
    };

    const fetchSpy = vi.fn(async () => {
      return new Response(JSON.stringify(mockResult), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const api = new ApiPortalData("/api/v1", () => "member-token");
    const query = listingSearchQuerySchema.parse({ category: ["residential"] });
    const result = await api.search(query);

    expect(result.total).toBe(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/listings/search?category=residential"),
      expect.anything(),
    );
    const call = fetchSpy.mock.calls[0] as unknown as [string, { headers: Headers }];

    expect(call[1].headers.get("Authorization")).toBe("Bearer member-token");
  });

  it("returns null on 404 for listing details", async () => {
    const fetchSpy = vi.fn(async () => {
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const api = new ApiPortalData("/api/v1", () => "token");
    const listing = await api.listing("non-existent");
    expect(listing).toBeNull();
  });

  it("preserves raw interpreted object without schema default overrides", async () => {
    const mockResult = {
      total: 0,
      page: 1,
      pageSize: 20,
      items: [],
      facets: {
        category: {},
        subtype: {},
        dealType: {},
        offerMethod: {},
        ownerKind: {},
        availability: {},
        legalClass: {},
        adminArea: {},
        amenities: {},
        rooms: {},
        price: [],
      },
      interpreted: {
        dealType: ["sale"],
        category: ["residential"],
      },
    };

    const fetchSpy = vi.fn(async () => {
      return new Response(JSON.stringify(mockResult), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const api = new ApiPortalData("/api/v1", () => "token");
    const res = await api.search(listingSearchQuerySchema.parse({ q: "sale residential" }));
    expect(res.interpreted).toEqual({
      dealType: ["sale"],
      category: ["residential"],
    });
  });

  it("loads published basemap overrides with Bearer token and validates schema", async () => {
    const sampleOverride = {
      id: "30000000-0000-4000-8000-000000000201",
      kind: "hide_building",
      sourceId: "osm-12345",
      targetLayer: "building",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [36.2456, 33.4996],
            [36.246, 33.4996],
            [36.246, 33.4999],
            [36.2456, 33.4999],
            [36.2456, 33.4996],
          ],
        ],
      },
    };
    const fetchSpy = vi.fn<typeof fetch>(async () => Response.json({ overrides: [sampleOverride] }));
    vi.stubGlobal("fetch", fetchSpy);

    const api = new ApiPortalData("/api/v1", () => "member-token");
    const result = await api.basemapOverrides();
    expect(result).toEqual([sampleOverride]);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe("/api/v1/basemap-overrides");
    expect(init?.cache).toBe("no-store");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer member-token");
  });

  it("returns [] gracefully when GET /basemap-overrides returns 404, 503, or network error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Not Found", { status: 404 })));
    const api = new ApiPortalData("/api/v1", () => "member-token");
    await expect(api.basemapOverrides()).resolves.toEqual([]);

    vi.stubGlobal("fetch", vi.fn(async () => new Response("Unavailable", { status: 503 })));
    await expect(api.basemapOverrides()).resolves.toEqual([]);

    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("network down"))));
    await expect(api.basemapOverrides()).resolves.toEqual([]);
  });

  it("preserves groups, zIndex, style, zoom bounds, fieldSchema, extraProperties, and MultiPolygon/holes from GET /map-layers", async () => {
    const payload = {
      groups: [
        {
          id: "30000000-0000-4000-8000-000000000100",
          name: "Marota Master Plan",
          projectId: null,
          zIndex: 5,
        },
      ],
      layers: [
        {
          id: "30000000-0000-4000-8000-000000000110",
          name: "Zoning",
          color: "#0f766e",
          kind: "zoning",
          groupId: "30000000-0000-4000-8000-000000000100",
          zIndex: 12,
          minZoom: 11,
          maxZoom: 18,
          style: {
            color: "#0f766e",
            fillOpacity: 0.3,
            outlineColor: "#115e59",
            outlineWidth: 2,
            outlineStyle: "dashed",
            hatch: "diagonal",
            colorBy: "zone_code",
            rules: [{ value: "R1", label: "Residential", color: "#2563eb", hatch: "diagonal" }],
          },
          fieldSchema: [
            {
              key: "zone_code",
              labelAr: "رمز التنظيم",
              labelEn: "Zoning code",
              type: "text",
              showToClients: true,
            },
          ],
          features: [
            {
              id: "30000000-0000-4000-8000-000000000111",
              geometry: {
                type: "MultiPolygon",
                coordinates: [
                  [
                    [
                      [36.2448, 33.4986],
                      [36.2485, 33.4986],
                      [36.2485, 33.5012],
                      [36.2448, 33.5012],
                      [36.2448, 33.4986],
                    ],
                    [
                      [36.2463, 33.4995],
                      [36.2469, 33.4995],
                      [36.2469, 33.5001],
                      [36.2463, 33.5001],
                      [36.2463, 33.4995],
                    ],
                  ],
                ],
              },
              name: "Sector R1",
              floors: null,
              use: null,
              area: 96000,
              style: { fillOpacity: 0.4 },
              extraProperties: { zone_code: "R1" },
            },
          ],
        },
      ],
    };

    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json(payload)));
    const api = new ApiPortalData("/api/v1", () => "member-token");
    const res = await api.publishedLayers();
    expect(res.groups).toHaveLength(1);
    expect(res.groups?.[0]?.zIndex).toBe(5);
    expect(res.layers).toHaveLength(1);
    expect(res.layers[0]?.zIndex).toBe(12);
    expect(res.layers[0]?.minZoom).toBe(11);
    expect(res.layers[0]?.maxZoom).toBe(18);
    expect(res.layers[0]?.style?.hatch).toBe("diagonal");
    expect(res.layers[0]?.fieldSchema?.[0]?.key).toBe("zone_code");
    expect(res.layers[0]?.features[0]?.geometry.type).toBe("MultiPolygon");
    expect(res.layers[0]?.features[0]?.extraProperties).toEqual({ zone_code: "R1" });
  });
});
