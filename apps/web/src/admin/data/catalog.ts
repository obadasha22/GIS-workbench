import {
  CATALOG_LISTS,
  catalogStore,
  type CatalogEntry,
  catalogSeed,
  type Catalog,
  type CatalogItem,
  type CatalogItemUpdate,
  type CatalogList,
} from "@damascus/shared";
import type { Tables } from "./store";

/** Keep a committed write successful even when the follow-up catalog read fails. */
export async function refreshCatalog(read: () => Promise<Catalog>): Promise<boolean> {
  try {
    catalogStore.set(await read());
    return true;
  } catch {
    return false;
  }
}

/** Only fields accepted by the strict PUT schema (never spread a server record into it). */
export function catalogItemBody(item: CatalogItem): CatalogItemUpdate {
  const { label, parent, standards, color, icon, inFilters, position, hidden, version } = item;
  return {
    label,
    parent,
    standards,
    color,
    icon,
    inFilters,
    position,
    hidden,
    version,
    confirmHidden: false,
  };
}

export function sampleCatalogItems(): CatalogItem[] {
  return CATALOG_LISTS.flatMap((list, listIndex) =>
    catalogSeed.lists[list].map((entry: CatalogEntry, position) => ({
      id: `f0000000-0000-4000-8000-${(listIndex * 1000 + position).toString(16).padStart(12, "0")}`,
      list,
      code: entry.code,
      label: { ...entry.label },
      parent: entry.parent ?? null,
      standards: { ...entry.standards },
      color: entry.color ?? null,
      icon: entry.icon ?? null,
      inFilters: entry.inFilters !== false,
      position,
      hidden: Boolean(entry.deprecated),
      version: 1,
      updatedAt: "2026-11-01T00:00:00Z",
      updatedBy: "sample",
      usage: 0,
    })),
  );
}

export function catalogFromItems(items: CatalogItem[]): Catalog {
  const catalog: Catalog = structuredClone(catalogSeed);
  catalog.version = items.reduce((n, item) => n + item.version, 0);
  for (const list of CATALOG_LISTS)
    catalog.lists[list] = items
      .filter((item) => item.list === list)
      .sort((a, b) => a.position - b.position || a.code.localeCompare(b.code))
      .map((item) => ({
        code: item.code,
        label: item.label,
        ...(item.parent ? { parent: item.parent } : {}),
        ...(Object.keys(item.standards).length ? { standards: item.standards } : {}),
        ...(item.color ? { color: item.color } : {}),
        ...(item.icon ? { icon: item.icon } : {}),
        ...(!item.inFilters ? { inFilters: false as const } : {}),
        ...(item.hidden ? { deprecated: true as const } : {}),
      }));
  return catalog;
}

/** Match the catalog API's usage counts in the sample tables that exist in the browser. */
export function catalogUsage(tables: Tables, list: CatalogList, code: string): number {
  switch (list) {
    case "listing_category":
      return tables.listings.filter((x) => x.category === code).length;
    case "listing_subtype":
      return tables.listings.filter((x) => x.subtype === code).length;
    case "deal_type":
      return tables.listings.filter((x) => x.dealType === code).length;
    case "offer_method":
      return tables.listings.filter((x) => x.offerMethod === code).length;
    case "availability":
      return tables.listings.filter((x) => x.availability === code).length;
    case "owner_kind":
      return tables.listings.filter((x) => x.ownerKind === code).length;
    case "investment_form":
      return tables.listings.filter((x) => x.investmentForm === code).length;
    case "title_document":
      return tables.listings.filter((x) => x.titleDocument === code).length;
    case "amenity":
      return tables.listings.filter((x) => x.amenities.includes(code)).length;
    case "legal_class":
      return tables.parcels.filter((x) => x.legalClass === code).length;
    case "land_use":
      return tables.parcels.filter((x) => x.landUse === code).length;
    case "zoning":
      return tables.parcels.filter((x) => x.zoning === code).length;
    case "party_kind":
      return tables.parties.filter((x) => x.kind === code).length;
    case "state_body":
      return tables.parties.filter((x) => x.stateBody === code).length;
    case "right_type":
      return tables.rights.filter((x) => x.type === code).length;
  }
}
