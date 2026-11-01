import { describe, expect, it } from "vitest";
import { hashFromView, viewFromHash } from "./view-hash";

describe("map view in the URL", () => {
  it("round-trips a view and refuses one outside the region", () => {
    const hash = hashFromView(14.5, 36.29123, 33.51234);
    expect(hash).toBe("#map=14.50/36.29123/33.51234");
    expect(viewFromHash(hash)).toEqual({ zoom: 14.5, center: [36.29123, 33.51234] });
    expect(viewFromHash("#map=12/2.35/48.85")).toBeNull();
    expect(viewFromHash("#map=25/36.3/33.5")).toBeNull();
    expect(viewFromHash("#other")).toBeNull();
  });
});
