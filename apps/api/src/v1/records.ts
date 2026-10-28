import type { Context } from "hono";
import { catalogSeed, isCatalogCode, subtypesOf } from "@damascus/shared";
import { iso } from "../db";
import { fail } from "./errors";
import { day, localized, money, point, type Params } from "./sql";

// Back-office records as JSON built in the database, in the contract's full shapes. A write is
// one statement: its answer is the written row's JSON, stored as that version's snapshot in
// realestate.history.

export type HistoryEntity =
  | "parcel"
  | "party"
  | "right"
  | "building_unit"
  | "listing"
  | "project"
  | "project_unit"
  | "media"
  | "agency";

const meta = (r: string) => `'id', ${r}.id, 'version', ${r}.version,
    'createdAt', ${iso(`${r}.created_at`)}, 'updatedAt', ${iso(`${r}.updated_at`)},
    'createdBy', ${r}.created_by, 'updatedBy', ${r}.updated_by`;

/** `listingSchema`. */
export function listingRecord(l: string): string {
  return `json_build_object(${meta(l)}, 'status', ${l}.status, 'authorId', ${l}.author_id,
    'publishedAt', ${iso(`${l}.published_at`)}, 'priceUsd', ${l}.price_usd,
    'adminArea', ${l}.admin_area, 'category', ${l}.category, 'subtype', ${l}.subtype,
    'dealType', ${l}.deal_type, 'title', ${localized(`${l}.title`)},
    'description', ${localized(`${l}.description`)},
    'price', ${money(`${l}.price_amount`, `${l}.price_currency`)}, 'rentPeriod', ${l}.rent_period,
    'negotiable', ${l}.negotiable, 'areaM2', ${l}.area_m2, 'rooms', ${l}.rooms,
    'bathrooms', ${l}.bathrooms, 'floor', ${l}.floor, 'buildYear', ${l}.build_year,
    'titleDocument', ${l}.title_document, 'amenities', to_json(${l}.amenities),
    'parcelId', ${l}.parcel_id, 'unitId', ${l}.unit_id, 'projectId', ${l}.project_id,
    'location', ${point(`${l}.location`)}, 'locationPrecision', ${l}.location_precision,
    'contact', json_build_object('name', ${l}.contact_name, 'phone', ${l}.contact_phone,
      'whatsapp', ${l}.contact_whatsapp),
    'agencyId', ${l}.agency_id, 'validFrom', ${day(`${l}.valid_from`)},
    'validUntil', ${day(`${l}.valid_until`)})`;
}

/** `mediaSchema[]` of one owner in gallery order, staff-only media included. */
export function mediaRecords(ownerType: "listing" | "project" | "parcel", ownerId: string): string {
  return `COALESCE((SELECT json_agg(json_build_object(${meta("m")}, 'ownerType', m.owner_type,
      'ownerId', m.owner_id, 'kind', m.kind, 'caption', ${localized("m.caption")},
      'position', m.position, 'visibility', m.visibility, 'key', m.key,
      'contentType', m.content_type, 'bytes', m.bytes, 'width', m.width, 'height', m.height)
      ORDER BY m.position, m.id)
    FROM realestate.media m
    WHERE m.owner_type = '${ownerType}' AND m.owner_id = ${ownerId}
      AND m.deleted_at IS NULL), '[]'::json)`;
}

/** `buildingUnitSchema`. */
export function unitRecord(u: string): string {
  return `json_build_object(${meta(u)}, 'parcelId', ${u}.parcel_id,
    'buildingSourceId', ${u}.building_source_id, 'location', ${point(`${u}.location`)},
    'subtype', ${u}.subtype, 'floor', ${u}.floor, 'unitNumber', ${u}.unit_number,
    'areaM2', ${u}.area_m2, 'rooms', ${u}.rooms, 'bathrooms', ${u}.bathrooms)`;
}

/** `projectSchema`; `parcelIds` is a SQL uuid[] expression. */
export function projectRecord(p: string, parcelIds: string): string {
  return `json_build_object(${meta(p)}, 'name', ${localized(`${p}.name`)},
    'description', ${localized(`${p}.description`)},
    'developerName', ${localized(`${p}.developer_name`)}, 'stage', ${p}.stage,
    'location', ${point(`${p}.location`)}, 'footprint', ST_AsGeoJSON(${p}.footprint)::json,
    'parcelIds', to_json(${parcelIds}), 'deliveryDate', ${day(`${p}.delivery_date`)},
    'unitsTotal', ${p}.units_total, 'paymentPlan', ${localized(`${p}.payment_plan`)})`;
}

/** `projectUnitSchema`. */
export function projectUnitRecord(u: string): string {
  return `json_build_object(${meta(u)}, 'projectId', ${u}.project_id, 'label', ${u}.label,
    'subtype', ${u}.subtype, 'floor', ${u}.floor, 'areaM2', ${u}.area_m2, 'rooms', ${u}.rooms,
    'price', ${money(`${u}.price_amount`, `${u}.price_currency`)},
    'availability', ${u}.availability, 'buildingSourceId', ${u}.building_source_id)`;
}

/** A soft-deleted record's snapshot: the record plus when it was deleted. */
export function deleted(record: (row: string) => string) {
  return (row: string) =>
    `${record(row)}::jsonb || jsonb_build_object('deletedAt', ${iso(`${row}.deleted_at`)})`;
}

/**
 * The start of a write statement: `ctes` end with `w`, the written row (none when the write
 * was refused). Adds `j` (its JSON as `record`) and `h` (the history row for its version).
 */
export function withHistory(
  entity: HistoryEntity,
  ctes: string[],
  record: (row: string) => string,
  actor: string,
): string {
  return `WITH ${ctes.join(",\n")},
    j AS (SELECT w.id, w.version, (${record("w")})::jsonb AS record FROM w),
    h AS (INSERT INTO realestate.history (entity_type, entity_id, version, snapshot, actor_id)
      SELECT '${entity}', j.id, j.version, j.record, ${actor} FROM j)`;
}

/** Column values for a write, as `column → SQL expression` (each a typed parameter). */
export type Values = Record<string, string>;
/** The values CTE `v`. */
export const valuesCte = (values: Values) =>
  `v AS (SELECT ${Object.entries(values)
    .map(([column, value]) => `${value} AS ${column}`)
    .join(", ")})`;
/** `(a, b) SELECT v.a, v.b` for an insert from `v`, after the given leading columns. */
export const insertFromValues = (values: Values, lead: Record<string, string>) => {
  const columns = [...Object.keys(lead), ...Object.keys(values)];
  const selected = [...Object.values(lead), ...Object.keys(values).map((c) => `v.${c}`)];
  return `(${columns.join(", ")}) SELECT ${selected.join(", ")} FROM v`;
};
/** `a = v.a, b = v.b` for an update from `v`. */
export const setFromValues = (values: Values) =>
  Object.keys(values)
    .map((column) => `${column} = v.${column}`)
    .join(", ");

/** A GeoJSON geometry parameter, or NULL. */
export function geometry(params: Params, value: unknown): string {
  return value === null
    ? "NULL::geometry"
    : `ST_SetSRID(ST_GeomFromGeoJSON(${params.add(JSON.stringify(value))}::text), 4326)`;
}

/**
 * The answer to a PUT: the record; else 404 when the caller cannot reach the row (`found` is
 * false), else 409 for a stale version or a taken id.
 */
export function written(c: Context, row: { record: unknown; found?: boolean } | undefined) {
  if (row?.record) return c.json(row.record);
  return row?.found === false ? fail(c, "not_found", 404) : fail(c, "conflict", 409);
}

// Catalog codes are checked here (unknown_code); the database checks only their form.
export function listingCodesKnown(listing: {
  category: string;
  subtype: string;
  titleDocument: string | null;
  amenities: string[];
}): boolean {
  return (
    subtypesOf(catalogSeed, listing.category).includes(listing.subtype) &&
    (listing.titleDocument === null ||
      isCatalogCode(catalogSeed, "title_document", listing.titleDocument)) &&
    listing.amenities.every((code) => isCatalogCode(catalogSeed, "amenity", code))
  );
}

/** Units and project units name any listing subtype. */
export const subtypeKnown = (code: string) => isCatalogCode(catalogSeed, "listing_subtype", code);
