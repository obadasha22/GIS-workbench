import { describe, expect, it } from "vitest";
import type { NamedAreaCreate } from "@damascus/shared";
import { testBackOffice } from "./testing";

// The sample data layer keeps the API's named area rules (docs/api/realestate.md, UX-20).
const ID = "20000000-0000-4000-8000-000000000001";
// A made-up test zone in western Damascus (not a real development).
const area: NamedAreaCreate = {
  id: ID,
  name: { ar: "منطقة اختبار", en: "Test zone" },
  kind: "zone",
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [36.25, 33.5],
        [36.254, 33.5],
        [36.254, 33.503],
        [36.25, 33.503],
        [36.25, 33.5],
      ],
    ],
  },
};
const { id: _id, ...fields } = area;

describe("named areas in sample mode", () => {
  it("lets editors draw them, stored as a multipolygon with its history", async () => {
    const { data } = testBackOffice("editor");
    const saved = await data.createNamedArea(area);
    expect(saved).toMatchObject({ id: ID, version: 1, hidden: false });
    expect(saved.geometry.type).toBe("MultiPolygon");
    expect(await data.namedAreas()).toHaveLength(1);
    await expect(data.createNamedArea(area)).rejects.toThrow("conflict");
    const { history } = await data.history("named_area", ID);
    expect(history.map((entry) => entry.version)).toEqual([1]);
  });

  it("refuses an observer's drawing and a stale version", async () => {
    const { data, as } = testBackOffice("observer");
    await expect(data.createNamedArea(area)).rejects.toThrow("access_denied");
    as("editor");
    await data.createNamedArea(area);
    await data.updateNamedArea(ID, { ...fields, hidden: false, version: 1 });
    await expect(
      data.updateNamedArea(ID, { ...fields, hidden: false, version: 1 }),
    ).rejects.toThrow("conflict");
  });

  it("leaves hiding to a supervisor", async () => {
    const { data, as } = testBackOffice("editor");
    await data.createNamedArea(area);
    await expect(data.updateNamedArea(ID, { ...fields, hidden: true, version: 1 })).rejects.toThrow(
      "access_denied",
    );
    as("supervisor");
    const hidden = await data.updateNamedArea(ID, { ...fields, hidden: true, version: 1 });
    expect(hidden).toMatchObject({ hidden: true, version: 2 });
  });
});
