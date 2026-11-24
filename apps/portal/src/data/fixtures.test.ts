import {
  listingPinsSchema,
  listingShapesSchema,
  listingPublicSchema,
  listingSearchQuerySchema,
  listingSearchResultSchema,
  type ListingSearchQueryInput,
} from "@damascus/shared";
import { describe, expect, it } from "vitest";
import { deadlineSoon } from "../search/Filters";
import { buildRows, pinRows, priceEdges, publicListing, searchRows, shapeRows } from "./fixtures";
import { filterKey, queryFromSearch, searchFromQuery } from ".";

const rows = buildRows();
const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const search = (input: ListingSearchQueryInput = {}) =>
  listingSearchResultSchema.parse(searchRows(rows, listingSearchQuerySchema.parse(input)));
const ids = (input: ListingSearchQueryInput = {}) =>
  search(input).items.map((item) => Number(item.id.slice(-3)));

describe("sample search", () => {
  it("lists only active and under-offer listings, in the contract's shape", () => {
    const result = search();
    expect(result.total).toBe(6);
    expect(ids()).not.toContain(505);
    expect(ids()).not.toContain(508);
  });

  it("counts every facet option without its own filter", () => {
    const result = search({ dealType: ["rent"] });
    expect(result.total).toBe(2);
    expect(result.facets.dealType).toEqual({ sale: 2, rent: 2, investment: 1, project: 1 });
    expect(result.facets.category).toEqual({ residential: 1, commercial: 1 });
  });

  it("filters and counts by area, with sub-districts holding their codes", () => {
    expect(ids({ adminArea: ["SY0301"] })).toEqual([502, 503]);
    expect(search().facets.adminArea["N0064"]).toBe(1);
  });

  it("filters price in the query currency, rent per month", () => {
    // 502 rents for 2,500,000 SYP a month: about 192 USD.
    expect(ids({ dealType: ["rent"], priceMax: 200 })).toEqual([502]);
    expect(ids({ dealType: ["rent"], currency: "SYP", priceMax: 2_500_000 })).toEqual([502]);
    // Price on request (506) matches no price filter.
    expect(ids({ priceMin: 0 })).not.toContain(506);
  });

  it("makes price buckets in the query currency", () => {
    const sale = listingSearchQuerySchema.parse({});
    expect(priceEdges(sale).slice(0, 3)).toEqual([0, 10_000, 25_000]);
    const syp = listingSearchQuerySchema.parse({ currency: "SYP", dealType: ["rent"] });
    expect(priceEdges(syp).slice(0, 3)).toEqual([0, 1_300_000, 3_300_000]);
    const buckets = search().facets.price;
    expect(buckets.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(5);
  });

  it("filters rooms, area and text", () => {
    expect(ids({ roomsMin: 3, roomsMax: 3 })).toEqual([501]);
    expect(search().facets.rooms).toEqual({ "2": 1, "3": 1 });
    expect(ids({ areaMin: 1_000 })).toEqual([503, 506]);
    expect(ids({ q: "المزة" })).toEqual([501]);
  });

  it("sorts with prices on request last and pages", () => {
    expect(ids({ sort: "price_asc" }).at(-1)).toBe(506);
    expect(ids({ sort: "price_desc" })[0]).toBe(501);
    const second = search({ pageSize: 4, page: 2 });
    expect(second.items).toHaveLength(2);
    expect(second.total).toBe(6);
  });

  it("shows approximate listings on the grid, never the exact point", () => {
    const item = search({ q: "الغوطة" }).items[0]!;
    expect(item.locationPrecision).toBe("approximate");
    expect(item.location.coordinates).toEqual([36.405, 33.543]);
  });
});

describe("sample pins and listing page", () => {
  it("returns light pins for every matching listing", () => {
    const pins = listingPinsSchema.parse(pinRows(rows, listingSearchQuerySchema.parse({})));
    expect(pins.pins).toHaveLength(6);
    expect(pins.truncated).toBe(false);
  });

  it("builds the public listing without the contact phone", () => {
    const listing = listingPublicSchema.parse(publicListing(rows, id(501)));
    expect(listing.contactName).toBeTruthy();
    expect(JSON.stringify(listing)).not.toContain("+963");
    expect(listing.agency?.verified).toBe(true);
  });

  it("hides the parcel of an approximate listing and unpublished listings", () => {
    expect(publicListing(rows, id(503))?.parcel).toBeNull();
    expect(publicListing(rows, id(504))?.parcel?.legalClass).toBe("mulk");
    expect(publicListing(rows, id(505))).toBeNull();
  });
});

describe("sample outlines", () => {
  const shapes = (input: ListingSearchQueryInput = {}) =>
    listingShapesSchema.parse(shapeRows(rows, listingSearchQuerySchema.parse(input))).shapes;

  it("outlines exact listings with a published parcel, matching the pins' parcel ids", () => {
    const all = shapes();
    const pins = pinRows(rows, listingSearchQuerySchema.parse({})).pins;
    expect(all.length).toBeGreaterThan(0);
    for (const shape of all) {
      const pin = pins.find((p) => p.id === shape.listingId)!;
      expect(pin.parcelId).toBe(shape.parcelId);
      expect(pin.ownerKind).toBe(shape.ownerKind);
    }
    expect(pins.filter((p) => p.parcelId !== null)).toHaveLength(all.length);
  });

  it("follows the filters", () => {
    const kind = shapes()[0]!.ownerKind;
    const only = shapes({ ownerKind: [kind] });
    expect(only.length).toBeGreaterThan(0);
    expect(only.every((shape) => shape.ownerKind === kind)).toBe(true);
  });
});

describe("closes soon", () => {
  it("looks 30 days ahead", () => {
    expect(deadlineSoon(new Date("2026-11-01T10:00:00Z"))).toBe("2026-12-01");
  });
});

describe("search URL", () => {
  it("round-trips the canonical form and drops invalid searches", () => {
    const query = queryFromSearch("?dealType=sale&roomsMin=2");
    expect(searchFromQuery(query)).toBe("?dealType=sale&roomsMin=2");
    expect(queryFromSearch("?roomsMin=5&roomsMax=1")).toEqual(listingSearchQuerySchema.parse({}));
  });

  it("keys pins on the filters only", () => {
    const a = queryFromSearch("?dealType=sale&sort=price_asc&page=2");
    const b = queryFromSearch("?dealType=sale");
    expect(filterKey(a)).toBe(filterKey(b));
  });
});

describe("sample published layers and basemap overrides", () => {
  it("keeps demo published layers, groups, and basemap overrides valid against shared schemas", async () => {
    const { publishedLayersSchema, publishedBasemapOverrideSchema } = await import(
      "@damascus/shared"
    );
    const { fixtureData } = await import("./fixtures");
    const data = fixtureData();
    const layersRes = publishedLayersSchema.parse(await data.publishedLayers());
    expect(layersRes.groups.length).toBeGreaterThan(0);
    expect(layersRes.layers.length).toBeGreaterThanOrEqual(3);
    const overrides = publishedBasemapOverrideSchema.array().parse(await data.basemapOverrides());
    expect(overrides.some((o) => o.kind === "hide_building")).toBe(true);
    expect(overrides.some((o) => o.kind === "clear_zone")).toBe(true);
    expect(JSON.stringify(overrides)).not.toContain("reason");
  });
});
