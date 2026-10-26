import type { TFunction } from "i18next";
import i18n, { LOCALES } from "../i18n";

// Layer names the app gives itself, stored in the language of the moment they were created.
const builtInLayers = ["tools.defaultLayer", "tools.imported"] as const;

/** A layer's name for display: one the app gave, in either language, follows the interface. */
export function layerName(name: string, t: TFunction): string {
  for (const key of builtInLayers)
    if (LOCALES.some((locale) => i18n.getFixedT(locale)(key) === name)) return t(key);
  return name;
}

/**
 * The name for a copy of a feature, or for a buffer around it: "{name} (copy)" or
 * "{name} · buffer {radius} m", short enough to save.
 */
export function copyName(
  name: unknown,
  t: TFunction,
  language: string,
  bufferRadius?: number,
): string {
  const base = (String(name ?? "").trim() || t("map.unnamed")).slice(0, 60);
  return bufferRadius === undefined
    ? t("tools.copyName", { name: base })
    : t("tools.bufferName", {
        name: base,
        radius: new Intl.NumberFormat(language).format(bufferRadius),
      });
}
