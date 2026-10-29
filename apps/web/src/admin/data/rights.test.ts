import { describe, expect, it } from "vitest";
import { ownershipShares, SHARES_TOTAL, type RightInput } from "@damascus/shared";
import { testBackOffice } from "./testing";

const parcelId = "00000000-0000-4000-8000-000000000101";
const partyId = "00000000-0000-4000-8000-000000000299";
const rightId = "00000000-0000-4000-8000-000000000399";
const right = (shares: number, version = 0): RightInput => ({
  parcelId,
  partyId,
  type: "ownership",
  shares,
  version,
});

describe("rights and parties", () => {
  it("adds an owner up to 2400 shares and refuses more", async () => {
    const { data } = testBackOffice("editor");
    await data.putParty(partyId, { kind: "person", name: { ar: "مالك جديد" }, version: 0 });
    const { rights, parties } = await data.parcelRights(parcelId);
    expect(parties.length).toBeGreaterThan(0);
    const held = ownershipShares(rights, "2026-10-29").get(parcelId) ?? 0;
    const free = SHARES_TOTAL - held;
    if (free > 0) {
      await expect(data.putRight(rightId, right(free + 1))).rejects.toThrow("shares_exceeded");
      expect((await data.putRight(rightId, right(free))).shares).toBe(free);
    } else {
      await expect(data.putRight(rightId, right(1))).rejects.toThrow("shares_exceeded");
    }
  });

  it("checks the contract rules and finds parties by name", async () => {
    const { data } = testBackOffice("editor");
    await expect(
      data.putParty(partyId, { kind: "state_body", name: { ar: "جهة" }, version: 0 }),
    ).rejects.toThrow("invalid_input");
    await expect(
      data.putRight(rightId, { ...right(10), partyId: "00000000-0000-4000-8000-000000000298" }),
    ).rejects.toThrow("not_found");
    expect((await data.parties("Sample owner 1")).length).toBeGreaterThan(0);
  });

  it("keeps owner names from the observer and agents", async () => {
    const { data, as } = testBackOffice("observer");
    for (const role of ["observer", "agent"] as const) {
      as(role);
      await expect(data.parcelRights(parcelId)).rejects.toThrow("access_denied");
      await expect(data.parties("Sample")).rejects.toThrow("access_denied");
      await expect(data.history("party", partyId)).rejects.toThrow("access_denied");
    }
    as("observer");
    expect(await data.history("parcel", parcelId)).toEqual({ history: [], events: [] });
  });

  it("deletes a right", async () => {
    const { data } = testBackOffice("editor");
    const [first] = (await data.parcelRights(parcelId)).rights;
    await data.deleteRight(first!.id);
    expect((await data.parcelRights(parcelId)).rights.map((r) => r.id)).not.toContain(first!.id);
  });
});
