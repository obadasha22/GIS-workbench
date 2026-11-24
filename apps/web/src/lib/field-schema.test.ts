import { describe, expect, it } from "vitest";
import type { FieldSchemaItem, MapFeature } from "@damascus/shared";
import {
  coerceFieldValue,
  featuresToCsv,
  inferFieldSchemaFromFeatures,
  validateDraftAgainstSchema,
} from "./field-schema";

describe("inferFieldSchemaFromFeatures", () => {
  it("infers integer, number, boolean, date, low-cardinality select, and text fields cleanly", () => {
    const features: Pick<MapFeature, "properties">[] = [
      {
        properties: {
          name: "Plot H14",
          notes: "Draft",
          zone: "H",
          floors: 6,
          area_sqm: 842.5,
          approved: true,
          capture_date: "2026-11-23",
          plot_code: "H14",
        },
      },
      {
        properties: {
          name: "Plot H15",
          zone: "H",
          floors: 8,
          area_sqm: 910.25,
          approved: false,
          capture_date: "2026-11-24",
          plot_code: "H15",
        },
      },
      {
        properties: {
          name: "Plot S166",
          zone: "S",
          floors: 12,
          area_sqm: 1240,
          approved: true,
          capture_date: "2026-11-24",
          plot_code: "S166",
        },
      },
      {
        properties: {
          name: "Plot S167",
          zone: "S",
          floors: 12,
          area_sqm: 1255.75,
          approved: true,
          capture_date: "2026-11-24",
          plot_code: "S167",
        },
      },
    ];

    const schema = inferFieldSchemaFromFeatures(features);
    const byKey = new Map(schema.map((f) => [f.key, f]));

    // Reserved core keys excluded by default
    expect(byKey.has("name")).toBe(false);
    expect(byKey.has("notes")).toBe(false);

    expect(byKey.get("floors")).toMatchObject({
      type: "integer",
      labelAr: "عدد الطوابق",
      labelEn: "Floors",
      showToClients: false,
    });
    expect(byKey.get("area_sqm")?.type).toBe("number");
    expect(byKey.get("approved")?.type).toBe("boolean");
    expect(byKey.get("capture_date")?.type).toBe("date");
    expect(byKey.get("zone")).toMatchObject({
      type: "select",
      options: ["H", "S"],
      showToClients: false,
    });
    // High-cardinality unique codes stay text
    expect(byKey.get("plot_code")?.type).toBe("text");
  });

  it("caps inferred fields to 50 and ignores empty/null-only safely", () => {
    const props: Record<string, string | null> = { empty_col: null };
    for (let i = 0; i < 60; i++) props[`col_${i}`] = `v_${i}`;
    const schema = inferFieldSchemaFromFeatures([{ properties: props }]);
    expect(schema).toHaveLength(50);
  });
});

describe("coerceFieldValue and validateDraftAgainstSchema", () => {
  const schema: FieldSchemaItem[] = [
    {
      key: "floors",
      labelAr: "الطوابق",
      labelEn: "Floors",
      type: "integer",
      required: true,
      showToClients: false,
    },
    { key: "ratio", labelAr: "النسبة", labelEn: "Ratio", type: "number", showToClients: false },
    {
      key: "verified",
      labelAr: "مدقق",
      labelEn: "Verified",
      type: "boolean",
      showToClients: false,
    },
    { key: "survey_date", labelAr: "التاريخ", labelEn: "Date", type: "date", showToClients: false },
    {
      key: "zone",
      labelAr: "المنطقة",
      labelEn: "Zone",
      type: "select",
      options: ["H", "S", "B"],
      showToClients: true,
    },
  ];

  it("coerces raw UI strings cleanly into scalar property types", () => {
    expect(coerceFieldValue(schema[0]!, "7")).toEqual({ value: 7, valid: true });
    expect(coerceFieldValue(schema[0]!, "7.5")).toMatchObject({
      valid: false,
      reason: "invalid_integer",
    });
    expect(coerceFieldValue(schema[0]!, "")).toEqual({
      value: null,
      valid: false,
      reason: "required",
    });
    expect(coerceFieldValue(schema[1]!, "12.5")).toEqual({ value: 12.5, valid: true });
    expect(coerceFieldValue(schema[2]!, "true")).toEqual({ value: true, valid: true });
    expect(coerceFieldValue(schema[2]!, "false")).toEqual({ value: false, valid: true });
    expect(coerceFieldValue(schema[3]!, "2026-11-24")).toEqual({
      value: "2026-11-24",
      valid: true,
    });
    expect(coerceFieldValue(schema[3]!, "24/11/2026")).toMatchObject({
      valid: false,
      reason: "invalid_date",
    });
    expect(coerceFieldValue(schema[4]!, "H")).toEqual({ value: "H", valid: true });
    expect(coerceFieldValue(schema[4]!, "X")).toMatchObject({
      valid: false,
      reason: "invalid_option",
    });
  });

  it("returns soft warnings when strictSchema=false and blocking errors when strictSchema=true", () => {
    const draft = { floors: 4.5, zone: "INVALID" };

    const soft = validateDraftAgainstSchema(draft, schema, false);
    expect(soft.valid).toBe(true);
    expect(soft.errors).toHaveLength(0);
    expect(soft.warnings.map((w) => w.key)).toEqual(["floors", "zone"]);

    const strict = validateDraftAgainstSchema(draft, schema, true);
    expect(strict.valid).toBe(false);
    expect(strict.errors.map((e) => e.key)).toEqual(["floors", "zone"]);
    expect(strict.warnings).toHaveLength(0);

    const ok = validateDraftAgainstSchema({ floors: 5, zone: "S", verified: true }, schema, true);
    expect(ok.valid).toBe(true);
    expect(ok.issues).toHaveLength(0);
  });

  it("exports UTF-8 BOM CSV escaping quotes and commas cleanly", () => {
    const feat: MapFeature = {
      id: "11111111-1111-4111-8111-111111111111",
      layerId: "22222222-2222-4222-8222-222222222222",
      geometry: { type: "Point", coordinates: [36.27, 33.51] },
      properties: { name: 'Plot, "A"', floors: 4, extra: "note" },
      published: true,
      version: 2,
      updatedAt: "2026-11-24T10:00:00Z",
    };
    const csv = featuresToCsv([feat], [schema[0]!]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Plot, ""A"""');
    expect(csv).toContain("floors,extra");
  });
});
