import { catalogSeed } from "@damascus/shared";
import { describe, expect, it } from "vitest";
import { contrastWithWhite, tagFill } from "./tag-color";

describe("price tag colours", () => {
  it("keep every owner colour readable under white bold text", () => {
    for (const { code, color } of catalogSeed.lists.owner_kind) {
      const fill = tagFill(color!);
      expect(contrastWithWhite(fill), code).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("leave colours that already pass as they are and darken the rest a little", () => {
    expect(tagFill("#1C6B4C")).toBe("#1c6b4c");
    const grey = tagFill("#78827D");
    expect(grey).not.toBe("#78827d");
    // Still a grey: the channels stay in the same order and close together.
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(grey.slice(i, i + 2), 16));
    expect(g).toBeGreaterThan(r!);
    expect(Math.abs(r! - b!)).toBeLessThan(12);
  });

  it("falls back to a dark grey for a malformed colour", () => {
    expect(contrastWithWhite(tagFill("teal"))).toBeGreaterThanOrEqual(4.5);
  });
});
