import { describe, expect, it } from "vitest";
import { identify, type Hit } from "./identify";

const tiles = (sourceLayer: string, properties: Record<string, unknown>): Hit => ({
  source: "openmaptiles",
  sourceLayer,
  properties,
});

describe("identify", () => {
  it("prefers a named point of interest over the building and road under it", () => {
    const hits = [
      tiles("building", { source: "microsoft" }),
      tiles("transportation", { class: "primary" }),
      tiles("poi", { class: "place_of_worship", subclass: "place_of_worship", name: "جامع" }),
    ];
    expect(identify(hits, "ar")).toEqual({
      name: "جامع",
      kinds: ["place_of_worship", "poi"],
      source: "osm",
    });
  });

  it("names the interface language first and keeps the road number", () => {
    const road = tiles("transportation_name", {
      class: "motorway",
      name: "أوتوستراد",
      "name:en": "Highway",
      ref: "M5",
    });
    expect(identify([road], "en")).toMatchObject({ name: "Highway", ref: "M5" });
    expect(identify([road], "ar")).toMatchObject({ name: "أوتوستراد" });
  });

  it("tells AI-detected buildings from OpenStreetMap ones", () => {
    expect(identify([tiles("building", { source: "microsoft" })], "ar")?.source).toBe("ai");
    expect(identify([tiles("building", {})], "ar")?.source).toBe("osm");
  });

  it("describes gazetteer names, OCHA areas and land cover by their own sources", () => {
    expect(
      identify([{ source: "gazetteer", properties: { kind: "terrain", "name:en": "Hill" } }], "en"),
    ).toEqual({ name: "Hill", kinds: ["terrain"], source: "geonames" });
    expect(
      identify([{ source: "admin-labels", properties: { level: "district" } }], "en"),
    ).toMatchObject({ kinds: ["district"], source: "ocha" });
    expect(identify([{ source: "landcover-baseline", properties: { class: 40 } }], "en")).toEqual({
      kinds: ["cropland"],
      source: "worldcover",
    });
  });

  it("names Overture businesses with their kind and source", () => {
    const business = {
      source: "businesses",
      properties: { kind: "hotel", name: "فندق", "name:ar": "فندق", "name:en": "Hotel" },
    };
    expect(identify([business, tiles("building", {})], "en")).toEqual({
      name: "Hotel",
      kinds: ["hotel"],
      source: "overture",
    });
  });

  it("ignores the map's own layers, masks and boundaries", () => {
    expect(
      identify(
        [
          { source: "shared-map-features", properties: { name: "Mine" } },
          { source: "region-mask", properties: {} },
          { source: "governorates", properties: {} },
        ],
        "ar",
      ),
    ).toBeNull();
  });
});
