import { describe, expect, it } from "vitest";
import plan101 from "../data/zoning-plan-101.json";
import { setbackShortfalls, zoningPlanSchema } from "./zoning";

describe("zoning plan 101", () => {
  const plan = zoningPlanSchema.parse(plan101);

  it("is a draft with its three extracted islands", () => {
    expect(plan.status).toBe("draft");
    const islands = plan.features.filter((f) => f.properties.level === "island");
    expect(islands).toHaveLength(3);
    const plots = plan.features.flatMap((f) =>
      f.properties.level === "plot" ? [f.properties.plot] : [],
    );
    expect(plots.sort()).toEqual(
      [
        "B143",
        "B144",
        "H30",
        "H31",
        "H32",
        "H33",
        "H34",
        "H35",
        "H36",
        "H37",
        "SA178",
        "SA179",
        "SA180",
        "SA181",
        "SA182",
        "SA183",
        "SA184",
        "SA185",
        "SA186",
        "Y197",
      ].sort(),
    );
  });

  it("keeps each island's plots adding up to the island", () => {
    for (const island of plan.features) {
      if (island.properties.level !== "island") continue;
      const id = island.properties.island;
      const total = plan.features
        .filter((f) => f.properties.level === "plot" && f.properties.island === id)
        .reduce((sum, f) => sum + f.properties.area, 0);
      expect(Math.abs(total - island.properties.area)).toBeLessThan(0.001 * island.properties.area);
    }
  });

  it("gives every plot one building and the rules of its zone", () => {
    const plots = plan.features.filter((f) => f.properties.level === "plot");
    const buildings = plan.features.filter((f) => f.properties.level === "building");
    expect(buildings).toHaveLength(plots.length);
    for (const p of plots)
      if (p.properties.level === "plot") expect(plan.rules[p.properties.zone]).toBeDefined();
    expect(plan.rules.SA).toMatchObject({ floors: 16, height: 55.65, front: 6, side: 6, rear: 6 });
    expect(plan.rules.H).toMatchObject({ floors: 12, height: 42.05, front: 6 });
    // B: the legend gives its setbacks as "as drawn in the plan", so no number to check against.
    expect(plan.rules.B).toMatchObject({ floors: 16, height: 55.65 });
    expect(plan.rules.B).not.toHaveProperty("front");
  });

  it("marks Y197's plot as derived and says so in the flags", () => {
    const y = plan.features.find(
      (f) => f.properties.level === "plot" && f.properties.plot === "Y197",
    );
    expect(y?.properties).toMatchObject({ derived: true });
    expect(plan.flags.some((f) => f.includes("Y197"))).toBe(true);
  });

  it("lies in South-East Mezzeh", () => {
    for (const f of plan.features)
      for (const [lng, lat] of f.geometry.coordinates[0]!) {
        expect(lng).toBeGreaterThan(36.24);
        expect(lng).toBeLessThan(36.28);
        expect(lat).toBeGreaterThan(33.485);
        expect(lat).toBeLessThan(33.51);
      }
  });

  it("carries the plan's green spaces, every kind, with nothing overlapping", () => {
    const parks = plan.features.flatMap((f) =>
      f.properties.level === "park" ? [f.properties] : [],
    );
    const hectares = (kind: string) =>
      parks.filter((p) => p.kind === kind).reduce((sum, p) => sum + p.area, 0) / 10000;
    // Measured from the CAD file's green layers (extract_parks.py), kinds cut so none overlap.
    expect(hectares("central")).toBeCloseTo(22.4, 0);
    expect(hectares("linear")).toBeCloseTo(26, 0);
    expect(hectares("garden")).toBeCloseTo(1.6, 0);
    // Private gardens only inside the islands extracted so far.
    expect(hectares("private")).toBeCloseTo(3.4, 0);
    expect(parks.every((p) => p.area >= 20)).toBe(true);
  });
});

describe("setbackShortfalls", () => {
  it("compares street sides with the front rule and the others with the side rule", () => {
    expect(
      setbackShortfalls(
        { "north|street": 5.5, "east|neighbour": 5.9, "west|neighbour": 7 },
        { front: 6, side: 6 },
      ),
    ).toEqual([
      { side: "north|street", measured: 5.5, required: 6 },
      { side: "east|neighbour", measured: 5.9, required: 6 },
    ]);
  });

  it("checks nothing the rule leaves out", () => {
    expect(setbackShortfalls({ "west|neighbour": 1 }, { front: 6 })).toEqual([]);
    expect(setbackShortfalls({ "west|neighbour": 1 }, undefined)).toEqual([]);
  });

  it("rejects a feature on an unknown level", () => {
    expect(() =>
      zoningPlanSchema.parse({
        ...plan101,
        features: [{ ...plan101.features[0], properties: { level: "road" } }],
      }),
    ).toThrow();
  });
});
