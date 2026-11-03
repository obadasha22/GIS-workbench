import type { Context, Hono } from "hono";
import {
  CATALOG_LISTS,
  CATALOG_TTL_SECONDS,
  catalogItemCreateSchema,
  catalogItemUpdateSchema,
  catalogOrderSchema,
  catalogListSchema,
  catalogCodeSchema,
  isFixedList,
  PARENT_LISTS,
  type Catalog,
  type CatalogEntry,
  type CatalogList,
} from "@damascus/shared";
import { iso, type Db } from "../db";
import type { Access, V1Env } from "./app";
import { edgeCache } from "./cache";
import { fail } from "./errors";
import { caller, readBody } from "./input";
import { withHistory } from "./records";
import { Params } from "./sql";

// The code lists in realestate.catalog_items (migration 005): read by every app, edited by
// supervisors and admins in the category manager. The API keeps a copy per isolate for
// CATALOG_TTL_SECONDS and drops it after its own writes.

type CatalogRow = {
  list: CatalogList;
  code: string;
  label_ar: string;
  label_en: string;
  parent: string | null;
  standards: CatalogEntry["standards"];
  color: string | null;
  icon: string | null;
  in_filters: boolean;
  hidden: boolean;
  version: number;
};

const CATALOG_ROWS = `SELECT list, code, label_ar, label_en, parent, standards, color, icon,
    in_filters, hidden_at IS NOT NULL AS hidden, version
  FROM realestate.catalog_items ORDER BY list, position, code`;

/** The catalog in the contract's shape; `version` is the sum of the entries' versions. */
export function catalogFromRows(rows: CatalogRow[]): Catalog {
  const lists = Object.fromEntries(CATALOG_LISTS.map((list) => [list, [] as CatalogEntry[]]));
  let version = 0;
  for (const row of rows) {
    version += row.version;
    const standards = row.standards && Object.keys(row.standards).length ? row.standards : null;
    lists[row.list]?.push({
      code: row.code,
      label: { ar: row.label_ar, en: row.label_en },
      ...(row.parent ? { parent: row.parent } : {}),
      ...(standards ? { standards } : {}),
      ...(row.color ? { color: row.color } : {}),
      ...(row.icon ? { icon: row.icon } : {}),
      ...(row.in_filters ? {} : { inFilters: false as const }),
      ...(row.hidden ? { deprecated: true as const } : {}),
    });
  }
  return { version: Math.max(version, 1), lists: lists as Catalog["lists"] };
}

export async function loadCatalog(db: Db): Promise<Catalog> {
  return catalogFromRows(await db.query<CatalogRow>(CATALOG_ROWS));
}

/** A per-isolate copy of the catalog, shared by the requests of one `v1Routes` app. */
export function catalogCache(load: (db: Db) => Promise<Catalog>, ttlSeconds = CATALOG_TTL_SECONDS) {
  let held: { catalog: Promise<Catalog>; at: number } | null = null;
  return {
    get(db: Db): Promise<Catalog> {
      if (!held || Date.now() - held.at > ttlSeconds * 1000) {
        const catalog = load(db);
        held = { catalog, at: Date.now() };
        // A failed load is not kept.
        catalog.catch(() => (held = null));
      }
      return held.catalog;
    },
    clear() {
      held = null;
    },
  };
}
export type CatalogCache = ReturnType<typeof catalogCache>;

// Code checks ---------------------------------------------------------------------------

/** A catalog code a record names, as [list, code]. */
export type CodeRef = [CatalogList, string | null | undefined];
const key = (list: CatalogList, code: string) => `${list}:${code}`;

/**
 * `unknown_code` for a code missing from its list, `hidden_code` for a hidden one the record
 * did not already hold (`kept`), else null.
 */
export function codeProblem(
  catalog: Catalog,
  refs: CodeRef[],
  kept: Set<string> = new Set(),
): "unknown_code" | "hidden_code" | null {
  let hidden = false;
  for (const [list, code] of refs) {
    if (code === null || code === undefined) continue;
    const entry = catalog.lists[list].find((item) => item.code === code);
    if (!entry) return "unknown_code";
    if (entry.deprecated && !kept.has(key(list, code))) hidden = true;
  }
  return hidden ? "hidden_code" : null;
}

/** A subtype must sit under the record's category (hidden or not). */
export function subtypeUnder(catalog: Catalog, category: string, subtype: string): boolean {
  return catalog.lists.listing_subtype.some(
    (entry) => entry.code === subtype && entry.parent === category,
  );
}

/**
 * The codes a stored record holds, as `list:code`, so an edit may keep a code hidden since.
 * `columns` maps a column (text or text[]) to its list; table and columns are constants.
 */
export async function storedCodes(
  db: Db,
  table: string,
  id: string,
  columns: Record<string, CatalogList>,
): Promise<Set<string>> {
  const [row] = await db.query<Record<string, string | string[] | null>>(
    `SELECT ${Object.keys(columns).join(", ")} FROM realestate.${table} WHERE id = $1::uuid`,
    [id],
  );
  const kept = new Set<string>();
  for (const [column, list] of Object.entries(columns)) {
    const value = row?.[column];
    for (const code of Array.isArray(value) ? value : value ? [value] : [])
      kept.add(key(list, code));
  }
  return kept;
}

/**
 * Checks the codes of a write: the error to answer, or null. Reads the stored record only when
 * a hidden code appears (`stored` names its table and columns).
 */
export async function checkCodes(
  c: Context<V1Env>,
  refs: CodeRef[],
  stored: { table: string; id: string; columns: Record<string, CatalogList> },
): Promise<"unknown_code" | "hidden_code" | null> {
  const catalog = await c.get("catalog")();
  const problem = codeProblem(catalog, refs);
  if (problem !== "hidden_code") return problem;
  const kept = await storedCodes(c.get("db"), stored.table, stored.id, stored.columns);
  return codeProblem(catalog, refs, kept);
}

/** The codes a listing names (the subtype's parent is checked apart). */
export const listingCodeRefs = (listing: {
  category: string;
  subtype: string;
  titleDocument: string | null;
  amenities: string[];
  investmentForm: string | null;
}): CodeRef[] => [
  ["listing_category", listing.category],
  ["listing_subtype", listing.subtype],
  ["title_document", listing.titleDocument],
  ["investment_form", listing.investmentForm],
  ...listing.amenities.map((code): CodeRef => ["amenity", code]),
];
export const LISTING_CODE_COLUMNS: Record<string, CatalogList> = {
  category: "listing_category",
  subtype: "listing_subtype",
  title_document: "title_document",
  investment_form: "investment_form",
  amenities: "amenity",
};

// Usage ---------------------------------------------------------------------------------

/** Per list: `SELECT code, n` over the records that store its codes. */
const listing = (column: string) =>
  `SELECT ${column} AS code, count(*)::int AS n FROM realestate.listings GROUP BY 1`;
const USAGE: Record<CatalogList, string> = {
  listing_category: listing("category"),
  listing_subtype: `SELECT code, sum(n)::int AS n FROM (
      SELECT subtype AS code, count(*) AS n FROM realestate.listings GROUP BY 1
      UNION ALL SELECT subtype, count(*) FROM realestate.building_units GROUP BY 1
      UNION ALL SELECT subtype, count(*) FROM realestate.project_units GROUP BY 1) s GROUP BY 1`,
  deal_type: listing("deal_type"),
  offer_method: listing("offer_method"),
  availability: listing("availability"),
  owner_kind: listing("owner_kind"),
  investment_form: listing("investment_form"),
  title_document: listing("title_document"),
  amenity: `SELECT a AS code, count(*)::int AS n FROM realestate.listings, unnest(amenities) a
    GROUP BY 1`,
  legal_class: `SELECT legal_class AS code, count(*)::int AS n FROM realestate.parcels GROUP BY 1`,
  land_use: `SELECT land_use AS code, count(*)::int AS n FROM realestate.parcels GROUP BY 1`,
  zoning: `SELECT zoning AS code, count(*)::int AS n FROM realestate.parcels GROUP BY 1`,
  party_kind: `SELECT kind AS code, count(*)::int AS n FROM realestate.parties GROUP BY 1`,
  state_body: `SELECT state_body AS code, count(*)::int AS n FROM realestate.parties GROUP BY 1`,
  right_type: `SELECT type AS code, count(*)::int AS n FROM realestate.rights GROUP BY 1`,
};

/** `catalogItemSchema` without `usage`, as the history stores it. */
export function catalogItemRecord(i: string): string {
  return `json_build_object('id', ${i}.id, 'list', ${i}.list, 'code', ${i}.code,
    'label', json_build_object('ar', ${i}.label_ar, 'en', ${i}.label_en),
    'parent', ${i}.parent, 'standards', ${i}.standards, 'color', ${i}.color, 'icon', ${i}.icon,
    'inFilters', ${i}.in_filters, 'position', ${i}.position, 'hidden', ${i}.hidden_at IS NOT NULL,
    'version', ${i}.version, 'updatedAt', ${iso(`${i}.updated_at`)}, 'updatedBy', ${i}.updated_by)`;
}

const LIST_ITEMS = (list: CatalogList) => `WITH u AS (${USAGE[list]})
  SELECT COALESCE(json_agg((${catalogItemRecord("i")})::jsonb
      || jsonb_build_object('usage', COALESCE(u.n, 0)) ORDER BY i.position, i.code), '[]'::json)
    AS items
  FROM realestate.catalog_items i LEFT JOIN u ON u.code = i.code WHERE i.list = $1`;

const USAGE_OF = (list: CatalogList) =>
  `SELECT COALESCE((SELECT n FROM (${USAGE[list]}) u WHERE u.code = $1), 0) AS n`;

// Writes --------------------------------------------------------------------------------

type ItemFields = {
  label: { ar: string; en: string };
  parent: string | null;
  standards: Record<string, string>;
  color: string | null;
  icon: string | null;
  inFilters: boolean;
  position: number;
};

/** The parent rule: a subtype names an existing category; no other list takes a parent. */
function parentValid(catalog: Catalog, list: CatalogList, parent: string | null): boolean {
  const parentList = PARENT_LISTS[list];
  if (!parentList) return parent === null;
  return parent !== null && catalog.lists[parentList].some((entry) => entry.code === parent);
}

function fieldValues(p: Params, fields: ItemFields) {
  return {
    label_ar: `${p.add(fields.label.ar)}::text`,
    label_en: `${p.add(fields.label.en)}::text`,
    parent: `${p.add(fields.parent)}::text`,
    standards: `${p.add(JSON.stringify(fields.standards))}::jsonb`,
    color: `${p.add(fields.color)}::text`,
    icon: `${p.add(fields.icon)}::text`,
    in_filters: `${p.add(fields.inFilters)}::boolean`,
    position: `${p.add(fields.position)}::smallint`,
  };
}

export function catalogRoutes(app: Hono<V1Env>, access: Access, cache: CatalogCache) {
  app.post("/manage/catalog/:list/order", access("supervisor"), async (c) => {
    const list = catalogListSchema.safeParse(c.req.param("list"));
    const input = await readBody(c, catalogOrderSchema);
    if (!list.success || !input) return fail(c, "invalid_input", 400);
    const order = input.items.map((item, position) => ({ ...item, position }));
    const sql = `${withHistory(
      "catalog_item",
      [
        `requested AS (SELECT * FROM jsonb_to_recordset($2::jsonb)
        AS r(code text, version int, position int))`,
        // Lock in one stable order before comparing versions. A concurrent edit either
        // completes first and conflicts, or waits for this entire order and its history.
        `locked AS MATERIALIZED (SELECT * FROM realestate.catalog_items WHERE list = $1::text
        ORDER BY id FOR UPDATE)`,
        `checked AS (SELECT 1 WHERE (SELECT count(*) FROM locked) = (SELECT count(*) FROM requested)
        AND NOT EXISTS (SELECT 1 FROM locked l LEFT JOIN requested r ON r.code = l.code
          WHERE r.code IS NULL OR r.version <> l.version))`,
        `w AS (UPDATE realestate.catalog_items i SET position = r.position,
          version = i.version + 1, updated_at = now(), updated_by = $3::text
        FROM requested r, checked WHERE i.list = $1::text AND i.code = r.code
        RETURNING i.*)`,
      ],
      catalogItemRecord,
      "$3::text",
    )} SELECT count(*)::int AS changed FROM j`;
    const [row] = await c
      .get("db")
      .query<{ changed: number }>(sql, [list.data, JSON.stringify(order), caller(c).id]);
    if (row?.changed !== order.length) return fail(c, "conflict", 409);
    cache.clear();
    return c.body(null, 204);
  });

  app.get("/catalog", access("member"), edgeCache(), async (c) => {
    const catalog = await c.get("catalog")();
    const etag = `"catalog-${catalog.version}"`;
    c.header("Cache-Control", `private, max-age=${CATALOG_TTL_SECONDS}`);
    c.header("ETag", etag);
    if (c.req.header("If-None-Match") === etag) return c.body(null, 304);
    return c.json(catalog);
  });

  app.get("/manage/catalog/:list", access("staff_read"), async (c) => {
    const list = catalogListSchema.safeParse(c.req.param("list"));
    if (!list.success) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ items: unknown[] }>(LIST_ITEMS(list.data), [list.data]);
    return c.json({ list: list.data, fixed: isFixedList(list.data), items: row?.items ?? [] });
  });

  app.post("/manage/catalog/:list", access("supervisor"), async (c) => {
    const list = catalogListSchema.safeParse(c.req.param("list"));
    const input = await readBody(c, catalogItemCreateSchema);
    if (!list.success || !input) return fail(c, "invalid_input", 400);
    if (isFixedList(list.data)) return fail(c, "fixed_list", 403);
    if (!parentValid(await c.get("catalog")(), list.data, input.parent))
      return fail(c, "bad_parent", 422);
    const p = new Params();
    const values = fieldValues(p, input);
    const actor = `${p.add(caller(c).id)}::text`;
    const sql = `${withHistory(
      "catalog_item",
      [
        `w AS (INSERT INTO realestate.catalog_items
          (list, code, ${Object.keys(values).join(", ")}, created_by, updated_by)
          VALUES (${p.add(list.data)}::text, ${p.add(input.code)}::text,
            ${Object.values(values).join(", ")}, ${actor}, ${actor})
          ON CONFLICT (list, code) DO NOTHING RETURNING *)`,
      ],
      catalogItemRecord,
      actor,
    )} SELECT (SELECT record FROM j) AS record`;
    const [row] = await c
      .get("db")
      .query<{ record: Record<string, unknown> | null }>(sql, p.values);
    if (!row?.record) return fail(c, "code_taken", 409);
    cache.clear();
    return c.json({ ...row.record, usage: 0 }, 201);
  });

  app.put("/manage/catalog/:list/:code", access("supervisor"), async (c) => {
    const list = catalogListSchema.safeParse(c.req.param("list"));
    const code = catalogCodeSchema.safeParse(c.req.param("code"));
    const input = await readBody(c, catalogItemUpdateSchema);
    if (!list.success || !code.success || !input) return fail(c, "invalid_input", 400);
    const catalog = await c.get("catalog")();
    const current = catalog.lists[list.data].find((entry) => entry.code === code.data);
    if (!current) return fail(c, "not_found", 404);
    // Fixed codes drive behaviour: they can be renamed, never hidden.
    if (input.hidden && isFixedList(list.data)) return fail(c, "fixed_list", 403);
    if (!parentValid(catalog, list.data, input.parent)) return fail(c, "bad_parent", 422);
    const db = c.get("db");
    const [{ n: usage } = { n: 0 }] = await db.query<{ n: number }>(USAGE_OF(list.data), [
      code.data,
    ]);
    if (input.hidden && !current.deprecated && usage > 0 && !input.confirmHidden)
      return fail(c, "code_in_use", 409);
    const p = new Params();
    const values = fieldValues(p, input);
    const actor = `${p.add(caller(c).id)}::text`;
    const sql = `${withHistory(
      "catalog_item",
      [
        `w AS (UPDATE realestate.catalog_items SET ${Object.entries(values)
          .map(([column, value]) => `${column} = ${value}`)
          .join(", ")},
          hidden_at = CASE WHEN ${p.add(input.hidden)}::boolean
            THEN COALESCE(hidden_at, now()) ELSE NULL END,
          version = version + 1, updated_at = now(), updated_by = ${actor}
          WHERE list = ${p.add(list.data)}::text AND code = ${p.add(code.data)}::text
            AND version = ${p.add(input.version)}::int RETURNING *)`,
      ],
      catalogItemRecord,
      actor,
    )} SELECT (SELECT record FROM j) AS record`;
    const [row] = await db.query<{ record: Record<string, unknown> | null }>(sql, p.values);
    if (!row?.record) return fail(c, "conflict", 409);
    cache.clear();
    return c.json({ ...row.record, usage });
  });
}
