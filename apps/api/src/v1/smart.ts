import {
  catalogCodes,
  catalogSeed,
  foldName,
  listingSearchQuerySchema,
  subtypesOf,
  type CatalogList,
  type ListingSearchQuery,
} from "@damascus/shared";
import type { Db } from "../db";
import { foldSql } from "./sql";

// The smart search: Workers AI reads filters from the free text (Arabic first), and the API
// keeps only what the catalog and the query schema accept. The place is matched against the
// OCHA area names here, not by the model. When the AI fails or the daily free allowance runs
// out, the search falls back to text matching (docs/api/realestate.md, "Search rules").

/** Arabic is the model's first need; changing it needs only this name. */
export const SMART_SEARCH_MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct";

/** The part of the Workers AI binding the API uses (a fake in the tests). */
export type SmartAi = { run(model: string, input: Record<string, unknown>): Promise<unknown> };

/** Filters read from `q`, in the search query's own fields. */
export type Interpreted = Partial<Omit<ListingSearchQuery, "q" | "sort" | "page" | "pageSize">>;

const LISTS = {
  category: "listing_category",
  subtype: "listing_subtype",
  dealType: "deal_type",
  legalClass: "legal_class",
  amenities: "amenity",
} as const satisfies Record<string, CatalogList>;
type ListField = keyof typeof LISTS;
const NUMBERS = ["priceMin", "priceMax", "areaMin", "areaMax", "roomsMin", "roomsMax"] as const;

const options = (list: CatalogList) =>
  catalogSeed.lists[list]
    .filter((entry) => !("deprecated" in entry && entry.deprecated))
    .map((entry) => `${entry.code}=${entry.label.ar}`)
    .join(", ");

const PROMPT = `You turn a real-estate search for Damascus and Rif Dimashq, usually in Arabic or
Syrian dialect, into JSON filters. Use only these codes (code=Arabic label):
category: ${options("listing_category")}
subtype: ${options("listing_subtype")}
dealType: ${options("deal_type")}
legalClass: ${options("legal_class")}
amenities: ${options("amenity")}
Numbers: priceMin, priceMax with currency USD or SYP (ألف = 1000, مليون = 1000000; دولار = USD,
ليرة = SYP); areaMin, areaMax in square metres; roomsMin, roomsMax. "place" is the neighbourhood,
town or area named, as written. Leave out anything the text does not say. Answer JSON only.`;

const codeArray = (list: CatalogList) => ({
  type: "array",
  items: { type: "string", enum: catalogCodes(catalogSeed, list) },
});
const SCHEMA = {
  type: "object",
  properties: {
    ...Object.fromEntries(Object.entries(LISTS).map(([field, list]) => [field, codeArray(list)])),
    ...Object.fromEntries(NUMBERS.map((field) => [field, { type: "number" }])),
    currency: { type: "string", enum: ["USD", "SYP"] },
    place: { type: "string" },
  },
};

// Per Worker instance: repeated texts (the search and its pins) ask the model once, and a
// spent allowance stops calls until it renews at midnight UTC.
const MEMO_SIZE = 200;
const memo = new Map<string, { filters: Interpreted | null }>();
let pausedUntil = 0;
export function resetSmartSearch() {
  memo.clear();
  pausedUntil = 0;
}

/** Filters read from `q`, or null for a text search. */
export async function interpret(
  ai: SmartAi | undefined,
  db: Db,
  q: string,
  now = Date.now(),
): Promise<Interpreted | null> {
  if (!ai || now < pausedUntil) return null;
  const key = foldName(q);
  const known = memo.get(key);
  if (known) return known.filters;
  let answer: unknown;
  try {
    answer = await ai.run(SMART_SEARCH_MODEL, {
      messages: [
        { role: "system", content: PROMPT },
        { role: "user", content: q },
      ],
      response_format: { type: "json_schema", json_schema: SCHEMA },
      temperature: 0,
      max_tokens: 300,
    });
  } catch (error) {
    // 4006: the daily free allocation is used up.
    if (/4006|allocation/i.test(error instanceof Error ? error.message : "")) {
      const midnight = new Date(now);
      midnight.setUTCHours(24, 0, 0, 0);
      pausedUntil = midnight.getTime();
    }
    return null;
  }
  const raw = modelJson(answer);
  const filters = raw ? await withPlace(db, sanitize(raw), raw.place) : null;
  if (memo.size >= MEMO_SIZE) memo.delete(memo.keys().next().value!);
  memo.set(key, { filters });
  return filters;
}

/** The model's JSON object, whether it came parsed or as text. */
function modelJson(answer: unknown): Record<string, unknown> | null {
  let value = (answer as { response?: unknown } | null)?.response;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Only catalog codes, whole numbers in range and ranges in order; the rest is dropped. */
export function sanitize(raw: Record<string, unknown>): Interpreted {
  const out: Interpreted = {};
  for (const [field, list] of Object.entries(LISTS) as [ListField, CatalogList][]) {
    const value = raw[field];
    if (!Array.isArray(value)) continue;
    const allowed = new Set(catalogCodes(catalogSeed, list));
    const codes = [...new Set(value.filter((v): v is string => typeof v === "string"))].filter(
      (code) => allowed.has(code),
    );
    if (codes.length) out[field] = codes as never;
  }
  // A subtype must belong to a chosen category.
  if (out.subtype && out.category) {
    const under = new Set(out.category.flatMap((category) => subtypesOf(catalogSeed, category)));
    out.subtype = out.subtype.filter((code) => under.has(code));
    if (!out.subtype.length) delete out.subtype;
  }
  for (const field of NUMBERS) {
    const value = raw[field];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0)
      out[field] = Math.round(value);
  }
  if (out.priceMin !== undefined || out.priceMax !== undefined)
    out.currency = raw.currency === "SYP" ? "SYP" : "USD";
  // Whatever the query schema refuses (a list too long, a range upside down) is left out.
  const check = listingSearchQuerySchema.safeParse(out);
  if (check.success) return out;
  const bad = new Set(check.error.issues.map((issue) => String(issue.path[0])));
  for (const field of bad) delete out[field as keyof Interpreted];
  for (const [min, max] of [
    ["priceMin", "priceMax"],
    ["areaMin", "areaMax"],
    ["roomsMin", "roomsMax"],
  ] as const)
    if (bad.has(max)) delete out[min];
  if (out.priceMin === undefined && out.priceMax === undefined) delete out.currency;
  return listingSearchQuerySchema.safeParse(out).success ? out : {};
}

// The areas named exactly (with or without the article), else the closest name holding it.
const PLACES = `SELECT a.pcode, (f.ar IN ($1::text, 'ال' || $1::text) OR f.en = $2::text) AS exact
  FROM realestate.admin_areas a
  CROSS JOIN LATERAL (SELECT ${foldSql("a.name_ar")} AS ar, lower(a.name_en) AS en) f
  WHERE f.ar IN ($1::text, 'ال' || $1::text) OR f.en = $2::text
    OR (length($1::text) >= 3 AND f.ar LIKE '%' || $1::text || '%')
  ORDER BY exact DESC, length(f.ar), a.pcode LIMIT 10`;

async function withPlace(db: Db, filters: Interpreted, place: unknown) {
  if (typeof place === "string" && place.trim()) {
    const folded = foldName(place.trim());
    const rows = await db.query<{ pcode: string; exact: boolean }>(PLACES, [
      folded,
      place.trim().toLowerCase(),
    ]);
    const exact = rows.filter((row) => row.exact).slice(0, 5);
    const pcodes = (exact.length ? exact : rows.slice(0, 1)).map((row) => row.pcode);
    if (pcodes.length) filters.adminArea = pcodes;
  }
  return Object.keys(filters).length ? filters : null;
}

/** The zone words and the parcel number at the end of `q`; null without both. */
export function parcelReference(q: string): { zone: string; number: string } | null {
  const match =
    /^(.*\S)\s+([0-9\u0660-\u0669\u06f0-\u06f9]{1,7}(?:[/-][0-9\u0660-\u0669\u06f0-\u06f9]{1,5}){0,2})$/.exec(
      q.trim(),
    );
  if (!match) return null;
  return { zone: match[1]!.trim(), number: foldName(match[2]!) };
}

// A published parcel with that number in that zone and at least one searchable listing.
const PARCEL_MATCH = `SELECT 1 FROM realestate.listings l
  LEFT JOIN realestate.building_units u ON u.id = l.unit_id AND u.deleted_at IS NULL
  JOIN realestate.parcels pa ON pa.id = COALESCE(l.parcel_id, u.parcel_id)
    AND pa.status = 'published'
  WHERE l.status IN ('active', 'under_offer')
    AND pa.parcel_number = $1 AND ${foldSql("pa.cadastral_zone")} = $2
  LIMIT 1`;

async function parcelListingExists(
  db: Db,
  reference: { zone: string; number: string },
): Promise<boolean> {
  const rows = await db.query(PARCEL_MATCH, [reference.number, foldName(reference.zone)]);
  return rows.length > 0;
}

/**
 * The search the API runs for `query`: filters read from `q` fill the fields the query leaves
 * out (the URL's own filters win) and replace the text match. `interpreted` is what was used.
 * A cadastral reference ("المزة 9101") is read before the model, and the model is skipped when
 * a published listing matches it.
 */
export async function smartQuery(
  ai: SmartAi | undefined,
  db: Db,
  query: ListingSearchQuery,
): Promise<{ query: ListingSearchQuery; interpreted: Interpreted | null }> {
  const reference = query.q ? parcelReference(query.q) : null;
  if (reference && (await parcelListingExists(db, reference))) {
    const applied: Interpreted = {
      cadastralZone: reference.zone,
      parcelNumber: reference.number,
    };
    const { q: _q, ...rest } = query;
    return { query: { ...rest, ...applied }, interpreted: applied };
  }
  const found = query.q ? await interpret(ai, db, query.q) : null;
  if (!found) return { query, interpreted: null };
  const applied: Interpreted = {};
  for (const [field, value] of Object.entries(found) as [keyof Interpreted, never][])
    if (field !== "currency" && query[field] === undefined) applied[field] = value;
  if (applied.priceMin !== undefined || applied.priceMax !== undefined)
    applied.currency = found.currency;
  if (!Object.keys(applied).length) return { query, interpreted: null };
  const { q: _q, ...rest } = query;
  return { query: { ...rest, ...applied }, interpreted: applied };
}
