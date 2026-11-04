import { describe, expect, it } from "vitest";
import { z } from "zod";
import { catalogSeed, isCatalogCode, subtypesOf } from "../catalog";
import parcelsFile from "../../fixtures/parcels.json";
import partiesFile from "../../fixtures/parties.json";
import rightsFile from "../../fixtures/rights.json";
import unitsFile from "../../fixtures/building-units.json";
import listingsFile from "../../fixtures/listings.json";
import projectsFile from "../../fixtures/projects.json";
import peopleFile from "../../fixtures/people.json";
import {
  accessRequestSchema,
  DEAL_TYPES,
  LISTING_CATEGORIES,
  OFFER_METHODS,
  OWNER_PARTY_KINDS,
  agencySchema,
  buildingUnitSchema,
  invitationSchema,
  listingSchema,
  ownershipShares,
  parcelSchema,
  partySchema,
  projectSchema,
  projectUnitSchema,
  rightSchema,
  SHARES_TOTAL,
  userSchema,
} from "./index";

// Node built-ins load dynamically: this package has no Node types.
const fsModule = "node:fs";
const { readFileSync } = (await import(fsModule)) as {
  readFileSync(path: URL, encoding: "utf8"): string;
};
const union = JSON.parse(
  readFileSync(
    new URL("../../../../apps/web/public/data/damascus-rif-union.geojson", import.meta.url),
    "utf8",
  ),
) as { features: { geometry: { coordinates: number[][][] } }[] };
const [outer, ...holes] = union.features[0]!.geometry.coordinates;

function inRing([x, y]: number[], ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi! > y! !== yj! > y! && x! < ((xj! - xi!) * (y! - yi!)) / (yj! - yi!) + xi!)
      inside = !inside;
  }
  return inside;
}
const inRegion = (p: number[]) => inRing(p, outer!) && !holes.some((h) => inRing(p, h));
/** Every [lon, lat] pair anywhere in a value. */
function positions(value: unknown): number[][] {
  if (Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === "number"))
    return [value as number[]];
  if (value && typeof value === "object") return Object.values(value).flatMap(positions);
  return [];
}

const parse = <T extends z.ZodType>(schema: T, rows: unknown[]) => rows.map((r) => schema.parse(r));
const parcels = parse(parcelSchema, parcelsFile.parcels);
const parties = parse(partySchema, partiesFile.parties);
const rights = parse(rightSchema, rightsFile.rights);
const units = parse(buildingUnitSchema, unitsFile.units);
const listings = parse(listingSchema, listingsFile.listings);
const projects = parse(projectSchema, projectsFile.projects);
const projectUnits = parse(projectUnitSchema, projectsFile.projectUnits);
const users = parse(userSchema, peopleFile.users);
const agencies = parse(agencySchema, peopleFile.agencies);
const invitations = parse(invitationSchema, peopleFile.invitations);
const accessRequests = parse(accessRequestSchema, peopleFile.accessRequests);

describe("sample fixtures", () => {
  const files = [
    parcelsFile,
    partiesFile,
    rightsFile,
    unitsFile,
    listingsFile,
    projectsFile,
    peopleFile,
  ];

  it("are marked as sample data", () => {
    for (const file of files) {
      expect(file.sample).toBe(true);
      expect(file.notice).toMatch(/sample data/i);
    }
  });

  it("use fictional names only", () => {
    for (const party of parties) expect(party.name.en).toMatch(/^Sample /);
    for (const agency of agencies) expect(agency.name.en).toMatch(/^Sample /);
    for (const user of users) expect(user.displayName).toMatch(/^Sample /);
    for (const listing of listings) expect(listing.contact.name).toMatch(/^Sample /);
    for (const invitation of invitations) expect(invitation.email).toMatch(/@example\.org$/);
    for (const request of accessRequests) expect(request.displayName).toMatch(/^Sample /);
  });

  it("lie inside Damascus and Rif Dimashq", () => {
    const all = files.flatMap(positions);
    expect(all.length).toBeGreaterThan(50);
    for (const position of all) expect(inRegion(position), position.join(",")).toBe(true);
  });

  it("reference records that exist", () => {
    const ids = (rows: { id: string }[]) => new Set(rows.map((r) => r.id));
    const [parcelIds, partyIds, unitIds, projectIds, userIds, agencyIds] = [
      ids(parcels),
      ids(parties),
      ids(units),
      ids(projects),
      ids(users),
      ids(agencies),
    ];
    for (const right of rights) {
      expect(parcelIds.has(right.parcelId)).toBe(true);
      expect(partyIds.has(right.partyId)).toBe(true);
      if (right.unitId) expect(unitIds.has(right.unitId)).toBe(true);
    }
    for (const unit of units) if (unit.parcelId) expect(parcelIds.has(unit.parcelId)).toBe(true);
    for (const unit of projectUnits) expect(projectIds.has(unit.projectId)).toBe(true);
    for (const listing of listings) {
      expect(userIds.has(listing.authorId)).toBe(true);
      if (listing.parcelId) expect(parcelIds.has(listing.parcelId)).toBe(true);
      if (listing.unitId) expect(unitIds.has(listing.unitId)).toBe(true);
      if (listing.projectId) expect(projectIds.has(listing.projectId)).toBe(true);
      if (listing.agencyId) expect(agencyIds.has(listing.agencyId)).toBe(true);
      if (listing.ownerPartyId) {
        const party = parties.find((p) => p.id === listing.ownerPartyId);
        expect(party?.kind).toBe(
          OWNER_PARTY_KINDS[listing.ownerKind as keyof typeof OWNER_PARTY_KINDS],
        );
      }
    }
  });

  it("use catalog codes and keep shares within 2400", () => {
    for (const listing of listings) {
      expect(subtypesOf(catalogSeed, listing.category)).toContain(listing.subtype);
      for (const amenity of listing.amenities)
        expect(isCatalogCode(catalogSeed, "amenity", amenity)).toBe(true);
      if (listing.titleDocument)
        expect(isCatalogCode(catalogSeed, "title_document", listing.titleDocument)).toBe(true);
      if (listing.investmentForm)
        expect(isCatalogCode(catalogSeed, "investment_form", listing.investmentForm)).toBe(true);
    }
    for (const parcel of parcels) {
      if (parcel.landUse) expect(isCatalogCode(catalogSeed, "land_use", parcel.landUse)).toBe(true);
      if (parcel.zoning) expect(isCatalogCode(catalogSeed, "zoning", parcel.zoning)).toBe(true);
    }
    for (const total of ownershipShares(rights, "2026-10-27").values())
      expect(total).toBeLessThanOrEqual(SHARES_TOTAL);
  });

  it("cover every category, deal type, owner kind used and most listing statuses", () => {
    expect(new Set(listings.map((l) => l.category)).size).toBe(LISTING_CATEGORIES.length);
    expect(new Set(listings.map((l) => l.dealType)).size).toBe(DEAL_TYPES.length);
    expect(new Set(listings.map((l) => l.offerMethod))).toEqual(new Set(OFFER_METHODS));
    expect(new Set(listings.map((l) => l.ownerKind))).toEqual(
      new Set(["private", "state", "waqf"]),
    );
    expect(new Set(listings.map((l) => l.status)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(users.map((u) => u.role)).size).toBe(7);
    expect(invitations.length).toBeGreaterThanOrEqual(1);
    expect(accessRequests.length).toBeGreaterThanOrEqual(1);
  });
});
