import parcelsFile from "@damascus/shared/fixtures/parcels.json";
import partiesFile from "@damascus/shared/fixtures/parties.json";
import rightsFile from "@damascus/shared/fixtures/rights.json";
import listingsFile from "@damascus/shared/fixtures/listings.json";
import projectsFile from "@damascus/shared/fixtures/projects.json";
import peopleFile from "@damascus/shared/fixtures/people.json";
import {
  canTransition,
  hasAccess,
  listingSchema,
  ownershipShares,
  PARCEL_TRANSITIONS,
  parcelInputSchema,
  parcelSchema,
  parcelStatusChangeSchema,
  partyInputSchema,
  partySchema,
  projectSchema,
  rightInputSchema,
  rightSchema,
  SHARES_TOTAL,
  userSchema,
  type AccessLevel,
  type ApiError,
  type HistoryEntry,
  type Listing,
  type ListingStatus,
  type Parcel,
  type ParcelInput,
  type ParcelStatusChange,
  type Party,
  type PartyInput,
  type Project,
  type Right,
  type RightInput,
  type StatusEvent,
  type User,
} from "@damascus/shared";
import { areaM2, overlappingParcels, pointOnSurface } from "../geometry";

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

export type EntityType = "listing" | "parcel" | "right" | "party" | "media";
type HistoryRow = HistoryEntry & { entityType: EntityType; entityId: string };

export type Tables = {
  parcels: Parcel[];
  parties: Party[];
  rights: Right[];
  listings: Listing[];
  projects: Project[];
  history: HistoryRow[];
  events: StatusEvent[];
};

/** The sample users, one per role. */
export const sampleUsers: User[] = userSchema.array().parse(peopleFile.users);

export function sampleTables(): Tables {
  return {
    parcels: parcelSchema.array().parse(parcelsFile.parcels),
    parties: partySchema.array().parse(partiesFile.parties),
    rights: rightSchema.array().parse(rightsFile.rights),
    listings: listingSchema.array().parse(listingsFile.listings),
    projects: projectSchema.array().parse(projectsFile.projects),
    history: [],
    events: [],
  };
}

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

/** Server-owned fields of a stored record. */
export type Meta = {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
};

export class SampleBackOffice {
  protected tables: Tables;

  constructor(
    protected readonly currentUser: () => User | null,
    private readonly storage?: StorageLike,
    protected readonly clock: () => Date = () => new Date(),
  ) {
    this.tables = this.load();
  }

  private load(): Tables {
    try {
      const saved = this.storage?.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved) as Tables;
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
    if (!canTransition(transitions, record.status, change.to, { role: user.role, isAuthor }))
      throw new BackOfficeError("invalid_transition");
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
  async me(): Promise<User> {
    return this.require("signed_in");
  }

  /** GET /manage/listings?status= (agents see their own). Newest first. */
  async listings(status?: ListingStatus): Promise<Listing[]> {
    const user = this.require("agent");
    return this.tables.listings
      .filter((l) => hasAccess(user, "data_entry") || l.authorId === user.id)
      .filter((l) => !status || l.status === status)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** GET /manage/parcels. Newest first. */
  async parcels(): Promise<Parcel[]> {
    this.require("data_entry");
    return [...this.tables.parcels].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** GET /manage/parcels/:id */
  async parcel(id: string): Promise<Parcel> {
    this.require("data_entry");
    return this.found(this.tables.parcels, id);
  }

  /**
   * PUT /manage/parcels/:id. New parcels start as drafts. Like the database trigger, refuses a
   * shape that overlaps a parcel that is not retired, and derives area and centroid.
   */
  async putParcel(id: string, body: ParcelInput): Promise<Parcel> {
    const user = this.require("data_entry");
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
    const user = this.require("data_entry");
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

  /** GET /manage/parcels/:id/rights: the parcel's rights and the parties they name. */
  async parcelRights(parcelId: string): Promise<{ rights: Right[]; parties: Party[] }> {
    this.require("data_entry");
    this.found(this.tables.parcels, parcelId);
    const rights = this.tables.rights.filter((r) => r.parcelId === parcelId);
    const ids = new Set(rights.map((r) => r.partyId));
    return { rights, parties: this.tables.parties.filter((p) => ids.has(p.id)) };
  }

  /** PUT /manage/rights/:id. Refuses current ownership shares above 2400 per parcel or unit. */
  async putRight(id: string, body: RightInput): Promise<Right> {
    const user = this.require("data_entry");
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
    this.require("data_entry");
    this.found(this.tables.rights, id);
    this.tables.rights = this.tables.rights.filter((r) => r.id !== id);
    this.persist();
  }

  /** GET /manage/parties?q= : up to 50 parties whose Arabic or English name holds `q`. */
  async parties(q: string): Promise<Party[]> {
    this.require("data_entry");
    const query = q.trim().toLowerCase();
    return this.tables.parties
      .filter((p) => !query || `${p.name.ar} ${p.name.en ?? ""}`.toLowerCase().includes(query))
      .slice(0, 50);
  }

  /** PUT /manage/parties/:id */
  async putParty(id: string, body: PartyInput): Promise<Party> {
    const user = this.require("data_entry");
    const { version, ...input } = parse(partyInputSchema, body);
    const saved = this.write(this.tables.parties, "party", id, version, user, (meta) => ({
      ...input,
      ...meta,
    }));
    this.persist();
    return saved;
  }
}
