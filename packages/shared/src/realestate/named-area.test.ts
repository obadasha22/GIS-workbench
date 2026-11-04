import { describe, expect, it } from "vitest";
import {
  NAMED_AREA_KIND_STYLES,
  namedAreaStyle,
  namedAreaStyleSchema,
  namedAreaUpdateSchema,
} from "./named-area";

describe("named area styles (migration 008)", () => {
  const style = {
    color: "#be123c",
    fill: 0.3,
    outline: "dotted" as const,
    width: 2.5,
    label: false,
  };

  it("accepts a full style and refuses one out of range", () => {
    expect(namedAreaStyleSchema.parse(style)).toEqual(style);
    expect(namedAreaStyleSchema.safeParse({ ...style, fill: 0.7 }).success).toBe(false);
    expect(namedAreaStyleSchema.safeParse({ ...style, color: "red" }).success).toBe(false);
    expect(namedAreaStyleSchema.safeParse({ ...style, outline: "double" }).success).toBe(false);
    expect(namedAreaStyleSchema.safeParse({ ...style, width: 0 }).success).toBe(false);
  });

  it("falls back to the kind's style", () => {
    expect(namedAreaStyle({ kind: "zone", style: null })).toBe(NAMED_AREA_KIND_STYLES.zone);
    expect(namedAreaStyle({ kind: "zone" })).toBe(NAMED_AREA_KIND_STYLES.zone);
    expect(namedAreaStyle({ kind: "zone", style })).toBe(style);
    for (const kind of Object.values(NAMED_AREA_KIND_STYLES))
      expect(namedAreaStyleSchema.safeParse(kind).success).toBe(true);
  });

  it("draws an area without its own style by name only, as a normal map does", () => {
    for (const kind of Object.values(NAMED_AREA_KIND_STYLES))
      expect(kind).toMatchObject({ fill: 0, outline: "none", label: true });
  });

  it("lets an update leave the style out", () => {
    const update = {
      name: { ar: "منطقة", en: "Area" },
      kind: "landmark",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [36.25, 33.5],
            [36.254, 33.5],
            [36.254, 33.503],
            [36.25, 33.5],
          ],
        ],
      },
      hidden: false,
      version: 1,
    };
    expect(namedAreaUpdateSchema.parse(update).style).toBeUndefined();
    expect(namedAreaUpdateSchema.parse({ ...update, style: null }).style).toBeNull();
  });
});
