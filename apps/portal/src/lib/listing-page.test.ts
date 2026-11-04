import { describe, expect, it } from "vitest";
import { daysLeft, whatsappUrl } from "./deadline";
import { galleryMedia, mediaUrl } from "./media";
import { distanceM, nearestPlaces } from "./nearby";

const point = (kind: string, name: string, lon: number, lat: number) => ({
  geometry: { type: "Point", coordinates: [lon, lat] },
  properties: { kind, name },
});

describe("listing page helpers", () => {
  it("counts the days left and closes at the deadline", () => {
    const now = new Date("2026-11-01T10:00:00Z");
    expect(daysLeft("2026-11-03T09:00:00Z", now)).toBe(2);
    expect(daysLeft("2026-11-01T10:30:00Z", now)).toBe(1);
    expect(daysLeft("2026-11-01T10:00:00Z", now)).toBeNull();
  });

  it("turns a phone number into a WhatsApp link", () => {
    expect(whatsappUrl("+963 944 123 456")).toBe("https://wa.me/963944123456");
  });

  it("builds media addresses only with a base, images in position order", () => {
    expect(mediaUrl("listing/a b.jpg", "")).toBeNull();
    expect(mediaUrl("listing/a b.jpg", "https://media.example")).toBe(
      "https://media.example/listing/a%20b.jpg",
    );
    const item = (id: string, position: number, contentType = "image/jpeg") =>
      ({ id, position, contentType }) as Parameters<typeof galleryMedia>[0][number];
    const media = [item("b", 2), item("pdf", 0, "application/pdf"), item("a", 1)];
    expect(galleryMedia(media, "")).toEqual([]);
    expect(galleryMedia(media, "https://m").map((m) => m.id)).toEqual(["a", "b"]);
  });

  it("names the nearest place of each kind, closest first", () => {
    expect(Math.round(distanceM([36.3, 33.5], [36.3, 33.51]))).toBe(1112);
    const places = nearestPlaces(
      [
        point("hospital", "far hospital", 36.4, 33.5),
        point("hospital", "near hospital", 36.301, 33.5),
        point("school", "school", 36.31, 33.5),
        point("restaurant", "food", 36.3, 33.5),
        point("bank", "bank", 36.35, 33.5),
        point("mosque", "mosque", 36.38, 33.5),
      ],
      [36.3, 33.5],
    );
    expect(places.map((p) => p.name)).toEqual(["near hospital", "school", "bank"]);
  });
});
