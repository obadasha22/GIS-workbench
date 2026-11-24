import {
  foldName,
  type ListingRow,
  catalogItemCreateSchema,
  catalogItemUpdateSchema,
  isFixedList,
  PARENT_LISTS,
  SAMPLE_CATALOG_KEY,
  settingInputSchema,
  catalogOrderSchema,
  namedAreaCreateSchema,
  namedAreaUpdateSchema,
  type AreaGeometry,
  type CatalogOrder,
  type NamedArea,
  type NamedAreaCreate,
  type NamedAreaUpdate,
  type CatalogItem,
  type CatalogItemCreate,
  type CatalogItemUpdate,
  type CatalogList,
  type Setting,
  type SettingInput,
  type SettingKey,
} from "@damascus/shared";
import { sampleCatalogItems, catalogFromItems, catalogUsage } from "./catalog";
import parcelsFile from "@damascus/shared/fixtures/parcels.json";
import partiesFile from "@damascus/shared/fixtures/parties.json";
import rightsFile from "@damascus/shared/fixtures/rights.json";
import listingsFile from "@damascus/shared/fixtures/listings.json";
import projectsFile from "@damascus/shared/fixtures/projects.json";
import peopleFile from "@damascus/shared/fixtures/people.json";
import {
  accessPackageInputSchema,
  effectiveAccess,
  FULL_ACCESS,
  normalizeAccess,
  userAccessInputSchema,
  type AccessPackage,
  type AccessPackageInput,
  type UserAccess,
  type UserAccessInput,
  accessRequestDecisionSchema,
  accessRequestSchema,
  agencySchema,
  canTransition,
  catalogSeed,
  catalogStore,
  hasAccess,
  invitationInputSchema,
  invitationSchema,
  INVITER_ROLES,
  isCatalogCode,
  LISTING_TRANSITIONS,
  listingInputSchema,
  listingSchema,
  listingStatusChangeSchema,
  MEDIA_MAX_BYTES,
  mediaInputSchema,
  ownershipShares,
  PARCEL_TRANSITIONS,
  agentParcelInputSchema,
  parcelInputSchema,
  parcelSchema,
  parcelStatusChangeSchema,
  partyInputSchema,
  partySchema,
  projectSchema,
  rightInputSchema,
  rightSchema,
  SHARES_TOTAL,
  subtypesOf,
  transitionError,
  userAccessChangeSchema,
  userEventSchema,
  userSchema,
  type AccessLevel,
  type ContactRevealsPage,
  type ContactRevealState,
  type Dashboard,
  type AccessRequest,
  type AccessRequestDecision,
  type AccessRequestStatus,
  type Agency,
  type ApiError,
  type HistoryEntry,
  type Invitation,
  type InvitationCreated,
  type InvitationInput,
  type InvitationStatus,
  type InvitationsPage,
  type Listing,
  type ListingInput,
  type ListingStatus,
  type ListingStatusChange,
  type Media,
  type MediaInput,
  type AgentParcelInput,
  type Parcel,
  type SelectableParcel,
  type ParcelInput,
  type ParcelStatusChange,
  type Party,
  type PartyInput,
  type Project,
  type Right,
  type RightInput,
  type StatusEvent,
  type User,
  type UserAccessChange,
  type UserEvent,
  type UserRole,
  type UserStatus,
} from "@damascus/shared";
import { zoningPlanSchema, type Catalog, type ZoningPlan } from "@damascus/shared";
import { areaM2, overlappingParcels, pointOnSurface } from "../geometry";

/** An open or waiting invitation past its date shows as expired, as the API derives it. */
function liveInvitationStatus(inv: Invitation): InvitationStatus {
  return (inv.status === "open" || inv.status === "awaiting_approval") &&
    inv.expiresAt <= new Date().toISOString()
    ? "expired"
    : inv.status;
}

// The back office's data layer. Until the API is deployed (Phase 3) it runs the `/manage`
// routes of docs/api/realestate.md against the fictional sample data in
// packages/shared/fixtures, with the same access, version and workflow rules, and keeps the
// changes in this browser. Phase 3 replaces it with fetch calls to /api/v1/manage.

export type ErrorCode = ApiError["error"];
/** A refused request, with the error code the API would answer. */
export class BackOfficeError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

export type EntityType =
  "listing" | "parcel" | "right" | "party" | "media" | "catalog_item" | "named_area";
type HistoryRow = HistoryEntry & { entityType: EntityType; entityId: string };

export type Tables = {
  parcels: Parcel[];
  parties: Party[];
  rights: Right[];
  listings: Listing[];
  projects: Project[];
  history: HistoryRow[];
  events: StatusEvent[];
  users: User[];
  invitations: Invitation[];
  accessRequests: AccessRequest[];
  userEvents: UserEvent[];
  agencies: Agency[];
  catalogItems: CatalogItem[];
  settings: Setting[];
  /** None are seeded: the team draws them (map plan UX-20). */
  namedAreas: NamedArea[];
  /** Client access packages (migration 011); "Everything" is the seeded default. */
  accessPackages: Omit<AccessPackage, "users">[];
  /** Each client's package, overrides and end date, by user id. */
  clientAccess: Record<string, Omit<UserAccessInput, "version">>;
};

/** The default package migration 011 seeds, so every client sees everything. */
const EVERYTHING: Omit<AccessPackage, "users"> = {
  id: "00000000-0000-4000-8000-000000000a01",
  name: { ar: "كل شيء", en: "Everything" },
  rules: FULL_ACCESS,
  isDefault: true,
  version: 1,
  createdAt: "2026-11-04T00:00:00Z",
  updatedAt: "2026-11-04T00:00:00Z",
  createdBy: "system",
  updatedBy: "system",
};

/** A client's access answer, with the user's version as the routes give it. */
export type ClientAccess = UserAccess & { version: number };

/** The sample users, one per role. */
export const sampleUsers: User[] = userSchema.array().parse(peopleFile.users);

export function sampleTables(): Tables {
  return {
    parcels: parcelSchema.array().parse(parcelsFile.parcels),
    parties: partySchema.array().parse(partiesFile.parties),
    rights: rightSchema.array().parse(rightsFile.rights),
    listings: listingSchema.array().parse(listingsFile.listings),
    projects: projectSchema.array().parse(projectsFile.projects),
    catalogItems: sampleCatalogItems(),
    settings: [],
    namedAreas: [],
    accessPackages: [EVERYTHING],
    clientAccess: {},
    history: [],
    events: [],
    users: userSchema.array().parse(peopleFile.users),
    invitations: invitationSchema.array().parse(peopleFile.invitations),
    accessRequests: accessRequestSchema.array().parse(peopleFile.accessRequests),
    userEvents: [],
    agencies: agencySchema.array().parse(peopleFile.agencies),
  };
}

/** Narrows the listing list: words of the title or description, and one category. */
export type ListingFilter = { q?: string; category?: string };

/** The text a listing search matches, as the API's `search_folded`. */
function listingText(l: Listing): string {
  return [l.title.ar, l.title.en, l.description.ar, l.description.en].filter(Boolean).join(" ");
}

export interface BackOffice {
  me(): Promise<User>;
  /** `GET /catalog`: the code lists (sample mode: the edited seed). */
  catalog(): Promise<Catalog>;
  catalogItems(
    list: CatalogList,
  ): Promise<{ list: CatalogList; fixed: boolean; items: CatalogItem[] }>;
  createCatalogItem(list: CatalogList, body: CatalogItemCreate): Promise<CatalogItem>;
  updateCatalogItem(list: CatalogList, code: string, body: CatalogItemUpdate): Promise<CatalogItem>;
  orderCatalog(list: CatalogList, body: CatalogOrder): Promise<void>;
  settings(): Promise<Setting[]>;
  putSetting(key: SettingKey, body: SettingInput): Promise<Setting>;
  /** `GET /manage/named-areas`: hidden ones included, last changed first. */
  namedAreas(): Promise<NamedArea[]>;
  /** `GET /manage/zoning`: the zoning plans extracted from CAD files (read-only). */
  zoning(): Promise<ZoningPlan[]>;
  createNamedArea(body: NamedAreaCreate): Promise<NamedArea>;
  /** Changing `hidden` takes a supervisor. */
  updateNamedArea(id: string, body: NamedAreaUpdate): Promise<NamedArea>;
  /** Newest first, with each listing's cover photo; `q` searches titles and descriptions. */
  listings(status?: ListingStatus, filter?: ListingFilter): Promise<ListingRow[]>;
  parcels(): Promise<Parcel[]>;
  parcel(id: string): Promise<Parcel>;
  putParcel(id: string, body: ParcelInput): Promise<Parcel>;
  parcelStatus(id: string, body: ParcelStatusChange): Promise<Parcel>;
  /** `GET /manage/parcels/selectable`: published parcels and the caller's own outlines. */
  selectableParcels(): Promise<SelectableParcel[]>;
  /** `POST /manage/parcels`: an outline an agent draws (agent_trace, approximate, draft). */
  createAgentParcel(body: AgentParcelInput): Promise<Parcel>;
  parcelRights(parcelId: string): Promise<{ rights: Right[]; parties: Party[] }>;
  putRight(id: string, body: RightInput): Promise<Right>;
  deleteRight(id: string): Promise<void>;
  parties(q: string): Promise<Party[]>;
  putParty(id: string, body: PartyInput): Promise<Party>;
  listing(id: string): Promise<Listing & { media: Media[] }>;
  putListing(id: string, body: ListingInput): Promise<Listing>;
  listingStatus(id: string, body: ListingStatusChange): Promise<Listing>;
  review(): Promise<{ listings: Listing[]; parcels: Parcel[] }>;
  history(
    entityType: EntityType,
    id: string,
  ): Promise<{ history: HistoryEntry[]; events: StatusEvent[] }>;
  projects(): Promise<Project[]>;
  /** `thumb` is a public photo's small copy, stored beside it (`thumbKey`). */
  uploadMedia(
    file: Blob,
    body: MediaInput,
    size?: { width: number; height: number } | null,
    thumb?: Blob | null,
  ): Promise<Media>;
  updateMedia(id: string, body: MediaUpdate): Promise<Media>;
  deleteMedia(id: string): Promise<void>;
  /** Where to show a file; `small` is a photo's small copy, which may not exist (older photos). */
  mediaUrl(media: Media, size?: "small"): string | undefined;
  /** `GET /manage/media/:id/file`: authenticated download of a staff-only file as a Blob. */
  fetchMediaBlob(mediaId: string): Promise<Blob>;
  /** `GET /manage/parcels/:id/media`: the parcel's gallery in order (staff). */
  parcelMedia(id: string): Promise<Media[]>;

  // Management routes
  users(filter?: { role?: UserRole; status?: UserStatus; q?: string }): Promise<User[]>;
  changeUserAccess(id: string, body: UserAccessChange): Promise<User>;
  userEvents(id: string): Promise<UserEvent[]>;
  /** `GET /manage/invitations`: newest first, filtered and paged on the server. */
  invitations(filter?: { status?: InvitationStatus; page?: number }): Promise<InvitationsPage>;
  createInvitation(body: InvitationInput): Promise<InvitationCreated>;
  /** `POST /manage/invitations/:id/renew`: a fresh link; the old one stops working. */
  renewInvitation(id: string): Promise<InvitationCreated>;
  revokeInvitation(id: string): Promise<void>;
  /** `POST /invitations/:id/approve`: a second admin lets an admin invitation's link work. */
  approveInvitation(id: string, version: number): Promise<Invitation>;
  rejectInvitation(id: string, version: number): Promise<Invitation>;
  contactReveals(filter?: {
    listingId?: string;
    state?: ContactRevealState;
  }): Promise<ContactRevealsPage>;
  followUpReveal(listingId: string, viewerId: string): Promise<void>;
  /** `GET /dashboard`: the counts the home page links to. */
  dashboard(): Promise<Dashboard>;
  accessRequests(status?: AccessRequestStatus): Promise<AccessRequest[]>;
  decideAccessRequest(id: string, body: AccessRequestDecision): Promise<AccessRequest>;
  agencies(): Promise<Agency[]>;
  /** `GET /manage/access-packages`: the default first. */
  accessPackages(): Promise<AccessPackage[]>;
  /** Creates (`id` null, version 0) or changes a package. */
  saveAccessPackage(id: string | null, body: AccessPackageInput): Promise<AccessPackage>;
  deleteAccessPackage(id: string, version: number): Promise<void>;
  /** `GET /manage/users/:id/client-access`: clients (members) only. */
  clientAccess(userId: string): Promise<ClientAccess>;
  setClientAccess(userId: string, body: UserAccessInput): Promise<ClientAccess>;

  reset?(): void;
}

/** Entries per log in one history answer, as the API caps them. */
const HISTORY_LIMIT = 500;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const STORAGE_KEY = "admin.sampleData.v1";

/** The request body after the contract schema, or `invalid_input` as the API answers. */
function parse<T>(
  schema: { safeParse(body: unknown): { success: true; data: T } | { success: false } },
  body: unknown,
): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new BackOfficeError("invalid_input");
  return result.data;
}

/**
 * Body of PUT /manage/media/:id, added by contract pull request #9 (not yet in main): the
 * gallery order and caption of an uploaded item.
 */
export type MediaUpdate = Pick<Media, "position" | "caption" | "version">;

/** A polygon as a one-part multipolygon, as the API stores named areas. */
function asMulti(geometry: AreaGeometry): NamedArea["geometry"] {
  return geometry.type === "Polygon"
    ? { type: "MultiPolygon", coordinates: [geometry.coordinates] }
    : geometry;
}

/** Server-owned fields of a stored record. */
export type Meta = {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
};

export class SampleBackOffice implements BackOffice {
  protected tables: Tables;
  // Uploads stay in memory for this visit: records, raw blobs and object URLs of the shrunk files.
  private media: Media[] = [];
  private files = new Map<string, string>();
  private blobs = new Map<string, Blob>();
  // Small copies of sample photos, by media id.
  private thumbs = new Map<string, string>();

  constructor(
    protected readonly currentUser: () => User | null,
    private readonly storage?: StorageLike,
    protected readonly clock: () => Date = () => new Date(),
  ) {
    this.tables = this.load();
    catalogStore.set(catalogFromItems(this.tables.catalogItems));
  }

  private load(): Tables {
    try {
      const saved = this.storage?.getItem(STORAGE_KEY);
      if (saved) return { ...sampleTables(), ...JSON.parse(saved) } as Tables;
    } catch {
      // Unreadable or blocked storage: start again from the sample data.
    }
    return sampleTables();
  }

  protected persist(): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.tables));
    } catch {
      // Full or blocked storage: the change stays for this visit only.
    }
  }

  /** Back to the sample data, dropping every change made in this browser. */
  reset(): void {
    this.storage?.removeItem(STORAGE_KEY);
    this.tables = sampleTables();
    this.storage?.removeItem(SAMPLE_CATALOG_KEY);
    catalogStore.set(catalogSeed);
  }

  protected now(): string {
    return this.clock()
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z");
  }

  protected today(): string {
    return this.now().slice(0, 10);
  }

  /** The signed-in user, when they pass `level`. */
  protected require(level: AccessLevel): User {
    const user = this.currentUser();
    if (!user || !hasAccess(user, level)) throw new BackOfficeError("access_denied");
    return user;
  }

  /**
   * Creates (`version` 0) or replaces a record and stores its history snapshot. A stale or
   * unknown version is refused as the API refuses it.
   */
  protected write<T extends Meta>(
    rows: T[],
    entityType: EntityType,
    id: string,
    version: number,
    user: User,
    build: (meta: Meta, existing: T | undefined) => T,
  ): T {
    const index = rows.findIndex((row) => row.id === id);
    const existing = index >= 0 ? rows[index] : undefined;
    if (version === 0 && existing) throw new BackOfficeError("conflict");
    if (version > 0 && !existing) throw new BackOfficeError("not_found");
    if (existing && existing.version !== version) throw new BackOfficeError("conflict");
    const now = this.now();
    const record = build(
      {
        id,
        version: version + 1,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        createdBy: existing?.createdBy ?? user.id,
        updatedBy: user.id,
      },
      existing,
    );
    if (existing) rows[index] = record;
    else rows.push(record);
    this.tables.history.push({
      entityType,
      entityId: id,
      version: record.version,
      snapshot: structuredClone(record) as Record<string, unknown>,
      actorId: user.id,
      createdAt: now,
    });
    return record;
  }

  protected found<T extends { id: string }>(rows: T[], id: string): T {
    const row = rows.find((r) => r.id === id);
    if (!row) throw new BackOfficeError("not_found");
    return row;
  }

  /** Moves a listing or parcel to another status and stores the event with its note. */
  protected move<S extends string, T extends Meta & { status: S }>(
    rows: T[],
    entityType: "listing" | "parcel",
    transitions: Parameters<typeof canTransition<S>>[0],
    record: T,
    change: { to: S; note: string | null; version: number },
    user: User,
    isAuthor: boolean,
    extra: Partial<T> = {},
  ): T {
    if (record.version !== change.version) throw new BackOfficeError("conflict");
    const actor = { role: user.role, isAuthor };
    if (!canTransition(transitions, record.status, change.to, actor))
      throw new BackOfficeError(transitionError(transitions, record.status, change.to, actor));
    // Whoever sends back someone else's record says why.
    if (record.status === "in_review" && change.to === "draft" && !isAuthor && !change.note)
      throw new BackOfficeError("invalid_input");
    const moved = this.write(rows, entityType, record.id, record.version, user, (meta) => ({
      ...record,
      ...extra,
      ...meta,
      status: change.to,
    }));
    this.tables.events.push({
      entityType,
      entityId: record.id,
      fromStatus: record.status,
      toStatus: change.to,
      actorId: user.id,
      note: change.note,
      createdAt: moved.updatedAt,
    });
    return moved;
  }

  /** GET /me */
  async catalog(): Promise<Catalog> {
    return catalogStore.get();
  }

  async catalogItems(list: CatalogList) {
    this.require("staff_read");
    return {
      list,
      fixed: isFixedList(list),
      items: this.tables.catalogItems
        .filter((item) => item.list === list)
        .map((item) => ({
          ...structuredClone(item),
          usage: catalogUsage(this.tables, list, item.code),
        }))
        .sort((a, b) => a.position - b.position || a.code.localeCompare(b.code)),
    };
  }

  private catalogParent(list: CatalogList, parent: string | null) {
    const parentList = PARENT_LISTS[list];
    if (
      parentList
        ? !this.tables.catalogItems.some((x) => x.list === parentList && x.code === parent)
        : parent !== null
    )
      throw new BackOfficeError("bad_parent");
  }

  private catalogChanged() {
    this.persist();
    const catalog = catalogFromItems(this.tables.catalogItems);
    catalogStore.set(catalog);
    try {
      this.storage?.setItem(SAMPLE_CATALOG_KEY, JSON.stringify(catalog));
    } catch {
      /* Blocked storage: the edited catalog lasts for this visit. */
    }
  }

  private catalogHistory(item: CatalogItem, actorId: string) {
    const { usage: _usage, ...snapshot } = item;
    this.tables.history.push({
      entityType: "catalog_item",
      entityId: item.id,
      version: item.version,
      actorId,
      createdAt: item.updatedAt,
      snapshot,
    });
  }

  async createCatalogItem(list: CatalogList, body: CatalogItemCreate): Promise<CatalogItem> {
    const user = this.require("supervisor");
    const input = parse(catalogItemCreateSchema, body);
    if (isFixedList(list)) throw new BackOfficeError("fixed_list");
    this.catalogParent(list, input.parent);
    if (this.tables.catalogItems.some((x) => x.list === list && x.code === input.code))
      throw new BackOfficeError("code_taken");
    const item: CatalogItem = {
      ...input,
      id: crypto.randomUUID(),
      list,
      hidden: false,
      version: 1,
      updatedAt: this.now(),
      updatedBy: user.id,
      usage: 0,
    };
    this.tables.catalogItems.push(item);
    this.catalogHistory(item, user.id);
    this.catalogChanged();
    return structuredClone(item);
  }

  async updateCatalogItem(
    list: CatalogList,
    code: string,
    body: CatalogItemUpdate,
  ): Promise<CatalogItem> {
    const user = this.require("supervisor");
    const input = parse(catalogItemUpdateSchema, body);
    const current = this.tables.catalogItems.find((x) => x.list === list && x.code === code);
    if (!current) throw new BackOfficeError("not_found");
    if (input.hidden && isFixedList(list)) throw new BackOfficeError("fixed_list");
    this.catalogParent(list, input.parent);
    const usage = catalogUsage(this.tables, list, code);
    if (input.hidden && !current.hidden && usage > 0 && !input.confirmHidden)
      throw new BackOfficeError("code_in_use");
    if (current.version !== input.version) throw new BackOfficeError("conflict");
    const { confirmHidden: _confirm, ...fields } = input;
    const item: CatalogItem = {
      ...current,
      ...fields,
      usage,
      version: current.version + 1,
      updatedAt: this.now(),
      updatedBy: user.id,
    };
    this.tables.catalogItems = this.tables.catalogItems.map((x) => (x.id === item.id ? item : x));
    this.catalogHistory(item, user.id);
    this.catalogChanged();
    return structuredClone(item);
  }

  async orderCatalog(list: CatalogList, body: CatalogOrder): Promise<void> {
    const user = this.require("supervisor");
    const input = parse(catalogOrderSchema, body);
    const current = this.tables.catalogItems.filter((item) => item.list === list);
    if (
      current.length !== input.items.length ||
      current.some(
        (item) =>
          !input.items.some((next) => next.code === item.code && next.version === item.version),
      )
    )
      throw new BackOfficeError("conflict");
    for (const [position, next] of input.items.entries()) {
      const index = this.tables.catalogItems.findIndex(
        (item) => item.list === list && item.code === next.code,
      );
      const item = {
        ...this.tables.catalogItems[index]!,
        position,
        version: next.version + 1,
        updatedAt: this.now(),
        updatedBy: user.id,
      };
      this.tables.catalogItems[index] = item;
      this.catalogHistory(item, user.id);
    }
    this.catalogChanged();
  }

  async settings(): Promise<Setting[]> {
    this.require("admin");
    return structuredClone(this.tables.settings);
  }

  async putSetting(key: SettingKey, body: SettingInput): Promise<Setting> {
    const user = this.require("admin");
    const input = parse(settingInputSchema, body);
    const existing = this.tables.settings.find((x) => x.key === key);
    if ((existing?.version ?? 0) !== input.version) throw new BackOfficeError("conflict");
    const record: Setting = {
      key,
      value: input.value,
      version: input.version + 1,
      updatedAt: this.now(),
      updatedBy: user.id,
    };
    this.tables.settings = [...this.tables.settings.filter((x) => x.key !== key), record];
    this.persist();
    return structuredClone(record);
  }

  async zoning(): Promise<ZoningPlan[]> {
    this.require("staff_read");
    // Only a development build carries the plan in sample mode: the real one is served to staff
    // by the API, and this import is dropped from production bundles with the branch.
    if (!import.meta.env.DEV) return [];
    const { default: plan } = await import("@damascus/shared/data/zoning-plan-101.json");
    return [zoningPlanSchema.parse(plan)];
  }

  async namedAreas(): Promise<NamedArea[]> {
    this.require("staff_read");
    return structuredClone(this.tables.namedAreas).sort(
      (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
    );
  }

  async createNamedArea(body: NamedAreaCreate): Promise<NamedArea> {
    const user = this.require("editor");
    const { id, ...input } = parse(namedAreaCreateSchema, body);
    const area = this.write(this.tables.namedAreas, "named_area", id, 0, user, (meta) => ({
      ...input,
      ...meta,
      geometry: asMulti(input.geometry),
      style: input.style ?? null,
      hidden: false,
    }));
    this.persist();
    return structuredClone(area);
  }

  async updateNamedArea(id: string, body: NamedAreaUpdate): Promise<NamedArea> {
    const user = this.require("editor");
    const { version, ...input } = parse(namedAreaUpdateSchema, body);
    const current = this.found(this.tables.namedAreas, id);
    if (input.hidden !== current.hidden && !hasAccess(user, "supervisor"))
      throw new BackOfficeError("access_denied");
    const area = this.write(this.tables.namedAreas, "named_area", id, version, user, (meta) => ({
      ...input,
      ...meta,
      geometry: asMulti(input.geometry),
      // Left out, the stored style stays, as in the API.
      style: input.style === undefined ? (current.style ?? null) : input.style,
    }));
    this.persist();
    return structuredClone(area);
  }

  async me(): Promise<User> {
    return this.require("account");
  }

  /** GET /manage/listings?status=&q=&category= (agents see their own). Newest first. */
  async listings(status?: ListingStatus, filter: ListingFilter = {}): Promise<ListingRow[]> {
    const user = this.require("back_office_read");
    const q = foldName(filter.q?.trim() ?? "");
    return this.tables.listings
      .filter((l) => hasAccess(user, "staff_read") || l.authorId === user.id)
      .filter((l) => !status || l.status === status)
      .filter((l) => !filter.category || l.category === filter.category)
      .filter((l) => !q || foldName(listingText(l)).includes(q))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((l) => ({
        ...l,
        cover:
          this.media
            .filter(
              (m) =>
                m.ownerType === "listing" &&
                m.ownerId === l.id &&
                m.kind === "photo" &&
                m.visibility === "public",
            )
            .sort((a, b) => a.position - b.position)[0] ?? null,
      }));
  }

  /** GET /manage/parcels. Newest first. */
  async parcels(): Promise<Parcel[]> {
    this.require("staff_read");
    return [...this.tables.parcels].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** GET /manage/parcels/:id */
  async parcel(id: string): Promise<Parcel> {
    this.require("staff_read");
    return this.found(this.tables.parcels, id);
  }

  /**
   * PUT /manage/parcels/:id. New parcels start as drafts. Like the database trigger, refuses a
   * shape that overlaps a parcel that is not retired, and derives area and centroid.
   */
  async putParcel(id: string, body: ParcelInput): Promise<Parcel> {
    const user = this.require("editor");
    const { version, ...input } = parse(parcelInputSchema, body);
    const existing = this.tables.parcels.find((p) => p.id === id);
    if (
      existing?.status !== "retired" &&
      overlappingParcels(input.geometry, this.tables.parcels, id).length > 0
    )
      throw new BackOfficeError("parcel_overlap");
    const saved = this.write(this.tables.parcels, "parcel", id, version, user, (meta, old) => ({
      ...input,
      ...meta,
      status: old?.status ?? "draft",
      areaMeasuredM2: areaM2(input.geometry),
      // The API finds the OCHA area from the centroid; here it is kept while the shape is.
      adminArea:
        old && JSON.stringify(old.geometry) === JSON.stringify(input.geometry)
          ? old.adminArea
          : null,
      centroid: pointOnSurface(input.geometry),
    }));
    this.persist();
    return saved;
  }

  /** POST /manage/parcels/:id/status, following PARCEL_TRANSITIONS. */
  async parcelStatus(id: string, body: ParcelStatusChange): Promise<Parcel> {
    const user = this.require("editor");
    const change = parse(parcelStatusChangeSchema, body);
    const parcel = this.found(this.tables.parcels, id);
    if (
      change.to !== "retired" &&
      overlappingParcels(parcel.geometry, this.tables.parcels, id).length > 0
    )
      throw new BackOfficeError("parcel_overlap");
    const moved = this.move(
      this.tables.parcels,
      "parcel",
      PARCEL_TRANSITIONS,
      parcel,
      change,
      user,
      parcel.createdBy === user.id,
    );
    this.persist();
    return moved;
  }

  /** GET /manage/parcels/selectable (the sample answers the whole region). */
  async selectableParcels(): Promise<SelectableParcel[]> {
    const user = this.require("agent");
    return this.tables.parcels
      .filter(
        (p) =>
          p.status === "published" ||
          (p.createdBy === user.id &&
            p.source === "agent_trace" &&
            (p.status === "draft" || p.status === "in_review")),
      )
      .map((p) => ({
        id: p.id,
        geometry: p.geometry,
        areaMeasuredM2: p.areaMeasuredM2,
        adminArea: p.adminArea,
        legalClass: p.legalClass,
        status: p.status,
        source: p.source,
        approximate: p.approximate,
        mine: p.status !== "published" && p.createdBy === user.id,
      }));
  }

  /** POST /manage/parcels: the server sets the source, precision, confidence and status. */
  async createAgentParcel(body: AgentParcelInput): Promise<Parcel> {
    const user = this.require("agent");
    const input = parse(agentParcelInputSchema, body);
    if (this.tables.parcels.some((p) => p.id === input.id)) throw new BackOfficeError("conflict");
    if (overlappingParcels(input.geometry, this.tables.parcels, input.id).length > 0)
      throw new BackOfficeError("parcel_overlap");
    const saved = this.write(this.tables.parcels, "parcel", input.id, 0, user, (meta) => ({
      geometry: input.geometry,
      cadastralZone: null,
      parcelNumber: null,
      areaDeclaredM2: null,
      approximate: true,
      source: "agent_trace" as const,
      confidence: "low" as const,
      sourceNote: null,
      legalClass: null,
      landUse: null,
      zoning: null,
      insideMasterPlan: null,
      maxFloors: null,
      notes: input.notes,
      ...meta,
      status: "draft" as const,
      areaMeasuredM2: areaM2(input.geometry),
      adminArea: null,
      centroid: pointOnSurface(input.geometry),
    }));
    this.persist();
    return saved;
  }

  /** GET /manage/parcels/:id/rights: the parcel's rights and the parties they name. */
  async parcelRights(parcelId: string): Promise<{ rights: Right[]; parties: Party[] }> {
    this.require("editor");
    this.found(this.tables.parcels, parcelId);
    const rights = this.tables.rights.filter((r) => r.parcelId === parcelId);
    const ids = new Set(rights.map((r) => r.partyId));
    return { rights, parties: this.tables.parties.filter((p) => ids.has(p.id)) };
  }

  /** PUT /manage/rights/:id. Refuses current ownership shares above 2400 per parcel or unit. */
  async putRight(id: string, body: RightInput): Promise<Right> {
    const user = this.require("editor");
    const { version, ...input } = parse(rightInputSchema, body);
    this.found(this.tables.parcels, input.parcelId);
    this.found(this.tables.parties, input.partyId);
    const others = this.tables.rights.filter((r) => r.id !== id);
    const key = input.unitId ? `${input.parcelId}/${input.unitId}` : input.parcelId;
    if ((ownershipShares([...others, input], this.today()).get(key) ?? 0) > SHARES_TOTAL)
      throw new BackOfficeError("shares_exceeded");
    const saved = this.write(this.tables.rights, "right", id, version, user, (meta) => ({
      ...input,
      ...meta,
    }));
    this.persist();
    return saved;
  }

  /** DELETE /manage/rights/:id */
  async deleteRight(id: string): Promise<void> {
    this.require("editor");
    this.found(this.tables.rights, id);
    this.tables.rights = this.tables.rights.filter((r) => r.id !== id);
    this.persist();
  }

  /** GET /manage/parties?q= : up to 50 parties whose Arabic or English name holds `q`. */
  async parties(q: string): Promise<Party[]> {
    this.require("editor");
    const query = q.trim().toLowerCase();
    return this.tables.parties
      .filter((p) => !query || `${p.name.ar} ${p.name.en ?? ""}`.toLowerCase().includes(query))
      .slice(0, 50);
  }

  /** PUT /manage/parties/:id */
  async putParty(id: string, body: PartyInput): Promise<Party> {
    const user = this.require("editor");
    const { version, ...input } = parse(partyInputSchema, body);
    const saved = this.write(this.tables.parties, "party", id, version, user, (meta) => ({
      ...input,
      ...meta,
    }));
    this.persist();
    return saved;
  }

  /** The listing an agent may reach: their own; staff read and above reach all. */
  private ownListing(user: User, id: string): Listing {
    const listing = this.found(this.tables.listings, id);
    if (!hasAccess(user, "staff_read") && listing.authorId !== user.id)
      throw new BackOfficeError("not_found");
    return listing;
  }

  /** GET /manage/listings/:id, with its media in gallery order. */
  async listing(id: string): Promise<Listing & { media: Media[] }> {
    const user = this.require("back_office_read");
    const listing = this.ownListing(user, id);
    const media = this.media
      .filter((m) => m.ownerId === id)
      .sort((a, b) => a.position - b.position);
    return { ...listing, media };
  }

  /**
   * PUT /manage/listings/:id. New listings are drafts of their author. An edit below supervisor
   * of an active or under-offer listing sends it back to review.
   */
  async putListing(id: string, body: ListingInput): Promise<Listing> {
    const user = this.require("agent");
    const { version, ...input } = parse(listingInputSchema, body);
    const codesKnown =
      subtypesOf(catalogStore.get(), input.category).includes(input.subtype) &&
      (!input.titleDocument ||
        isCatalogCode(catalogStore.get(), "title_document", input.titleDocument)) &&
      input.amenities.every((code) => isCatalogCode(catalogStore.get(), "amenity", code));
    if (!codesKnown) throw new BackOfficeError("unknown_code");
    if (input.projectId) this.found(this.tables.projects, input.projectId);
    const existing = this.tables.listings.find((l) => l.id === id);
    if (existing) this.ownListing(user, id);
    // An agent puts a listing on a published parcel or an outline they drew.
    if (!hasAccess(user, "editor") && input.parcelId !== null) {
      const parcel = this.tables.parcels.find((p) => p.id === input.parcelId);
      const allowed =
        existing?.parcelId === input.parcelId ||
        parcel?.status === "published" ||
        (parcel?.createdBy === user.id &&
          parcel.source === "agent_trace" &&
          parcel.status !== "retired");
      if (!allowed) throw new BackOfficeError("parcel_unavailable");
    }
    const backToReview =
      existing &&
      !hasAccess(user, "supervisor") &&
      (existing.status === "active" || existing.status === "under_offer");
    const saved = this.write(this.tables.listings, "listing", id, version, user, (meta, old) => ({
      ...input,
      ...meta,
      status: backToReview ? "in_review" : (old?.status ?? "draft"),
      authorId: old?.authorId ?? user.id,
      publishedAt: old?.publishedAt ?? null,
      priceUsd: priceUsd(input),
      adminArea:
        old && JSON.stringify(old.location) === JSON.stringify(input.location)
          ? old.adminArea
          : null,
    }));
    if (backToReview)
      this.tables.events.push({
        entityType: "listing",
        entityId: id,
        fromStatus: existing.status,
        toStatus: "in_review",
        actorId: user.id,
        note: null,
        createdAt: saved.updatedAt,
      });
    this.persist();
    return saved;
  }

  /** POST /manage/listings/:id/status, following LISTING_TRANSITIONS. */
  async listingStatus(id: string, body: ListingStatusChange): Promise<Listing> {
    const user = this.require("agent");
    const change = parse(listingStatusChangeSchema, body);
    const listing = this.ownListing(user, id);
    // A licensed agent sends a listing to review with the document that lets them offer it.
    if (
      change.to === "in_review" &&
      user.role === "agent" &&
      !this.media.some((m) => m.ownerId === id && m.kind === "document")
    )
      throw new BackOfficeError("authority_missing");
    const approved = change.to === "active" && listing.status === "in_review";
    const moved = this.move(
      this.tables.listings,
      "listing",
      LISTING_TRANSITIONS,
      listing,
      change,
      user,
      listing.authorId === user.id,
      approved ? { publishedAt: listing.publishedAt ?? this.now() } : {},
    );
    this.persist();
    return moved;
  }

  /** GET /manage/review: listings and parcels waiting for a supervisor, oldest first. */
  async review(): Promise<{ listings: Listing[]; parcels: Parcel[] }> {
    this.require("supervisor");
    const waiting = <T extends { status: string; updatedAt: string }>(rows: T[]) =>
      rows
        .filter((row) => row.status === "in_review")
        .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
    return { listings: waiting(this.tables.listings), parcels: waiting(this.tables.parcels) };
  }

  /**
   * GET /manage/history/:entityType/:id: the record's stored versions and status changes, the
   * latest 500 of each, oldest first. Records from the sample data have none until written.
   */
  async history(
    entityType: EntityType,
    id: string,
  ): Promise<{ history: HistoryEntry[]; events: StatusEvent[] }> {
    // Party and right versions name owners.
    this.require(entityType === "party" || entityType === "right" ? "editor" : "staff_read");
    const history = this.tables.history
      .filter((row) => row.entityType === entityType && row.entityId === id)
      .sort((a, b) => a.version - b.version)
      .slice(-HISTORY_LIMIT)
      .map(({ entityType: _type, entityId: _id, ...entry }) => entry);
    const events = this.tables.events
      .filter((e) => e.entityType === entityType && e.entityId === id)
      .slice(-HISTORY_LIMIT);
    return { history, events };
  }

  /** The projects a "project" listing can name. No contract route lists them yet. */
  async projects(): Promise<Project[]> {
    this.require("back_office_read");
    return this.tables.projects;
  }

  /** GET /manage/parcels/:id/media */
  async parcelMedia(id: string): Promise<Media[]> {
    this.require("staff_read");
    this.found(this.tables.parcels, id);
    return this.media
      .filter((m) => m.ownerType === "parcel" && m.ownerId === id)
      .sort((a, b) => a.position - b.position);
  }

  /** POST /manage/media: one shrunk file with its owner and gallery place. */
  async uploadMedia(
    file: Blob,
    body: MediaInput,
    size: { width: number; height: number } | null = null,
    thumb: Blob | null = null,
  ): Promise<Media> {
    const user = this.require("agent");
    const input = parse(mediaInputSchema, body);
    if (input.ownerType === "listing") this.ownListing(user, input.ownerId);
    // Parcels are for data entry and up, as on the API.
    if (input.ownerType === "parcel") {
      this.require("editor");
      this.found(this.tables.parcels, input.ownerId);
    }
    if (file.size > MEDIA_MAX_BYTES[input.kind]) throw new BackOfficeError("payload_too_large");
    const id = crypto.randomUUID();
    const contentType = file.type as Media["contentType"];
    const extension = contentType.split("/")[1] === "jpeg" ? "jpg" : contentType.split("/")[1];
    const saved = this.write(this.media, "media", id, 0, user, (meta) => ({
      ...input,
      ...meta,
      key: `${input.visibility === "staff" ? "staff/" : ""}${input.ownerType}/${input.ownerId}/${id}.${extension}`,
      contentType,
      bytes: file.size,
      width: size?.width ?? null,
      height: size?.height ?? null,
    }));
    this.blobs.set(id, file);
    this.files.set(id, URL.createObjectURL(file));
    if (thumb) this.thumbs.set(id, URL.createObjectURL(thumb));
    return saved;
  }

  /** PUT /manage/media/:id (contract pull request #9): gallery order and caption. */
  async updateMedia(id: string, body: MediaUpdate): Promise<Media> {
    const user = this.require("agent");
    const media = this.found(this.media, id);
    if (media.ownerType === "listing") this.ownListing(user, media.ownerId);
    if (media.ownerType === "parcel") this.require("editor");
    return this.write(this.media, "media", id, body.version, user, (meta) => ({
      ...media,
      ...meta,
      position: body.position,
      caption: body.caption,
    }));
  }

  /** DELETE /manage/media/:id */
  async deleteMedia(id: string): Promise<void> {
    const user = this.require("agent");
    const media = this.found(this.media, id);
    if (media.ownerType === "listing") this.ownListing(user, media.ownerId);
    if (media.ownerType === "parcel") this.require("editor");
    this.media = this.media.filter((m) => m.id !== id);
    this.blobs.delete(id);
    const url = this.files.get(id);
    if (url) URL.revokeObjectURL(url);
    this.files.delete(id);
    const small = this.thumbs.get(id);
    if (small) URL.revokeObjectURL(small);
    this.thumbs.delete(id);
  }

  /** Where to show an uploaded file; MEDIA_BASE_URL + key once R2 serves it. */
  mediaUrl(media: Media, size?: "small"): string | undefined {
    return (size && this.thumbs.get(media.id)) || this.files.get(media.id);
  }

  /** GET /manage/media/:id/file: returns a staff-only file blob when the caller may reach it. */
  async fetchMediaBlob(mediaId: string): Promise<Blob> {
    const user = this.require("back_office_read");
    const media = this.found(this.media, mediaId);
    if (media.visibility !== "staff") throw new BackOfficeError("not_found");
    if (!hasAccess(user, "staff_read")) {
      if (media.ownerType === "listing") {
        this.ownListing(user, media.ownerId);
      } else if (media.ownerType === "project") {
        const project = this.found(this.tables.projects, media.ownerId);
        if (project.createdBy !== user.id) throw new BackOfficeError("not_found");
      } else {
        throw new BackOfficeError("not_found");
      }
    }
    const blob = this.blobs.get(mediaId);
    if (!blob) throw new BackOfficeError("not_found");
    return blob;
  }

  /** GET /manage/users (admin only) */
  async users(filter?: { role?: UserRole; status?: UserStatus; q?: string }): Promise<User[]> {
    this.require("admin");
    const q = filter?.q?.trim().toLowerCase();
    return this.tables.users
      .filter((u) => !filter?.role || u.role === filter.role)
      .filter((u) => !filter?.status || u.status === filter.status)
      .filter(
        (u) =>
          !q ||
          u.displayName.toLowerCase().includes(q) ||
          (u.email && u.email.toLowerCase().includes(q)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** POST /manage/users/:id/access (admin only) */
  async changeUserAccess(id: string, body: UserAccessChange): Promise<User> {
    const caller = this.require("admin");
    const input = parse(userAccessChangeSchema, body);
    const user = this.found(this.tables.users, id);
    if (user.version !== input.version) throw new BackOfficeError("conflict");
    if (input.role === "admin" && user.role !== "admin")
      throw new BackOfficeError("second_admin_required");
    const now = this.now();
    const updated: User = {
      ...user,
      role: input.role,
      status: input.status,
      agencyId: input.agencyId,
      agentVerified: input.agentVerified,
      version: user.version + 1,
      updatedAt: now,
    };
    const index = this.tables.users.findIndex((u) => u.id === id);
    this.tables.users[index] = updated;

    // When a user is suspended or closed, revoke open invitations
    if (input.status === "suspended" || input.status === "closed") {
      for (const inv of this.tables.invitations) {
        if (inv.email === user.email && inv.status === "open") {
          inv.status = "revoked";
          inv.revokedAt = now;
        }
      }
    }

    this.tables.userEvents.push({
      id: this.tables.userEvents.length + 1,
      userId: id,
      kind: "access_changed",
      fromRole: user.role,
      toRole: input.role,
      fromStatus: user.status,
      toStatus: input.status,
      reason: input.reason,
      actorId: caller.id,
      createdAt: now,
    });
    this.persist();
    return updated;
  }

  /** GET /manage/users/:id/events (admin only) */
  async userEvents(id: string): Promise<UserEvent[]> {
    this.require("admin");
    return this.tables.userEvents.filter((e) => e.userId === id).sort((a, b) => b.id - a.id);
  }

  /** GET /manage/invitations (supervisor+): a supervisor sees their own. */
  async invitations(filter?: {
    status?: InvitationStatus;
    page?: number;
  }): Promise<InvitationsPage> {
    const caller = this.require("supervisor");
    const page = filter?.page ?? 1;
    const all = this.tables.invitations
      .filter((i) => caller.role === "admin" || i.invitedBy === caller.id)
      .map((i) => ({ ...i, status: liveInvitationStatus(i) }))
      .filter((i) => !filter?.status || i.status === filter.status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const pageSize = 20;
    return {
      items: all.slice((page - 1) * pageSize, page * pageSize),
      total: all.length,
      page,
      pageSize,
    };
  }

  /** POST /manage/invitations (supervisor can invite agent/member; admin can invite any role) */
  async createInvitation(body: InvitationInput): Promise<InvitationCreated> {
    const caller = this.require("supervisor");
    const input = parse(invitationInputSchema, body);
    const allowed = INVITER_ROLES[caller.role as "admin" | "supervisor"];
    if (!allowed || !allowed.includes(input.role)) {
      throw new BackOfficeError("access_denied");
    }
    if (input.agencyId && input.role !== "agent") {
      throw new BackOfficeError("invalid_input");
    }
    if (input.access && input.role !== "member") throw new BackOfficeError("invalid_input");
    const member = this.tables.users.find((u) => u.email === input.email && u.status === "active");
    if (member && (input.role !== "admin" || member.role === "admin"))
      throw new BackOfficeError("already_member");
    const live = this.tables.invitations.find(
      (i) =>
        i.email === input.email &&
        (liveInvitationStatus(i) === "open" || liveInvitationStatus(i) === "awaiting_approval"),
    );
    if (live) throw new BackOfficeError("conflict");
    // An admin invitation waits for another active admin, if there is one.
    const secondAdmin = this.tables.users.some(
      (u) => u.role === "admin" && u.status === "active" && u.id !== caller.id,
    );
    const now = this.now();
    const token = crypto.randomUUID();
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const inv: Invitation = {
      id,
      email: input.email,
      role: input.role,
      agencyId: input.agencyId,
      note: input.note,
      status: input.role === "admin" && secondAdmin ? "awaiting_approval" : "open",
      invitedBy: caller.id,
      expiresAt,
      acceptedBy: null,
      acceptedAt: null,
      revokedAt: null,
      approvedBy: null,
      approvedAt: null,
      version: 1,
      createdAt: now,
    };
    this.tables.invitations.push(inv);
    this.persist();
    return { ...inv, token };
  }

  /** POST /manage/invitations/:id/renew (supervisor+): a fresh link and lifetime. */
  async renewInvitation(id: string): Promise<InvitationCreated> {
    const caller = this.require("supervisor");
    const inv = this.found(this.tables.invitations, id);
    if (caller.role !== "admin" && inv.invitedBy !== caller.id)
      throw new BackOfficeError("not_found");
    if (inv.status === "accepted" || inv.status === "revoked")
      throw new BackOfficeError("not_found");
    if (inv.status !== "awaiting_approval") inv.status = "open";
    inv.expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    inv.version += 1;
    this.persist();
    return { ...inv, token: crypto.randomUUID() };
  }

  /** POST /manage/invitations/:id/revoke (supervisor+) */
  async revokeInvitation(id: string): Promise<void> {
    this.require("supervisor");
    const inv = this.found(this.tables.invitations, id);
    inv.status = "revoked";
    inv.revokedAt = this.now();
    inv.version += 1;
    this.persist();
  }

  /** POST /invitations/:id/approve (admin): never the admin who made it. */
  async approveInvitation(id: string, version: number): Promise<Invitation> {
    const caller = this.require("admin");
    const inv = this.found(this.tables.invitations, id);
    if (inv.invitedBy === caller.id) throw new BackOfficeError("self_review");
    if (liveInvitationStatus(inv) !== "awaiting_approval" || inv.version !== version)
      throw new BackOfficeError("conflict");
    inv.status = "open";
    inv.approvedBy = caller.id;
    inv.approvedAt = this.now();
    inv.version += 1;
    this.persist();
    return inv;
  }

  /** POST /invitations/:id/reject (admin): the admin invitation closes. */
  async rejectInvitation(id: string, version: number): Promise<Invitation> {
    this.require("admin");
    const inv = this.found(this.tables.invitations, id);
    if (inv.status !== "awaiting_approval" || inv.version !== version)
      throw new BackOfficeError("conflict");
    inv.status = "revoked";
    inv.revokedAt = this.now();
    inv.version += 1;
    this.persist();
    return inv;
  }

  /** GET /contact-reveals: the sample data holds no taps. */
  async contactReveals(): Promise<ContactRevealsPage> {
    this.require("staff_read");
    return { items: [], total: 0, page: 1, pageSize: 20 };
  }

  async followUpReveal(): Promise<void> {
    this.require("editor");
  }

  /** GET /dashboard */
  async dashboard(): Promise<Dashboard> {
    const user = this.require("back_office_read");
    const all = user.role !== "agent";
    const mine = (authorId: string) => all || authorId === user.id;
    const staff = user.role === "admin" || user.role === "supervisor";
    const now = this.clock().getTime();
    return {
      joinRequests: staff
        ? this.tables.accessRequests.filter((r) => r.status === "pending").length
        : 0,
      listingsInReview: this.tables.listings.filter(
        (l) => l.status === "in_review" && mine(l.authorId),
      ).length,
      invitationsAwaiting:
        user.role === "admin"
          ? this.tables.invitations.filter((i) => i.status === "awaiting_approval").length
          : 0,
      offersClosingSoon: this.tables.listings.filter((l) => {
        if (!["active", "under_offer"].includes(l.status) || !mine(l.authorId)) return false;
        if (!l.offerDeadline) return false;
        const at = new Date(l.offerDeadline).getTime();
        return at >= now && at < now + 7 * 86_400_000;
      }).length,
      interestedOpen: 0,
      pendingAccounts: 0,
    };
  }

  /** GET /manage/access-requests (supervisor+) */
  async accessRequests(status?: AccessRequestStatus): Promise<AccessRequest[]> {
    this.require("supervisor");
    return this.tables.accessRequests
      .filter((r) => !status || r.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** POST /manage/access-requests/:id/decision (supervisor+) */
  async decideAccessRequest(id: string, body: AccessRequestDecision): Promise<AccessRequest> {
    const caller = this.require("supervisor");
    const input = parse(accessRequestDecisionSchema, body);
    const req = this.found(this.tables.accessRequests, id);
    if (req.userId === caller.id) throw new BackOfficeError("self_review");
    if (req.status !== "pending") throw new BackOfficeError("invalid_transition");
    if (req.version !== input.version) throw new BackOfficeError("conflict");
    const now = this.now();
    if (input.decision === "approve") {
      req.status = "approved";
      req.decidedBy = caller.id;
      req.decidedAt = now;
      req.version += 1;
      req.updatedAt = now;

      if (input.access && input.role !== "member") throw new BackOfficeError("invalid_input");
      if (input.access?.packageId) this.found(this.tables.accessPackages, input.access.packageId);
      if (input.access) this.tables.clientAccess[req.userId] = input.access;
      // Update or activate user
      const existing = this.tables.users.find((u) => u.id === req.userId);
      if (existing) {
        existing.role = input.role;
        existing.status = "active";
        existing.agencyId = input.agencyId;
        existing.agentVerified = input.role === "agent";
        existing.version += 1;
        existing.updatedAt = now;
      }
      this.tables.userEvents.push({
        id: this.tables.userEvents.length + 1,
        userId: req.userId,
        kind: "request_approved",
        fromRole: null,
        toRole: input.role,
        fromStatus: "pending",
        toStatus: "active",
        reason: null,
        actorId: caller.id,
        createdAt: now,
      });
    } else {
      req.status = "rejected";
      req.rejectionReason = input.reason;
      req.decidedBy = caller.id;
      req.decidedAt = now;
      req.version += 1;
      req.updatedAt = now;

      this.tables.userEvents.push({
        id: this.tables.userEvents.length + 1,
        userId: req.userId,
        kind: "request_rejected",
        fromRole: null,
        toRole: null,
        fromStatus: "pending",
        toStatus: "pending",
        reason: input.reason,
        actorId: caller.id,
        createdAt: now,
      });
    }
    this.persist();
    return req;
  }

  /** GET /manage/agencies (staff_read+) */
  async agencies(): Promise<Agency[]> {
    this.require("staff_read");
    return this.tables.agencies;
  }

  private packageWithUsers(p: Omit<AccessPackage, "users">): AccessPackage {
    const users = Object.values(this.tables.clientAccess).filter((a) => a.packageId === p.id);
    return { ...p, users: users.length };
  }

  async accessPackages(): Promise<AccessPackage[]> {
    this.require("supervisor");
    return [...this.tables.accessPackages]
      .sort(
        (a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.ar.localeCompare(b.name.ar),
      )
      .map((p) => this.packageWithUsers(p));
  }

  async saveAccessPackage(id: string | null, body: AccessPackageInput): Promise<AccessPackage> {
    const caller = this.require("supervisor");
    const input = parse(accessPackageInputSchema, body);
    const now = this.now();
    const rows = this.tables.accessPackages;
    let saved: Omit<AccessPackage, "users">;
    if (id === null) {
      if (input.version !== 0) throw new BackOfficeError("invalid_input");
      saved = {
        id: crypto.randomUUID(),
        name: input.name,
        rules: normalizeAccess(input.rules),
        isDefault: false,
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: caller.id,
        updatedBy: caller.id,
      };
      rows.push(saved);
    } else {
      const current = this.found(rows, id);
      if (current.isDefault && !input.isDefault) throw new BackOfficeError("default_required");
      if (current.version !== input.version) throw new BackOfficeError("conflict");
      Object.assign(current, {
        name: input.name,
        rules: normalizeAccess(input.rules),
        version: current.version + 1,
        updatedAt: now,
        updatedBy: caller.id,
      });
      saved = current;
    }
    if (input.isDefault && !saved.isDefault) {
      for (const p of rows)
        if (p.isDefault) Object.assign(p, { isDefault: false, version: p.version + 1 });
      saved.isDefault = true;
    }
    this.persist();
    return this.packageWithUsers(saved);
  }

  async deleteAccessPackage(id: string, version: number): Promise<void> {
    this.require("supervisor");
    const current = this.found(this.tables.accessPackages, id);
    if (current.isDefault) throw new BackOfficeError("default_required");
    if (this.packageWithUsers(current).users > 0) throw new BackOfficeError("package_in_use");
    if (current.version !== version) throw new BackOfficeError("conflict");
    this.tables.accessPackages = this.tables.accessPackages.filter((p) => p.id !== id);
    this.persist();
  }

  async clientAccess(userId: string): Promise<ClientAccess> {
    this.require("supervisor");
    const user = this.found(this.tables.users, userId);
    if (user.role !== "member") throw new BackOfficeError("not_a_client");
    const stored = this.tables.clientAccess[userId] ?? {
      packageId: null,
      overrides: null,
      until: null,
    };
    const pkg = this.tables.accessPackages.find((p) => p.id === stored.packageId);
    const fallback = this.tables.accessPackages.find((p) => p.isDefault);
    const today = this.today();
    return {
      ...stored,
      expired: stored.until !== null && stored.until < today,
      effective: effectiveAccess(
        { packageRules: pkg?.rules ?? null, overrides: stored.overrides, until: stored.until },
        fallback?.rules ?? null,
        today,
      ),
      version: user.version,
    };
  }

  async setClientAccess(userId: string, body: UserAccessInput): Promise<ClientAccess> {
    const caller = this.require("supervisor");
    const input = parse(userAccessInputSchema, body);
    if (userId === caller.id) throw new BackOfficeError("self_review");
    const user = this.found(this.tables.users, userId);
    if (user.role !== "member") throw new BackOfficeError("not_a_client");
    if (input.packageId) this.found(this.tables.accessPackages, input.packageId);
    if (user.version !== input.version) throw new BackOfficeError("conflict");
    const { version: _version, ...access } = input;
    this.tables.clientAccess[userId] = access;
    user.version += 1;
    user.updatedAt = this.now();
    this.persist();
    return this.clientAccess(userId);
  }
}

/**
 * USD price per month for sorting, as the API sets `price_usd`. Without exchange rates in the
 * sample data, SYP prices have none.
 */
function priceUsd(input: Omit<ListingInput, "version">): number | null {
  if (!input.price || input.price.currency !== "USD") return null;
  return input.rentPeriod === "year" ? Math.round(input.price.amount / 12) : input.price.amount;
}
