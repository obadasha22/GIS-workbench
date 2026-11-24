import { describe, expect, it, vi } from "vitest";
import {
  HATCH_IMAGE_PREFIX,
  clearHatchPatterns,
  hatchCssPreview,
  hatchPatternImageId,
  normalizeHatchPattern,
  renderHatchPatternImage,
  syncHatchPatterns,
  type HatchMapLike,
} from "./hatch-patterns";

function countOpaquePixels(data: Uint8Array): number {
  let count = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! > 0) count++;
  }
  return count;
}

describe("hatch-patterns", () => {
  it("normalizes pattern names including cross alias and builds deterministic IDs", () => {
    expect(normalizeHatchPattern("cross")).toBe("crosshatch");
    expect(normalizeHatchPattern("diagonal")).toBe("diagonal");
    expect(normalizeHatchPattern("unknown")).toBe("none");

    expect(hatchPatternImageId("none", "#1c6b4c")).toBeNull();
    expect(hatchPatternImageId("diagonal", "#1C6B4C", 0.85)).toBe("gis-hatch-diagonal-1c6b4c-85");
    expect(hatchPatternImageId("cross", "#1c6b4c", 0.85)).toBe("gis-hatch-crosshatch-1c6b4c-85");
    expect(hatchPatternImageId("dots", "invalid", 0.5)).toBe("gis-hatch-dots-1c6b4c-50");
  });

  it("renders crisp DPR-aware RGBA tiles with distinct non-empty coverage per pattern", () => {
    const diag1x = renderHatchPatternImage("diagonal", "#2563eb", { pixelRatio: 1, tileSize: 12 });
    const diag2x = renderHatchPatternImage("diagonal", "#2563eb", { pixelRatio: 2, tileSize: 12 });
    const cross = renderHatchPatternImage("crosshatch", "#2563eb", { pixelRatio: 1, tileSize: 12 });
    const grid = renderHatchPatternImage("grid", "#2563eb", { pixelRatio: 1, tileSize: 12 });
    const dots = renderHatchPatternImage("dots", "#2563eb", { pixelRatio: 1, tileSize: 12 });

    expect(diag1x.width).toBe(12);
    expect(diag1x.height).toBe(12);
    expect(diag1x.pixelRatio).toBe(1);
    expect(diag2x.width).toBe(24);
    expect(diag2x.height).toBe(24);
    expect(diag2x.pixelRatio).toBe(2);

    const diagCount = countOpaquePixels(diag1x.data);
    const crossCount = countOpaquePixels(cross.data);
    const gridCount = countOpaquePixels(grid.data);
    const dotsCount = countOpaquePixels(dots.data);

    expect(diagCount).toBeGreaterThan(0);
    expect(crossCount).toBeGreaterThan(diagCount);
    expect(gridCount).toBeGreaterThan(0);
    expect(dotsCount).toBeGreaterThan(0);
    // Patterns must leave transparent background pixels so underlying fill shows through
    expect(crossCount).toBeLessThan(cross.width * cross.height);
  });

  it("registers, deduplicates, cleans up stale images, and never touches basemap sprites", () => {
    const store = new Map<string, { width: number; height: number }>();
    store.set("basemap-park-sprite", { width: 16, height: 16 });
    const map: HatchMapLike = {
      hasImage: (id) => store.has(id),
      addImage: vi.fn((id, img) => {
        store.set(id, { width: img.width, height: img.height });
      }),
      removeImage: vi.fn((id) => {
        store.delete(id);
      }),
    };
    const registered = new Set<string>();

    syncHatchPatterns(
      map,
      [
        { pattern: "diagonal", color: "#1c6b4c", opacity: 0.85 },
        { pattern: "diagonal", color: "#1C6B4C", opacity: 0.85 },
        { pattern: "none", color: "#000000" },
      ],
      registered,
      2,
    );
    expect(map.addImage).toHaveBeenCalledTimes(1);
    expect([...registered]).toEqual([`${HATCH_IMAGE_PREFIX}diagonal-1c6b4c-85`]);

    // Switching to dots removes diagonal and adds dots without touching basemap-park-sprite
    syncHatchPatterns(map, [{ pattern: "dots", color: "#dc2626", opacity: 0.7 }], registered, 2);
    expect(map.removeImage).toHaveBeenCalledWith(`${HATCH_IMAGE_PREFIX}diagonal-1c6b4c-85`);
    expect(store.has("basemap-park-sprite")).toBe(true);
    expect(store.has(`${HATCH_IMAGE_PREFIX}dots-dc2626-70`)).toBe(true);

    clearHatchPatterns(map, registered);
    expect(registered.size).toBe(0);
    expect(store.has("basemap-park-sprite")).toBe(true);
  });

  it("provides CSS previews for all hatch patterns except none", () => {
    expect(hatchCssPreview("none", "#1c6b4c")).toBeUndefined();
    expect(hatchCssPreview("diagonal", "#1c6b4c")).toContain("repeating-linear-gradient");
    expect(hatchCssPreview("crosshatch", "#1c6b4c")).toContain("45deg");
    expect(hatchCssPreview("grid", "#1c6b4c")).toContain("linear-gradient");
    expect(hatchCssPreview("dots", "#1c6b4c")).toContain("radial-gradient");
  });
});
