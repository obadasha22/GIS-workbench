import { useEffect, useState } from "react";
import { lang } from "./format";

// Area names for the area filter and the cards, from the static admin labels the back office
// already serves (OCHA COD-AB: districts, sub-districts and neighbourhoods; about 32 KB).
type AreaNames = Map<string, { ar: string; en: string }>;
let names: Promise<AreaNames> | undefined;

function loadAreaNames(): Promise<AreaNames> {
  names ??= fetch("/data/damascus-rif-admin-labels.geojson")
    .then(async (response) => {
      if (!response.ok) throw new Error("areas_failed");
      const data = (await response.json()) as {
        features: { properties: Record<string, string> }[];
      };
      return new Map(
        data.features.map(({ properties: p }) => [
          p.pcode!,
          { ar: p["name:ar"] ?? p.name!, en: p["name:en"] ?? p.name! },
        ]),
      );
    })
    .catch(() => {
      names = undefined;
      return new Map();
    });
  return names;
}

/** A function naming a pcode in the interface language; codes show until the names load. */
export function useAreaName(language: string): (pcode: string | null) => string | null {
  const [loaded, setLoaded] = useState<AreaNames>(new Map());
  useEffect(() => {
    let live = true;
    void loadAreaNames().then((map) => live && setLoaded(map));
    return () => {
      live = false;
    };
  }, []);
  return (pcode) => (pcode ? (loaded.get(pcode)?.[lang(language)] ?? pcode) : null);
}
