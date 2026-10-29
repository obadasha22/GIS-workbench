import { describe, expect, it } from "vitest";
import type { ParcelInput } from "@damascus/shared";
import { overlapM2, overlappingParcels } from "../geometry";
import { sampleTables } from "./store";
import { testBackOffice } from "./testing";

const id = "00000000-0000-4000-8000-000000000199";
const square = (west: number, south: number, size = 0.0003) => ({
  type: "Polygon" as const,
  coordinates: [
    [
      [west, south],
      [west + size, south],
      [west + size, south + size],
      [west, south + size],
      [west, south],
    ] as [number, number][],
  ],
});
const input = (
  geometry: ParcelInput["geometry"] = square(36.27, 33.51),
  version = 0,
): ParcelInput => ({
  geometry,
  approximate: true,
  source: "team_trace",
  confidence: "medium",
  legalClass: "mulk",
  version,
});

describe("parcel geometry", () => {
  it("lets neighbours share an edge but sees a real overlap", () => {
    const [a, b] = sampleTables().parcels;
    expect(overlapM2(a!.geometry, b!.geometry)).toBeLessThan(1);
    expect(overlapM2(a!.geometry, a!.geometry)).toBeGreaterThan(a!.areaMeasuredM2 * 0.95);
    expect(overlappingParcels(a!.geometry, sampleTables().parcels, a!.id)).toEqual([]);
  });
});

describe("parcel writes", () => {
  it("creates a draft with its area and centroid, and refuses stale versions", async () => {
    const { data } = testBackOffice("data_entry");
    const saved = await data.putParcel(id, input());
    expect(saved).toMatchObject({ status: "draft", version: 1, adminArea: null });
    expect(saved.areaMeasuredM2).toBeGreaterThan(900);
    await expect(data.putParcel(id, input())).rejects.toThrow("conflict");
    expect((await data.putParcel(id, input(square(36.27, 33.51), 1))).version).toBe(2);
  });

  it("refuses overlapping shapes and agents", async () => {
    const { data, as } = testBackOffice("data_entry");
    const mezzeh = sampleTables().parcels[0]!.geometry;
    await expect(data.putParcel(id, input(mezzeh))).rejects.toThrow("parcel_overlap");
    as("agent");
    await expect(data.putParcel(id, input())).rejects.toThrow("access_denied");
  });

  it("sends a draft to review and only a reviewer publishes it", async () => {
    const { data, as } = testBackOffice("data_entry");
    const draft = await data.putParcel(id, input());
    const inReview = await data.parcelStatus(id, { to: "in_review", note: null, version: 1 });
    expect(inReview.status).toBe("in_review");
    await expect(
      data.parcelStatus(id, { to: "published", note: null, version: inReview.version }),
    ).rejects.toThrow("invalid_transition");
    as("reviewer");
    const published = await data.parcelStatus(id, {
      to: "published",
      note: null,
      version: inReview.version,
    });
    expect(published).toMatchObject({ status: "published", version: draft.version + 2 });
  });
});
