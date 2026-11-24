import { HATCH_PATTERNS, type HatchPattern } from "@damascus/shared";

/** Prefix reserved for dynamically registered GIS hatch textures; never collides with basemap sprites. */
export const HATCH_IMAGE_PREFIX = "gis-hatch-";

export type HatchPatternInput = HatchPattern | "cross";

export interface HatchPatternSpec {
  pattern: HatchPatternInput;
  color: string;
  opacity?: number;
}

export interface HatchImageData {
  width: number;
  height: number;
  data: Uint8Array;
  pixelRatio: number;
}

export interface HatchMapLike {
  hasImage(id: string): boolean;
  addImage(
    id: string,
    image: { width: number; height: number; data: Uint8Array },
    options?: { pixelRatio?: number },
  ): void;
  removeImage(id: string): void;
}

const DEFAULT_COLOR = "#1c6b4c";
const HEX_RE = /^#([0-9a-fA-F]{6})$/;

/** Normalizes hatch pattern names, accepting `"cross"` as an alias for `"crosshatch"`. */
export function normalizeHatchPattern(value: string | undefined | null): HatchPattern {
  if (!value) return "none";
  if (value === "cross") return "crosshatch";
  return (HATCH_PATTERNS as readonly string[]).includes(value) ? (value as HatchPattern) : "none";
}

/** Normalizes a `#rrggbb` hex colour, falling back to the platform primary green. */
export function normalizeHexColor(color: string | undefined | null): string {
  if (!color) return DEFAULT_COLOR;
  const trimmed = color.trim();
  return HEX_RE.test(trimmed) ? trimmed.toLowerCase() : DEFAULT_COLOR;
}

/** Parses a normalized `#rrggbb` colour into `[r, g, b]` channels (0–255). */
export function parseHexRgb(color: string): [number, number, number] {
  const hex = normalizeHexColor(color).slice(1);
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ];
}

function clampOpacity(opacity: number | undefined): number {
  if (opacity === undefined || !Number.isFinite(opacity)) return 0.85;
  return Math.min(1, Math.max(0.05, opacity));
}

function clampPixelRatio(pixelRatio: number | undefined): number {
  if (pixelRatio === undefined || !Number.isFinite(pixelRatio)) {
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio : 1;
    return Math.min(3, Math.max(1, Math.round(dpr || 1)));
  }
  return Math.min(3, Math.max(1, Math.round(pixelRatio)));
}

/**
 * Deterministic MapLibre image ID for a hatch pattern, colour, and quantized opacity.
 * Returns `null` when `pattern` is `"none"`.
 */
export function hatchPatternImageId(
  pattern: HatchPatternInput | undefined | null,
  color: string,
  opacity?: number,
): string | null {
  const normalized = normalizeHatchPattern(pattern);
  if (normalized === "none") return null;
  const hex = normalizeHexColor(color).slice(1);
  const pct = Math.round(clampOpacity(opacity) * 20) * 5;
  return `${HATCH_IMAGE_PREFIX}${normalized}-${hex}-${pct}`;
}

function drawPatternToCanvas(
  ctx: CanvasRenderingContext2D,
  pattern: Exclude<HatchPattern, "none">,
  size: number,
  color: string,
  opacity: number,
  dpr: number,
): void {
  ctx.clearRect(0, 0, size, size);
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  const strokeWidth = Math.max(1, 1.4 * dpr);
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = "square";

  if (pattern === "diagonal" || pattern === "crosshatch") {
    ctx.beginPath();
    // Draw tiled 45-degree diagonals wrapping cleanly across tile seams.
    ctx.moveTo(-size * 0.5, size * 0.5);
    ctx.lineTo(size * 0.5, -size * 0.5);
    ctx.moveTo(0, size);
    ctx.lineTo(size, 0);
    ctx.moveTo(size * 0.5, size * 1.5);
    ctx.lineTo(size * 1.5, size * 0.5);
    ctx.stroke();
  }

  if (pattern === "crosshatch") {
    ctx.beginPath();
    ctx.moveTo(-size * 0.5, size * 0.5);
    ctx.lineTo(size * 0.5, size * 1.5);
    ctx.moveTo(0, 0);
    ctx.lineTo(size, size);
    ctx.moveTo(size * 0.5, -size * 0.5);
    ctx.lineTo(size * 1.5, size * 0.5);
    ctx.stroke();
  }

  if (pattern === "grid") {
    const mid = Math.floor(size / 2) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(size, mid);
    ctx.moveTo(mid, 0);
    ctx.lineTo(mid, size);
    ctx.stroke();
  }

  if (pattern === "dots") {
    const radius = Math.max(1.2, 1.6 * dpr);
    const points: [number, number][] = [
      [size * 0.25, size * 0.25],
      [size * 0.75, size * 0.75],
    ];
    for (const [cx, cy] of points) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function rasterizePatternFallback(
  pattern: Exclude<HatchPattern, "none">,
  size: number,
  color: string,
  opacity: number,
  dpr: number,
): Uint8Array {
  const [r, g, b] = parseHexRgb(color);
  const alpha = Math.round(opacity * 255);
  const data = new Uint8Array(size * size * 4);
  const strokeHalf = Math.max(0.75, 0.85 * dpr);

  const setPixel = (x: number, y: number) => {
    const idx = (y * size + x) * 4;
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = alpha;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hit = false;
      if (pattern === "diagonal" || pattern === "crosshatch") {
        // Periodic distance to (x + y) mod size == 0
        const d1 = (x + y) % size;
        const dist1 = Math.min(d1, size - d1);
        if (dist1 <= strokeHalf) hit = true;
      }
      if (!hit && pattern === "crosshatch") {
        const d2 = (((x - y) % size) + size) % size;
        const dist2 = Math.min(d2, size - d2);
        if (dist2 <= strokeHalf) hit = true;
      }
      if (!hit && pattern === "grid") {
        const mid = Math.floor(size / 2);
        if (Math.abs(x - mid) <= strokeHalf || Math.abs(y - mid) <= strokeHalf) hit = true;
      }
      if (!hit && pattern === "dots") {
        const rad = Math.max(1.2, 1.6 * dpr);
        const c1 = Math.hypot(x - size * 0.25, y - size * 0.25);
        const c2 = Math.hypot(x - size * 0.75, y - size * 0.75);
        if (c1 <= rad || c2 <= rad) hit = true;
      }
      if (hit) setPixel(x, y);
    }
  }
  return data;
}

/**
 * Generates a crisp DPR-aware tiling RGBA hatch pattern suitable for MapLibre `map.addImage`.
 * Uses an offscreen `<canvas>` when available and falls back to deterministic pixel rasterization
 * in headless/test runtimes without a 2D canvas context.
 */
export function renderHatchPatternImage(
  pattern: Exclude<HatchPattern, "none">,
  color: string,
  options?: { pixelRatio?: number; tileSize?: number; opacity?: number },
): HatchImageData {
  const pixelRatio = clampPixelRatio(options?.pixelRatio);
  const baseTile = Math.max(8, Math.min(32, Math.round(options?.tileSize ?? 12)));
  const size = baseTile * pixelRatio;
  const hex = normalizeHexColor(color);
  const opacity = clampOpacity(options?.opacity);

  if (typeof document !== "undefined") {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        drawPatternToCanvas(ctx, pattern, size, hex, opacity, pixelRatio);
        const imageData = ctx.getImageData(0, 0, size, size);
        return {
          width: size,
          height: size,
          data: new Uint8Array(imageData.data),
          pixelRatio,
        };
      }
    } catch {
      // Fall through to deterministic pixel rasterizer when canvas 2D is unavailable (e.g. jsdom).
    }
  }

  return {
    width: size,
    height: size,
    data: rasterizePatternFallback(pattern, size, hex, opacity, pixelRatio),
    pixelRatio,
  };
}

/**
 * Synchronizes dynamic hatch images registered on a MapLibre map instance.
 * Safely adds needed `gis-hatch-*` images and removes stale ones without touching basemap sprites.
 */
export function syncHatchPatterns(
  map: HatchMapLike,
  specs: readonly HatchPatternSpec[],
  registered: Set<string>,
  pixelRatio?: number,
): void {
  const needed = new Map<
    string,
    { pattern: Exclude<HatchPattern, "none">; color: string; opacity: number }
  >();

  for (const spec of specs) {
    const pattern = normalizeHatchPattern(spec.pattern);
    if (pattern === "none") continue;
    const opacity = clampOpacity(spec.opacity);
    const color = normalizeHexColor(spec.color);
    const id = hatchPatternImageId(pattern, color, opacity);
    if (id && !needed.has(id)) {
      needed.set(id, { pattern, color, opacity });
    }
  }

  for (const oldId of [...registered]) {
    if (!needed.has(oldId)) {
      if (oldId.startsWith(HATCH_IMAGE_PREFIX) && map.hasImage(oldId)) {
        map.removeImage(oldId);
      }
      registered.delete(oldId);
    }
  }

  for (const [id, spec] of needed) {
    if (registered.has(id) && map.hasImage(id)) continue;
    const image = renderHatchPatternImage(spec.pattern, spec.color, {
      pixelRatio,
      opacity: spec.opacity,
    });
    if (map.hasImage(id)) map.removeImage(id);
    map.addImage(
      id,
      { width: image.width, height: image.height, data: image.data },
      { pixelRatio: image.pixelRatio },
    );
    registered.add(id);
  }
}

/** Removes all previously registered dynamic hatch pattern images from the map instance. */
export function clearHatchPatterns(map: HatchMapLike, registered: Set<string>): void {
  for (const id of [...registered]) {
    if (id.startsWith(HATCH_IMAGE_PREFIX) && map.hasImage(id)) {
      map.removeImage(id);
    }
    registered.delete(id);
  }
}

/** Returns a lightweight CSS `backgroundImage` preview for UI swatches and legends. */
export function hatchCssPreview(
  pattern: HatchPatternInput | undefined | null,
  color: string,
): string | undefined {
  const normalized = normalizeHatchPattern(pattern);
  if (normalized === "none") return undefined;
  const hex = normalizeHexColor(color);
  switch (normalized) {
    case "diagonal":
      return `repeating-linear-gradient(135deg, ${hex} 0 1.5px, transparent 1.5px 6px)`;
    case "crosshatch":
      return [
        `repeating-linear-gradient(135deg, ${hex} 0 1.5px, transparent 1.5px 6px)`,
        `repeating-linear-gradient(45deg, ${hex} 0 1.5px, transparent 1.5px 6px)`,
      ].join(", ");
    case "grid":
      return [
        `linear-gradient(to right, ${hex} 1px, transparent 1px)`,
        `linear-gradient(to bottom, ${hex} 1px, transparent 1px)`,
      ].join(", ");
    case "dots":
      return `radial-gradient(${hex} 1.3px, transparent 1.3px)`;
  }
}
