import { describe, expect, it } from "vitest";
import {
  DEAL_TYPES,
  LEGAL_CLASSES,
  LISTING_CATEGORIES,
  PARTY_KINDS,
  RIGHT_TYPES,
} from "../realestate";
import { catalogSeed } from "./seed";
import { catalogCodes, catalogLabel, catalogSchema, isCatalogCode, subtypesOf } from "./schema";

describe("catalog", () => {
  it("validates the seed", () => {
    expect(catalogSchema.safeParse(catalogSeed).success).toBe(true);
  });

  it("labels exactly the codes the contract fixes", () => {
    const fixed = {
      listing_category: LISTING_CATEGORIES,
      deal_type: DEAL_TYPES,
      legal_class: LEGAL_CLASSES,
      party_kind: PARTY_KINDS,
      right_type: RIGHT_TYPES,
    } as const;
    for (const [list, codes] of Object.entries(fixed))
      expect(catalogCodes(catalogSeed, list as keyof typeof fixed)).toEqual([...codes]);
  });

  it("gives Arabic and English labels and subtypes per category", () => {
    expect(catalogLabel(catalogSeed, "legal_class", "matruka_murfaqa", "ar")).toBe("متروكة مرفقة");
    expect(catalogLabel(catalogSeed, "listing_category", "residential", "en")).toBe("Residential");
    expect(catalogLabel(catalogSeed, "amenity", "missing", "ar")).toBeUndefined();
    for (const category of LISTING_CATEGORIES)
      expect(subtypesOf(catalogSeed, category).length).toBeGreaterThan(0);
  });

  it("hides deprecated codes from new records", () => {
    const catalog = catalogSchema.parse({
      ...catalogSeed,
      lists: {
        ...catalogSeed.lists,
        amenity: [
          ...catalogSeed.lists.amenity,
          { code: "old", label: { ar: "قديم", en: "Old" }, deprecated: true },
        ],
      },
    });
    expect(isCatalogCode(catalog, "amenity", "old")).toBe(false);
    expect(catalogCodes(catalog, "amenity", true)).toContain("old");
  });

  it("rejects duplicate codes, subtypes without a category and bad codes", () => {
    const withLists = (lists: Record<string, unknown>) => ({
      ...catalogSeed,
      lists: { ...catalogSeed.lists, ...lists },
    });
    const dup = catalogSeed.lists.amenity[0]!;
    for (const catalog of [
      withLists({ amenity: [...catalogSeed.lists.amenity, dup] }),
      withLists({
        listing_subtype: [{ code: "tent", parent: "camping", label: { ar: "خيمة", en: "Tent" } }],
      }),
      withLists({ zoning: [{ code: "Bad-Code", label: { ar: "س", en: "x" } }] }),
      withLists({ zoning: [{ code: "zone", label: { ar: "س" } }] }),
    ])
      expect(catalogSchema.safeParse(catalog).success).toBe(false);
  });
});
