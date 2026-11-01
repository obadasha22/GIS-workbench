import { describe, expect, it } from "vitest";
import { sampleTables } from "./store";
import { authorize, testBackOffice } from "./testing";
import { listingInput } from "../listing-input";

const waitingListing = sampleTables().listings.find((l) => l.status === "in_review")!;
const waitingParcel = sampleTables().parcels.find((p) => p.status === "in_review")!;

describe("review queue", () => {
  it("lists records in review for supervisors only, oldest first", async () => {
    const { data, as } = testBackOffice("agent");
    const draft = sampleTables().listings.find(
      (l) => l.status === "draft" && l.authorId === "sample-agent-1",
    )!;
    await authorize(data, draft.id);
    await data.listingStatus(draft.id, { to: "in_review", note: null, version: draft.version });
    await expect(data.review()).rejects.toThrow("access_denied");
    as("editor");
    await expect(data.review()).rejects.toThrow("access_denied");
    as("supervisor");
    const queue = await data.review();
    expect(queue.listings.map((l) => l.id)).toEqual([waitingListing.id, draft.id]);
    expect(queue.parcels.map((p) => p.id)).toEqual([waitingParcel.id]);
  });

  it("approves a listing and a parcel", async () => {
    const { data } = testBackOffice("supervisor");
    const listing = await data.listingStatus(waitingListing.id, {
      to: "active",
      note: null,
      version: waitingListing.version,
    });
    expect(listing.publishedAt).not.toBeNull();
    const parcel = await data.parcelStatus(waitingParcel.id, {
      to: "published",
      note: null,
      version: waitingParcel.version,
    });
    expect(parcel.status).toBe("published");
    expect(await data.review()).toEqual({ listings: [], parcels: [] });
  });

  it("returns someone else's record only with a note", async () => {
    const { data } = testBackOffice("supervisor");
    for (const note of [null, "  "])
      await expect(
        data.listingStatus(waitingListing.id, {
          to: "draft",
          note,
          version: waitingListing.version,
        }),
      ).rejects.toThrow("invalid_input");
    await expect(
      data.parcelStatus(waitingParcel.id, { to: "draft", note: null, version: 1 }),
    ).rejects.toThrow("invalid_input");
    const back = await data.listingStatus(waitingListing.id, {
      to: "draft",
      note: "Add the floor number",
      version: waitingListing.version,
    });
    expect(back.status).toBe("draft");
  });

  it("lets the author take their own listing back without a note", async () => {
    const { data } = testBackOffice("agent");
    const { id } = sampleTables().listings.find(
      (l) => l.status === "draft" && l.authorId === "sample-agent-1",
    )!;
    await authorize(data, id);
    const sent = await data.listingStatus(id, { to: "in_review", note: null, version: 1 });
    const back = await data.listingStatus(id, { to: "draft", note: null, version: sent.version });
    expect(back.status).toBe("draft");
  });
});

describe("history", () => {
  it("keeps every version and status change, oldest first, for data entry and up", async () => {
    const { data, as } = testBackOffice("agent");
    const { id } = sampleTables().listings.find(
      (l) => l.status === "draft" && l.authorId === "sample-agent-1",
    )!;
    const edited = await data.putListing(id, {
      ...listingInput(await data.listing(id)),
      title: { ar: "عنوان جديد" },
    });
    await authorize(data, id);
    await data.listingStatus(id, { to: "in_review", note: null, version: edited.version });
    await expect(data.history("listing", id)).rejects.toThrow("access_denied");
    as("supervisor");
    await data.listingStatus(id, { to: "draft", note: "Add photos", version: edited.version + 1 });
    const { history, events } = await data.history("listing", id);
    expect(history.map((h) => [h.version, h.actorId])).toEqual([
      [2, "sample-agent-1"],
      [3, "sample-agent-1"],
      [4, "sample-supervisor-1"],
    ]);
    expect(history[0]?.snapshot).toMatchObject({ title: { ar: "عنوان جديد" } });
    expect(events.map((e) => [e.fromStatus, e.toStatus, e.note])).toEqual([
      ["draft", "in_review", null],
      ["in_review", "draft", "Add photos"],
    ]);
    expect(await data.history("parcel", waitingParcel.id)).toEqual({ history: [], events: [] });
  });
});
