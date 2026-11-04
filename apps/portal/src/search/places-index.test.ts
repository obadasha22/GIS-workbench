/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUSINESS_KINDS, preparePlaceIndex, searchPlaces, UNION_BBOX } from "@damascus/shared";
import ar from "../i18n/locales/ar.json";
import en from "../i18n/locales/en.json";

// The members map's index (scripts/basemap/places-index.mjs), served from the back office's
// public folder.
const file = JSON.parse(
  readFileSync(new URL("../../../web/public/data/places-index.json", import.meta.url), "utf8"),
);
const index = preparePlaceIndex(file);
const near: [number, number] = [36.29, 33.51];
const search = (query: string, language = "ar") =>
  searchPlaces(index, query, { language, near, limit: 6 });

describe("the members map's place index", () => {
  it("holds places, not businesses, inside the region, each with a kind label", () => {
    const [west, south, east, north] = UNION_BBOX;
    expect(index.places.length).toBeGreaterThan(5000);
    for (const place of file.places) {
      expect(BUSINESS_KINDS.has(place.k)).toBe(false);
      expect(ar.places.kinds).toHaveProperty(place.k);
      expect(en.places.kinds).toHaveProperty(place.k);
      const [lon, lat] = place.p;
      expect(lon >= west && lon <= east && lat >= south && lat <= north).toBe(true);
      if (place.c !== undefined) expect(file.contexts[place.c]).toBeDefined();
    }
  });

  it("stays small enough to load on the first focus of the search box", () => {
    expect(JSON.stringify(file).length).toBeLessThan(1_000_000);
  });

  it("finds Jaramana and Mezzeh, with the OCHA areas the search can filter by", () => {
    const names = (query: string, language = "ar") =>
      search(query, language).map((place) => place.name);
    expect(search("جرمانا")[0]).toMatchObject({ name: "جرمانا", kind: "city" });
    expect(search("Jaramana", "en")[0]).toMatchObject({ name: "Jaramana", kind: "city" });
    expect(names("جرمانا")).toContain("ناحية جرمانا");
    expect(names("المزة")).toContain("المزة");
    const area = search("جرمانا").find((place) => place.name === "ناحية جرمانا");
    expect(area).toMatchObject({ pcode: "SY030103", kind: "subdistrict" });
    expect(area?.bbox).toHaveLength(4);
    const quarter = search("المزة القديمة")[0];
    expect(quarter).toMatchObject({ pcode: "N0056", kind: "neighbourhood" });
  });

  it("leaves out Overture business pages", () => {
    expect(file.places.some((place: { s: string }) => place.s === "overture")).toBe(false);
  });
});
