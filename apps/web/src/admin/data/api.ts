import type {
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
  Listing,
  ListingInput,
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
import {
  catalogItemSchema,
  catalogListPageSchema,
  catalogSchema,
  catalogStore,
  REGION_BBOX,
  settingSchema,
  type Catalog,
  type CatalogItem,
  type CatalogItemCreate,
  type CatalogItemUpdate,
  type CatalogList,
  type CatalogListPage,
  type Setting,
  type SettingInput,
  type SettingKey,
} from "@damascus/shared";
import {
  BackOfficeError,
  type BackOffice,
  type EntityType,
  type ErrorCode,
  type MediaUpdate,
} from "./store";

export class ApiBackOffice implements BackOffice {
  constructor(
    private readonly baseUrl: string = "/api/v1",
    private readonly getToken: () => string | null | Promise<string | null> = () => null,
  ) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await this.getToken();
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    if (!res.ok) {
      let code: ErrorCode = "invalid_input";
      try {
        const json = (await res.json()) as { error?: string };
        if (json && typeof json.error === "string") {
          code = json.error as ErrorCode;
        }
      } catch {
        // use fallback invalid_input
      }
      throw new BackOfficeError(code);
    }
    if (res.status === 204) return undefined as unknown as T;
    return res.json() as Promise<T>;
  }

  async catalog(): Promise<Catalog> {
    return catalogSchema.parse(await this.request<unknown>("/catalog"));
  }

  async catalogList(list: CatalogList): Promise<CatalogListPage> {
    return catalogListPageSchema.parse(await this.request<unknown>(`/manage/catalog/${list}`));
  }

  /** After an edit the app reloads the catalog, so forms and labels show it at once. */
  private refreshCatalog(): void {
    void this.catalog()
      .then((catalog) => catalogStore.set(catalog))
      .catch(() => undefined);
  }

  async createCatalogItem(list: CatalogList, body: CatalogItemCreate): Promise<CatalogItem> {
    const item = catalogItemSchema.parse(
      await this.request<unknown>(`/manage/catalog/${list}`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );
    this.refreshCatalog();
    return item;
  }

  async updateCatalogItem(
    list: CatalogList,
    code: string,
    body: CatalogItemUpdate,
  ): Promise<CatalogItem> {
    const item = catalogItemSchema.parse(
      await this.request<unknown>(`/manage/catalog/${list}/${encodeURIComponent(code)}`, {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    );
    this.refreshCatalog();
    return item;
  }

  async settings(): Promise<Setting[]> {
    const res = await this.request<{ settings: unknown[] }>("/manage/settings");
    return settingSchema.array().parse(res.settings);
  }

  async putSetting(key: SettingKey, body: SettingInput): Promise<Setting> {
    return settingSchema.parse(
      await this.request<unknown>(`/manage/settings/${key}`, {
        method: "PUT",
        body: JSON.stringify(body),
      }),
    );
  }

  async me(): Promise<User> {
    return this.request<User>("/me");
  }

  async listings(status?: ListingStatus): Promise<Listing[]> {
    const q = status ? `?status=${encodeURIComponent(status)}` : "";
    const res = await this.request<{ items: Listing[]; total: number } | Listing[]>(
      `/manage/listings${q}`,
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
  ): Promise<Media> {
    const form = new FormData();
    form.append("file", file);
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

  mediaUrl(media: Media): string | undefined {
    return `${this.baseUrl}/media/${encodeURIComponent(media.id)}`;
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

  async invitations(): Promise<Invitation[]> {
    const res = await this.request<{ items: Invitation[]; total: number } | Invitation[]>(
      "/manage/invitations",
    );
    return Array.isArray(res) ? res : (res?.items ?? []);
  }

  async createInvitation(body: InvitationInput): Promise<InvitationCreated> {
    return this.request<InvitationCreated>("/manage/invitations", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async revokeInvitation(id: string): Promise<void> {
    await this.request<void>(`/manage/invitations/${encodeURIComponent(id)}/revoke`, {
      method: "POST",
    });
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
}
