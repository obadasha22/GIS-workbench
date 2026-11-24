import {
  apiErrorSchema,
  thumbKey,
  catalogItemSchema,
  catalogListPageSchema,
  namedAreaListSchema,
  namedAreaSchema,
  settingSchema,
  type CatalogOrder,
  type CatalogList,
  type ContactRevealGroup,
  type ContactRevealsPage,
  type ContactRevealState,
  type Dashboard,
  type CatalogItemCreate,
  type CatalogItemUpdate,
  type NamedAreaCreate,
  type NamedAreaUpdate,
  type SettingKey,
  type SettingInput,
} from "@damascus/shared";
import type {
  AccessPackage,
  AccessPackageInput,
  UserAccessInput,
  AgentParcelInput,
  SelectableParcel,
  AccessRequest,
  AccessRequestDecision,
  AccessRequestStatus,
  Agency,
  HistoryEntry,
  Invitation,
  InvitationCreated,
  InvitationInput,
  InvitationStatus,
  InvitationsPage,
  Listing,
  ListingInput,
  ListingRow,
  ListingStatus,
  ListingStatusChange,
  Media,
  MediaInput,
  Parcel,
  ParcelInput,
  ParcelStatusChange,
  Party,
  PartyInput,
  Project,
  Right,
  RightInput,
  StatusEvent,
  User,
  UserAccessChange,
  UserEvent,
  UserRole,
  UserStatus,
} from "@damascus/shared";
import { catalogSchema, REGION_BBOX, zoningListSchema, type Catalog } from "@damascus/shared";
import {
  BackOfficeError,
  type BackOffice,
  type ClientAccess,
  type EntityType,
  type ErrorCode,
  type ListingFilter,
  type MediaUpdate,
} from "./store";

export class ApiBackOffice implements BackOffice {
  constructor(
    private readonly baseUrl: string = "/api/v1",
    private readonly getToken: () => string | null | Promise<string | null> = () => null,
    // The public bucket's address, set at build time (scripts/build-preview.mjs).
    private readonly mediaBase: string = String(import.meta.env.VITE_MEDIA_BASE_URL ?? "").replace(
      /\/+$/,
      "",
    ),
  ) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.getToken();
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    } catch {
      throw new BackOfficeError("storage_unavailable");
    }
    if (!res.ok) {
      let code: ErrorCode = "storage_unavailable";
      try {
        const parsed = apiErrorSchema.safeParse(await res.json());
        if (parsed.success) code = parsed.data.error;
      } catch {
        // An unavailable or malformed service answer is not a user's input error.
      }
      throw new BackOfficeError(code);
    }
    if (res.status === 204) return undefined as unknown as T;
    return res.json() as Promise<T>;
  }

  async catalog(): Promise<Catalog> {
    return catalogSchema.parse(await this.request<unknown>("/catalog", { cache: "no-store" }));
  }

  async catalogItems(list: CatalogList) {
    return catalogListPageSchema.parse(await this.request<unknown>(`/manage/catalog/${list}`));
  }
  async createCatalogItem(list: CatalogList, body: CatalogItemCreate) {
    return catalogItemSchema.parse(
      await this.request<unknown>(`/manage/catalog/${list}`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
  }
  async updateCatalogItem(list: CatalogList, code: string, body: CatalogItemUpdate) {
    return catalogItemSchema.parse(
      await this.request<unknown>(`/manage/catalog/${list}/${encodeURIComponent(code)}`, {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    );
  }
  async orderCatalog(list: CatalogList, body: CatalogOrder): Promise<void> {
    await this.request(`/manage/catalog/${list}/order`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }
  async settings() {
    const result = await this.request<{ settings: unknown }>("/manage/settings");
    return settingSchema.array().parse(result.settings);
  }
  async putSetting(key: SettingKey, body: SettingInput) {
    return settingSchema.parse(
      await this.request<unknown>(`/manage/settings/${key}`, {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    );
  }

  async zoning() {
    return zoningListSchema.parse(await this.request<unknown>("/manage/zoning")).plans;
  }
  async namedAreas() {
    return namedAreaListSchema.parse(await this.request<unknown>("/manage/named-areas")).areas;
  }
  async createNamedArea(body: NamedAreaCreate) {
    return namedAreaSchema.parse(
      await this.request<unknown>("/manage/named-areas", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
  }
  async updateNamedArea(id: string, body: NamedAreaUpdate) {
    return namedAreaSchema.parse(
      await this.request<unknown>(`/manage/named-areas/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    );
  }

  async me(): Promise<User> {
    return this.request<User>("/me");
  }

  // The `verified` access level is unused in v4 (no ID checks); V4-9 removes it with its routes.

  async listings(status?: ListingStatus, filter: ListingFilter = {}): Promise<ListingRow[]> {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (filter.q?.trim()) params.set("q", filter.q.trim());
    if (filter.category) params.set("category", filter.category);
    const qs = params.toString();
    const res = await this.request<{ items: ListingRow[]; total: number } | ListingRow[]>(
      `/manage/listings${qs ? `?${qs}` : ""}`,
    );
    return Array.isArray(res) ? res : (res?.items ?? []);
  }

  async parcels(): Promise<Parcel[]> {
    const res = await this.request<{ parcels: Parcel[]; truncated?: boolean } | Parcel[]>(
      "/manage/parcels",
    );
    return Array.isArray(res) ? res : (res?.parcels ?? []);
  }

  async parcel(id: string): Promise<Parcel> {
    return this.request<Parcel>(`/manage/parcels/${encodeURIComponent(id)}`);
  }

  async putParcel(id: string, body: ParcelInput): Promise<Parcel> {
    return this.request<Parcel>(`/manage/parcels/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  async selectableParcels(): Promise<SelectableParcel[]> {
    // The whole region; the map holds every outline an agent may choose.
    const res = await this.request<{ parcels: SelectableParcel[] }>(
      `/manage/parcels/selectable?bbox=${REGION_BBOX.join(",")}`,
    );
    return res.parcels;
  }

  async createAgentParcel(body: AgentParcelInput): Promise<Parcel> {
    return this.request<Parcel>("/manage/parcels", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async parcelStatus(id: string, body: ParcelStatusChange): Promise<Parcel> {
    return this.request<Parcel>(`/manage/parcels/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async parcelRights(parcelId: string): Promise<{ rights: Right[]; parties: Party[] }> {
    return this.request<{ rights: Right[]; parties: Party[] }>(
      `/manage/parcels/${encodeURIComponent(parcelId)}/rights`,
    );
  }

  async putRight(id: string, body: RightInput): Promise<Right> {
    return this.request<Right>(`/manage/rights/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  async deleteRight(id: string): Promise<void> {
    await this.request<void>(`/manage/rights/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  async parties(q: string): Promise<Party[]> {
    const res = await this.request<{ parties: Party[] } | Party[]>(
      `/manage/parties?q=${encodeURIComponent(q)}`,
    );
    return Array.isArray(res) ? res : (res?.parties ?? []);
  }

  async putParty(id: string, body: PartyInput): Promise<Party> {
    return this.request<Party>(`/manage/parties/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  async listing(id: string): Promise<Listing & { media: Media[] }> {
    return this.request<Listing & { media: Media[] }>(`/manage/listings/${encodeURIComponent(id)}`);
  }

  async putListing(id: string, body: ListingInput): Promise<Listing> {
    return this.request<Listing>(`/manage/listings/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  async listingStatus(id: string, body: ListingStatusChange): Promise<Listing> {
    return this.request<Listing>(`/manage/listings/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async review(): Promise<{ listings: Listing[]; parcels: Parcel[] }> {
    return this.request<{ listings: Listing[]; parcels: Parcel[] }>("/manage/review");
  }

  async history(
    entityType: EntityType,
    id: string,
  ): Promise<{ history: HistoryEntry[]; events: StatusEvent[] }> {
    return this.request<{ history: HistoryEntry[]; events: StatusEvent[] }>(
      `/manage/history/${encodeURIComponent(entityType)}/${encodeURIComponent(id)}`,
    );
  }

  async projects(): Promise<Project[]> {
    const res = await this.request<{ items: Project[]; total: number } | Project[]>(
      "/manage/projects",
    );
    return Array.isArray(res) ? res : (res?.items ?? []);
  }

  async uploadMedia(
    file: Blob,
    body: MediaInput,
    _size: { width: number; height: number } | null = null,
    thumb: Blob | null = null,
  ): Promise<Media> {
    const form = new FormData();
    form.append("file", file);
    if (thumb) form.append("thumb", thumb);
    form.append("input", JSON.stringify(body));

    return this.request<Media>("/manage/media", {
      method: "POST",
      body: form,
    });
  }

  async updateMedia(id: string, body: MediaUpdate): Promise<Media> {
    return this.request<Media>(`/manage/media/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  async deleteMedia(id: string): Promise<void> {
    await this.request<void>(`/manage/media/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  async parcelMedia(id: string): Promise<Media[]> {
    const res = await this.request<{ media: Media[] }>(
      `/manage/parcels/${encodeURIComponent(id)}/media`,
    );
    return res?.media ?? [];
  }

  /** Public media come straight from the public bucket; staff-only files through the API. */
  mediaUrl(media: Media, size?: "small"): string | undefined {
    if (media.visibility === "staff")
      return `${this.baseUrl}/manage/media/${encodeURIComponent(media.id)}/file`;
    if (!this.mediaBase) return undefined;
    const key = size && media.kind === "photo" ? thumbKey(media.key) : media.key;
    return `${this.mediaBase}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }

  /** Fetches a staff-only media file with the Bearer token in the Authorization header. */
  async fetchMediaBlob(mediaId: string): Promise<Blob> {
    const token = await this.getToken();
    const headers = new Headers();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/manage/media/${encodeURIComponent(mediaId)}/file`, {
        headers,
        cache: "no-store",
      });
    } catch {
      throw new BackOfficeError("storage_unavailable");
    }
    if (!res.ok) {
      let code: ErrorCode = "storage_unavailable";
      try {
        const parsed = apiErrorSchema.safeParse(await res.json());
        if (parsed.success) code = parsed.data.error;
      } catch {
        // An unavailable or malformed service answer is not a user's input error.
      }
      throw new BackOfficeError(code);
    }
    return res.blob();
  }

  async users(filter?: { role?: UserRole; status?: UserStatus; q?: string }): Promise<User[]> {
    const params = new URLSearchParams();
    if (filter?.role) params.set("role", filter.role);
    if (filter?.status) params.set("status", filter.status);
    if (filter?.q) params.set("q", filter.q);
    const qs = params.toString();
    const res = await this.request<{ items: User[]; total: number } | User[]>(
      `/manage/users${qs ? `?${qs}` : ""}`,
    );
    return Array.isArray(res) ? res : (res?.items ?? []);
  }

  async changeUserAccess(id: string, body: UserAccessChange): Promise<User> {
    return this.request<User>(`/manage/users/${encodeURIComponent(id)}/access`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  async userEvents(id: string): Promise<UserEvent[]> {
    const res = await this.request<{ events: UserEvent[] } | UserEvent[]>(
      `/manage/users/${encodeURIComponent(id)}/events`,
    );
    return Array.isArray(res) ? res : (res?.events ?? []);
  }

  async invitations(filter?: {
    status?: InvitationStatus;
    page?: number;
  }): Promise<InvitationsPage> {
    const params = new URLSearchParams();
    if (filter?.status) params.set("status", filter.status);
    if (filter?.page && filter.page > 1) params.set("page", String(filter.page));
    const qs = params.toString();
    return this.request<InvitationsPage>(`/manage/invitations${qs ? `?${qs}` : ""}`);
  }

  async createInvitation(body: InvitationInput): Promise<InvitationCreated> {
    return this.request<InvitationCreated>("/manage/invitations", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async renewInvitation(id: string): Promise<InvitationCreated> {
    return this.request<InvitationCreated>(`/manage/invitations/${encodeURIComponent(id)}/renew`, {
      method: "POST",
    });
  }

  async revokeInvitation(id: string): Promise<void> {
    await this.request<void>(`/manage/invitations/${encodeURIComponent(id)}/revoke`, {
      method: "POST",
    });
  }

  async approveInvitation(id: string, version: number): Promise<Invitation> {
    return this.request<Invitation>(`/invitations/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: JSON.stringify({ version }),
    });
  }

  async rejectInvitation(id: string, version: number): Promise<Invitation> {
    return this.request<Invitation>(`/invitations/${encodeURIComponent(id)}/reject`, {
      method: "POST",
      body: JSON.stringify({ version }),
    });
  }

  async contactReveals(filter?: {
    listingId?: string;
    state?: ContactRevealState;
  }): Promise<ContactRevealsPage> {
    const params = new URLSearchParams();
    if (filter?.listingId) params.set("listingId", filter.listingId);
    if (filter?.state) params.set("state", filter.state);
    const qs = params.toString();
    return this.request<ContactRevealsPage>(`/contact-reveals${qs ? `?${qs}` : ""}`);
  }

  async followUpReveal(listingId: string, viewerId: string): Promise<void> {
    await this.request<void>("/contact-reveals/follow-up", {
      method: "POST",
      body: JSON.stringify({ listingId, viewerId }),
    });
  }

  async dashboard(): Promise<Dashboard> {
    return this.request<Dashboard>("/dashboard");
  }

  async accessRequests(status?: AccessRequestStatus): Promise<AccessRequest[]> {
    const q = status ? `?status=${encodeURIComponent(status)}` : "";
    const res = await this.request<{ items: AccessRequest[]; total: number } | AccessRequest[]>(
      `/manage/access-requests${q}`,
    );
    return Array.isArray(res) ? res : (res?.items ?? []);
  }

  async decideAccessRequest(id: string, body: AccessRequestDecision): Promise<AccessRequest> {
    return this.request<AccessRequest>(
      `/manage/access-requests/${encodeURIComponent(id)}/decision`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  }

  async agencies(): Promise<Agency[]> {
    const res = await this.request<{ agencies: Agency[] } | Agency[]>("/manage/agencies");
    return Array.isArray(res) ? res : (res?.agencies ?? []);
  }

  async accessPackages(): Promise<AccessPackage[]> {
    const res = await this.request<{ packages: AccessPackage[] }>("/manage/access-packages");
    return res?.packages ?? [];
  }

  async saveAccessPackage(id: string | null, body: AccessPackageInput): Promise<AccessPackage> {
    const path =
      id === null ? "/manage/access-packages" : `/manage/access-packages/${encodeURIComponent(id)}`;
    return this.request<AccessPackage>(path, {
      method: id === null ? "POST" : "PUT",
      body: JSON.stringify(body),
    });
  }

  async deleteAccessPackage(id: string, version: number): Promise<void> {
    await this.request<void>(
      `/manage/access-packages/${encodeURIComponent(id)}?version=${version}`,
      { method: "DELETE" },
    );
  }

  async clientAccess(userId: string): Promise<ClientAccess> {
    return this.request<ClientAccess>(`/manage/users/${encodeURIComponent(userId)}/client-access`);
  }

  async setClientAccess(userId: string, body: UserAccessInput): Promise<ClientAccess> {
    return this.request<ClientAccess>(`/manage/users/${encodeURIComponent(userId)}/client-access`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }
}
