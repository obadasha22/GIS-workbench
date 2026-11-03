import type { CatalogItem, CatalogItemUpdate } from "@damascus/shared";

/** The `PUT /manage/catalog/:list/:code` body for `item` with `change` applied. */
export function catalogUpdate(
  item: CatalogItem,
  change: Partial<CatalogItemUpdate> = {},
): CatalogItemUpdate {
  return {
    label: item.label,
    parent: item.parent,
    standards: item.standards,
    color: item.color,
    icon: item.icon,
    inFilters: item.inFilters,
    position: item.position,
    hidden: item.hidden,
    confirmHidden: false,
    version: item.version,
    ...change,
  };
}
