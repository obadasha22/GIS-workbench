import { expect, it } from "vitest";
import { zoningPlanSchema, type Layer, type MapFeature } from "@damascus/shared";
import plan from "@damascus/shared/data/zoning-plan-101.json";
import { marotaSupplement } from "./marota-supplement";

const zoning = zoningPlanSchema.parse(plan);
const makeFeature = (handle: string, kind: string): MapFeature => ({
  id: handle,
  version: 1,
  layerId: "supplement" as Layer["id"],
  geometry: { type: "Point", coordinates: [36.26, 33.5] },
  updatedAt: "2026-11-23T00:00:00Z",
  properties: {
    المصدر: "المخطط التنظيمي الكامل (DWG)",
    "مرجع CAD": handle,
    "حالة المطابقة": "إحداثيات المخطط بإسقاط Esri المعاير في الكتل التجريبية",
    النوع: kind,
  },
});

it("lets plan 101 draw the covered islands, with the CAD fallback available on demand", () => {
  const coveredBuilding = makeFeature("1263CB", "مسقط مخطط");
  const coveredY197 = makeFeature("1114B0", "مقسم مخطط");
  const sharedKerb = makeFeature("1B2964", "الحد الخارجي للرصيف");
  const teammate = { ...coveredBuilding, properties: { name: "Same location" } };
  const school = makeFeature("11115C", "مسقط مخطط");
  const features = [coveredBuilding, coveredY197, sharedKerb, teammate, school];
  expect(marotaSupplement(features, [zoning], { zoning: true, parks: false })).toEqual([
    sharedKerb,
    teammate,
    school,
  ]);
  expect(marotaSupplement(features, [zoning], { zoning: false, parks: false })).toBe(features);
  expect(marotaSupplement(features, [], { zoning: true, parks: true })).toBe(features);
});

it("suppresses only reviewed park overlaps while the authoritative parks are visible", () => {
  const duplicate = makeFeature("1123B9", "مساحة خضراء مخططة");
  const uncovered = makeFeature("3734 / E57EF", "مساحة خضراء مخططة");
  const other = makeFeature("DEADBEEF", "مساحة خضراء مخططة");
  const features = [duplicate, uncovered, other];
  expect(marotaSupplement(features, [zoning], { zoning: false, parks: true })).toEqual([
    uncovered,
    other,
  ]);
  expect(marotaSupplement(features, [zoning], { zoning: true, parks: false })).toEqual(features);
});
