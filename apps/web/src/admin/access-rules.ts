import {
  catalogCodes,
  DEAL_TYPES,
  normalizeAccess,
  subtypesOf,
  typeAllowed,
  type AccessOverrides,
  type AccessRules,
  type Catalog,
  type DealType,
} from "@damascus/shared";

// The access editor works on plain ticks (one per property type, or per category without
// types) and turns them back into the shortest rules: a whole category, a category less a few
// types, or single types by name.

/** `category/subtype`, or `category/` for a category without types. */
export const typeKey = (category: string, subtype: string | null) => `${category}/${subtype ?? ""}`;

export function ticksFromRules(rules: AccessRules, catalog: Catalog): Set<string> {
  const ticks = new Set<string>();
  for (const category of catalogCodes(catalog, "listing_category")) {
    const subtypes = subtypesOf(catalog, category);
    if (subtypes.length === 0) {
      if (typeAllowed(rules, category, null)) ticks.add(typeKey(category, null));
      continue;
    }
    for (const subtype of subtypes)
      if (typeAllowed(rules, category, subtype)) ticks.add(typeKey(category, subtype));
  }
  return ticks;
}

/** The type fields of the rules for the ticks; every category ticked becomes "all". */
export function typeRulesFromTicks(
  ticks: ReadonlySet<string>,
  catalog: Catalog,
): Pick<AccessRules, "categories" | "subtypes" | "blockedSubtypes"> {
  const all = catalogCodes(catalog, "listing_category");
  const categories: string[] = [];
  const subtypes: string[] = [];
  const blockedSubtypes: string[] = [];
  for (const category of all) {
    const types = subtypesOf(catalog, category);
    if (types.length === 0) {
      if (ticks.has(typeKey(category, null))) categories.push(category);
      continue;
    }
    const on = types.filter((subtype) => ticks.has(typeKey(category, subtype)));
    if (on.length === 0) continue;
    // Most types on: the category less the others, so new types join; else the types by name.
    if (on.length * 2 >= types.length) {
      categories.push(category);
      blockedSubtypes.push(...types.filter((subtype) => !on.includes(subtype)));
    } else subtypes.push(...on);
  }
  return {
    categories: categories.length === all.length ? "all" : categories,
    subtypes,
    blockedSubtypes,
  };
}

export const dealTicks = (rules: AccessRules) =>
  new Set<DealType>(rules.dealTypes === "all" ? DEAL_TYPES : rules.dealTypes);

export const dealRulesFromTicks = (ticks: ReadonlySet<DealType>): AccessRules["dealTypes"] =>
  DEAL_TYPES.every((deal) => ticks.has(deal)) ? "all" : DEAL_TYPES.filter((d) => ticks.has(d));

/** The fields one person's rules change from their package; null when none do. */
export function overridesFrom(base: AccessRules, edited: AccessRules): AccessOverrides | null {
  const a = normalizeAccess(base);
  const b = normalizeAccess(edited);
  const changed = Object.fromEntries(
    (Object.keys(b) as (keyof AccessRules)[])
      .filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]))
      .map((key) => [key, b[key]]),
  ) as AccessOverrides;
  return Object.keys(changed).length ? changed : null;
}

/** Ticked types out of all, for the summary line. */
export function typeCount(rules: AccessRules, catalog: Catalog) {
  const total = catalogCodes(catalog, "listing_category").reduce(
    (n, category) => n + Math.max(1, subtypesOf(catalog, category).length),
    0,
  );
  return { on: ticksFromRules(rules, catalog).size, total };
}
