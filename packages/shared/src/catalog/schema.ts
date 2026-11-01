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

export const catalogCodeSchema = z.string().regex(/^[a-z][a-z0-9_]{0,47}$/);
const label = z.string().trim().min(1).max(120);

export const catalogEntrySchema = z
  .object({
    code: catalogCodeSchema,
    label: z.object({ ar: label, en: label }).strict(),
    // listing_subtype entries name their listing_category.
    parent: catalogCodeSchema.optional(),
    // Mappings to international standards, filled by the research track.
    standards: z
      .object({ ladm: z.string().max(80), lbcs: z.string().max(80), reso: z.string().max(80) })
      .partial()
      .strict()
      .optional(),
    deprecated: z.literal(true).optional(),
  })
  .strict();
export type CatalogEntry = z.infer<typeof catalogEntrySchema>;

const entries = z.array(catalogEntrySchema).min(1).max(500);
export const catalogSchema = z
  .object({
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
