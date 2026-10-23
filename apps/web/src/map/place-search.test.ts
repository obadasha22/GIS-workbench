/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLACE_KINDS } from "@damascus/shared";
import { REGION_BBOX } from "./spatial";
import { inLanguage, parseCoordinates, preparePlaceIndex, searchPlaces } from "./place-search";

const file = JSON.parse(
  readFileSync(new URL("../../public/data/search-index.json", import.meta.url), "utf8"),
);
const index = preparePlaceIndex(file);
const centre: [number, number] = [36.29, 33.51];
const search = (query: string, language = "ar") =>
  searchPlaces(index, query, { language, near: centre });

describe("place search over the committed index", () => {
  it("holds valid places inside the region", () => {
    const [west, south, east, north] = REGION_BBOX;
    expect(index.places.length).toBeGreaterThan(8000);
    for (const place of file.places) {
      expect(PLACE_KINDS).toContain(place.k);
      expect(place.ar ?? place.en).toBeTruthy();
      const [lon, lat] = place.p;
      expect(lon >= west && lon <= east && lat >= south && lat <= north).toBe(true);
    }
  });

  it("finds Arabic names with or without the article and generic words", () => {
    expect(search("المزة")[0]).toMatchObject({ name: "المزة", otherName: "Al Mazzeh" });
    expect(search("مزه")[0]?.name).toBe("المزة");
    expect(search("حي الميدان")[0]?.name).toBe("الميدان");
    expect(search("باب توما")[0]).toMatchObject({
      kind: "neighbourhood",
      pcode: expect.any(String),
    });
  });

  it("lists a town before the units and facilities named after it", () => {
    const douma = search("دوما");
    expect(douma[0]).toMatchObject({ name: "دوما", kind: "city" });
    expect(douma.find((p) => p.kind === "district")).toMatchObject({
      name: "منطقة دوما",
      pcode: "SY0302",
      bbox: expect.any(Array),
    });
    expect(search("دمشق")[0]).toMatchObject({ kind: "governorate", pcode: "SY01" });
  });

  it("treats مشفى and مستشفى alike", () => {
    expect(search("مشفى المواساة")[0]).toMatchObject({ kind: "hospital" });
    expect(search("مشفى المواساة")[0]?.name).toContain("المواساة");
  });

  it("matches transliterations in English", () => {
    expect(search("Saydnaya", "en")[0]).toMatchObject({ kind: "town", name: "Sidnaya" });
    expect(search("Maaloula", "en")[0]).toMatchObject({ kind: "village", name: "Ma'loula" });
    expect(search("Qudsaya", "en")[0]).toMatchObject({ kind: "town" });
    // The neighbourhood, then shops named after it; never a look-alike such as Batmi.
    const babTouma = search("Bab Touma", "en");
    expect(babTouma[0]).toMatchObject({ name: "Bab Touma", kind: "neighbourhood" });
    for (const place of babTouma) expect(place.name).toMatch(/bab ?to?u?ma/i);
  });

  it("finds businesses, OSM's first and Overture's where OSM has none", () => {
    expect(search("Four Seasons", "en")[0]).toMatchObject({ kind: "hotel", source: "osm" });
    // Overture's "فندق شيراتون - دمشق" merged into the OSM hotel instead of listing twice.
    const sheraton = search("فندق شيراتون");
    expect(sheraton[0]).toMatchObject({ kind: "hotel", source: "osm", name: "فندق شيراتون" });
    expect(sheraton.filter((p) => p.name.includes("دمشق"))).toEqual([]);
    expect(search("Casa De Lena", "en")[0]).toMatchObject({
      kind: "restaurant",
      source: "overture",
      otherName: "بيت الحطب",
    });
    // A business named after a town never comes before the town.
    expect(search("جرمانا")[0]?.kind).not.toBe("shop");
  });

  it("does not return look-alikes with other letters", () => {
    expect(search("بردى").map((p) => p.name)).not.toContain("يبرود");
  });

  it("shows the interface language and context", () => {
    const [arabic] = search("جرمانا");
    const [english] = search("جرمانا", "en");
    expect(arabic).toMatchObject({ name: "جرمانا", otherName: "Jaramana" });
    expect(arabic?.context).toContain("ناحية جرمانا");
    expect(english).toMatchObject({ name: "Jaramana", otherName: "جرمانا" });
    expect(english?.context).toContain("Jaramana Sub-district");
    // A shown result is renamed when the interface language changes.
    expect(inLanguage(arabic!, "en")).toEqual(english);
    expect(inLanguage(english!, "ar")).toEqual(arabic);
  });

  it("returns nothing for an empty or article-only query", () => {
    expect(search("")).toEqual([]);
    expect(search("ال")).toEqual([]);
  });
});

describe("typed coordinates", () => {
  it("reads either order, Arabic digits and separators", () => {
    expect(parseCoordinates("33.5138, 36.298")).toEqual([36.298, 33.5138]);
    expect(parseCoordinates("36.298, 33.5138")).toEqual([36.298, 33.5138]);
    expect(parseCoordinates("٣٣٫٥١٣٨، ٣٦٫٢٩٨")).toEqual([36.298, 33.5138]);
    expect(parseCoordinates("33.5138° 36.298°")).toEqual([36.298, 33.5138]);
    // Outside the region the usual latitude-first order applies.
    expect(parseCoordinates("34.7268, 36.7134")).toEqual([36.7134, 34.7268]);
  });

  it("ignores names and incomplete input", () => {
    expect(parseCoordinates("المزة")).toBeNull();
    expect(parseCoordinates("33.5")).toBeNull();
    expect(parseCoordinates("33.5, 36.2, 1")).toBeNull();
    expect(parseCoordinates("200, 300")).toBeNull();
  });
});
