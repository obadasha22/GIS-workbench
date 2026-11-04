// The design tokens of platform plan section 6, the one source for both apps. tokens.css holds
// the same values as custom properties (tokens.test.ts checks they match and that every text
// and background pair the components use passes WCAG AA, in light and dark).

export const TOKEN_NAMES = [
  "page",
  "surface",
  "surface-elevated",
  "ink",
  "ink-muted",
  "ink-faint",
  "line",
  "header",
  "on-header",
  "primary",
  "on-primary",
  "primary-strong",
  "primary-subtle",
  "gold",
  "gold-ink",
  "gold-subtle",
  "ok",
  "ok-subtle",
  "warn",
  "warn-subtle",
  "danger",
  "danger-subtle",
  "focus",
] as const;
export type TokenName = (typeof TOKEN_NAMES)[number];
export type Palette = Record<TokenName, string>;

export const light: Palette = {
  page: "#F4F6F4",
  surface: "#F4F6F4",
  "surface-elevated": "#FFFFFF",
  ink: "#1C2421",
  "ink-muted": "#5B6661",
  "ink-faint": "#66716C",
  line: "#D8E0DB",
  header: "#12402F",
  "on-header": "#FFFFFF",
  primary: "#1C6B4C",
  "on-primary": "#FFFFFF",
  "primary-strong": "#12402F",
  "primary-subtle": "#E6F2EC",
  gold: "#E8B53A",
  "gold-ink": "#7A5B0C",
  "gold-subtle": "#FBEFCB",
  ok: "#1C6B4C",
  "ok-subtle": "#E6F2EC",
  warn: "#8A5A0B",
  "warn-subtle": "#FBEFCB",
  danger: "#A12B2B",
  "danger-subtle": "#FBE9E7",
  focus: "#E8B53A",
};

export const dark: Palette = {
  page: "#0F1714",
  surface: "#0F1714",
  "surface-elevated": "#18231F",
  ink: "#E8EFEB",
  "ink-muted": "#A7B4AE",
  "ink-faint": "#8D9A94",
  line: "#2D3A35",
  header: "#0B2A1F",
  "on-header": "#FFFFFF",
  primary: "#5CC096",
  "on-primary": "#0F1714",
  "primary-strong": "#8AD6B5",
  "primary-subtle": "#173A2C",
  gold: "#E8B53A",
  "gold-ink": "#F3D27A",
  "gold-subtle": "#3A2E0C",
  ok: "#5CC096",
  "ok-subtle": "#173A2C",
  warn: "#F3D27A",
  "warn-subtle": "#3A2E0C",
  danger: "#F19A92",
  "danger-subtle": "#3D1A18",
  focus: "#E8B53A",
};

/** Text on background pairs the components use, and the ratio each needs (WCAG AA). */
export const CONTRAST_PAIRS: [TokenName, TokenName, number][] = [
  ["ink", "page", 4.5],
  ["ink", "surface-elevated", 4.5],
  ["ink-muted", "page", 4.5],
  ["ink-muted", "surface-elevated", 4.5],
  ["ink-faint", "surface-elevated", 4.5],
  ["ink-faint", "page", 4.5],
  ["on-header", "header", 4.5],
  ["on-primary", "primary", 4.5],
  ["primary", "surface-elevated", 4.5],
  ["primary", "page", 4.5],
  ["primary-strong", "primary-subtle", 4.5],
  ["primary", "primary-subtle", 4.5],
  ["gold-ink", "gold-subtle", 4.5],
  ["ok", "ok-subtle", 4.5],
  ["warn", "warn-subtle", 4.5],
  ["danger", "danger-subtle", 4.5],
  ["danger", "surface-elevated", 4.5],
  // The gold focus ring and the lines are non-text marks (3:1 against the page).
  ["focus", "header", 3],
];

/** WCAG relative luminance of a #RRGGBB colour. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** The owner kinds' map colours (platform plan section 3); the catalog carries the same. */
export const OWNER_COLORS = {
  state: "#1C6B4C",
  municipality: "#2F7FA3",
  waqf: "#8A5AA8",
  cooperative: "#C26B2D",
  private: "#78827D",
} as const;
