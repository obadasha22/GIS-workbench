import { describe, expect, it } from "vitest";
import { catalogSeed, FULL_ACCESS, listingVisible, subtypesOf } from "@damascus/shared";
import {
  dealRulesFromTicks,
  dealTicks,
  overridesFrom,
  ticksFromRules,
  typeKey,
  typeRulesFromTicks,
} from "./access-rules";

describe("access editor ticks", () => {
  it("round-trips full access", () => {
    const ticks = ticksFromRules(FULL_ACCESS, catalogSeed);
    expect(typeRulesFromTicks(ticks, catalogSeed)).toEqual({
      categories: "all",
      subtypes: [],
      blockedSubtypes: [],
    });
    expect(dealRulesFromTicks(dealTicks(FULL_ACCESS))).toBe("all");
  });

  it("keeps a category less one type, and a lone type by name", () => {
    const residential = subtypesOf(catalogSeed, "residential");
    const commercial = subtypesOf(catalogSeed, "commercial");
    const ticks = new Set([
      ...residential.slice(1).map((s) => typeKey("residential", s)),
      typeKey("commercial", commercial[0]!),
    ]);
    const rules = typeRulesFromTicks(ticks, catalogSeed);
    expect(rules.categories).toEqual(["residential"]);
    expect(rules.blockedSubtypes).toEqual([residential[0]]);
    expect(rules.subtypes).toEqual([commercial[0]]);
    const full = { ...FULL_ACCESS, ...rules };
    // The same listings are visible as the ticks say.
    for (const subtype of residential)
      expect(listingVisible(full, { category: "residential", subtype, dealType: "sale" })).toBe(
        subtype !== residential[0],
      );
    expect(ticksFromRules(full, catalogSeed)).toEqual(ticks);
  });

  it("lists only the fields a person's tweak changes", () => {
    const base = { ...FULL_ACCESS, prices: false, dealTypes: ["sale" as const] };
    expect(overridesFrom(base, base)).toBeNull();
    expect(overridesFrom(base, { ...base, prices: true, dealTypes: ["sale"] })).toEqual({
      prices: true,
    });
  });
});
