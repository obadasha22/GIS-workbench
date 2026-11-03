import {
  CATALOG_LISTS,
  PARENT_LISTS,
  type Catalog,
  type CatalogEntry,
  type CatalogItem,
  type CatalogList,
} from "@damascus/shared";
import type { Tables } from "./store";

// The category manager's data in sample mode (V4-7): the catalog as editable rows, as
// realestate.catalog_items holds it, and the usage counts the API computes.

/** A stored entry: `catalogItemSchema` without `usage`, as the history keeps it. */
export type CatalogRow = Omit<CatalogItem, "usage">;

const SEEDED_AT = "2026-11-01T00:00:00Z";

/** The compiled seed as rows, in the seed's order. */
export function seedRows(catalog: Catalog): CatalogRow[] {
  return CATALOG_LISTS.flatMap((list) =>
    catalog.lists[list].map((entry, position): CatalogRow => ({
      id: crypto.randomUUID(),
      list,
      code: entry.code,
      label: { ...entry.label },
      parent: entry.parent ?? null,
      standards: { ...entry.standards },
      color: entry.color ?? null,
      icon: entry.icon ?? null,
      inFilters: entry.inFilters !== false,
      position,
      hidden: entry.deprecated === true,
      version: 1,
      updatedAt: SEEDED_AT,
      updatedBy: "system",
    })),
  );
}

export const byPosition = (a: CatalogRow, b: CatalogRow) =>
  a.position - b.position || a.code.localeCompare(b.code);

/** The rows as `GET /catalog` answers: optional fields left out, hidden ones deprecated. */
export function buildCatalog(rows: CatalogRow[]): Catalog {
  const lists = Object.fromEntries(
    CATALOG_LISTS.map((list) => [
      list,
      rows
        .filter((row) => row.list === list)
        .sort(byPosition)
        .map((row): CatalogEntry => {
          const entry: CatalogEntry = { code: row.code, label: { ...row.label } };
          if (row.parent) entry.parent = row.parent;
          if (Object.keys(row.standards).length) entry.standards = { ...row.standards };
          if (row.color) entry.color = row.color;
          if (row.icon) entry.icon = row.icon;
          if (!row.inFilters) entry.inFilters = false;
          if (row.hidden) entry.deprecated = true;
          return entry;
        }),
    ]),
  ) as Catalog["lists"];
  return { version: rows.reduce((sum, row) => sum + row.version, 0), lists };
}

/** The parent rule: a subtype names an existing category; no other list takes a parent. */
export function parentValid(rows: CatalogRow[], list: CatalogList, parent: string | null) {
  const parentList = PARENT_LISTS[list];
  if (!parentList) return parent === null;
  return parent !== null && rows.some((row) => row.list === parentList && row.code === parent);
}

/** Per list, the codes the stored records hold (one per record field). */
function usedCodes(tables: Tables, list: CatalogList): (string | null | undefined)[] {
  const { listings, parcels, parties, rights } = tables;
  switch (list) {
    case "listing_category":
      return listings.map((l) => l.category);
    case "listing_subtype":
      return listings.map((l) => l.subtype);
    case "deal_type":
      return listings.map((l) => l.dealType);
    case "offer_method":
      return listings.map((l) => l.offerMethod);
    case "availability":
      return listings.map((l) => l.availability);
    case "owner_kind":
      return listings.map((l) => l.ownerKind);
    case "investment_form":
      return listings.map((l) => l.investmentForm);
    case "title_document":
      return listings.map((l) => l.titleDocument);
    case "amenity":
      return listings.flatMap((l) => l.amenities);
    case "legal_class":
      return parcels.map((p) => p.legalClass);
    case "land_use":
      return parcels.map((p) => p.landUse);
    case "zoning":
      return parcels.map((p) => p.zoning);
    case "party_kind":
      return parties.map((p) => p.kind);
    case "state_body":
      return parties.map((p) => p.stateBody);
    case "right_type":
      return rights.map((r) => r.type);
  }
}

/** How many records use each code of `list`. */
export function usageCounts(tables: Tables, list: CatalogList): Map<string, number> {
  const counts = new Map<string, number>();
  for (const code of usedCodes(tables, list))
    if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
  return counts;
}
