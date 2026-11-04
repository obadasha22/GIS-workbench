import {
  accessRulesSchema,
  isFullAccess,
  normalizeAccess,
  type AccessRules,
  type ListingSearchQuery,
} from "@damascus/shared";
import type { Params } from "./sql";

// What a client (role member) may see (migration 011, docs/plans/client-access-plan.md). The
// rules come with the caller's user row, so they cost no extra query; null means unrestricted.

/**
 * The caller's effective rules from the user row `u`: their package (or the default) with their
 * overrides, or the default alone after their end date. Days are counted in Damascus.
 */
export const CLIENT_ACCESS_SQL = `CASE WHEN u.role <> 'member' THEN NULL ELSE (
    SELECT CASE
      WHEN u.access_until IS NOT NULL
        AND u.access_until < (now() AT TIME ZONE 'Asia/Damascus')::date THEN d.rules
      ELSE COALESCE(p.rules, d.rules) || COALESCE(u.access_overrides, '{}'::jsonb) END
    FROM (SELECT 1) one
    LEFT JOIN realestate.access_packages d ON d.is_default
    LEFT JOIN realestate.access_packages p ON p.id = u.package_id) END`;

/** Rules that cannot be read show nothing, rather than everything. */
export const NO_ACCESS: AccessRules = {
  categories: [],
  subtypes: [],
  blockedSubtypes: [],
  dealTypes: [],
  teamLayers: [],
  contact: false,
  prices: false,
};

/** The stored rules as the routes use them: null when the caller sees everything. */
export function clientAccess(role: string | null, raw: unknown): AccessRules | null {
  if (role !== "member" || raw === null || raw === undefined) return null;
  const rules = accessRulesSchema.safeParse(raw);
  if (!rules.success) {
    console.error("client_access_unreadable");
    return NO_ACCESS;
  }
  return isFullAccess(rules.data) ? null : normalizeAccess(rules.data);
}

/** A short hash of the rules, so clients with equal access share edge-cache entries. */
export async function accessKey(rules: AccessRules): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(normalizeAccess(rules)));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The listing filter in SQL for the listing row `l`; "true" when nothing is limited. */
export function accessWhere(rules: AccessRules | null, p: Params, l = "l"): string {
  if (!rules) return "true";
  const tests: string[] = [];
  if (rules.categories !== "all" || rules.blockedSubtypes.length > 0) {
    const category =
      rules.categories === "all"
        ? "true"
        : `${l}.category = ANY(${p.add(rules.categories)}::text[])`;
    const notBlocked = rules.blockedSubtypes.length
      ? `NOT (COALESCE(${l}.subtype, '') = ANY(${p.add(rules.blockedSubtypes)}::text[]))`
      : "true";
    const byName = rules.subtypes.length
      ? ` OR ${l}.subtype = ANY(${p.add(rules.subtypes)}::text[])`
      : "";
    tests.push(`((${category} AND ${notBlocked})${byName})`);
  }
  if (rules.dealTypes !== "all")
    tests.push(`${l}.deal_type = ANY(${p.add(rules.dealTypes)}::text[])`);
  return tests.length ? tests.join(" AND ") : "true";
}

export const pricesShown = (rules: AccessRules | null) => rules?.prices !== false;
export const contactShown = (rules: AccessRules | null) => rules?.contact !== false;

/** Without price access a search cannot filter or sort by price: either would reveal prices. */
export function withoutPrices(query: ListingSearchQuery): ListingSearchQuery {
  const { priceMin: _min, priceMax: _max, ...rest } = query;
  const priceSort =
    rest.sort === "price_asc" || rest.sort === "price_desc" || rest.sort === "price_m2_asc";
  return { ...rest, sort: priceSort ? "newest" : rest.sort };
}
