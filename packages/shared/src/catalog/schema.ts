import { z } from "zod";
import type { Locale } from "../index";

// Bilingual code lists. Records store the code; the label comes from the catalog in the
// interface language. Codes are never renamed or deleted, only marked deprecated, so stored
// records keep their meaning.
export const CATALOG_LISTS = [
  "listing_category",
  "listing_subtype",
  "deal_type",
  "offer_method",
  "availability",
  "owner_kind",
  "investment_form",
  "legal_class",
  "title_document",
  "land_use",
  "zoning",
  "party_kind",
  "state_body",
  "right_type",
  "amenity",
] as const;
export const catalogListSchema = z.enum(CATALOG_LISTS);
export type CatalogList = z.infer<typeof catalogListSchema>;

/**
 * Lists whose codes drive behaviour in code (a tender needs a deadline, a private owner is
 * never named): the team renames their entries but cannot add codes (`fixed_list`).
 */
export const FIXED_CATALOG_LISTS = [
  "deal_type",
  "offer_method",
  "availability",
  "owner_kind",
  "legal_class",
  "party_kind",
  "right_type",
] as const satisfies readonly CatalogList[];
export const isFixedList = (list: CatalogList) =>
  (FIXED_CATALOG_LISTS as readonly CatalogList[]).includes(list);
/** The parent list of a list whose entries name a parent. */
export const PARENT_LISTS: Partial<Record<CatalogList, CatalogList>> = {
  listing_subtype: "listing_category",
};
/** Seconds the API keeps the catalog per isolate, and clients per session. */
export const CATALOG_TTL_SECONDS = 60;

export const catalogCodeSchema = z.string().regex(/^[a-z][a-z0-9_]{0,47}$/);
const label = z.string().trim().min(1).max(120);
export const catalogColorSchema = z.string().regex(/^#[0-9A-F]{6}$/);
const labels = z.object({ ar: label, en: label }).strict();
const standards = z
  .object({ ladm: z.string().max(80), lbcs: z.string().max(80), reso: z.string().max(80) })
  .partial()
  .strict();

export const catalogEntrySchema = z
  .object({
    code: catalogCodeSchema,
    label: labels,
    // listing_subtype entries name their listing_category.
    parent: catalogCodeSchema.optional(),
    // Mappings to international standards, filled by the research track.
    standards: standards.optional(),
    // Map and chip colour (owner kinds), and an icon code from the apps' icon set.
    color: catalogColorSchema.optional(),
    icon: catalogCodeSchema.optional(),
    // Left out of the clients' filters (still offered in forms).
    inFilters: z.literal(false).optional(),
    // Hidden: no longer offered in forms and filters; old records keep its label.
    deprecated: z.literal(true).optional(),
  })
  .strict();
export type CatalogEntry = z.infer<typeof catalogEntrySchema>;

const entries = z.array(catalogEntrySchema).min(1).max(500);
export const catalogSchema = z
  .object({
    // The seed's version, or the database revision (the sum of the entries' versions).
    version: z.number().int().min(1),
    lists: z.object(
      Object.fromEntries(CATALOG_LISTS.map((list) => [list, entries])) as Record<
        CatalogList,
        typeof entries
      >,
    ),
  })
  .strict()
  .superRefine((catalog, ctx) => {
    for (const list of CATALOG_LISTS) {
      const codes = catalog.lists[list].map((entry) => entry.code);
      if (new Set(codes).size !== codes.length)
        ctx.addIssue({ code: "custom", path: ["lists", list], message: "duplicate_code" });
    }
    const categories = new Set(catalog.lists.listing_category.map((entry) => entry.code));
    for (const entry of catalog.lists.listing_subtype)
      if (!entry.parent || !categories.has(entry.parent))
        ctx.addIssue({ code: "custom", path: ["lists", "listing_subtype"], message: "bad_parent" });
  });
export type Catalog = z.infer<typeof catalogSchema>;

/** Codes of a list, without deprecated ones unless asked (old records may still use them). */
export function catalogCodes(
  catalog: Catalog,
  list: CatalogList,
  includeDeprecated = false,
): string[] {
  return catalog.lists[list]
    .filter((entry) => includeDeprecated || !entry.deprecated)
    .map((entry) => entry.code);
}

export function isCatalogCode(catalog: Catalog, list: CatalogList, code: string): boolean {
  return catalog.lists[list].some((entry) => entry.code === code && !entry.deprecated);
}

/** Label in the interface language; undefined for an unknown code. */
export function catalogLabel(
  catalog: Catalog,
  list: CatalogList,
  code: string,
  locale: Locale,
): string | undefined {
  return catalog.lists[list].find((entry) => entry.code === code)?.label[locale];
}

/** Subtypes valid under a listing category. */
export function subtypesOf(catalog: Catalog, category: string): string[] {
  return catalog.lists.listing_subtype
    .filter((entry) => entry.parent === category && !entry.deprecated)
    .map((entry) => entry.code);
}

/** Whether a code is offered in the clients' filters. */
export const inFilters = (entry: CatalogEntry) => !entry.deprecated && entry.inFilters !== false;

// The back office's category manager (V4-2 routes, V4-7 screen).
const itemFields = {
  label: labels,
  parent: catalogCodeSchema.nullable().default(null),
  standards: standards.default({}),
  color: catalogColorSchema.nullable().default(null),
  icon: catalogCodeSchema.nullable().default(null),
  inFilters: z.boolean().default(true),
  position: z.number().int().min(0).max(999),
};
export const catalogItemSchema = z
  .object({
    // For the item's history (GET /manage/history/catalog_item/:id).
    id: z.uuid(),
    list: catalogListSchema,
    code: catalogCodeSchema,
    ...itemFields,
    hidden: z.boolean(),
    version: z.number().int().min(1),
    updatedAt: z.string(),
    updatedBy: z.string(),
    usage: z.number().int().min(0),
  })
  .strict();
export type CatalogItem = z.infer<typeof catalogItemSchema>;
export const catalogListPageSchema = z
  .object({ list: catalogListSchema, fixed: z.boolean(), items: z.array(catalogItemSchema) })
  .strict();
/** POST /manage/catalog/:list: a new entry. */
export const catalogItemCreateSchema = z
  .object({ code: catalogCodeSchema, ...itemFields })
  .strict();
export type CatalogItemCreate = z.infer<typeof catalogItemCreateSchema>;
/** PUT /manage/catalog/:list/:code. Hiding a code records use needs `confirmHidden`. */
export const catalogItemUpdateSchema = z
  .object({
    ...itemFields,
    hidden: z.boolean(),
    confirmHidden: z.boolean().default(false),
    version: z.number().int().min(1),
  })
  .strict();
export type CatalogItemUpdate = z.infer<typeof catalogItemUpdateSchema>;

/** Complete list order with the versions the editor read; applied atomically. */
export const catalogOrderSchema = z
  .object({
    items: z
      .array(z.object({ code: catalogCodeSchema, version: z.number().int().min(1) }).strict())
      .min(1)
      .max(500),
  })
  .strict()
  .refine((body) => new Set(body.items.map((item) => item.code)).size === body.items.length);
export type CatalogOrder = z.infer<typeof catalogOrderSchema>;
