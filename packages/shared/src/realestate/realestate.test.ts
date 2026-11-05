import { describe, expect, it } from "vitest";
import {
  ACCESS_LEVELS,
  accessRequestDecisionSchema,
  accessRequestInputSchema,
  buildingUnitInputSchema,
  canTransition,
  hasAccess,
  idVerificationDecisionSchema,
  INVITER_ROLES,
  LISTING_TRANSITIONS,
  listingInputSchema,
  listingPublicSchema,
  listingQueryFromParams,
  listingQueryToParams,
  listingSearchQuerySchema,
  listingSearchResultSchema,
  mediaInputSchema,
  mediaUpdateSchema,
  MEDIA_CACHE_CONTROL,
  thumbKey,
  ownershipShares,
  PARCEL_TRANSITIONS,
  parcelInputSchema,
  parcelPublicSchema,
  partyInputSchema,
  rightInputSchema,
  savedSearchInputSchema,
  transitionError,
  USER_ROLES,
  userSchema,
} from "./index";

const ID = "00000000-0000-4000-8000-000000000101";
// A 20 m × 30 m plot in Mezzeh.
const plot = [
  [36.2462, 33.499],
  [36.2464, 33.499],
  [36.2464, 33.4993],
  [36.2462, 33.4993],
  [36.2462, 33.499],
];
const parcel = {
  geometry: { type: "Polygon", coordinates: [plot] },
  cadastralZone: "المزة",
  parcelNumber: "1234/5",
  approximate: true,
  source: "team_trace",
  confidence: "medium",
  legalClass: "mulk",
  version: 0,
};
const listing = {
  category: "residential",
  subtype: "apartment",
  dealType: "sale",
  title: { ar: "شقة في المزة" },
  description: { ar: "وصف", en: "Description" },
  price: { amount: 95000, currency: "USD" },
  areaM2: 120,
  location: { type: "Point", coordinates: [36.2473, 33.5005] },
  contact: { name: "Agent", phone: "+963110000001", whatsapp: true },
  validFrom: "2026-10-21",
  validUntil: "2027-01-19",
  ownerKind: "private",
  version: 0,
};

describe("parcel", () => {
  it("accepts a traced plot and fills optional fields with null", () => {
    const parsed = parcelInputSchema.parse(parcel);
    expect(parsed.areaDeclaredM2).toBeNull();
    expect(parsed.notes).toBeNull();
  });

  it("accepts a MultiPolygon and a polygon with a hole", () => {
    const hole = [
      [36.24625, 33.49905],
      [36.24635, 33.49905],
      [36.24635, 33.49915],
      [36.24625, 33.49905],
    ];
    const other = plot.map(([lon, lat]) => [lon! + 0.001, lat!]);
    for (const geometry of [
      { type: "Polygon", coordinates: [plot, hole] },
      { type: "MultiPolygon", coordinates: [[plot], [other]] },
    ])
      expect(parcelInputSchema.safeParse({ ...parcel, geometry }).success).toBe(true);
  });

  it("rejects bad shapes, swapped coordinates and points outside the region", () => {
    const bowtie = [plot[0], plot[2], plot[1], plot[3], plot[0]];
    const swapped = plot.map(([lon, lat]) => [lat, lon]);
    const aleppo = plot.map(([lon, lat]) => [lon! + 0.9, lat! + 2.7]);
    for (const coordinates of [[plot.slice(0, -1)], [bowtie], [swapped], [aleppo]])
      expect(
        parcelInputSchema.safeParse({ ...parcel, geometry: { type: "Polygon", coordinates } })
          .success,
      ).toBe(false);
  });

  it("keeps only registry data unflagged, and needs a zone for a parcel number", () => {
    expect(parcelInputSchema.safeParse({ ...parcel, approximate: false }).success).toBe(false);
    expect(
      parcelInputSchema.safeParse({ ...parcel, approximate: false, source: "registry" }).success,
    ).toBe(true);
    expect(parcelInputSchema.safeParse({ ...parcel, cadastralZone: null }).success).toBe(false);
    expect(parcelInputSchema.safeParse({ ...parcel, parcelNumber: "12a" }).success).toBe(false);
  });

  it("rejects unknown fields and keeps notes out of the public shape", () => {
    expect(parcelInputSchema.safeParse({ ...parcel, owner: "x" }).success).toBe(false);
    expect(Object.keys(parcelPublicSchema.shape)).not.toContain("notes");
    expect(Object.keys(parcelPublicSchema.shape)).not.toContain("sourceNote");
  });
});

describe("party and right", () => {
  it("names the state body only for state bodies", () => {
    const party = { kind: "state_body", name: { ar: "جهة" }, version: 0 };
    expect(partyInputSchema.safeParse({ ...party, stateBody: "ministry_finance" }).success).toBe(
      true,
    );
    expect(partyInputSchema.safeParse(party).success).toBe(false);
    expect(
      partyInputSchema.safeParse({ ...party, kind: "person", stateBody: "ministry_finance" })
        .success,
    ).toBe(false);
  });

  it("requires shares out of 2400 for ownership only", () => {
    const right = { parcelId: ID, partyId: ID, type: "ownership", version: 0 };
    expect(rightInputSchema.safeParse({ ...right, shares: 1200 }).success).toBe(true);
    expect(rightInputSchema.safeParse(right).success).toBe(false);
    expect(rightInputSchema.safeParse({ ...right, shares: 2401 }).success).toBe(false);
    expect(rightInputSchema.safeParse({ ...right, type: "mortgage", shares: 10 }).success).toBe(
      false,
    );
    expect(
      rightInputSchema.safeParse({
        ...right,
        type: "dispute",
        startDate: "2026-05-01",
        endDate: "2026-01-01",
      }).success,
    ).toBe(false);
  });

  it("totals current ownership shares per parcel and unit", () => {
    const totals = ownershipShares(
      [
        { parcelId: "p", unitId: null, type: "ownership", shares: 1200, endDate: null },
        { parcelId: "p", unitId: null, type: "ownership", shares: 1200, endDate: null },
        { parcelId: "p", unitId: null, type: "ownership", shares: 600, endDate: "2020-01-01" },
        { parcelId: "p", unitId: null, type: "usufruct", shares: 2400, endDate: null },
        { parcelId: "p", unitId: "u", type: "ownership", shares: 2400, endDate: null },
      ],
      "2026-10-27",
    );
    expect(Object.fromEntries(totals)).toEqual({ p: 2400, "p/u": 2400 });
  });

  it("links a unit to a basemap building id", () => {
    const unit = {
      buildingSourceId: "26791035-8a07-44b5-926d-256292e591b1",
      location: { type: "Point", coordinates: [36.247314, 33.500493] },
      subtype: "apartment",
      version: 0,
    };
    expect(buildingUnitInputSchema.safeParse(unit).success).toBe(true);
    expect(
      buildingUnitInputSchema.safeParse({ ...unit, buildingSourceId: "osm:123" }).success,
    ).toBe(true);
    expect(buildingUnitInputSchema.safeParse({ ...unit, buildingSourceId: "a b" }).success).toBe(
      false,
    );
  });
});

describe("listing", () => {
  it("accepts a sale and defaults the optional fields", () => {
    const parsed = listingInputSchema.parse(listing);
    expect(parsed.amenities).toEqual([]);
    expect(parsed.locationPrecision).toBe("exact");
    expect(parsed.rentPeriod).toBeNull();
    expect(parsed.offerMethod).toBe("direct");
    expect(parsed.availability).toBe("available");
    expect(parsed.ownerPartyId).toBeNull();
  });

  it("needs a deadline inside the validity for an auction or tender, and only then", () => {
    const auction = { ...listing, offerMethod: "auction", price: null };
    expect(listingInputSchema.safeParse(auction).success).toBe(false);
    const deadline = "2026-11-15T10:00:00Z";
    expect(listingInputSchema.safeParse({ ...auction, offerDeadline: deadline }).success).toBe(
      true,
    );
    expect(
      listingInputSchema.safeParse({ ...auction, offerMethod: "tender", offerDeadline: deadline })
        .success,
    ).toBe(true);
    expect(
      listingInputSchema.safeParse({ ...auction, offerDeadline: "2027-02-01T10:00:00Z" }).success,
    ).toBe(false);
    expect(listingInputSchema.safeParse({ ...listing, offerDeadline: deadline }).success).toBe(
      false,
    );
    expect(
      listingInputSchema.safeParse({
        ...auction,
        offerDeadline: deadline,
        announcementRef: "12/2026",
      }).success,
    ).toBe(true);
    expect(listingInputSchema.safeParse({ ...listing, announcementRef: "12/2026" }).success).toBe(
      false,
    );
  });

  it("keeps the investment form and term to investment and partnership", () => {
    const form = { investmentForm: "usufruct_lease", investmentYears: 25 };
    for (const dealType of ["investment", "partnership"])
      expect(listingInputSchema.safeParse({ ...listing, dealType, ...form }).success).toBe(true);
    expect(listingInputSchema.safeParse({ ...listing, ...form }).success).toBe(false);
    expect(
      listingInputSchema.safeParse({ ...listing, dealType: "investment", investmentYears: 100 })
        .success,
    ).toBe(false);
  });

  it("names a party only for a public owner", () => {
    expect(listingInputSchema.safeParse({ ...listing, ownerKind: undefined }).success).toBe(false);
    expect(listingInputSchema.safeParse({ ...listing, ownerPartyId: ID }).success).toBe(false);
    const state = { ...listing, ownerKind: "state" };
    expect(listingInputSchema.safeParse(state).success).toBe(true);
    expect(listingInputSchema.safeParse({ ...state, ownerPartyId: ID }).success).toBe(true);
  });

  it("shows a public owner's name and never a private one's", () => {
    const owner = listingPublicSchema.shape.owner;
    expect(owner.safeParse({ kind: "state", name: { ar: "وزارة الزراعة" } }).success).toBe(true);
    expect(owner.safeParse({ kind: "private", name: null }).success).toBe(true);
    expect(owner.safeParse({ kind: "private", name: { ar: "اسم" } }).success).toBe(false);
  });

  it("ties rent to a period and projects to a project", () => {
    expect(listingInputSchema.safeParse({ ...listing, dealType: "rent" }).success).toBe(false);
    expect(
      listingInputSchema.safeParse({ ...listing, dealType: "rent", rentPeriod: "month" }).success,
    ).toBe(true);
    const project = { ...listing, category: "projects_investment", dealType: "project" };
    expect(listingInputSchema.safeParse(project).success).toBe(false);
    expect(listingInputSchema.safeParse({ ...project, projectId: ID }).success).toBe(true);
    // v4: the category says what the property is, the deal how it is offered.
    expect(listingInputSchema.safeParse({ ...listing, dealType: "investment" }).success).toBe(true);
  });

  it("offers shares of a parcel for sale or investment only", () => {
    expect(listingInputSchema.parse(listing).sharesOffered).toBeNull();
    expect(listingInputSchema.safeParse({ ...listing, sharesOffered: 600 }).success).toBe(true);
    for (const sharesOffered of [0, 2400, 600.5])
      expect(listingInputSchema.safeParse({ ...listing, sharesOffered }).success).toBe(false);
    const rent = { ...listing, dealType: "rent", rentPeriod: "month" };
    expect(listingInputSchema.safeParse({ ...rent, sharesOffered: 600 }).success).toBe(false);
  });

  it("rejects bad prices, phones, validity and duplicate amenities", () => {
    for (const change of [
      { price: { amount: 95000, currency: "EUR" } },
      { price: { amount: 95000.5, currency: "USD" } },
      { contact: { name: "Agent", phone: "0933000000", whatsapp: true } },
      { validUntil: "2028-01-01" },
      { validUntil: "2026-10-21" },
      { amenities: ["elevator", "elevator"] },
      { title: { ar: "" } },
    ])
      expect(listingInputSchema.safeParse({ ...listing, ...change }).success).toBe(false);
    expect(listingInputSchema.safeParse({ ...listing, price: null }).success).toBe(true);
  });

  it("keeps documents staff-only", () => {
    const media = {
      ownerType: "parcel",
      ownerId: ID,
      kind: "document",
      caption: null,
      position: 0,
    };
    expect(mediaInputSchema.safeParse({ ...media, visibility: "public" }).success).toBe(false);
    expect(mediaInputSchema.safeParse({ ...media, visibility: "staff" }).success).toBe(true);
  });

  it("updates only the caption and position of a stored item", () => {
    expect(mediaUpdateSchema.parse({ position: 2, version: 1 })).toEqual({
      caption: null,
      position: 2,
      version: 1,
    });
    for (const change of [{ version: 0 }, { kind: "photo" }, { visibility: "public" }])
      expect(mediaUpdateSchema.safeParse({ position: 2, version: 1, ...change }).success).toBe(
        false,
      );
  });
});

describe("search contract", () => {
  it("accepts an empty query with defaults, and a full one", () => {
    expect(listingSearchQuerySchema.parse({})).toEqual({
      currency: "USD",
      sort: "relevance",
      page: 1,
      pageSize: 20,
    });
    const full = {
      q: "شقة بالمزة",
      category: ["residential"],
      dealType: ["sale", "rent"],
      legalClass: ["mulk"],
      adminArea: ["N0064", "SY010000"],
      priceMin: 50000,
      priceMax: 150000,
      roomsMin: 2,
      bbox: [36.2, 33.45, 36.35, 33.55],
      polygon: [
        [36.2, 33.45],
        [36.3, 33.45],
        [36.3, 33.55],
        [36.2, 33.45],
      ],
      near: [36.2765, 33.5138],
      radiusM: 2000,
      sort: "distance",
    };
    expect(listingSearchQuerySchema.safeParse(full).success).toBe(true);
  });

  it("rejects reversed ranges, a radius without a point and distance without near", () => {
    for (const query of [
      { priceMin: 10, priceMax: 5 },
      { radiusM: 500 },
      { sort: "distance" },
      { bbox: [36.35, 33.45, 36.2, 33.55] },
      {
        polygon: [
          [36.2, 33.45],
          [36.3, 33.45],
          [36.3, 33.55],
          [36.2, 33.5],
        ],
      },
      { pageSize: 500 },
      { category: [] },
      { unknown: 1 },
    ])
      expect(listingSearchQuerySchema.safeParse(query).success).toBe(false);
  });

  it("returns only the filters read from the text, without defaults", () => {
    const interpreted = listingSearchResultSchema.shape.interpreted;
    const read = { category: ["residential"], priceMax: 90000, currency: "USD" };
    expect(interpreted.parse(read)).toEqual(read);
    expect(interpreted.parse({ dealType: ["sale"] })).toEqual({ dealType: ["sale"] });
    for (const extra of [{ q: "شقة" }, { sort: "newest" }, { page: 2 }])
      expect(interpreted.safeParse({ dealType: ["sale"], ...extra }).success).toBe(false);
  });

  it("writes canonical URL parameters and reads them back", () => {
    const query = {
      dealType: ["sale", "rent"] as ("sale" | "rent")[],
      priceMax: 150000,
      near: [36.2765, 33.5138] as [number, number],
      radiusM: 2000,
      polygon: [
        [36.2, 33.45],
        [36.3, 33.45],
        [36.3, 33.55],
        [36.2, 33.45],
      ] as [number, number][],
      page: 1,
    };
    const params = listingQueryToParams(query);
    expect(params.toString()).toBe(
      "dealType=rent%2Csale&near=36.2765%2C33.5138&polygon=36.2%2C33.45%3B36.3%2C33.45%3B36.3%2C33.55%3B36.2%2C33.45&priceMax=150000&radiusM=2000",
    );
    expect(listingSearchQuerySchema.parse(listingQueryFromParams(params))).toEqual(
      listingSearchQuerySchema.parse({ ...query, dealType: ["rent", "sale"] }),
    );
    expect(
      listingSearchQuerySchema.safeParse(listingQueryFromParams(new URLSearchParams("page=x")))
        .success,
    ).toBe(false);
  });

  it("stores a search query inside a saved search", () => {
    const saved = {
      name: "المزة",
      query: { category: ["residential"] },
      alerts: "daily",
      version: 0,
    };
    expect(savedSearchInputSchema.parse(saved).query.sort).toBe("relevance");
  });
});

describe("workflow and access", () => {
  const agent = { role: "agent" as const, isAuthor: true };
  const otherAgent = { role: "agent" as const, isAuthor: false };
  const supervisor = { role: "supervisor" as const, isAuthor: false };

  it("lets authors submit and supervisors approve listings", () => {
    expect(canTransition(LISTING_TRANSITIONS, "draft", "in_review", agent)).toBe(true);
    expect(canTransition(LISTING_TRANSITIONS, "draft", "in_review", otherAgent)).toBe(false);
    expect(canTransition(LISTING_TRANSITIONS, "in_review", "active", agent)).toBe(false);
    expect(canTransition(LISTING_TRANSITIONS, "in_review", "active", supervisor)).toBe(true);
    expect(canTransition(LISTING_TRANSITIONS, "active", "expired", "system")).toBe(true);
    expect(canTransition(LISTING_TRANSITIONS, "active", "expired", supervisor)).toBe(false);
    expect(canTransition(LISTING_TRANSITIONS, "closed", "active", supervisor)).toBe(false);
  });

  it("lets editors submit parcels and only supervisors publish them", () => {
    const editor = { role: "editor" as const, isAuthor: false };
    expect(canTransition(PARCEL_TRANSITIONS, "draft", "in_review", editor)).toBe(true);
    expect(canTransition(PARCEL_TRANSITIONS, "in_review", "published", editor)).toBe(false);
    expect(canTransition(PARCEL_TRANSITIONS, "in_review", "published", supervisor)).toBe(true);
  });

  it("refuses self-approval for authors who are supervisors", () => {
    const authorSupervisor = { role: "supervisor" as const, isAuthor: true };
    expect(canTransition(LISTING_TRANSITIONS, "in_review", "active", authorSupervisor)).toBe(false);
    expect(canTransition(PARCEL_TRANSITIONS, "in_review", "published", authorSupervisor)).toBe(
      false,
    );
    expect(canTransition(LISTING_TRANSITIONS, "in_review", "active", supervisor)).toBe(true);
    expect(canTransition(PARCEL_TRANSITIONS, "in_review", "published", supervisor)).toBe(true);
    // self_review only where the role could approve someone else's record.
    expect(transitionError(LISTING_TRANSITIONS, "in_review", "active", authorSupervisor)).toBe(
      "self_review",
    );
    expect(transitionError(LISTING_TRANSITIONS, "in_review", "active", agent)).toBe(
      "invalid_transition",
    );
    expect(transitionError(PARCEL_TRANSITIONS, "draft", "published", authorSupervisor)).toBe(
      "invalid_transition",
    );
  });

  it("gates owner names behind an approved ID check", () => {
    expect(hasAccess(null, "public")).toBe(true);
    expect(hasAccess(null, "account")).toBe(false);
    expect(hasAccess({ role: "member", status: "active", idVerified: false }, "verified")).toBe(
      false,
    );
    expect(hasAccess({ role: "member", status: "active", idVerified: true }, "verified")).toBe(
      true,
    );
    expect(hasAccess({ role: "editor", status: "active", idVerified: true }, "verified")).toBe(
      false,
    );
    expect(hasAccess({ role: "agent", status: "active", idVerified: true }, "editor")).toBe(false);
    expect(hasAccess({ role: "admin", status: "active", idVerified: false }, "supervisor")).toBe(
      true,
    );
  });

  it("evaluates the full hasAccess matrix across roles and levels", () => {
    const active = (role: (typeof USER_ROLES)[number], idVerified = false) => ({
      role,
      status: "active" as const,
      idVerified,
    });

    const expected: Record<
      (typeof USER_ROLES)[number],
      Record<(typeof ACCESS_LEVELS)[number], boolean>
    > = {
      admin: {
        public: true,
        account: true,
        member: true,
        verified: true,
        back_office_read: true,
        agent: true,
        staff_read: true,
        editor: true,
        supervisor: true,
        admin: true,
      },
      supervisor: {
        public: true,
        account: true,
        member: true,
        verified: true,
        back_office_read: true,
        agent: true,
        staff_read: true,
        editor: true,
        supervisor: true,
        admin: false,
      },
      editor: {
        public: true,
        account: true,
        member: true,
        verified: false,
        back_office_read: true,
        agent: true,
        staff_read: true,
        editor: true,
        supervisor: false,
        admin: false,
      },
      observer: {
        public: true,
        account: true,
        member: true,
        verified: false,
        back_office_read: true,
        agent: false,
        staff_read: true,
        editor: false,
        supervisor: false,
        admin: false,
      },
      agent: {
        public: true,
        account: true,
        member: true,
        verified: false,
        back_office_read: true,
        agent: true,
        staff_read: false,
        editor: false,
        supervisor: false,
        admin: false,
      },
      member: {
        public: true,
        account: true,
        member: true,
        verified: false,
        back_office_read: false,
        agent: false,
        staff_read: false,
        editor: false,
        supervisor: false,
        admin: false,
      },
    };

    for (const role of USER_ROLES) {
      for (const level of ACCESS_LEVELS) {
        expect(hasAccess(active(role), level), `${role} at ${level}`).toBe(expected[role][level]);
      }
    }

    // null user fails all except public
    for (const level of ACCESS_LEVELS) {
      expect(hasAccess(null, level), `null at ${level}`).toBe(level === "public");
    }

    // pending user with role null passes public and account only
    const pendingUser = { role: null, status: "pending" as const, idVerified: false };
    for (const level of ACCESS_LEVELS) {
      expect(hasAccess(pendingUser, level), `pending at ${level}`).toBe(
        level === "public" || level === "account",
      );
    }

    // suspended supervisor passes public and account only
    const suspendedSupervisor = {
      role: "supervisor" as const,
      status: "suspended" as const,
      idVerified: false,
    };
    for (const level of ACCESS_LEVELS) {
      expect(hasAccess(suspendedSupervisor, level), `suspended supervisor at ${level}`).toBe(
        level === "public" || level === "account",
      );
    }
  });

  it("enforces invitation and access request schema rules", () => {
    expect(INVITER_ROLES.supervisor.includes("editor")).toBe(false);
    expect(INVITER_ROLES.supervisor.includes("agent")).toBe(true);
    expect(INVITER_ROLES.supervisor.includes("member")).toBe(true);
    expect(INVITER_ROLES.admin.includes("editor")).toBe(true);

    const agentWithoutAgency = {
      kind: "agent",
      displayName: "Samer",
      phone: "+963110000001",
      reason: "Valid reason for access request 12345",
      agencyName: null,
      licenseNo: null,
    };
    expect(accessRequestInputSchema.safeParse(agentWithoutAgency).success).toBe(false);

    const agentWithAgency = {
      ...agentWithoutAgency,
      agencyName: "Sample agency",
    };
    expect(accessRequestInputSchema.safeParse(agentWithAgency).success).toBe(true);

    const rejectWithoutReason = {
      decision: "reject",
      role: null,
      agencyId: null,
      reason: null,
      version: 1,
    };
    expect(accessRequestDecisionSchema.safeParse(rejectWithoutReason).success).toBe(false);

    const rejectWithReason = {
      ...rejectWithoutReason,
      reason: "Not eligible at this time.",
    };
    expect(accessRequestDecisionSchema.safeParse(rejectWithReason).success).toBe(true);

    const activeUserNullRole = {
      id: "alice",
      role: null,
      status: "active",
      email: "alice@example.org",
      displayName: "Alice",
      phone: null,
      agencyId: null,
      agentVerified: false,
      idVerified: false,
      version: 1,
      createdAt: "2026-10-20T08:00:00Z",
      updatedAt: "2026-10-20T08:00:00Z",
    };
    expect(userSchema.safeParse(activeUserNullRole).success).toBe(false);
  });

  it("requires a reason to reject an ID check", () => {
    const decision = { decision: "reject", rejectionReason: null, version: 1 };
    expect(idVerificationDecisionSchema.safeParse(decision).success).toBe(false);
    expect(
      idVerificationDecisionSchema.safeParse({ ...decision, rejectionReason: "unreadable" })
        .success,
    ).toBe(true);
  });
});

describe("photo small copies", () => {
  it("sit beside the photo with the same extension", () => {
    expect(thumbKey("listing/a1/b2.webp")).toBe("listing/a1/b2-480.webp");
    expect(thumbKey("parcel/a1/b2.jpg")).toBe("parcel/a1/b2-480.jpg");
    expect(MEDIA_CACHE_CONTROL).toContain("immutable");
  });
});
