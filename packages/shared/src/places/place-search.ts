import {
  FACILITY_KINDS,
  foldName,
  matchName,
  PLACE_KINDS,
  prepareName,
  type PlaceKind,
  type PreparedName,
} from "../search";

/** Bounding box [west, south, east, north] of the Damascus + Rif Dimashq union (COD-AB). */
export const UNION_BBOX: [number, number, number, number] = [
  35.81552861000006, 32.66404023200005, 39.12533184800003, 34.241510392000066,
];

/**
 * One entry of search-index.json (the back office) or places-index.json (the members map,
 * without businesses), written by scripts/basemap/build-search.mjs.
 */
export type IndexedPlace = {
  k: PlaceKind;
  ar?: string;
  en?: string;
  alt?: string[];
  p: [number, number];
  b?: [number, number, number, number];
  id?: string;
  c?: number;
  s: "ocha" | "osm" | "geonames" | "overture";
};
type Context = { ar: string; en: string };
export type IndexFile = {
  version: number;
  contexts: Context[];
  places: IndexedPlace[];
};

export type Place = {
  kind: PlaceKind;
  /** Name in the interface language, falling back to the other one. */
  name: string;
  /** The other language's name, when it differs. */
  otherName?: string;
  context?: string;
  point: [number, number];
  bbox?: [number, number, number, number];
  /** COD-AB pcode of an administrative area or OCHA neighbourhood, for its outline. */
  pcode?: string;
  source: IndexedPlace["s"];
  /** The index entry and its context in both languages, to name the place in another one. */
  origin: { entry: IndexedPlace; context?: Context };
};

export type PlaceIndex = {
  places: IndexedPlace[];
  names: PreparedName[][];
  contexts: IndexFile["contexts"];
};

export function preparePlaceIndex(file: IndexFile): PlaceIndex {
  if (file.version !== 1) throw new Error("search_index_version");
  return {
    places: file.places,
    names: file.places.map((place) =>
      [place.ar, place.en, ...(place.alt ?? [])]
        .filter((name): name is string => Boolean(name))
        .map((name) => prepareName(name)),
    ),
    contexts: file.contexts,
  };
}

const loading = new Map<string, Promise<PlaceIndex>>();
/** The index is fetched on first use, not at start-up; a failure can be retried. */
export function loadPlaceIndex(url = "/data/search-index.json"): Promise<PlaceIndex> {
  let index = loading.get(url);
  if (!index) {
    index = fetch(url, { signal: AbortSignal.timeout(20000) })
      .then(async (response) => {
        if (!response.ok) throw new Error("search_index_failed");
        return preparePlaceIndex((await response.json()) as IndexFile);
      })
      .catch((error: unknown) => {
        loading.delete(url);
        throw error;
      });
    loading.set(url, index);
  }
  return index;
}

const kindOrder = new Map<PlaceKind, number>(PLACE_KINDS.map((kind, i) => [kind, i]));

function present(place: IndexedPlace, context: Context | undefined, language: string): Place {
  const arabic = language === "ar";
  const name = (arabic ? (place.ar ?? place.en) : (place.en ?? place.ar)) ?? "";
  const other = arabic ? place.en : place.ar;
  return {
    kind: place.k,
    name,
    ...(other && foldName(other) !== foldName(name) && { otherName: other }),
    ...(context && { context: arabic ? context.ar : context.en }),
    point: place.p,
    ...(place.b && { bbox: place.b }),
    ...(place.id && { pcode: place.id }),
    source: place.s,
    origin: { entry: place, ...(context && { context }) },
  };
}

/** The same place named in another interface language. */
export function inLanguage(place: Place, language: string): Place {
  return present(place.origin.entry, place.origin.context, language);
}

/**
 * Places matching a query, best first: by match quality, then kind (a town before a hospital
 * of the same name), then distance from `near` (usually the map centre), then shorter names.
 * Facilities count one match rank lower, so "Qudsaya water unit" does not precede the town
 * of Qudsaiya just because its English spelling starts with the query.
 */
export function searchPlaces(
  index: PlaceIndex,
  query: string,
  { language, near, limit = 8 }: { language: string; near?: [number, number]; limit?: number },
): Place[] {
  const prepared = prepareName(query, true);
  if (!prepared.compact) return [];
  const hits: { i: number; rank: number; kind: number; distance: number; length: number }[] = [];
  index.names.forEach((names, i) => {
    let rank: number | null = null;
    let length = Infinity;
    for (const name of names) {
      const r = matchName(name, prepared);
      if (r !== null && (rank === null || r < rank)) rank = r;
      if (r !== null) length = Math.min(length, name.compact.length);
    }
    if (rank === null) return;
    const place = index.places[i]!;
    if (FACILITY_KINDS.has(place.k)) rank += 1;
    const distance = near ? (place.p[0] - near[0]) ** 2 + (place.p[1] - near[1]) ** 2 : 0;
    hits.push({ i, rank, kind: kindOrder.get(place.k) ?? 99, distance, length });
  });
  hits.sort(
    (a, b) => a.rank - b.rank || a.kind - b.kind || a.distance - b.distance || a.length - b.length,
  );
  return hits.slice(0, limit).map(({ i }) => {
    const place = index.places[i]!;
    return present(place, place.c === undefined ? undefined : index.contexts[place.c], language);
  });
}

/** Zoom for showing a point result, by kind; areas are framed by their outline instead. */
export function placeZoom(kind: PlaceKind) {
  const zoom: Partial<Record<PlaceKind, number>> = {
    city: 12,
    town: 13.5,
    village: 14,
    valley: 13,
    terrain: 13,
    airport: 13,
    mountain: 13.5,
    water: 14,
    area: 14.5,
    hamlet: 15,
    neighbourhood: 15,
    farm: 16,
    spring: 16,
    well: 16,
    heritage: 16,
    park: 16,
    cemetery: 16,
    university: 16,
  };
  return zoom[kind] ?? 17;
}

/**
 * Typed coordinates as [lon, lat], in either order: in Damascus and Rif Dimashq latitudes
 * (32.7–34.2) and longitudes (35.8–39.1) do not overlap, so the order is unambiguous. Accepts
 * Arabic-Indic digits, the Arabic decimal separator and comma, and a ° sign.
 */
export function parseCoordinates(text: string): [number, number] | null {
  const numbers = foldName(text)
    .replace(/٫/g, ".")
    .replace(/[°،,;]/g, " ")
    .trim()
    .split(/\s+/);
  if (numbers.length !== 2 || !numbers.every((n) => /^-?\d+(\.\d+)?$/.test(n))) return null;
  const [a, b] = numbers.map(Number) as [number, number];
  const [west, south, east, north] = UNION_BBOX;
  const isLat = (n: number) => n >= south - 0.1 && n <= north + 0.1;
  const isLon = (n: number) => n >= west - 0.1 && n <= east + 0.1;
  if (isLat(a) && isLon(b)) return [b, a];
  if (isLon(a) && isLat(b)) return [a, b];
  // Anywhere else in the world: latitude first, as maps and phones print it.
  if (Math.abs(a) <= 90 && Math.abs(b) <= 180) return [b, a];
  return null;
}
