import { describe, expect, it } from "vitest";
import {
  type AccessRules,
  accessOverridesSchema,
  accessRulesSchema,
  categoryShown,
  effectiveAccess,
  FULL_ACCESS,
  isFullAccess,
  layerAllowed,
  listingVisible,
  normalizeAccess,
  userAccessInputSchema,
} from "./access-package";

const homes: AccessRules = {
  categories: ["residential"],
  subtypes: ["farm"],
  blockedSubtypes: ["villa"],
  dealTypes: ["sale"],
  teamLayers: [],
  contact: false,
  prices: false,
};

describe("client access rules (migration 011)", () => {
  it("parses full access and refuses unknown fields and bad codes", () => {
    expect(accessRulesSchema.parse(FULL_ACCESS)).toEqual(FULL_ACCESS);
    expect(accessRulesSchema.safeParse({ ...FULL_ACCESS, areas: "all" }).success).toBe(false);
    expect(accessRulesSchema.safeParse({ ...FULL_ACCESS, categories: ["Homes!"] }).success).toBe(
      false,
    );
    expect(accessRulesSchema.safeParse({ ...FULL_ACCESS, dealTypes: ["gift"] }).success).toBe(
      false,
    );
    expect(accessOverridesSchema.parse({ prices: true })).toEqual({ prices: true });
  });

  it("allows a type through its category unless blocked, or by name", () => {
    const at = (category: string, subtype: string | null, dealType = "sale") =>
      listingVisible(homes, { category, subtype, dealType });
    expect(at("residential", "apartment")).toBe(true);
    expect(at("residential", null)).toBe(true);
    expect(at("residential", "villa")).toBe(false);
    expect(at("land_agricultural", "farm")).toBe(true);
    expect(at("land_agricultural", "orchard")).toBe(false);
    expect(at("residential", "apartment", "rent")).toBe(false);
  });

  it("blocks a type even when every category is allowed", () => {
    const rules = { ...FULL_ACCESS, blockedSubtypes: ["villa"] };
    expect(
      listingVisible(rules, { category: "residential", subtype: "villa", dealType: "sale" }),
    ).toBe(false);
    expect(isFullAccess(rules)).toBe(false);
    expect(isFullAccess(FULL_ACCESS)).toBe(true);
  });

  it("offers a category chip only when one of its types is visible", () => {
    expect(categoryShown(homes, "residential", ["apartment", "villa"])).toBe(true);
    expect(categoryShown(homes, "residential", ["villa"])).toBe(false);
    expect(categoryShown(homes, "land_agricultural", ["orchard", "farm"])).toBe(true);
    expect(categoryShown(homes, "commercial", ["shop"])).toBe(false);
    expect(categoryShown(homes, "residential", [])).toBe(true);
  });

  it("applies overrides field by field, and the default after the end date", () => {
    const user = {
      packageRules: homes,
      overrides: { prices: true, dealTypes: ["rent" as const] },
      until: "2026-12-31",
    };
    const now = effectiveAccess(user, FULL_ACCESS, "2026-11-04");
    expect(now.prices).toBe(true);
    expect(now.dealTypes).toEqual(["rent"]);
    expect(now.categories).toEqual(["residential"]);
    expect(effectiveAccess(user, FULL_ACCESS, "2026-12-31").prices).toBe(true);
    expect(effectiveAccess(user, FULL_ACCESS, "2027-01-01")).toEqual(FULL_ACCESS);
    expect(
      effectiveAccess({ ...user, packageRules: null, overrides: null }, null, "2026-11-04"),
    ).toEqual(FULL_ACCESS);
  });

  it("normalizes lists so equal rules compare equal", () => {
    const a = normalizeAccess({
      ...homes,
      categories: ["residential", "commercial", "residential"],
    });
    const b = normalizeAccess({ ...homes, categories: ["commercial", "residential"] });
    expect(a).toEqual(b);
    expect(layerAllowed(homes, "8f1c3b7e-9a2d-4c5e-8b1a-1f2e3d4c5b6a")).toBe(false);
    expect(layerAllowed(FULL_ACCESS, "8f1c3b7e-9a2d-4c5e-8b1a-1f2e3d4c5b6a")).toBe(true);
  });

  it("takes a null package as the default and needs a stored version", () => {
    const input = { packageId: null, overrides: null, until: null, version: 1 };
    expect(userAccessInputSchema.parse(input)).toEqual(input);
    expect(userAccessInputSchema.safeParse({ ...input, version: 0 }).success).toBe(false);
    expect(userAccessInputSchema.safeParse({ ...input, until: "31/12/2026" }).success).toBe(false);
  });
});
