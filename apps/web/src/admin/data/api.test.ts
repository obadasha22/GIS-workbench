import { describe, expect, it, vi } from "vitest";
import { ApiBackOffice } from "./api";
import { BackOfficeError } from "./store";

describe("ApiBackOffice", () => {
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

    await api.users({ role: "agent", status: "active" });
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/v1/manage/users?role=agent&status=active",
      expect.anything(),
    );

    await api.accessRequests("pending");
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/v1/manage/access-requests?status=pending",
      expect.anything(),
    );
  });
});
