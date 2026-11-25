// GIS Brandkit v1.0 (November 2026) design tokens — the single source of truth for both apps.
// tokens.css holds the same semantic values as custom properties (tokens.test.ts verifies exact
// parity and WCAG AA contrast for every text/background pair in both light and dark modes).

export const BRAND_SCALES = {
  blue: {
    50: "#F1F7FF",
    100: "#CDDEF4",
    200: "#ABC5E5",
    300: "#8BACD6",
    400: "#6A93C7",
    500: "#4A7BB7",
    600: "#3C67A0",
    700: "#2E5489",
    800: "#214273",
    900: "#14305E",
  },
  teal: {
    50: "#EAFBFC",
    100: "#BEE8EC",
    200: "#90D6DB",
    300: "#5CC3CB",
    400: "#38AEB7",
    500: "#0E98A3",
    600: "#037E87",
    700: "#02646C",
    800: "#024C52",
    900: "#013539",
  },
  green: {
    50: "#F4F9EC",
    100: "#DBE6C6",
    200: "#C2D4A0",
    300: "#AAC179",
    400: "#93AE4F",
    500: "#76923A",
    600: "#607927",
    700: "#4B6113",
    800: "#374A01",
    900: "#263400",
  },
  slate: {
    50: "#F5F7FA",
    100: "#D6DBE3",
    200: "#B9C0CD",
    300: "#9BA6B7",
    400: "#7F8CA2",
    500: "#64738D",
    600: "#4A5B78",
    700: "#35445E",
    800: "#222F44",
    900: "#101A2D",
  },
} as const;

export const TOKEN_NAMES = [
  "page",
  "surface",
  "surface-elevated",
  "surface-raised",
  "surface-sunken",
  "ink",
  "ink-body",
  "ink-muted",
  "ink-faint",
  "ink-disabled",
  "line",
  "line-strong",
  "header",
  "on-header",
  "header-line",
  "primary",
  "primary-hover",
  "on-primary",
  "primary-strong",
  "primary-subtle",
  "link",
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
  page: "#F5F7FA",
  surface: "#F5F7FA",
  "surface-elevated": "#FFFFFF",
  "surface-raised": "#FFFFFF",
  "surface-sunken": "#F5F7FA",
  ink: "#14305E",
  "ink-body": "#35445E",
  "ink-muted": "#5E6D87",
  "ink-faint": "#5E6D87",
  "ink-disabled": "#9BA6B7",
  line: "#DCE2EA",
  "line-strong": "#B9C0CD",
  header: "#14305E",
  "on-header": "#FFFFFF",
  "header-line": "#14305E",
  primary: "#037E87",
  "primary-hover": "#02646C",
  "on-primary": "#FFFFFF",
  "primary-strong": "#02646C",
  "primary-subtle": "#EAFBFC",
  link: "#037E87",
  gold: "#4A7BB7",
  "gold-ink": "#214273",
  "gold-subtle": "#F1F7FF",
  ok: "#4B6113",
  "ok-subtle": "#F4F9EC",
  warn: "#8A5A0B",
  "warn-subtle": "#FBEFCB",
  danger: "#B42318",
  "danger-subtle": "#FEECEB",
  focus: "#0E98A3",
};

export const dark: Palette = {
  page: "#0E1828",
  surface: "#0E1828",
  "surface-elevated": "#172338",
  "surface-raised": "#1F2D45",
  "surface-sunken": "#0E1828",
  ink: "#E8EEF6",
  "ink-body": "#C9D3E1",
  "ink-muted": "#A9B6C9",
  "ink-faint": "#A9B6C9",
  "ink-disabled": "#64738D",
  line: "#2C3B55",
  "line-strong": "#3E4E6A",
  header: "#14305E",
  "on-header": "#E8EEF6",
  "header-line": "#2C3B55",
  primary: "#38AEB7",
  "primary-hover": "#5CC3CB",
  "on-primary": "#0E1828",
  "primary-strong": "#5CC3CB",
  "primary-subtle": "#173A40",
  link: "#5CC3CB",
  gold: "#6A93C7",
  "gold-ink": "#ABC5E5",
  "gold-subtle": "#1C2E4A",
  ok: "#93AE4F",
  "ok-subtle": "#1E2A14",
  warn: "#F3D27A",
  "warn-subtle": "#362A0F",
  danger: "#F59E96",
  "danger-subtle": "#3B1C22",
  focus: "#5CC3CB",
};

/** Text on background pairs the components use, and the ratio each needs (WCAG AA). */
export const CONTRAST_PAIRS: [TokenName, TokenName, number][] = [
  ["ink", "page", 4.5],
  ["ink", "surface-elevated", 4.5],
  ["ink-body", "page", 4.5],
  ["ink-body", "surface-elevated", 4.5],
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
  ["link", "surface-elevated", 4.5],
  ["link", "page", 4.5],
  ["gold-ink", "gold-subtle", 4.5],
  ["ok", "ok-subtle", 4.5],
  ["ok", "surface-elevated", 4.5],
  ["warn", "warn-subtle", 4.5],
  ["danger", "danger-subtle", 4.5],
  ["danger", "surface-elevated", 4.5],
  // The teal focus ring is a non-text mark (3:1 against the navy header).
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

/** The owner kinds' map colours (kept in sync with the live catalog seed). */
export const OWNER_COLORS = {
  state: "#1C6B4C",
  municipality: "#2F7FA3",
  waqf: "#8A5AA8",
  cooperative: "#C26B2D",
  private: "#78827D",
} as const;
