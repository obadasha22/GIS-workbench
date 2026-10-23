// Spelling-insensitive matching of Arabic and Latin place names. The web app's search and
// the basemap build scripts share this file; scripts import it directly (Node strips the
// types), so it must not import anything.

// Latin combining marks, Arabic harakat, hamza above/below, dagger alef, Quranic marks, tatweel.
const MARKS = /[̀-ͯؐ-ًؚ-ٰٟۖ-ۭـ]/g;
// Apostrophes and ayn/hamza letters used in transliterations (Ma'loula, Qub‘).
const QUOTES = /['’‘`´ʿʾʼ]/g;
const LATIN_ARTICLES = new Set(["al", "el", "an", "ar", "as", "ash", "at", "ad", "az", "adh"]);
// Generic words people add or leave out: "حي الميدان" is "الميدان".
const GENERIC = new Set(["حي", "قريه", "بلده", "مدينه"]);
// Words with the same meaning in place names, in folded form.
const SYNONYMS: Record<string, string> = { مستشفي: "مشفي" };

/**
 * Fold spelling variants to one form: diacritics and tatweel go, hamza carriers and alef
 * forms become their base letter, ى/ی become ي, ة becomes ه, ک becomes ك, Arabic-Indic digits
 * become ASCII, and Latin letters are lower-cased without accents. Spaces are kept.
 */
export function foldName(text: string): string {
  return (
    text
      // NFKD splits أ إ آ ؤ ئ into a base letter and a hamza or madda mark, removed below.
      .normalize("NFKD")
      .replace(MARKS, "")
      .replace(/ٱ/g, "ا")
      .replace(/ء/g, "")
      .replace(/[ىی]/g, "ي")
      .replace(/ک/g, "ك")
      .replace(/ة/g, "ه")
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
      .toLowerCase()
  );
}

/**
 * Folded words of a name or query, without articles or generic words like حي and قرية. In a
 * query that is still being typed, "ال" and "الم" already drop the article, so results do not
 * vanish until the next letter.
 */
export function nameTokens(text: string, query = false): string[] {
  const words = foldName(text)
    .replace(QUOTES, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    // The Arabic article is part of the word; in names, short words like الف keep it.
    .map((word) => (word.startsWith("ال") && word.length > (query ? 1 : 3) ? word.slice(2) : word))
    .filter(Boolean)
    .map((word) => SYNONYMS[word] ?? word);
  const meaningful = words.filter((word) => !LATIN_ARTICLES.has(word) && !GENERIC.has(word));
  return meaningful.length > 0 ? meaningful : words;
}

/**
 * Consonant skeleton of a folded word, for a looser match: Arabic drops long vowels after the
 * first letter (رومانة meets رمانة, but يبرود keeps its ي); Latin drops vowels, a final h after
 * a vowel and doubled letters, and spells q as k and ch as sh (Mezzeh meets Mazzah).
 */
export function skeleton(word: string): string {
  return word
    .replace(/(?<!^)[اوي]/g, "")
    .replace(/([aeiouy])h$/, "$1")
    .replace(/ch/g, "sh")
    .replace(/q/g, "k")
    .replace(/[aeiouy]/g, "")
    .replace(/(.)\1+/g, "$1");
}

/**
 * Kinds of searchable places, most important first: when two names match a query equally
 * well, the earlier kind is listed first.
 */
export const PLACE_KINDS = [
  "governorate",
  "city",
  "district",
  "town",
  "subdistrict",
  "neighbourhood",
  "village",
  "hamlet",
  "mountain",
  "valley",
  "heritage",
  "museum",
  "airport",
  "university",
  "hospital",
  "government",
  "station",
  "spring",
  "water",
  "park",
  "cemetery",
  "mosque",
  "church",
  "worship",
  "school",
  "police",
  "hotel",
  "restaurant",
  "cafe",
  "pharmacy",
  "clinic",
  "bank",
  "fuel",
  "shop",
  "sport",
  "entertainment",
  "organization",
  "business",
  "area",
  "farm",
  "well",
  "terrain",
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];
/** Businesses and the services people look up by name, from OSM and Overture places. */
export const BUSINESS_KINDS: ReadonlySet<PlaceKind> = new Set<PlaceKind>([
  "hotel",
  "restaurant",
  "cafe",
  "pharmacy",
  "clinic",
  "bank",
  "fuel",
  "shop",
  "sport",
  "entertainment",
  "organization",
  "business",
]);
/** Buildings and facilities, which search lists after places of the same name. */
export const FACILITY_KINDS: ReadonlySet<PlaceKind> = new Set<PlaceKind>([
  "museum",
  "university",
  "hospital",
  "government",
  "station",
  "park",
  "cemetery",
  "mosque",
  "church",
  "worship",
  "school",
  "police",
  ...BUSINESS_KINDS,
]);

export type PreparedName = { tokens: string[]; compact: string; skeletons: string[] };

export function prepareName(text: string, query = false): PreparedName {
  const tokens = nameTokens(text, query);
  return { tokens, compact: tokens.join(""), skeletons: tokens.map(skeleton) };
}

/** Every query part matches a different name part. */
function matchesTokens(
  name: string[],
  query: string[],
  matches: (word: string, part: string) => boolean,
) {
  const used = new Set<number>();
  return query.every((part) => {
    const index = name.findIndex((word, i) => !used.has(i) && matches(word, part));
    if (index < 0) return false;
    used.add(index);
    return true;
  });
}
const startsWith = (word: string, part: string) => word.startsWith(part);
// Short skeletons (b, ml, sd) are too common to match as prefixes.
const resembles = (word: string, part: string) =>
  part.length <= 2 ? word === part : word.startsWith(part);

/**
 * The same words spelled differently: as many words, each with the same skeleton and at most
 * one letter longer or shorter (Saydnaya and Sidnaya; not Bab Touma and Batmi).
 */
function soundsAlike(name: PreparedName, query: PreparedName) {
  return (
    name.tokens.length === query.tokens.length &&
    name.tokens.every(
      (word, i) =>
        name.skeletons[i] === query.skeletons[i] &&
        Math.abs(word.length - query.tokens[i]!.length) <= 1,
    )
  );
}

/** Match quality ranks, best first. A name that sounds the same ranks with word matches. */
export const MATCH = { exact: 0, prefix: 1, words: 2, sounds: 2, contains: 3, similar: 4 } as const;

/**
 * How well a name matches a query: the whole name (0), its start (1), the start of each of its
 * words or the same words spelled differently (2), anywhere in it (3), or the start of its
 * words' consonants (4); null when it does not match. Spelling matches need four letters.
 */
export function matchName(name: PreparedName, query: PreparedName): number | null {
  const q = query.compact;
  if (!q) return null;
  if (name.compact === q) return MATCH.exact;
  if (name.compact.startsWith(q)) return MATCH.prefix;
  if (matchesTokens(name.tokens, query.tokens, startsWith)) return MATCH.words;
  const skeletons = query.skeletons.filter(Boolean);
  const spelling = q.length >= 4 && skeletons.length > 0;
  if (spelling && soundsAlike(name, query)) return MATCH.sounds;
  if (q.length >= 3 && name.compact.includes(q)) return MATCH.contains;
  if (spelling && matchesTokens(name.skeletons, skeletons, resembles)) return MATCH.similar;
  return null;
}
