import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiBackOffice } from "./api";
import { BackOfficeError } from "./store";

describe("ApiBackOffice", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows public photos from the media address and staff files through the API", () => {
    const api = new ApiBackOffice("/api/v1", () => null, "https://media.example.test/media");
    const media = {
      id: "00000000-0000-4000-8000-000000000001",
      key: "listing/abc/photo one.webp",
      visibility: "public",
    } as Parameters<ApiBackOffice["mediaUrl"]>[0];
    expect(api.mediaUrl(media)).toBe(
      "https://media.example.test/media/listing/abc/photo%20one.webp",
    );
    expect(api.mediaUrl({ ...media, visibility: "staff" })).toBe(
      `/api/v1/manage/media/${media.id}/file`,
    );
    expect(api.mediaUrl({ ...media, kind: "photo" }, "small")).toBe(
      "https://media.example.test/media/listing/abc/photo%20one-480.webp",
    );
    expect(new ApiBackOffice("/api/v1", () => null, "").mediaUrl(media)).toBeUndefined();
  });

  it("reports network failure as service availability rather than invalid input", async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetcher);
    await expect(new ApiBackOffice().me()).rejects.toMatchObject({ code: "storage_unavailable" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not expose unknown error codes or malformed service answers", async () => {
    for (const body of ['{"error":"internal_server_details"}', "<html>Unavailable</html>"]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(body, { status: 503 })),
      );
      await expect(new ApiBackOffice().me()).rejects.toMatchObject({ code: "storage_unavailable" });
    }
  });
  it("attaches Authorization header when token is present", async () => {
    const fetchSpy = vi.fn(async () => {
      return new Response(JSON.stringify({ id: "user-1", role: "admin", status: "active" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const api = new ApiBackOffice("/api/v1", () => "secret-token");
    const me = await api.me();
    expect(me.id).toBe("user-1");

    expect(fetchSpy).toHaveBeenCalledWith("/api/v1/me", {
      headers: expect.any(Headers),
    });
    const call = fetchSpy.mock.calls[0] as unknown as [string, { headers: Headers }];
    const headers = call[1].headers;
    expect(headers.get("Authorization")).toBe("Bearer secret-token");
  });

  it("throws BackOfficeError with the error code returned by API", async () => {
    const fetchSpy = vi.fn(async () => {
      return new Response(JSON.stringify({ error: "not_approved" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const api = new ApiBackOffice("/api/v1", () => "pending-token");
    await expect(api.me()).rejects.toThrow(BackOfficeError);
    await expect(api.me()).rejects.toMatchObject({ code: "not_approved" });
  });

  it("handles query parameters on listings, users and requests", async () => {
    const fetchSpy = vi.fn(async () => {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const api = new ApiBackOffice("/api/v1", () => "token");
    await api.listings("in_review");
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/v1/manage/listings?status=in_review",
      expect.anything(),
    );

    await api.listings("active", { q: " مزة ", category: "residential" });
    expect(fetchSpy).toHaveBeenCalledWith(
      `/api/v1/manage/listings?status=active&q=${encodeURIComponent("مزة")}&category=residential`,
      expect.anything(),
    );

    await api.users({ role: "agent", status: "active", q: "damascus" });
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/v1/manage/users?role=agent&status=active&q=damascus",
      expect.anything(),
    );

    await api.changeUserAccess("user-1", {
      version: 1,
      role: "agent",
      status: "active",
      agencyId: null,
      agentVerified: false,
      reason: null,
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/v1/manage/users/user-1/access",
      expect.objectContaining({ method: "PUT" }),
    );

    await api.accessRequests("pending");
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/v1/manage/access-requests?status=pending",
      expect.anything(),
    );
  });

  it("unwraps collection endpoints returning wrapped response objects", async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      let data: unknown = [];
      if (url.includes("/manage/listings")) {
        data = { items: [{ id: "l-1", title: "Listing 1" }], total: 1 };
      } else if (url.includes("/manage/parcels")) {
        data = { parcels: [{ id: "p-1", cadastralZone: "Zone 1" }], truncated: false };
      } else if (url.includes("/manage/parties")) {
        data = { parties: [{ id: "pt-1", name: { ar: "Party 1" } }] };
      } else if (url.includes("/manage/projects")) {
        data = { items: [{ id: "pr-1", name: { ar: "Project 1" } }], total: 1 };
      } else if (url.includes("/events")) {
        data = { events: [{ id: 1, kind: "access_changed", userId: "u-1" }] };
      } else if (url.includes("/manage/invitations")) {
        data = { items: [{ id: "inv-1", email: "test@example.org" }], total: 1 };
      } else if (url.includes("/manage/access-requests")) {
        data = { items: [{ id: "req-1", email: "req@example.org" }], total: 1 };
      } else if (url.includes("/manage/agencies")) {
        data = { agencies: [{ id: "ag-1", name: { ar: "Agency 1" } }] };
      }
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchSpy);

    const api = new ApiBackOffice("/api/v1", () => "token");

    const listings = await api.listings();
    expect(listings).toHaveLength(1);
    expect(listings[0]?.id).toBe("l-1");

    const parcels = await api.parcels();
    expect(parcels).toHaveLength(1);
    expect(parcels[0]?.id).toBe("p-1");

    const parties = await api.parties("test");
    expect(parties).toHaveLength(1);
    expect(parties[0]?.id).toBe("pt-1");

    const projects = await api.projects();
    expect(projects).toHaveLength(1);
    expect(projects[0]?.id).toBe("pr-1");

    const events = await api.userEvents("u-1");
    expect(events).toHaveLength(1);
    expect(events[0]?.id).toBe(1);

    const invitations = await api.invitations();
    expect(invitations.items).toHaveLength(1);
    expect(invitations.items[0]?.id).toBe("inv-1");

    const requests = await api.accessRequests();
    expect(requests).toHaveLength(1);
    expect(requests[0]?.id).toBe("req-1");

    const agencies = await api.agencies();
    expect(agencies).toHaveLength(1);
    expect(agencies[0]?.id).toBe("ag-1");
  });

  it("sends a photo's small copy as the thumb part", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const api = new ApiBackOffice("/api/v1", () => "token");
    const thumb = new Blob([new Uint8Array(4)], { type: "image/webp" });
    await api.uploadMedia(
      new Blob([new Uint8Array(8)], { type: "image/webp" }),
      {
        ownerType: "listing",
        ownerId: "00000000-0000-4000-8000-000000000501",
        kind: "photo",
        position: 0,
        visibility: "public",
      },
      null,
      thumb,
    );
    const form = (fetchSpy.mock.calls[0]![1] as RequestInit).body as FormData;
    expect((form.get("thumb") as Blob).size).toBe(4);
    expect((form.get("file") as Blob).size).toBe(8);
  });

  it("fetches private media blobs with Authorization header and never puts tokens in URLs", async () => {
    const payload = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const fetchSpy = vi.fn(
      async () =>
        new Response(payload, {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        }),
    );
    vi.stubGlobal("fetch", fetchSpy);

    const api = new ApiBackOffice("/api/v1", () => "staff-jwt");
    const blob = await api.fetchMediaBlob("00000000-0000-4000-8000-000000000123");
    expect(blob.type).toBe("application/pdf");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(payload);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/v1/manage/media/00000000-0000-4000-8000-000000000123/file");
    expect(url).not.toContain("staff-jwt");
    expect(init.cache).toBe("no-store");
    expect((init.headers as Headers).get("Authorization")).toBe("Bearer staff-jwt");
  });

  it("maps private media fetch errors to BackOfficeError codes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "not_found" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    const api = new ApiBackOffice("/api/v1", () => "staff-jwt");
    await expect(api.fetchMediaBlob("00000000-0000-4000-8000-000000000123")).rejects.toMatchObject({
      code: "not_found",
    });

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Network error")));
    await expect(api.fetchMediaBlob("00000000-0000-4000-8000-000000000123")).rejects.toMatchObject({
      code: "storage_unavailable",
    });
  });
});
