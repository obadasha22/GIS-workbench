import { foldName, type NamedAreaPublic } from "@damascus/shared";
import { useEffect, useState } from "react";
import { portalData } from "../data";

// Named areas the team draws in the back office (map plan UX-20): developments, zones and
// landmarks. The map outlines them and the search box lists them before other places.

let loading: Promise<NamedAreaPublic[]> | null = null;
let cached: NamedAreaPublic[] | null = null;
let loadedAt = 0;
const MAX_AGE_MS = 5 * 60_000;

/** Share concurrent reads, expire old data, and refresh after returning from the dashboard. */
export function loadNamedAreas(refresh = false): Promise<NamedAreaPublic[]> {
  if (loading) return loading;
  if (!refresh && cached && Date.now() - loadedAt < MAX_AGE_MS) return Promise.resolve(cached);
  loading ??= portalData.namedAreas().then(
    (answer) => {
      cached = answer.areas;
      loadedAt = Date.now();
      loading = null;
      return cached;
    },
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
    const read = (refresh = false) => {
      void loadNamedAreas(refresh).then(
        (loaded) => live && setAreas(loaded),
        () => undefined,
      );
    };
    const refresh = () => {
      if (document.visibilityState === "visible") read(true);
    };
    read();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      live = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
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
