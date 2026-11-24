import {
  catalogSchema,
  type Catalog,
  listingMapSchema,
  listingPinsSchema,
  listingShapesSchema,
  namedAreasSchema,
  REGION_BBOX,
  listingQueryToParams,
  listingSearchResultSchema,
  type AccessRequest,
  type AccessRequestInput,
  type InvitationPreview,
  type ListingMap,
  type ListingPublic,
  type ListingSearchQuery,
  type ListingSearchResult,
  type NamedAreas,
  type PublishedBasemapOverride,
  publishedBasemapOverrideSchema,
  type PublishedLayers,
  publishedLayersSchema,
  myAccessSchema,
  type MyAccess,
  type User,
} from "@damascus/shared";
import type { ListingContact, ListingPins, ListingShapes, PortalData } from "./types";

const publishedBasemapOverridesSchema = publishedBasemapOverrideSchema.array();

export class ApiPortalData implements PortalData {
  constructor(
    private readonly baseUrl: string = "/api/v1",
    private readonly getToken: () => string | null | Promise<string | null> = () => null,
  ) {}

  private async request<T>(
    path: string,
    init: RequestInit = {},
    schema?: { parse(val: unknown): T },
  ): Promise<T> {
    const token = await this.getToken();
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    if (!res.ok) {
      let code = "error";
      try {
        const json = (await res.json()) as { error?: string };
        if (json && typeof json.error === "string") code = json.error;
      } catch {
        // ignore
      }
      throw new Error(code);
    }

    if (res.status === 204) return undefined as unknown as T;
    const json = await res.json();
    return schema ? schema.parse(json) : (json as T);
  }

  async search(query: ListingSearchQuery, signal?: AbortSignal): Promise<ListingSearchResult> {
    const params = listingQueryToParams(query).toString();
    const raw = await this.request<Record<string, unknown>>(
      `/listings/search${params ? `?${params}` : ""}`,
      { signal },
    );
    const parsed = listingSearchResultSchema.parse(raw);
    return {
      ...parsed,
      interpreted: (raw.interpreted as ListingSearchResult["interpreted"]) ?? parsed.interpreted,
    };
  }

  async map(query: ListingSearchQuery, signal?: AbortSignal): Promise<ListingMap> {
    const params = listingQueryToParams({ ...query, bbox: query.bbox ?? [...REGION_BBOX] });
    params.delete("sort");
    params.delete("page");
    params.delete("pageSize");
    return this.request<ListingMap>(
      `/listings/map?${params.toString()}`,
      { signal },
      listingMapSchema,
    );
  }

  async pins(query: ListingSearchQuery, signal?: AbortSignal): Promise<ListingPins> {
    const params = listingQueryToParams(query).toString();
    return this.request<ListingPins>(
      `/listings/pins${params ? `?${params}` : ""}`,
      { signal },
      listingPinsSchema,
    );
  }

  async shapes(query: ListingSearchQuery, signal?: AbortSignal): Promise<ListingShapes> {
    const params = listingQueryToParams({ ...query, bbox: query.bbox ?? [...REGION_BBOX] });
    params.delete("sort");
    params.delete("page");
    params.delete("pageSize");
    return this.request<ListingShapes>(
      `/listings/shapes?${params.toString()}`,
      { signal },
      listingShapesSchema,
    );
  }

  async listing(id: string, signal?: AbortSignal): Promise<ListingPublic | null> {
    try {
      return await this.request<ListingPublic>(`/listings/${encodeURIComponent(id)}`, { signal });
    } catch (err: unknown) {
      if ((err as Error).message === "not_found") return null;
      throw err;
    }
  }

  async revealContact(id: string): Promise<ListingContact | null> {
    try {
      return await this.request<ListingContact>(`/listings/${encodeURIComponent(id)}/contact`, {
        method: "POST",
      });
    } catch (err: unknown) {
      if ((err as Error).message === "not_found") return null;
      throw err;
    }
  }

  /** `GET /named-areas`. */
  async namedAreas(signal?: AbortSignal): Promise<NamedAreas> {
    // Also bypass responses cached by earlier versions of the API.
    return this.request("/named-areas", { signal, cache: "no-store" }, namedAreasSchema);
  }

  /** `GET /map-layers`; never cached, so a layer the team shows appears on the next read. */
  async publishedLayers(signal?: AbortSignal): Promise<PublishedLayers> {
    return this.request("/map-layers", { signal, cache: "no-store" }, publishedLayersSchema);
  }

  /**
   * `GET /basemap-overrides`; returns `[]` gracefully when the endpoint is unavailable (404/503
   * on an older API deployment or transient network outage) so the map still renders cleanly.
   */
  async basemapOverrides(signal?: AbortSignal): Promise<PublishedBasemapOverride[]> {
    const token = await this.getToken();
    const headers = new Headers();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    try {
      const res = await fetch(`${this.baseUrl}/basemap-overrides`, {
        signal,
        cache: "no-store",
        headers,
      });
      if (res.status === 404 || res.status === 501 || res.status === 502 || res.status === 503) {
        return [];
      }
      if (!res.ok) return [];
      const json = (await res.json()) as { overrides?: unknown } | unknown;
      const raw =
        typeof json === "object" && json !== null && "overrides" in json
          ? (json as { overrides?: unknown }).overrides
          : json;
      if (!Array.isArray(raw)) return [];
      return publishedBasemapOverridesSchema.parse(raw);
    } catch (err: unknown) {
      if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) throw err;
      return [];
    }
  }

  /** `GET /me/access`; never cached, so a change the team makes shows on the next visit. */
  async myAccess(signal?: AbortSignal): Promise<MyAccess> {
    return this.request("/me/access", { signal, cache: "no-store" }, myAccessSchema);
  }

  /** `GET /catalog`. */
  async catalog(): Promise<Catalog> {
    return this.request("/catalog", {}, catalogSchema);
  }

  // Access and account operations
  async me(): Promise<User> {
    return this.request<User>("/me");
  }

  async myAccessRequest(): Promise<AccessRequest | null> {
    try {
      return await this.request<AccessRequest>("/me/access-request");
    } catch (err: unknown) {
      if ((err as Error).message === "not_found") return null;
      throw err;
    }
  }

  async submitAccessRequest(input: AccessRequestInput): Promise<AccessRequest> {
    return this.request<AccessRequest>("/access-requests", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async withdrawAccessRequest(): Promise<void> {
    await this.request<void>("/me/access-request", {
      method: "DELETE",
    });
  }

  async invitationPreview(token: string): Promise<InvitationPreview> {
    return this.request<InvitationPreview>(`/invitations/${encodeURIComponent(token)}`);
  }

  async acceptInvitation(token: string): Promise<User> {
    return this.request<User>(`/invitations/${encodeURIComponent(token)}/accept`, {
      method: "POST",
    });
  }
}
