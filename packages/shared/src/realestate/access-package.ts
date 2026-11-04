import { z } from "zod";
import { catalogCodeSchema } from "../catalog/schema";
import {
  dateSchema,
  idSchema,
  inputVersionSchema,
  localizedText,
  orNull,
  recordMeta,
} from "./common";
import { dealTypeSchema } from "./listing";

// Client access packages (migration 011, docs/plans/client-access-plan.md). An admin or a
// supervisor builds named packages of what a client (role member) may see; each client follows
// one package, with optional per-person overrides and an end date. Agents and staff see
// everything. The API enforces the rules; the apps only use them to hide controls.

const codes = z.array(catalogCodeSchema).max(200);
const allOr = <T extends z.ZodType>(item: T) => z.union([z.literal("all"), z.array(item).max(200)]);

export const accessRulesSchema = z
  .object({
    /** Allowed categories; a category allows all its types. */
    categories: allOr(catalogCodeSchema),
    /** Single types allowed outside an allowed category. */
    subtypes: codes,
    /** Types removed inside an allowed category. */
    blockedSubtypes: codes,
    dealTypes: allOr(dealTypeSchema),
    /** Shown team-map layers the client sees. */
    teamLayers: allOr(idSchema),
    /** Phone and WhatsApp reveal. */
    contact: z.boolean(),
    /** Prices shown; otherwise "price on request". */
    prices: z.boolean(),
  })
  .strict();
export type AccessRules = z.infer<typeof accessRulesSchema>;

/** A per-person tweak: each field present replaces the package's value. */
export const accessOverridesSchema = accessRulesSchema.partial().strict();
export type AccessOverrides = z.infer<typeof accessOverridesSchema>;

export const FULL_ACCESS: AccessRules = {
  categories: "all",
  subtypes: [],
  blockedSubtypes: [],
  dealTypes: "all",
  teamLayers: "all",
  contact: true,
  prices: true,
};

const sorted = <T extends string>(list: readonly T[]) => [...new Set(list)].sort();
const sortedOrAll = <T extends string>(list: "all" | readonly T[]) =>
  list === "all" ? "all" : sorted(list);

/** The same rules in one canonical form (sorted, no repeats), for comparing and cache keys. */
export function normalizeAccess(rules: AccessRules): AccessRules {
  return {
    categories: sortedOrAll(rules.categories),
    subtypes: sorted(rules.subtypes),
    blockedSubtypes: sorted(rules.blockedSubtypes),
    dealTypes: sortedOrAll(rules.dealTypes),
    teamLayers: sortedOrAll(rules.teamLayers),
    contact: rules.contact,
    prices: rules.prices,
  };
}

export function mergeAccess(rules: AccessRules, overrides: AccessOverrides | null): AccessRules {
  return normalizeAccess({ ...rules, ...(overrides ?? {}) });
}

/**
 * What a client sees on `today` (YYYY-MM-DD): their package with their overrides, or after
 * their end date the default package alone. A client without a package follows the default.
 */
export function effectiveAccess(
  user: {
    packageRules: AccessRules | null;
    overrides: AccessOverrides | null;
    until: string | null;
  },
  defaultRules: AccessRules | null,
  today: string,
): AccessRules {
  const base = defaultRules ?? FULL_ACCESS;
  if (user.until !== null && user.until < today) return normalizeAccess(base);
  return mergeAccess(user.packageRules ?? base, user.overrides);
}

export function isFullAccess(rules: AccessRules): boolean {
  return (
    rules.categories === "all" &&
    rules.blockedSubtypes.length === 0 &&
    rules.dealTypes === "all" &&
    rules.teamLayers === "all" &&
    rules.contact &&
    rules.prices
  );
}

const allows = <T extends string>(list: "all" | readonly T[], code: T) =>
  list === "all" || list.includes(code);

/** A property type is allowed through its category (unless blocked) or by name. */
export function typeAllowed(rules: AccessRules, category: string, subtype: string | null): boolean {
  if (subtype !== null && rules.subtypes.includes(subtype)) return true;
  if (!allows(rules.categories, category)) return false;
  return subtype === null || !rules.blockedSubtypes.includes(subtype);
}

export const dealAllowed = (rules: AccessRules, dealType: string) =>
  allows(rules.dealTypes as "all" | readonly string[], dealType);

/** The rule the API applies in SQL, for the apps and the tests. */
export function listingVisible(
  rules: AccessRules,
  listing: { category: string; subtype: string | null; dealType: string },
): boolean {
  return (
    typeAllowed(rules, listing.category, listing.subtype) && dealAllowed(rules, listing.dealType)
  );
}

/** A category chip is offered when at least one of its types (or the category itself) is. */
export function categoryShown(rules: AccessRules, category: string, subtypes: readonly string[]) {
  if (subtypes.length === 0) return typeAllowed(rules, category, null);
  return subtypes.some((subtype) => typeAllowed(rules, category, subtype));
}

export const layerAllowed = (rules: AccessRules, layerId: string) =>
  allows(rules.teamLayers, layerId);

// --- Packages -------------------------------------------------------------------------------

export const accessPackageInputSchema = z
  .object({
    name: localizedText(120),
    rules: accessRulesSchema,
    /** Marking one package default unmarks the previous one; the default cannot be unmarked. */
    isDefault: z.boolean(),
    version: inputVersionSchema,
  })
  .strict();
export type AccessPackageInput = z.infer<typeof accessPackageInputSchema>;

export const accessPackageSchema = z
  .object({
    ...recordMeta,
    name: localizedText(120),
    rules: accessRulesSchema,
    isDefault: z.boolean(),
    /** Clients assigned by name; clients without a package follow the default. */
    users: z.number().int().min(0),
  })
  .strict();
export type AccessPackage = z.infer<typeof accessPackageSchema>;

// --- One client's access ----------------------------------------------------------------------

export const userAccessInputSchema = z
  .object({
    /** null: follow the default package. */
    packageId: orNull(idSchema),
    overrides: orNull(accessOverridesSchema),
    /** Last day of access; afterwards the default package applies. */
    until: orNull(dateSchema),
    version: z.number().int().min(1),
  })
  .strict();
export type UserAccessInput = z.infer<typeof userAccessInputSchema>;

export const userAccessSchema = z
  .object({
    packageId: orNull(idSchema),
    overrides: orNull(accessOverridesSchema),
    until: orNull(dateSchema),
    expired: z.boolean(),
    effective: accessRulesSchema,
  })
  .strict();
export type UserAccess = z.infer<typeof userAccessSchema>;

/** GET /me/access: what the signed-in person may see. Staff and agents are never restricted. */
export const myAccessSchema = z
  .object({
    restricted: z.boolean(),
    rules: accessRulesSchema,
    until: orNull(dateSchema),
  })
  .strict();
export type MyAccess = z.infer<typeof myAccessSchema>;
