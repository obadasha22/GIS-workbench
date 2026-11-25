import { formatGisCompact, formatGisDate, formatGisNumber } from "@damascus/ui";
import { describe, expect, it } from "vitest";
import { formatCompact, formatDate, formatMoney, formatNumber, lang } from "./format";

describe("portal format helpers (Brandkit v1.0 delegation)", () => {
  it("normalizes interface language to ar or en", () => {
    expect(lang("en")).toBe("en");
    expect(lang("ar")).toBe("ar");
    expect(lang("ar-SY")).toBe("ar");
  });

  it("delegates formatNumber, formatCompact, and formatDate to @damascus/ui with Western digits", () => {
    expect(formatNumber(185000, "ar")).toBe(formatGisNumber(185000, "ar"));
    expect(formatNumber(185000, "en")).toBe(formatGisNumber(185000, "en"));
    expect(formatNumber(185000, "ar")).toMatch(/[0-9]/);
    expect(formatNumber(185000, "ar")).not.toMatch(/[\u0660-\u0669]/);

    expect(formatCompact(2500000, "ar")).toBe(formatGisCompact(2500000, "ar"));
    expect(formatCompact(2500000, "en")).toBe(formatGisCompact(2500000, "en"));

    const iso = "2026-11-25T12:00:00Z";
    expect(formatDate(iso, "ar")).toBe(formatGisDate(iso, "ar"));
    expect(formatDate(iso, "en")).toBe(formatGisDate(iso, "en"));
    expect(formatDate(iso, "ar")).toMatch(/2026/);
  });

  it("formats money with Western digits in full and compact forms", () => {
    const t = (key: string, values: { amount: string }) =>
      key === "money.USD" ? `$${values.amount}` : `${values.amount} ل.س`;
    expect(formatMoney({ amount: 185000, currency: "USD" }, t, "ar")).toBe(
      `$${formatGisNumber(185000, "ar")}`,
    );
    expect(formatMoney({ amount: 95000, currency: "USD" }, t, "en", true)).toBe(
      `$${formatGisCompact(95000, "en")}`,
    );
  });
});
