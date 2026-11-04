import { describe, expect, it } from "vitest";
import { sampleTables } from "./store";
import { testBackOffice } from "./testing";
import { listingInput } from "../listing-input";

const square = (lon: number, lat: number) => ({
  type: "Polygon" as const,
  coordinates: [
    [
      [lon, lat],
      [lon + 0.001, lat],
      [lon + 0.001, lat + 0.001],
      [lon, lat + 0.001],
      [lon, lat],
    ] as [number, number][],
  ],
});
const OUTLINE = "20000000-0000-4000-8000-000000000001";

describe("agent parcels (sample mode)", () => {
  it("saves a drawn outline as an approximate agent draft the author can choose", async () => {
    const { data, as } = testBackOffice("agent");
    const parcel = await data.createAgentParcel({
      id: OUTLINE,
      geometry: square(36.45, 33.55),
      notes: null,
    });
    expect(parcel).toMatchObject({
      source: "agent_trace",
      approximate: true,
      confidence: "low",
      status: "draft",
    });
    const mine = await data.selectableParcels();
    expect(mine.find((p) => p.id === OUTLINE)).toMatchObject({ mine: true });
    expect(mine.every((p) => p.status === "published" || p.mine)).toBe(true);
    await expect(
      data.createAgentParcel({ id: OUTLINE, geometry: square(36.46, 33.55), notes: null }),
    ).rejects.toThrow("conflict");

    // Staff see published parcels and their own outlines only on this route.
    as("editor");
    expect((await data.selectableParcels()).some((p) => p.id === OUTLINE)).toBe(false);
    as("member");
    await expect(data.selectableParcels()).rejects.toThrow("access_denied");
  });

  it("puts an agent's listing only on a published parcel or their own outline", async () => {
    const { data } = testBackOffice("agent");
    const draft = sampleTables().listings.find(
      (l) => l.status === "draft" && l.authorId === "sample-agent-1",
    )!;
    const waiting = sampleTables().parcels.find((p) => p.status === "in_review")!;
    await expect(
      data.putListing(draft.id, { ...listingInput(draft), parcelId: waiting.id }),
    ).rejects.toThrow("parcel_unavailable");
    await data.createAgentParcel({ id: OUTLINE, geometry: square(36.45, 33.55), notes: null });
    const saved = await data.putListing(draft.id, { ...listingInput(draft), parcelId: OUTLINE });
    expect(saved.parcelId).toBe(OUTLINE);
  });
});
