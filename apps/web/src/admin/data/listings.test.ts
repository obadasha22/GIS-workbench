import { describe, expect, it } from "vitest";
import type { ListingInput } from "@damascus/shared";
import { sampleTables } from "./store";
import { authorize, testBackOffice } from "./testing";
import { listingInput } from "../listing-input";

const id = "00000000-0000-4000-8000-000000000599";
const input = (version = 0): ListingInput => ({
  category: "residential",
  subtype: "apartment",
  dealType: "sale",
  title: { ar: "شقة للبيع" },
  description: { ar: "وصف قصير" },
  price: { amount: 50_000, currency: "USD" },
  areaM2: 100,
  location: { type: "Point", coordinates: [36.27, 33.51] },
  contact: { name: "Sample agent 1", phone: "+963110000001", whatsapp: true },
  validFrom: "2026-10-29",
  validUntil: "2027-01-27",
  ownerKind: "private",
  version,
});

describe("listing writes", () => {
  it("creates a draft of its author and checks catalog codes", async () => {
    const { data } = testBackOffice("agent");
    const saved = await data.putListing(id, input());
    expect(saved).toMatchObject({ status: "draft", authorId: "sample-agent-1", priceUsd: 50_000 });
    await expect(
      data.putListing(id, { ...input(1), subtype: "agricultural_land" }),
    ).rejects.toThrow("unknown_code");
  });

  it("keeps agents to their own listings", async () => {
    const { data } = testBackOffice("agent");
    const others = sampleTables().listings.find((l) => l.authorId !== "sample-agent-1")!;
    await expect(data.listing(others.id)).rejects.toThrow("not_found");
  });

  it("sends an agent's edit of an active listing back to review", async () => {
    const { data } = testBackOffice("agent");
    const active = sampleTables().listings.find(
      (l) => l.status === "active" && l.authorId === "sample-agent-1",
    )!;
    const edited = await data.putListing(active.id, {
      ...listingInput(active),
      title: { ar: "عنوان جديد" },
    });
    expect(edited.status).toBe("in_review");
  });

  it("goes to review by its author and live only by a supervisor", async () => {
    const { data, as } = testBackOffice("agent");
    await data.putListing(id, input());
    await expect(
      data.listingStatus(id, { to: "in_review", note: null, version: 1 }),
    ).rejects.toThrow("authority_missing");
    await authorize(data, id);
    const sent = await data.listingStatus(id, { to: "in_review", note: null, version: 1 });
    await expect(
      data.listingStatus(id, { to: "active", note: null, version: sent.version }),
    ).rejects.toThrow("invalid_transition");
    as("supervisor");
    const live = await data.listingStatus(id, { to: "active", note: null, version: sent.version });
    expect(live.status).toBe("active");
    expect(live.publishedAt).not.toBeNull();
  });

  it("uploads, orders and deletes photos", async () => {
    const { data } = testBackOffice("agent");
    await data.putListing(id, input());
    const photo = (n: number) =>
      data.uploadMedia(
        new Blob([new Uint8Array(1000)], { type: "image/webp" }),
        { ownerType: "listing", ownerId: id, kind: "photo", position: n, visibility: "public" },
        { width: 800, height: 600 },
      );
    const first = await photo(0);
    const second = await photo(1);
    expect(first.key).toBe(`listing/${id}/${first.id}.webp`);
    await data.updateMedia(second.id, { position: 0, caption: null, version: 1 });
    await data.updateMedia(first.id, { position: 1, caption: null, version: 1 });
    expect((await data.listing(id)).media.map((m) => m.id)).toEqual([second.id, first.id]);
    await data.deleteMedia(first.id);
    expect((await data.listing(id)).media).toHaveLength(1);
    await expect(
      data.uploadMedia(new Blob([new Uint8Array(1_000_001)], { type: "image/webp" }), {
        ownerType: "listing",
        ownerId: id,
        kind: "photo",
        position: 2,
        visibility: "public",
      }),
    ).rejects.toThrow("payload_too_large");
  });

  it("lists listings with their cover, by words and category", async () => {
    const { data } = testBackOffice("agent");
    await data.putListing(id, input());
    const upload = (position: number, visibility: "public" | "staff") =>
      data.uploadMedia(new Blob([new Uint8Array(10)], { type: "image/webp" }), {
        ownerType: "listing",
        ownerId: id,
        kind: "photo",
        position,
        visibility,
      });
    await upload(0, "staff");
    const cover = await upload(1, "public");
    const [row] = await data.listings(undefined, { q: "  شقه للبيع " });
    expect(row).toMatchObject({ id, cover: { id: cover.id } });
    expect(await data.listings(undefined, { q: "no such words" })).toEqual([]);
    expect(
      (await data.listings(undefined, { category: "residential" })).every(
        (l) => l.category === "residential",
      ),
    ).toBe(true);
    expect(await data.listings(undefined, { category: "commercial" })).not.toContainEqual(
      expect.objectContaining({ id }),
    );
  });

  it("keeps parcel photos to data entry and up", async () => {
    const { data, as } = testBackOffice("agent");
    const parcel = sampleTables().parcels[0]!.id;
    const photo = {
      ownerType: "parcel" as const,
      ownerId: parcel,
      kind: "photo" as const,
      position: 0,
      visibility: "public" as const,
    };
    const file = new Blob([new Uint8Array(10)], { type: "image/webp" });
    await expect(data.uploadMedia(file, photo)).rejects.toThrow("access_denied");
    as("editor");
    const stored = await data.uploadMedia(file, photo);
    expect((await data.parcelMedia(parcel)).map((m) => m.id)).toEqual([stored.id]);
    as("observer");
    expect(await data.parcelMedia(parcel)).toHaveLength(1);
    await expect(data.deleteMedia(stored.id)).rejects.toThrow("access_denied");
  });
});
