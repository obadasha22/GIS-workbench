import { describe, expect, it, vi } from "vitest";

// The i18n module reads the saved language when it loads.
vi.hoisted(() => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
});

const { default: i18n } = await import("../i18n");
const { copyName, layerName } = await import("./names");

const en = i18n.getFixedT("en");
const ar = i18n.getFixedT("ar");

describe("layer names", () => {
  it("show the app's own layer names in the interface language", () => {
    expect(layerName("طبقة العمل", en)).toBe("Working layer");
    expect(layerName("Working layer", ar)).toBe("طبقة العمل");
    expect(layerName("Imported layer", ar)).toBe("طبقة مستوردة");
  });

  it("keep the names people give", () => {
    expect(layerName("Survey 2026", ar)).toBe("Survey 2026");
    expect(layerName("طبقة العمل الميدانية", en)).toBe("طبقة العمل الميدانية");
  });
});

describe("copy and buffer names", () => {
  it("name a copy after the feature", () => {
    expect(copyName("QA point", en, "en")).toBe("QA point (copy)");
    expect(copyName("نقطة", ar, "ar")).toBe("نقطة (نسخة)");
  });

  it("give a buffer its radius in the interface language", () => {
    expect(copyName("QA point", en, "en", 250)).toBe("QA point · buffer 250 m");
    // Digits follow the runtime's Arabic number format.
    const thousand = new Intl.NumberFormat("ar").format(1000);
    expect(copyName("نقطة", ar, "ar", 1000)).toBe(`نقطة · حرم ${thousand} م`);
  });

  it("name unnamed features and keep long names short enough to save", () => {
    expect(copyName("", en, "en")).toBe("Unnamed feature (copy)");
    expect(copyName("x".repeat(90), en, "en", 5).length).toBeLessThanOrEqual(80);
  });
});
