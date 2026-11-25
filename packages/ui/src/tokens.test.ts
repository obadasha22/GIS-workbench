import { describe, expect, it } from "vitest";
import {
  BRAND_SCALES,
  CONTRAST_PAIRS,
  contrast,
  dark,
  light,
  TOKEN_NAMES,
  type Palette,
} from "./tokens";

// Node built-ins load dynamically: this package has no Node types.
const fsModule = "node:fs";
const { readFileSync } = (await import(fsModule)) as {
  readFileSync(path: URL, encoding: "utf8"): string;
};
const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");
const block = (selector: string) =>
  css.slice(css.indexOf(selector), css.indexOf("}", css.indexOf(selector)));
const values = (text: string) =>
  Object.fromEntries(
    [...text.matchAll(/--gis-([a-z-]+): (#[0-9a-f]{6});/gi)].map((m) => [
      m[1],
      m[2]!.toUpperCase(),
    ]),
  );

describe("tokens", () => {
  it("tokens.css holds tokens.ts, in light and dark", () => {
    expect(values(block(":root"))).toEqual(light);
    expect(values(block(".dark"))).toEqual(dark);
    for (const palette of [light, dark]) expect(Object.keys(palette)).toEqual([...TOKEN_NAMES]);
  });

  it("tokens.css holds every Brandkit v1.0 scale step", () => {
    for (const [family, steps] of Object.entries(BRAND_SCALES)) {
      for (const [step, hex] of Object.entries(steps)) {
        const pattern = new RegExp(`--gis-${family}-${step}:\\s*${hex};`, "i");
        expect(css).toMatch(pattern);
      }
    }
  });

  it.each([
    ["light", light],
    ["dark", dark],
  ] as [string, Palette][])("every text and background pair passes WCAG AA in %s", (_, palette) => {
    const failing = CONTRAST_PAIRS.filter(
      ([text, background, min]) => contrast(palette[text], palette[background]) < min,
    ).map(([text, background]) => `${text} on ${background}`);
    expect(failing).toEqual([]);
  });

  it("computes WCAG ratios", () => {
    expect(contrast("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrast("#FFFFFF", "#FFFFFF")).toBe(1);
  });
});
