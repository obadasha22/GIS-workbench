import { describe, expect, it } from "vitest";
import {
  AVAILABILITY,
  DEAL_TYPES,
  LEGAL_CLASSES,
  LISTING_CATEGORIES,
  OFFER_METHODS,
  OWNER_KINDS,
  PARTY_KINDS,
  RIGHT_TYPES,
} from "../realestate";
import { catalogSeed } from "./seed";
import {
  type CatalogEntry,
  CATALOG_LISTS,
  catalogCodes,
  catalogLabel,
  catalogSchema,
  isCatalogCode,
  subtypesOf,
} from "./schema";
import { isLadmValue, isLbcsValue, isResoValue } from "./standards";

describe("catalog", () => {
  it("validates the seed", () => {
    expect(catalogSchema.safeParse(catalogSeed).success).toBe(true);
  });

  it("labels exactly the codes the contract fixes", () => {
    const fixed = {
      listing_category: LISTING_CATEGORIES,
      deal_type: DEAL_TYPES,
      offer_method: OFFER_METHODS,
      availability: AVAILABILITY,
      owner_kind: OWNER_KINDS,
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

  it("maps only to known standard values", () => {
    const bad: string[] = [];
    for (const list of CATALOG_LISTS)
      for (const { code, standards } of catalogSeed.lists[list] as CatalogEntry[]) {
        if (!standards) continue;
        const { ladm, lbcs, reso } = standards;
        if (ladm !== undefined && !isLadmValue(ladm)) bad.push(`${list}.${code} ladm ${ladm}`);
        if (lbcs !== undefined && !isLbcsValue(lbcs)) bad.push(`${list}.${code} lbcs ${lbcs}`);
        if (reso !== undefined && !isResoValue(reso)) bad.push(`${list}.${code} reso ${reso}`);
      }
    expect(bad).toEqual([]);
  });

  it("maps the legal classes, rights and party kinds", () => {
    const lists = ["legal_class", "right_type", "party_kind", "listing_category"] as const;
    const mapped = (list: (typeof lists)[number]) =>
      catalogSeed.lists[list].filter((entry) => "standards" in entry).length /
      catalogSeed.lists[list].length;
    // Every party kind and listing category has a mapping; legal classes and rights all but
    // the ones no standard covers (documented in docs/research/standards-mapping.md).
    expect(mapped("party_kind")).toBe(1);
    expect(mapped("listing_category")).toBe(1);
    expect(mapped("legal_class")).toBe(1);
    expect(mapped("right_type")).toBeGreaterThanOrEqual(0.8);
  });

  it("checks standard value formats", () => {
    expect(isLbcsValue("function:1000")).toBe(true);
    expect(isLbcsValue("function:1234")).toBe(false);
    expect(isLbcsValue("colour:1000")).toBe(false);
    expect(isLbcsValue("function:100")).toBe(false);
    expect(isLadmValue("LA_RightType.ownership")).toBe(true);
    expect(isLadmValue("LA_RightType.owner")).toBe(false);
    expect(isResoValue("PropertySubType.Apartment")).toBe(true);
    expect(isResoValue("PropertySubType.Castle")).toBe(false);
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
