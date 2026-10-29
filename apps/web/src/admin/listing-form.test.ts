import { describe, expect, it } from "vitest";
import { buildListingInput, newListingForm, normalizePhone } from "./listing-form";
import { fitWithin } from "./photos";

describe("listing form", () => {
  const today = "2026-10-29";
  const filled = {
    ...newListingForm("Sample agent 1"),
    title: "شقة",
    description: "وصف",
    amount: "٥٠٬٠٠٠",
    area: "120",
    contactPhone: "0944 123 456",
    location: { type: "Point" as const, coordinates: [36.27, 33.51] as [number, number] },
  };

  it("builds a valid input with a 90-day validity", () => {
    const { input, invalid } = buildListingInput(filled, undefined, today);
    expect(invalid).toEqual([]);
    expect(input).toMatchObject({
      price: { amount: 50_000, currency: "USD" },
      validUntil: "2027-01-27",
      contact: { phone: "+963944123456" },
      rentPeriod: null,
    });
  });

  it("names the missing fields", () => {
    const { invalid } = buildListingInput(newListingForm(""), undefined, today);
    expect(invalid).toEqual(expect.arrayContaining(["title", "price", "areaM2", "location"]));
    expect(
      buildListingInput({ ...filled, onRequest: true, amount: "" }, undefined, today).invalid,
    ).toEqual([]);
  });

  it("keeps numbers in E.164 and photos within 1600 px", () => {
    expect(normalizePhone("00963 11 000 0001")).toBe("+963110000001");
    expect(normalizePhone("+963110000001")).toBe("+963110000001");
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
