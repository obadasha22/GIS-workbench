import { foldName, type NamedAreaPublic } from "@damascus/shared";
import { useEffect, useState } from "react";
import { portalData } from "../data";

// Named areas the team draws in the back office (map plan UX-20): developments, zones and
// landmarks. The map outlines them and the search box lists them before other places.

let loading: Promise<NamedAreaPublic[]> | null = null;

/** The visible areas, read once per visit (the API keeps them five minutes); retried after a failure. */
export function loadNamedAreas(): Promise<NamedAreaPublic[]> {
  loading ??= portalData.namedAreas().then(
    (answer) => answer.areas,
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

const NONE: NamedAreaPublic[] = [];

/** The areas once loaded; none while loading or when the read fails (the map works without them). */
export function useNamedAreas(): NamedAreaPublic[] {
  const [areas, setAreas] = useState(NONE);
  useEffect(() => {
    let live = true;
    loadNamedAreas().then(
      (loaded) => live && setAreas(loaded),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return areas;
}

/**
 * The areas whose Arabic or English name holds `text` (spelling variants folded): a name that
 * starts with it first, then one with a word that does, then any other.
 */
export function matchNamedAreas(
  areas: NamedAreaPublic[],
  text: string,
  limit = 3,
): NamedAreaPublic[] {
  const q = foldName(text.trim());
  if (!q) return [];
  const rank = (area: NamedAreaPublic) => {
    const names = [area.name.ar, area.name.en].map(foldName);
    if (names.some((name) => name.startsWith(q))) return 0;
    if (names.some((name) => name.split(/\s+/).some((word) => word.startsWith(q)))) return 1;
    return names.some((name) => name.includes(q)) ? 2 : -1;
  };
  return areas
    .map((area) => ({ area, rank: rank(area) }))
    .filter((match) => match.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.area.name.ar.localeCompare(b.area.name.ar, "ar"))
    .slice(0, limit)
    .map((match) => match.area);
}

/** An area's frame as a search box: four decimals, rounded outward so the whole area is in it. */
export function areaBox([west, south, east, north]: NamedAreaPublic["bbox"]): [
  number,
  number,
  number,
  number,
] {
  // In units of 0.0001°, with float noise (36.2441 × 10⁴ = 362441.00000000006) snapped away.
  const units = (value: number) => Math.round(value * 10_000_000) / 1_000;
  const down = (value: number) => Math.floor(units(value)) / 10_000;
  const up = (value: number) => Math.ceil(units(value)) / 10_000;
  return [down(west), down(south), up(east), up(north)];
}
