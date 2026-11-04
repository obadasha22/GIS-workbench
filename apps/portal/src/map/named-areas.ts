import { foldName, type NamedAreaPublic, type PublishedLayer } from "@damascus/shared";
import { portalData } from "../data";
import { liveRead, useLiveRead } from "./live-read";

// Named areas the team draws in the back office (map plan UX-20): developments, zones and
// landmarks. The map outlines them and the search box lists them before other places. Also the
// team map layers shown to members (migration 009): buildings, areas and other shapes.

/** Share concurrent reads, expire old data, and refresh after returning from the dashboard. */
export const loadNamedAreas = liveRead(() =>
  portalData.namedAreas().then((answer) => answer.areas),
);

const NONE: NamedAreaPublic[] = [];

/** The areas once loaded; none while loading or when the read fails (the map works without them). */
export function useNamedAreas(): NamedAreaPublic[] {
  return useLiveRead(loadNamedAreas, NONE);
}

export const loadTeamLayers = liveRead(() =>
  portalData.publishedLayers().then((answer) => answer.layers),
);

const NO_LAYERS: PublishedLayer[] = [];

/** The team's layers shown to members, as for the named areas. */
export function useTeamLayers(): PublishedLayer[] {
  return useLiveRead(loadTeamLayers, NO_LAYERS);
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
