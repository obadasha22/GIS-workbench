import { describe, expect, it } from "vitest";
import { DEFAULT_LOCALE, LOCALES, localeSchema } from "./index";

describe("locale schema", () => {
  it("accepts supported locales", () => {
    for (const locale of LOCALES) {
      expect(localeSchema.parse(locale)).toBe(locale);
    }
  });

  it("rejects unsupported locales", () => {
    expect(() => localeSchema.parse("fr")).toThrow();
  });

  it("defaults to Arabic", () => {
    expect(DEFAULT_LOCALE).toBe("ar");
  });
});
