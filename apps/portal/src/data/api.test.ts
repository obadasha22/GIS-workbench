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
});
