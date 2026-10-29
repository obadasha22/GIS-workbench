import { iso } from "../db";

// SQL fragments that build the public JSON in the database, so a public answer is one row and
// the Worker spends almost no CPU on it (Workers Free allows 10 ms a request). The database
// tests check every shape against the contract schemas.

/** Approximate listings are shown on a 0.003° grid: about 330 m north-south, 280 m east-west. */
export const APPROXIMATE_GRID_DEG = 0.003;

/** `{ ar, en }` from `<prefix>_ar` / `<prefix>_en`; en is left out when null, the whole is null without ar. */
export function localized(prefix: string): string {
  return `CASE WHEN ${prefix}_ar IS NULL THEN NULL
    ELSE json_strip_nulls(json_build_object('ar', ${prefix}_ar, 'en', ${prefix}_en)) END`;
}

/** `{ amount, currency }` or null (price on request). */
export function money(amount: string, currency: string): string {
  return `CASE WHEN ${amount} IS NULL THEN NULL
    ELSE json_build_object('amount', ${amount}, 'currency', ${currency}) END`;
}

export function position(geometry: string): string {
  return `json_build_array(ST_X(${geometry}), ST_Y(${geometry}))`;
}

export function point(geometry: string): string {
  return `json_build_object('type', 'Point', 'coordinates', ${position(geometry)})`;
}

/** The point a listing is shown at: exact, or snapped to the grid when approximate. */
export function shownLocation(listing: string): string {
  return `CASE WHEN ${listing}.location_precision = 'approximate'
    THEN ST_SnapToGrid(${listing}.location, ${APPROXIMATE_GRID_DEG}) ELSE ${listing}.location END`;
}

export function day(column: string): string {
  return `to_char(${column}, 'YYYY-MM-DD')`;
}

/** Public media of one owner in gallery order, as `mediaPublicSchema[]`. */
export function publicMedia(ownerType: "listing" | "project", ownerId: string): string {
  return `COALESCE((SELECT json_agg(json_build_object('id', m.id, 'kind', m.kind, 'key', m.key,
      'contentType', m.content_type, 'width', m.width, 'height', m.height,
      'caption', ${localized("m.caption")}, 'position', m.position) ORDER BY m.position, m.id)
    FROM realestate.media m
    WHERE m.owner_type = '${ownerType}' AND m.owner_id = ${ownerId}
      AND m.visibility = 'public' AND m.deleted_at IS NULL), '[]'::json)`;
}

/** A published parcel as `parcelPublicSchema`: no notes, no source note, no editors. */
export function publicParcel(parcel: string): string {
  return `json_build_object('id', ${parcel}.id, 'geometry', ST_AsGeoJSON(${parcel}.geometry)::json,
    'cadastralZone', ${parcel}.cadastral_zone, 'parcelNumber', ${parcel}.parcel_number,
    'areaDeclaredM2', ${parcel}.area_declared_m2, 'approximate', ${parcel}.approximate,
    'source', ${parcel}.source, 'confidence', ${parcel}.confidence,
    'legalClass', ${parcel}.legal_class, 'landUse', ${parcel}.land_use, 'zoning', ${parcel}.zoning,
    'insideMasterPlan', ${parcel}.inside_master_plan, 'maxFloors', ${parcel}.max_floors,
    'areaMeasuredM2', ${parcel}.area_measured_m2, 'adminArea', ${parcel}.admin_area,
    'centroid', ${point(`${parcel}.centroid`)}, 'updatedAt', ${iso(`${parcel}.updated_at`)})`;
}

/** Collects query parameters as $1, $2, …; only values that end up in the SQL are added. */
export class Params {
  readonly values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}
