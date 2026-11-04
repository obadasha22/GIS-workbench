import { namedAreaStyle, type NamedArea } from "@damascus/shared";
import type { TFunction } from "i18next";
import type { ReferenceArea } from "../map/MapCanvas";

/** The named areas as the maps draw them: named in the interface language, in their style. */
export function referenceAreas(
  areas: NamedArea[],
  language: string,
  t: TFunction,
): ReferenceArea[] {
  const en = language.startsWith("en");
  return areas.map((area) => ({
    id: area.id,
    name: en ? area.name.en : area.name.ar,
    kind: t(`admin.areas.kinds.${area.kind}`),
    geometry: area.geometry,
    style: namedAreaStyle(area),
    muted: area.hidden,
  }));
}
