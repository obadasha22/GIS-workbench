import horizontalLight from "./assets/brand/gis-horizontal.svg";
import horizontalDark from "./assets/brand/gis-horizontal-on-dark.svg";
import stackedLight from "./assets/brand/gis-stacked.svg";
import stackedDark from "./assets/brand/gis-stacked-on-dark.svg";
import symbolLight from "./assets/brand/gis-symbol.svg";
import symbolDark from "./assets/brand/gis-symbol-on-dark.svg";
import wordmarkNavy from "./assets/brand/gis-wordmark-navy.svg";
import wordmarkWhite from "./assets/brand/gis-wordmark-white.svg";

export type GisLogoVariant = "horizontal" | "stacked" | "symbol" | "wordmark";

export const BRAND_LOGOS = {
  horizontal: { light: horizontalLight, dark: horizontalDark },
  stacked: { light: stackedLight, dark: stackedDark },
  symbol: { light: symbolLight, dark: symbolDark },
  wordmark: { light: wordmarkNavy, dark: wordmarkWhite },
} as const;
