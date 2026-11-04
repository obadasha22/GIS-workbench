import { describe, expect, it } from "vitest";
import { namedAreasSchema, type NamedAreaPublic } from "@damascus/shared";
import { SAMPLE_NAMED_AREAS } from "../data/fixtures";
import { areaBox, matchNamedAreas } from "./named-areas";

// Made-up names only: real developments are drawn by the team, never seeded.
const area = (id: number, ar: string, en: string): NamedAreaPublic => ({
  ...SAMPLE_NAMED_AREAS[0]!,
  id: `30000000-0000-4000-8000-00000000000${id}`,
  name: { ar, en },
});
const areas = [
  area(1, "حديقة الاختبار", "Test Garden"),
  area(2, "مدينة أمثلة", "Sample City"),
  area(3, "ضاحية المدينة التجريبية", "Trial Suburb"),
];

describe("named areas in the search box", () => {
  it("matches either name, folding Arabic spelling variants", () => {
    expect(matchNamedAreas(areas, "امثله").map((a) => a.id)).toEqual([areas[1]!.id]);
    expect(matchNamedAreas(areas, "test g").map((a) => a.id)).toEqual([areas[0]!.id]);
    expect(matchNamedAreas(areas, "x")).toEqual([]);
    expect(matchNamedAreas(areas, "  ")).toEqual([]);
  });

  it("lists a name that starts with the text before one with a word that does", () => {
    expect(matchNamedAreas(areas, "المدينه").map((a) => a.id)).toEqual([areas[2]!.id]);
    expect(matchNamedAreas(areas, "مدينة").map((a) => a.id)).toEqual([areas[1]!.id, areas[2]!.id]);
    expect(matchNamedAreas(areas, "ة", 1)).toHaveLength(1);
  });

  it("rounds the frame outward to the search box's four decimals", () => {
    expect(areaBox([36.24412, 33.49751, 36.25004, 33.50249])).toEqual([
      36.2441, 33.4975, 36.2501, 33.5025,
    ]);
    // Edges already on the grid stay put (36.2441 × 10⁴ is not exact in floating point).
    expect(areaBox([33.1234, 33.1234, 36.2441, 36.2441])).toEqual([
      33.1234, 33.1234, 36.2441, 36.2441,
    ]);
  });

  it("keeps the sample area valid against the contract", () => {
    expect(() => namedAreasSchema.parse({ areas: SAMPLE_NAMED_AREAS })).not.toThrow();
  });
});
