import { CATALOG_LISTS, type Catalog } from "@damascus/shared";

// The catalog seed as SQL rows for migration 005 (catalog-sql.test.ts checks the migration
// holds exactly these rows; `UPDATE_CATALOG_SQL=1 pnpm -C apps/api test` rewrites them).

export const SEED_BEGIN = "-- BEGIN catalog seed (generated from catalogSeed; do not edit)";
export const SEED_END = "-- END catalog seed";

const text = (value: string | null | undefined) =>
  value === null || value === undefined ? "NULL" : `'${value.replace(/'/g, "''")}'`;

/** One `INSERT` per list, in list order, entries in seed order (their position). */
export function catalogSeedSql(catalog: Catalog): string {
  const lines = [SEED_BEGIN];
  for (const list of CATALOG_LISTS) {
    const rows = catalog.lists[list].map((entry, position) => {
      const standards = JSON.stringify(entry.standards ?? {});
      return `  (${[
        text(list),
        text(entry.code),
        text(entry.label.ar),
        text(entry.label.en),
        text(entry.parent),
        `${text(standards)}::jsonb`,
        text(entry.color),
        text(entry.icon),
        entry.inFilters === false ? "false" : "true",
        String(position),
        entry.deprecated ? "now()" : "NULL",
      ].join(", ")})`;
    });
    lines.push(
      `INSERT INTO realestate.catalog_items (list, code, label_ar, label_en, parent, standards,
  color, icon, in_filters, position, hidden_at) VALUES`,
      `${rows.join(",\n")};`,
    );
  }
  lines.push(SEED_END);
  return lines.join("\n");
}
