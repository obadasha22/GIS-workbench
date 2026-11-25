import {
  areaGeometrySchema,
  catalogCodes,
  catalogStore,
  featureInputSchema,
  isCatalogCode,
  LEGAL_CLASSES,
  listingInputSchema,
  OFFER_METHODS,
  OWNER_KINDS,
  parcelInputSchema,
  parcelNumberSchema,
  phoneSchema,
  pointSchema,
  REGION_BBOX,
  subtypesOf,
  type AreaGeometry,
  type Catalog,
  type DealType,
  type FeatureInput,
  type Geometry,
  type LegalClass,
  type Listing,
  type ListingCategory,
  type ListingInput,
  type MapFeature,
  type OfferMethod,
  type OwnerKind,
  type Parcel,
  type ParcelInput,
  type Point,
  type User,
} from "@damascus/shared";
import { measurement } from "../../map/spatial";
import { pointOnSurface } from "../geometry";
import { deadlineIso, LISTING_DAYS, normalizePhone } from "../listing-form";
import { BackOfficeError, type BackOffice } from "./store";

/**
 * Placeholder E.164 contact phone used when staff create a quick draft listing without
 * entering a phone number yet. Staff can update it in `/admin/listings/:id` before review.
 */
export const DEFAULT_DRAFT_CONTACT_PHONE = "+963110000000";
export const DEFAULT_DRAFT_CONTACT_NAME_AR = "فريق البيانات";

export type PromoteErrorCode =
  | "polygon_required"
  | "point_or_polygon_required"
  | "outside_region"
  | "invalid_geometry"
  | "zone_required"
  | "title_required"
  | "area_required"
  | "phone_invalid"
  | "deadline_required"
  | "parcel_overlap"
  | "access_denied"
  | "invalid_input"
  | "unknown_code"
  | "conflict"
  | "storage_unavailable"
  | "parcel_unavailable";

export class PromoteError extends Error {
  constructor(readonly code: PromoteErrorCode) {
    super(code);
    this.name = "PromoteError";
  }
}

export type EligibilityReason =
  | "polygon_required"
  | "point_or_polygon_required"
  | "outside_region"
  | "invalid_geometry";

export interface FeaturePromoteDefaults {
  geometryType: Geometry["type"];
  areaGeometry: AreaGeometry | null;
  locationPoint: Point | null;
  centroid: [number, number] | null;
  areaSqM: number;
  dunums: number;
  vertices: number;
  canCreateParcel: boolean;
  parcelEligibilityReason: EligibilityReason | null;
  canCreateListing: boolean;
  listingEligibilityReason: EligibilityReason | null;
  parcelCode: string;
  parcelNumber: string | null;
  cadastralZone: string;
  locationSummary: string;
  titleAr: string;
  titleEn: string;
  landUse: string | null;
  zoning: string | null;
  zoningCode: string;
  floors: number | null;
  zoningNotes: string;
  ownerKind: OwnerKind;
  legalClass: LegalClass | null;
  source: ParcelInput["source"];
  confidence: ParcelInput["confidence"];
  category: ListingCategory;
  subtype: string;
  linkedParcelId: string | null;
}

export type PromoteBackOffice = Pick<BackOffice, "putParcel" | "putListing"> & {
  saveParcel?: (id: string, body: ParcelInput) => Promise<Parcel>;
  saveListing?: (id: string, body: ListingInput) => Promise<Listing>;
};

export interface PromoteDependencies {
  data: PromoteBackOffice;
  saveFeature?: (id: string, input: FeatureInput) => Promise<MapFeature>;
  onUpdateProperties?: (properties: Record<string, unknown>) => void | Promise<void>;
  changed?: () => void;
  user?: Pick<User, "id" | "displayName" | "role"> | null;
  catalog?: Catalog;
  now?: () => Date;
  createId?: () => string;
}

export interface PromoteParcelInput {
  parcelCode?: string;
  parcelNumber?: string | null;
  cadastralZone?: string;
  locationSummary?: string;
  titleAr?: string;
  titleEn?: string;
  ownerKind?: OwnerKind;
  legalClass?: LegalClass | null;
  source?: ParcelInput["source"];
  confidence?: ParcelInput["confidence"];
  approximate?: boolean;
  landUse?: string | null;
  zoning?: string | null;
  insideMasterPlan?: boolean | null;
  maxFloors?: number | null;
  areaDeclaredM2?: number | null;
  zoningNotes?: string;
}

export interface PromoteParcelResult {
  parcel: Parcel;
  parcelId: string;
  parcelUrl: "/admin/parcels";
  parcelDetailUrl: string;
  featureLinked: boolean;
  updatedFeature?: MapFeature;
  linkError?: string;
}

export interface PromoteListingInput {
  titleAr?: string;
  titleEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
  category?: ListingCategory;
  subtype?: string;
  dealType?: DealType;
  rentPeriod?: "month" | "year";
  offerMethod?: OfferMethod;
  /** Date string `YYYY-MM-DD` for auction or tender deadline. */
  offerDeadline?: string;
  announcementRef?: string;
  ownerKind?: OwnerKind;
  ownerPartyId?: string | null;
  areaM2?: number;
  priceAmount?: number | null;
  currency?: "SYP" | "USD";
  contactName?: string;
  contactPhone?: string;
  whatsapp?: boolean;
  location?: Point;
  /** Reuse `feature.linkedParcelId` when present (defaults to true). */
  useExistingParcel?: boolean;
  /** Explicit parcel ID to attach, overriding feature's link. */
  parcelId?: string | null;
  /** If true and feature is a polygon with no linked parcel, creates & links a parcel first. */
  createParcelIfMissing?: boolean;
  /** Optional overrides for the auto-created parcel when `createParcelIfMissing` is true. */
  parcelInput?: PromoteParcelInput;
}

export interface PromoteListingResult {
  parcelId: string | null;
  parcel?: Parcel;
  listing: Listing;
  listingId: string;
  listingUrl: "/admin/listings";
  listingDetailUrl: string;
  parcelUrl: "/admin/parcels";
  parcelDetailUrl: string | null;
  featureLinked: boolean;
  updatedFeature?: MapFeature;
  linkError?: string;
}

/** Whether a GIS feature geometry type is eligible for parcel or listing promotion. */
export function isPromotableGeometry(geometry: Geometry): boolean {
  return (
    geometry.type === "Point" ||
    geometry.type === "Polygon" ||
    geometry.type === "MultiPolygon"
  );
}

/** Converts Arabic-Indic digits to ASCII and validates against `parcelNumberSchema`. */
export function normalizeParcelNumber(raw: string): string | null {
  const ascii = raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/\s*([/-])\s*/g, "$1");
  if (!ascii) return null;
  return parcelNumberSchema.safeParse(ascii).success ? ascii : null;
}

function readStringProp(props: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const val = props[key];
    if (typeof val === "string" && val.trim()) return val.trim();
    if (typeof val === "number" && Number.isFinite(val)) return String(val);
  }
  return "";
}

function readPositiveNumberProp(props: Record<string, unknown>, keys: readonly string[]): number {
  for (const key of keys) {
    const val = props[key];
    if (typeof val === "number" && Number.isFinite(val) && val > 0) return val;
    if (typeof val === "string" && val.trim()) {
      const parsed = Number(val.replace(/[,٬\s]/g, ""));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 0;
}

function readFloorsProp(props: Record<string, unknown>): number | null {
  for (const key of ["maxFloors", "max_floors", "floors", "floorCount"]) {
    const val = props[key];
    const num = typeof val === "number" ? val : typeof val === "string" ? Number(val.trim()) : NaN;
    if (Number.isInteger(num) && num >= 0 && num <= 100) return num;
  }
  return null;
}

function isInsideRegionBbox(lon: number, lat: number): boolean {
  return (
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    lon >= REGION_BBOX[0] &&
    lon <= REGION_BBOX[2] &&
    lat >= REGION_BBOX[1] &&
    lat <= REGION_BBOX[3]
  );
}

function strip2DPosition(pos: readonly number[]): [number, number] {
  return [pos[0] ?? 0, pos[1] ?? 0];
}

function toRaw2DAreaGeometry(geometry: Geometry): AreaGeometry | null {
  if (geometry.type === "Polygon") {
    return {
      type: "Polygon",
      coordinates: geometry.coordinates.map((ring) => ring.map(strip2DPosition)),
    };
  }
  if (geometry.type === "MultiPolygon") {
    return {
      type: "MultiPolygon",
      coordinates: geometry.coordinates.map((poly) =>
        poly.map((ring) => ring.map(strip2DPosition)),
      ),
    };
  }
  return null;
}

function allPositionsInsideRegion(geometry: Geometry): boolean {
  if (geometry.type === "Point") {
    return isInsideRegionBbox(geometry.coordinates[0], geometry.coordinates[1]);
  }
  if (geometry.type === "Polygon") {
    return geometry.coordinates.every((ring) =>
      ring.every(([lon, lat]) => isInsideRegionBbox(lon, lat)),
    );
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.every((poly) =>
      poly.every((ring) => ring.every(([lon, lat]) => isInsideRegionBbox(lon, lat))),
    );
  }
  return false;
}

function normalizeCodeToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function resolveCatalogLandUse(raw: string, catalog: Catalog): string | null {
  if (!raw) return null;
  const code = normalizeCodeToken(raw);
  if (isCatalogCode(catalog, "land_use", code)) return code;
  if (code === "public" && isCatalogCode(catalog, "land_use", "public_facility")) {
    return "public_facility";
  }
  if (code === "office" && isCatalogCode(catalog, "land_use", "commercial")) {
    return "commercial";
  }
  if ((code === "park" || code === "garden") && isCatalogCode(catalog, "land_use", "green_space")) {
    return "green_space";
  }
  return null;
}

function resolveCatalogZoning(raw: string, catalog: Catalog): string | null {
  if (!raw) return null;
  const code = normalizeCodeToken(raw);
  if (isCatalogCode(catalog, "zoning", code)) return code;
  const withSuffix = `${code}_zone`;
  if (isCatalogCode(catalog, "zoning", withSuffix)) return withSuffix;
  return null;
}

function inferCategoryAndSubtype(
  landUse: string | null,
  floors: number | null,
  geometryType: Geometry["type"],
  catalog: Catalog,
): { category: ListingCategory; subtype: string } {
  const activeCategories = catalogCodes(catalog, "listing_category");
  const pick = (preferredCategory: string, preferredSubtype?: string) => {
    const category = activeCategories.includes(preferredCategory)
      ? preferredCategory
      : (activeCategories[0] ?? "land_agricultural");
    const subs = subtypesOf(catalog, category);
    const subtype =
      preferredSubtype && subs.includes(preferredSubtype) ? preferredSubtype : (subs[0] ?? "");
    return { category, subtype };
  };

  if (landUse === "residential") {
    return pick("residential", floors && floors > 1 ? "residential_building" : "villa");
  }
  if (landUse === "commercial") {
    return pick("commercial", floors && floors > 1 ? "commercial_building" : "office");
  }
  if (landUse === "industrial") {
    return pick("industrial", floors && floors > 0 ? "industrial_facility" : "industrial_land");
  }
  if (landUse === "tourism") {
    return pick("tourism", floors && floors > 0 ? "tourism_facility" : "tourism_land");
  }
  if (landUse === "mixed") {
    return pick("mixed_use", floors && floors > 0 ? "mixed_use_building" : "mixed_use_land");
  }
  if (landUse === "agricultural") {
    return pick("land_agricultural", "agricultural_land");
  }
  if (geometryType === "Point") {
    return pick("residential", "apartment");
  }
  return pick("land_agricultural", "building_plot");
}

function isLatinOnlyText(value: string): boolean {
  return /[A-Za-z]/.test(value) && !/[\u0600-\u06FF]/.test(value);
}

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function inferLegalClassFromOwner(ownerKind?: OwnerKind): LegalClass | null {
  if (!ownerKind) return null;
  switch (ownerKind) {
    case "waqf":
      return "waqf";
    case "state":
      return "amiri";
    case "municipality":
      return "matruka_mahmiya";
    case "private":
    case "cooperative":
      return "mulk";
  }
}

function buildParcelNotes(input: PromoteParcelInput, defaults: FeaturePromoteDefaults): {
  notes: string | null;
  sourceNote: string | null;
} {
  const noteParts: string[] = [];
  const rawCode = (input.parcelCode ?? defaults.parcelCode).trim();
  const normalizedNum = normalizeParcelNumber(input.parcelNumber ?? rawCode);

  if (rawCode && !normalizedNum) {
    noteParts.push(`CAD Parcel Code: ${rawCode}`);
  }
  const titleAr = input.titleAr?.trim() ?? "";
  const titleEn = input.titleEn?.trim() ?? "";
  if (titleAr) noteParts.push(`Title (AR): ${titleAr}`);
  if (titleEn) noteParts.push(`Title (EN): ${titleEn}`);
  if (input.ownerKind) noteParts.push(`Owner Kind: ${input.ownerKind}`);
  const locationSummary = input.locationSummary?.trim() ?? "";
  if (locationSummary && locationSummary !== (input.cadastralZone?.trim() ?? "")) {
    noteParts.push(`Location: ${locationSummary}`);
  }
  const zoningNotes = input.zoningNotes?.trim() ?? "";
  if (zoningNotes) noteParts.push(zoningNotes);

  const notes = noteParts.length > 0 ? noteParts.join("\n").slice(0, 2000) : null;
  const sourceNoteParts: string[] = [];
  if (rawCode) sourceNoteParts.push(`GIS ${rawCode}`);
  if (defaults.areaSqM > 0) sourceNoteParts.push(`Karney ${defaults.areaSqM.toFixed(1)} m²`);
  const sourceNote =
    sourceNoteParts.length > 0 ? sourceNoteParts.join(" · ").slice(0, 500) : null;

  return { notes, sourceNote };
}

/**
 * Maps unknown errors from `BackOffice`, `GisLayers`, or Zod into typed `PromoteErrorCode`s.
 */
export function toPromoteErrorCode(error: unknown): PromoteErrorCode {
  if (error instanceof PromoteError) return error.code;
  if (error instanceof BackOfficeError) {
    switch (error.code) {
      case "parcel_overlap":
      case "access_denied":
      case "invalid_input":
      case "unknown_code":
      case "conflict":
      case "storage_unavailable":
      case "parcel_unavailable":
        return error.code;
      default:
        return "invalid_input";
    }
  }
  if (
    error instanceof Error &&
    error.name === "GisLayersError" &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    if (error.code === "conflict") return "conflict";
    if (error.code === "access_denied") return "access_denied";
    return "storage_unavailable";
  }
  return "invalid_input";
}

/**
 * Extracts clean, schema-aligned parcel & listing defaults from a GIS feature, computing
 * Karney WGS84 ellipsoidal area/dunums and validating geometry eligibility.
 */
export function extractFeaturePromoteDefaults(
  feature: MapFeature,
  layerName?: string,
  catalog: Catalog = catalogStore.get(),
): FeaturePromoteDefaults {
  const props = feature.properties ?? {};
  const metrics = measurement(feature.geometry);

  let areaGeometry: AreaGeometry | null = null;
  let locationPoint: Point | null = null;
  let centroid: [number, number] | null = null;
  let canCreateParcel = false;
  let parcelEligibilityReason: EligibilityReason | null = null;
  let canCreateListing = false;
  let listingEligibilityReason: EligibilityReason | null = null;

  if (feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon") {
    const rawArea = toRaw2DAreaGeometry(feature.geometry);
    if (rawArea) {
      const surfacePt = pointOnSurface(rawArea);
      centroid = [surfacePt.coordinates[0], surfacePt.coordinates[1]];
      const parsedArea = areaGeometrySchema.safeParse(rawArea);
      if (parsedArea.success) {
        areaGeometry = parsedArea.data;
        canCreateParcel = true;
      } else {
        parcelEligibilityReason = allPositionsInsideRegion(feature.geometry)
          ? "invalid_geometry"
          : "outside_region";
      }

      const parsedPoint = pointSchema.safeParse(surfacePt);
      if (parsedPoint.success && (parsedArea.success || metrics.area >= 1)) {
        locationPoint = parsedPoint.data;
        canCreateListing = true;
      } else {
        listingEligibilityReason = parsedPoint.success ? "invalid_geometry" : "outside_region";
      }
    } else {
      parcelEligibilityReason = "invalid_geometry";
      listingEligibilityReason = "invalid_geometry";
    }
  } else if (feature.geometry.type === "Point") {
    const pt2d: [number, number] = [
      feature.geometry.coordinates[0],
      feature.geometry.coordinates[1],
    ];
    centroid = pt2d;
    parcelEligibilityReason = "polygon_required";
    const parsedPoint = pointSchema.safeParse({ type: "Point", coordinates: pt2d });
    if (parsedPoint.success) {
      locationPoint = parsedPoint.data;
      canCreateListing = true;
    } else {
      listingEligibilityReason = "outside_region";
    }
  } else {
    parcelEligibilityReason = "polygon_required";
    listingEligibilityReason = "point_or_polygon_required";
  }

  const rawAreaSqM =
    feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon"
      ? metrics.area
      : readPositiveNumberProp(props, ["areaSqM", "areaM2", "area_m2", "area"]);
  const areaSqM = Math.round(rawAreaSqM * 10) / 10;
  const dunums = Math.round((areaSqM / 1000) * 1000) / 1000;

  const parcelCode = readStringProp(props, [
    "parcelCode",
    "parcel_code",
    "code",
    "plotCode",
    "plot_code",
    "parcelNumber",
    "parcel_number",
    "cadCode",
    "plot_id",
  ]);
  const parcelNumber = normalizeParcelNumber(
    readStringProp(props, ["parcelNumber", "parcel_number"]) || parcelCode,
  );

  const governorate = readStringProp(props, ["governorate", "adm1", "city"]);
  const district = readStringProp(props, ["district", "adm2"]);
  const neighbourhood = readStringProp(props, [
    "neighbourhood",
    "neighborhood",
    "cadastralZone",
    "cadastral_zone",
    "zone",
    "areaName",
    "location",
  ]);
  const cadastralZone =
    readStringProp(props, ["cadastralZone", "cadastral_zone", "neighbourhood", "neighborhood"]) ||
    neighbourhood ||
    district ||
    governorate ||
    "";
  const locationParts = [...new Set([neighbourhood, district, governorate].filter(Boolean))];
  const locationSummary = locationParts.join(" — ") || layerName?.trim() || "";

  const rawName = readStringProp(props, ["name", "title"]);
  const explicitTitleAr = readStringProp(props, ["titleAr", "title_ar", "nameAr", "name_ar"]);
  const explicitTitleEn = readStringProp(props, ["titleEn", "title_en", "nameEn", "name_en"]);

  const titleAr =
    explicitTitleAr ||
    (rawName && !isLatinOnlyText(rawName) ? rawName : "") ||
    (parcelCode ? `مقسم ${parcelCode}` : "") ||
    rawName ||
    layerName?.trim() ||
    "";
  const titleEn =
    explicitTitleEn ||
    (rawName && isLatinOnlyText(rawName) ? rawName : "") ||
    (parcelCode ? `Parcel ${parcelCode}` : "");

  const rawLandUse = readStringProp(props, ["landUse", "land_use", "use"]);
  const rawZoningCode = readStringProp(props, ["zoningCode", "zoning_code", "zoning"]);
  const landUse = resolveCatalogLandUse(rawLandUse, catalog);
  const zoning = resolveCatalogZoning(rawZoningCode, catalog);
  const floors = readFloorsProp(props);

  const zoningNoteParts: string[] = [];
  if (rawZoningCode && !zoning) zoningNoteParts.push(`Zoning: ${rawZoningCode}`);
  if (rawLandUse && !landUse) zoningNoteParts.push(`Land use: ${rawLandUse}`);
  if (floors !== null) zoningNoteParts.push(`Floors: ${floors}`);
  const existingNotes = readStringProp(props, ["zoningNotes", "zoning_notes", "notes", "description"]);
  if (existingNotes) zoningNoteParts.push(existingNotes);
  const zoningNotes = zoningNoteParts.join(" · ");

  const rawOwnerKind = normalizeCodeToken(readStringProp(props, ["ownerKind", "owner_kind"]));
  const ownerKind: OwnerKind = (OWNER_KINDS as readonly string[]).includes(rawOwnerKind)
    ? (rawOwnerKind as OwnerKind)
    : "private";

  const rawLegalClass = normalizeCodeToken(readStringProp(props, ["legalClass", "legal_class"]));
  const legalClass: LegalClass | null = (LEGAL_CLASSES as readonly string[]).includes(rawLegalClass)
    ? (rawLegalClass as LegalClass)
    : null;

  const isCadImported = Boolean(
    props.parcelCode || props.sourceLayer || props.cadLayer || props.dxfLayer,
  );
  const source: ParcelInput["source"] = isCadImported ? "import" : "team_trace";
  const confidence: ParcelInput["confidence"] = "medium";

  const { category, subtype } = inferCategoryAndSubtype(
    landUse,
    floors,
    feature.geometry.type,
    catalog,
  );

  const linkedParcelId =
    feature.linkedParcelId ??
    (typeof props.linkedParcelId === "string" && props.linkedParcelId.trim()
      ? props.linkedParcelId.trim()
      : null);

  return {
    geometryType: feature.geometry.type,
    areaGeometry,
    locationPoint,
    centroid,
    areaSqM,
    dunums,
    vertices: metrics.vertices,
    canCreateParcel,
    parcelEligibilityReason,
    canCreateListing,
    listingEligibilityReason,
    parcelCode,
    parcelNumber,
    cadastralZone,
    locationSummary,
    titleAr,
    titleEn,
    landUse,
    zoning,
    zoningCode: rawZoningCode,
    floors,
    zoningNotes,
    ownerKind,
    legalClass,
    source,
    confidence,
    category,
    subtype,
    linkedParcelId,
  };
}

async function persistFeatureLink(
  deps: PromoteDependencies,
  feature: MapFeature,
  parcelId: string,
  parcelCode?: string,
): Promise<{ featureLinked: boolean; updatedFeature?: MapFeature; linkError?: string }> {
  const nextProps = {
    ...feature.properties,
    ...(parcelCode && !feature.properties.parcelCode ? { parcelCode } : {}),
  };

  if (deps.saveFeature) {
    try {
      const featureInput: FeatureInput = featureInputSchema.parse({
        layerId: feature.layerId,
        geometry: feature.geometry,
        properties: nextProps,
        ...(feature.published !== undefined && { published: feature.published }),
        ...(feature.style !== undefined && { style: feature.style }),
        ...(feature.basemapSourceId !== undefined && {
          basemapSourceId: feature.basemapSourceId,
        }),
        linkedParcelId: parcelId,
        version: feature.version,
      });
      const updatedFeature = await deps.saveFeature(feature.id, featureInput);
      return { featureLinked: true, updatedFeature };
    } catch (error) {
      return { featureLinked: false, linkError: toPromoteErrorCode(error) };
    }
  }

  if (deps.onUpdateProperties) {
    try {
      await deps.onUpdateProperties({ ...nextProps, linkedParcelId: parcelId });
      return {
        featureLinked: true,
        updatedFeature: {
          ...feature,
          properties: { ...nextProps, linkedParcelId: parcelId },
          linkedParcelId: parcelId,
        },
      };
    } catch (error) {
      return { featureLinked: false, linkError: toPromoteErrorCode(error) };
    }
  }

  return { featureLinked: false };
}

/**
 * Promotes a Polygon/MultiPolygon GIS feature into a `realestate.parcels` draft record via the
 * BackOffice data layer (`putParcel`), and persists `linkedParcelId` back onto the GIS feature.
 */
export async function promoteFeatureToParcel(
  deps: PromoteDependencies,
  feature: MapFeature,
  input: PromoteParcelInput = {},
): Promise<PromoteParcelResult> {
  const catalog = deps.catalog ?? catalogStore.get();
  const defaults = extractFeaturePromoteDefaults(feature, undefined, catalog);

  if (!defaults.canCreateParcel || !defaults.areaGeometry) {
    throw new PromoteError(defaults.parcelEligibilityReason ?? "polygon_required");
  }

  const rawCode = (input.parcelCode ?? defaults.parcelCode).trim();
  const parcelNumber =
    input.parcelNumber !== undefined
      ? input.parcelNumber
        ? normalizeParcelNumber(input.parcelNumber)
        : null
      : normalizeParcelNumber(rawCode);

  const cadastralZone =
    (input.cadastralZone ?? defaults.cadastralZone).trim() ||
    (input.locationSummary ?? defaults.locationSummary).trim() ||
    null;

  if (parcelNumber && !cadastralZone) {
    throw new PromoteError("zone_required");
  }

  const source = input.source ?? defaults.source;
  const approximate = source === "registry" ? (input.approximate ?? true) : true;
  const confidence = input.confidence ?? defaults.confidence;
  const legalClass =
    input.legalClass !== undefined
      ? input.legalClass
      : (defaults.legalClass ?? inferLegalClassFromOwner(input.ownerKind));

  const landUseCandidate = input.landUse !== undefined ? input.landUse : defaults.landUse;
  const landUse =
    landUseCandidate && isCatalogCode(catalog, "land_use", landUseCandidate)
      ? landUseCandidate
      : null;

  const zoningCandidate = input.zoning !== undefined ? input.zoning : defaults.zoning;
  const zoning =
    zoningCandidate && isCatalogCode(catalog, "zoning", zoningCandidate) ? zoningCandidate : null;

  const { notes, sourceNote } = buildParcelNotes(input, defaults);

  const payload = parcelInputSchema.parse({
    geometry: defaults.areaGeometry,
    cadastralZone,
    parcelNumber,
    areaDeclaredM2:
      input.areaDeclaredM2 && input.areaDeclaredM2 > 0 ? input.areaDeclaredM2 : null,
    approximate,
    source,
    confidence,
    sourceNote,
    legalClass,
    landUse,
    zoning,
    insideMasterPlan: input.insideMasterPlan ?? null,
    maxFloors: input.maxFloors !== undefined ? input.maxFloors : defaults.floors,
    notes,
    version: 0,
  });

  const parcelId = (deps.createId ?? (() => crypto.randomUUID()))();
  const saveParcel = deps.data.saveParcel ?? deps.data.putParcel.bind(deps.data);
  const parcel = await saveParcel(parcelId, payload);
  deps.changed?.();

  const linkResult = await persistFeatureLink(deps, feature, parcel.id, rawCode || undefined);

  return {
    parcel,
    parcelId: parcel.id,
    parcelUrl: "/admin/parcels",
    parcelDetailUrl: `/admin/parcels?id=${encodeURIComponent(parcel.id)}`,
    ...linkResult,
  };
}

/**
 * Promotes a Point/Polygon/MultiPolygon GIS feature into a draft `realestate.listings` record
 * via the BackOffice data layer (`putListing`), optionally reusing or creating a linked parcel.
 */
export async function promoteFeatureToListingDraft(
  deps: PromoteDependencies,
  feature: MapFeature,
  input: PromoteListingInput = {},
): Promise<PromoteListingResult> {
  const catalog = deps.catalog ?? catalogStore.get();
  const defaults = extractFeaturePromoteDefaults(feature, undefined, catalog);

  if (!defaults.canCreateListing && !input.location) {
    throw new PromoteError(defaults.listingEligibilityReason ?? "point_or_polygon_required");
  }

  const locationCandidate = input.location ?? defaults.locationPoint;
  const parsedLocation = pointSchema.safeParse(locationCandidate);
  if (!parsedLocation.success) {
    throw new PromoteError("outside_region");
  }

  const titleAr = (input.titleAr ?? defaults.titleAr).trim();
  if (!titleAr) {
    throw new PromoteError("title_required");
  }
  const titleEn = (input.titleEn ?? defaults.titleEn).trim();

  const areaM2 = input.areaM2 !== undefined ? input.areaM2 : defaults.areaSqM;
  if (!Number.isFinite(areaM2) || areaM2 <= 0) {
    throw new PromoteError("area_required");
  }

  const category = input.category ?? defaults.category;
  const validSubtypes = subtypesOf(catalog, category);
  const subtype =
    input.subtype && validSubtypes.includes(input.subtype)
      ? input.subtype
      : (validSubtypes[0] ?? defaults.subtype);
  if (!subtype || !validSubtypes.includes(subtype)) {
    throw new PromoteError("unknown_code");
  }

  const dealType: DealType = input.dealType ?? "sale";
  const offerMethod: OfferMethod =
    input.offerMethod && (OFFER_METHODS as readonly string[]).includes(input.offerMethod)
      ? input.offerMethod
      : "direct";
  const ownerKind: OwnerKind =
    input.ownerKind && (OWNER_KINDS as readonly string[]).includes(input.ownerKind)
      ? input.ownerKind
      : defaults.ownerKind;

  const today = (deps.now ?? (() => new Date()))().toISOString().slice(0, 10);
  const validFrom = today;
  const validUntil = addDays(today, LISTING_DAYS);

  const timed = offerMethod !== "direct";
  let offerDeadline: string | null = null;
  if (timed) {
    const deadlineDay = input.offerDeadline?.trim() || addDays(today, 30);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(deadlineDay) || deadlineDay < validFrom || deadlineDay > validUntil) {
      throw new PromoteError("deadline_required");
    }
    offerDeadline = deadlineIso(deadlineDay);
  }

  const contactName =
    input.contactName?.trim() || deps.user?.displayName?.trim() || DEFAULT_DRAFT_CONTACT_NAME_AR;
  const rawPhone = input.contactPhone?.trim() ?? "";
  const normalizedPhone = rawPhone ? normalizePhone(rawPhone) : DEFAULT_DRAFT_CONTACT_PHONE;
  if (!phoneSchema.safeParse(normalizedPhone).success) {
    throw new PromoteError("phone_invalid");
  }

  // Ensure parcel linkage if requested or already linked on the GIS feature.
  let parcelId: string | null =
    input.parcelId !== undefined
      ? input.parcelId
      : input.useExistingParcel !== false
        ? defaults.linkedParcelId
        : null;
  let createdParcel: Parcel | undefined;
  let featureLinked = Boolean(defaults.linkedParcelId && parcelId === defaults.linkedParcelId);
  let updatedFeature: MapFeature | undefined;
  let linkError: string | undefined;

  if (!parcelId && input.createParcelIfMissing && defaults.canCreateParcel) {
    const parcelResult = await promoteFeatureToParcel(deps, feature, {
      titleAr,
      titleEn: titleEn || undefined,
      ownerKind,
      ...input.parcelInput,
    });
    parcelId = parcelResult.parcelId;
    createdParcel = parcelResult.parcel;
    featureLinked = parcelResult.featureLinked;
    updatedFeature = parcelResult.updatedFeature;
    linkError = parcelResult.linkError;
  }

  const descriptionAr =
    input.descriptionAr?.trim() ||
    [
      titleAr,
      defaults.locationSummary ? `الموقع: ${defaults.locationSummary}` : "",
      `المساحة: ${Math.round(areaM2 * 10) / 10} م²`,
      defaults.zoningNotes || "",
    ]
      .filter(Boolean)
      .join(" — ")
      .slice(0, 5000);
  const descriptionEn = input.descriptionEn?.trim() || "";

  const price =
    input.priceAmount && Number.isFinite(input.priceAmount) && input.priceAmount > 0
      ? { amount: Math.round(input.priceAmount), currency: input.currency ?? "USD" }
      : null;

  const listingPayload = listingInputSchema.parse({
    category,
    subtype,
    dealType,
    title: { ar: titleAr.slice(0, 160), ...(titleEn ? { en: titleEn.slice(0, 160) } : {}) },
    description: {
      ar: descriptionAr,
      ...(descriptionEn ? { en: descriptionEn.slice(0, 5000) } : {}),
    },
    price,
    rentPeriod: dealType === "rent" ? (input.rentPeriod ?? "month") : null,
    negotiable: false,
    areaM2: Math.round(areaM2 * 10) / 10,
    sharesOffered: null,
    rooms: null,
    bathrooms: null,
    floor: null,
    buildYear: null,
    titleDocument: null,
    amenities: [],
    parcelId,
    unitId: null,
    projectId: null,
    location: parsedLocation.data,
    locationPrecision: "exact",
    contact: {
      name: contactName.slice(0, 100),
      phone: normalizedPhone,
      whatsapp: input.whatsapp ?? true,
    },
    agencyId: null,
    validFrom,
    validUntil,
    offerMethod,
    offerDeadline,
    announcementRef: timed ? input.announcementRef?.trim() || null : null,
    terms: null,
    investmentForm: null,
    investmentYears: null,
    availability: "available",
    ownerKind,
    ownerPartyId: ownerKind === "private" ? null : (input.ownerPartyId ?? null),
    version: 0,
  });

  const listingId = (deps.createId ?? (() => crypto.randomUUID()))();
  const saveListing = deps.data.saveListing ?? deps.data.putListing.bind(deps.data);
  const listing = await saveListing(listingId, listingPayload);
  deps.changed?.();

  return {
    parcelId,
    parcel: createdParcel,
    listing,
    listingId: listing.id,
    listingUrl: "/admin/listings",
    listingDetailUrl: `/admin/listings/${encodeURIComponent(listing.id)}`,
    parcelUrl: "/admin/parcels",
    parcelDetailUrl: parcelId ? `/admin/parcels?id=${encodeURIComponent(parcelId)}` : null,
    featureLinked,
    updatedFeature,
    linkError,
  };
}
