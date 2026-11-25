import { describe, expect, it } from "vitest";
import { BRAND_LOGOS } from "./brand";
import { formatGisCompact, formatGisDate, formatGisNumber, gisNumberLocale } from "./format";
import { applyTheme, storedTheme } from "./theme";

describe("format helpers", () => {
  it("uses Western digits in both Arabic and English locales", () => {
    expect(gisNumberLocale("ar")).toBe("ar-SY-u-nu-latn");
    expect(gisNumberLocale("en")).toBe("en-GB");
    expect(formatGisNumber(185000, "ar")).toMatch(/185.?000/);
    expect(formatGisNumber(185000, "en")).toBe("185,000");
    expect(formatGisCompact(2500000, "en")).toMatch(/2\.5M/i);
    expect(formatGisDate("2026-11-25T12:00:00Z", "ar")).toMatch(/2026/);
  });
});

describe("brand logos", () => {
  it("exposes light and dark assets for all four variants", () => {
    for (const variant of ["horizontal", "stacked", "symbol", "wordmark"] as const) {
      expect(typeof BRAND_LOGOS[variant].light).toBe("string");
      expect(typeof BRAND_LOGOS[variant].dark).toBe("string");
      expect(BRAND_LOGOS[variant].light.length).toBeGreaterThan(0);
      expect(BRAND_LOGOS[variant].dark.length).toBeGreaterThan(0);
    }
  });
});

describe("theme helpers (node-safe)", () => {
  it("defaults safely to light when window is undefined", () => {
    expect(storedTheme()).toBe("light");
    expect(() => applyTheme("dark")).not.toThrow();
  });
});
