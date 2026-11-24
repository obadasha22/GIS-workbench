import {
  validatePropertiesAgainstFieldSchema,
  type FieldSchemaItem,
  type FieldSchemaType,
  type MapFeature,
} from "@damascus/shared";

export type ScalarPropertyValue = string | number | boolean | null;

export interface CoerceResult {
  value: ScalarPropertyValue;
  valid: boolean;
  reason?:
    | "required"
    | "invalid_number"
    | "invalid_integer"
    | "invalid_boolean"
    | "invalid_date"
    | "invalid_option";
}

export interface SchemaValidationIssue {
  key: string;
  reason: NonNullable<CoerceResult["reason"]> | "invalid_type";
  blocking: boolean;
}

export interface SchemaValidationResult {
  valid: boolean;
  issues: SchemaValidationIssue[];
  warnings: SchemaValidationIssue[];
  errors: SchemaValidationIssue[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/;
const DEFAULT_EXCLUDED_KEYS = new Set(["name", "notes"]);

const KNOWN_LABELS: Record<string, { ar: string; en: string }> = {
  floors: { ar: "عدد الطوابق", en: "Floors" },
  use: { ar: "الاستعمال", en: "Use" },
  zone: { ar: "المنطقة التنظيمية", en: "Zone" },
  plot: { ar: "رقم المقسم", en: "Plot" },
  plot_number: { ar: "رقم المقسم", en: "Plot Number" },
  parcel: { ar: "العقار", en: "Parcel" },
  block: { ar: "الكتلة", en: "Block" },
  status: { ar: "الحالة", en: "Status" },
  height: { ar: "الارتفاع", en: "Height" },
  area: { ar: "المساحة", en: "Area" },
  area_sqm: { ar: "المساحة (م²)", en: "Area (m²)" },
  code: { ar: "الرمز", en: "Code" },
  type: { ar: "النوع", en: "Type" },
  kind: { ar: "التصنيف", en: "Kind" },
  source: { ar: "المصدر", en: "Source" },
  owner: { ar: "المالك", en: "Owner" },
  handle: { ar: "المعرّف الهندسي", en: "CAD Handle" },
  layer: { ar: "الطبقة الأصلية", en: "Source Layer" },
  street: { ar: "الشارع", en: "Street" },
  width: { ar: "العرض", en: "Width" },
  date: { ar: "التاريخ", en: "Date" },
};

function humanizeKey(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function labelsForKey(key: string): { labelAr: string; labelEn: string } {
  const normalized = key.toLowerCase();
  const known = KNOWN_LABELS[normalized];
  if (known) return { labelAr: known.ar, labelEn: known.en };
  const human = humanizeKey(key);
  return { labelAr: human, labelEn: human };
}

function isNonEmpty(value: unknown): value is string | number | boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  return typeof value === "number" || typeof value === "boolean";
}

/**
 * Auto-infers a typed `FieldSchemaItem[]` from existing features (e.g., imported CAD/GeoJSON layers).
 * Detects `boolean`, `integer`, `number`, `date`, `select` (low-cardinality repeated strings), and `text`.
 * Defaults `showToClients` to `false` so client exposure remains an explicit supervisor decision.
 */
export function inferFieldSchemaFromFeatures(
  features: readonly Pick<MapFeature, "properties">[],
  options: {
    excludeKeys?: ReadonlySet<string>;
    maxFields?: number;
    maxSelectOptions?: number;
  } = {},
): FieldSchemaItem[] {
  const excludeKeys = options.excludeKeys ?? DEFAULT_EXCLUDED_KEYS;
  const maxFields = Math.min(50, Math.max(1, options.maxFields ?? 50));
  const maxSelectOptions = options.maxSelectOptions ?? 12;

  const samples = new Map<string, (string | number | boolean)[]>();
  const presence = new Map<string, number>();

  for (const feature of features) {
    for (const [rawKey, value] of Object.entries(feature.properties ?? {})) {
      const key = rawKey.trim();
      if (!key || key.length > 64 || excludeKeys.has(key)) continue;
      if (!samples.has(key)) samples.set(key, []);
      if (isNonEmpty(value)) {
        samples.get(key)!.push(value);
        presence.set(key, (presence.get(key) ?? 0) + 1);
      }
    }
  }

  const orderedKeys = [...samples.keys()]
    .sort((a, b) => (presence.get(b) ?? 0) - (presence.get(a) ?? 0) || a.localeCompare(b))
    .slice(0, maxFields);

  const items: FieldSchemaItem[] = [];
  for (const key of orderedKeys) {
    const values = samples.get(key) ?? [];
    const { labelAr, labelEn } = labelsForKey(key);

    let type: FieldSchemaType = "text";
    let selectOptions: string[] | undefined;

    if (values.length > 0) {
      if (values.every((v) => typeof v === "boolean")) {
        type = "boolean";
      } else if (values.every((v) => typeof v === "number" && Number.isFinite(v))) {
        type = values.every((v) => Number.isInteger(v)) ? "integer" : "number";
      } else if (values.every((v) => typeof v === "string")) {
        const trimmed = (values as string[]).map((v) => v.trim());
        if (trimmed.every((v) => ISO_DATE_RE.test(v))) {
          type = "date";
        } else {
          const unique = [...new Set(trimmed)].filter((v) => v.length > 0 && v.length <= 120);
          const repeatedCardinality =
            unique.length >= 2 &&
            unique.length <= maxSelectOptions &&
            values.length >= 3 &&
            unique.length <= Math.max(2, Math.floor(values.length * 0.6));
          if (repeatedCardinality) {
            type = "select";
            selectOptions = unique.sort((a, b) => a.localeCompare(b));
          } else {
            type = "text";
          }
        }
      }
    }

    items.push({
      key,
      labelAr,
      labelEn,
      type,
      ...(selectOptions ? { options: selectOptions } : {}),
      showToClients: false,
    });
  }

  return items;
}

/** Coerces a raw form value into the field's declared scalar type, reporting validation state. */
export function coerceFieldValue(field: FieldSchemaItem, raw: unknown): CoerceResult {
  const empty =
    raw === undefined || raw === null || (typeof raw === "string" && raw.trim().length === 0);

  if (empty) {
    if (field.required) return { value: null, valid: false, reason: "required" };
    return { value: null, valid: true };
  }

  switch (field.type) {
    case "text":
      return { value: String(raw), valid: true };

    case "number": {
      const n = typeof raw === "number" ? raw : Number(String(raw).trim());
      if (!Number.isFinite(n))
        return { value: String(raw), valid: false, reason: "invalid_number" };
      return { value: n, valid: true };
    }

    case "integer": {
      const str = typeof raw === "number" ? String(raw) : String(raw).trim();
      const n = Number(str);
      if (!Number.isFinite(n) || !Number.isInteger(n)) {
        return {
          value: typeof raw === "number" ? raw : str,
          valid: false,
          reason: "invalid_integer",
        };
      }
      return { value: n, valid: true };
    }

    case "boolean": {
      if (typeof raw === "boolean") return { value: raw, valid: true };
      const lowered = String(raw).trim().toLowerCase();
      if (lowered === "true" || lowered === "1" || lowered === "yes") {
        return { value: true, valid: true };
      }
      if (lowered === "false" || lowered === "0" || lowered === "no") {
        return { value: false, valid: true };
      }
      return { value: String(raw), valid: false, reason: "invalid_boolean" };
    }

    case "date": {
      const str = String(raw).trim();
      if (!ISO_DATE_RE.test(str)) {
        return { value: str, valid: false, reason: "invalid_date" };
      }
      return { value: str, valid: true };
    }

    case "select": {
      const str = String(raw).trim();
      if (!field.options?.includes(str)) {
        return { value: str, valid: false, reason: "invalid_option" };
      }
      return { value: str, valid: true };
    }
  }
}

/**
 * Validates draft feature properties against a layer's `fieldSchema`.
 * When `strictSchema` is `false`, mismatches are returned as non-blocking soft warnings.
 * When `strictSchema` is `true`, mismatches are blocking errors matching the backend validator.
 */
export function validateDraftAgainstSchema(
  properties: Record<string, unknown>,
  fieldSchema: readonly FieldSchemaItem[],
  strictSchema = false,
): SchemaValidationResult {
  const sharedInvalid = new Set(validatePropertiesAgainstFieldSchema(properties, fieldSchema));
  const issues: SchemaValidationIssue[] = [];

  for (const field of fieldSchema) {
    const val = properties[field.key];
    const empty = val === undefined || val === null || val === "";
    if (empty) {
      if (field.required) {
        issues.push({ key: field.key, reason: "required", blocking: strictSchema });
      }
      continue;
    }

    if (sharedInvalid.has(field.key)) {
      const reason: SchemaValidationIssue["reason"] =
        field.type === "number"
          ? "invalid_number"
          : field.type === "integer"
            ? "invalid_integer"
            : field.type === "boolean"
              ? "invalid_boolean"
              : field.type === "date"
                ? "invalid_date"
                : field.type === "select"
                  ? "invalid_option"
                  : "invalid_type";
      issues.push({ key: field.key, reason, blocking: strictSchema });
    }
  }

  const errors = issues.filter((i) => i.blocking);
  const warnings = issues.filter((i) => !i.blocking);

  return {
    valid: errors.length === 0,
    issues,
    warnings,
    errors,
  };
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Builds a UTF-8 BOM CSV string for a set of features and schema columns. */
export function featuresToCsv(
  features: readonly MapFeature[],
  fieldSchema: readonly FieldSchemaItem[],
  layerNames?: ReadonlyMap<string, string>,
): string {
  const schemaKeys = fieldSchema.map((f) => f.key);
  const extraKeys = new Set<string>();
  for (const f of features) {
    for (const k of Object.keys(f.properties)) {
      if (k !== "name" && k !== "notes" && !schemaKeys.includes(k)) {
        extraKeys.add(k);
      }
    }
  }
  const propColumns = ["name", "notes", ...schemaKeys, ...[...extraKeys].sort()];
  const headers = [
    "id",
    ...(layerNames ? ["layer"] : []),
    "geometry_type",
    "published",
    "updated_at",
    ...propColumns,
  ];
  const rows = [headers.map(escapeCsvCell).join(",")];
  for (const f of features) {
    const line = [
      f.id,
      ...(layerNames ? [layerNames.get(f.layerId) ?? f.layerId] : []),
      f.geometry.type,
      f.published ? "true" : "false",
      f.updatedAt,
      ...propColumns.map((k) => f.properties[k]),
    ];
    rows.push(line.map(escapeCsvCell).join(","));
  }
  return `\uFEFF${rows.join("\r\n")}`;
}
