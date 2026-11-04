/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Contrast ratio of white text on a #rrggbb colour. */
export const contrastWithWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

const toHex = (value: number) =>
  Math.round(Math.max(0, Math.min(255, value)))
    .toString(16)
    .padStart(2, "0");

/**
 * The owner colour as a price tag's fill: the same hue, darkened only as far as white bold
 * text needs to reach 4.5:1 (catalog colours are editable, so this is computed, not listed).
 */
export function tagFill(hex: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return "#4b5550";
  let [r, g, b] = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)) as [
    number,
    number,
    number,
  ];
  let fill = hex.toLowerCase();
  while (contrastWithWhite(fill) < 4.5) {
    r *= 0.95;
    g *= 0.95;
    b *= 0.95;
    fill = `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }
  return fill;
}
