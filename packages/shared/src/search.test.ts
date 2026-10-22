import { describe, expect, it } from "vitest";
import { MATCH, foldName, matchName, nameTokens, prepareName, skeleton } from "./search";

const match = (name: string, query: string) =>
  matchName(prepareName(name), prepareName(query, true));

describe("place-name folding", () => {
  it("folds hamza, alef, yaa, taa marbuta, diacritics, tatweel and digits", () => {
    expect(foldName("أإآٱ")).toBe("اااا");
    expect(foldName("مُؤسَّسة")).toBe("موسسه");
    expect(foldName("شاطئ")).toBe("شاطي");
    expect(foldName("مستشفى")).toBe("مستشفي");
    expect(foldName("دمـــشق")).toBe("دمشق");
    expect(foldName("سماء")).toBe("سما");
    expect(foldName("کوی")).toBe("كوي");
    expect(foldName("٣٣٫٥١ ۳۶")).toBe("33٫51 36");
    expect(foldName("Kafr Sūsah")).toBe("kafr susah");
  });

  it("drops articles and generic words but keeps a name made only of them", () => {
    expect(nameTokens("حي الميدان")).toEqual(["ميدان"]);
    expect(nameTokens("Al-Mazzah")).toEqual(["mazzah"]);
    expect(nameTokens("Ma'loula")).toEqual(["maloula"]);
    expect(nameTokens("الف")).toEqual(["الف"]);
    expect(nameTokens("حي")).toEqual(["حي"]);
  });

  it("drops a half-typed article from queries only", () => {
    expect(nameTokens("ال", true)).toEqual([]);
    expect(nameTokens("الم", true)).toEqual(["م"]);
    expect(nameTokens("الم")).toEqual(["الم"]);
  });

  it("builds consonant skeletons across transliterations", () => {
    expect(skeleton("رومانه")).toBe(skeleton("رمانه"));
    expect(skeleton("mezzeh")).toBe(skeleton("mazzah"));
    expect(skeleton("qudsaya")).toBe(skeleton("kudsaya"));
    expect(skeleton("chaghour")).toBe(skeleton("shaghur"));
  });
});

describe("place-name matching", () => {
  it("ranks exact, prefix, word, substring and similar matches", () => {
    expect(match("المزة", "مزه")).toBe(MATCH.exact);
    expect(match("المزة", "المزه")).toBe(MATCH.exact);
    expect(match("حي الميدان", "الميدان")).toBe(MATCH.exact);
    expect(match("باب توما", "بابتوما")).toBe(MATCH.exact);
    expect(match("المزة", "المز")).toBe(MATCH.prefix);
    expect(match("منطقة دوما", "دوما")).toBe(MATCH.words);
    expect(match("Bab Touma", "touma bab")).toBe(MATCH.words);
    expect(match("جديدة عرطوز", "يده")).toBe(MATCH.contains);
    expect(match("أبو رمانة", "ابو رومانة")).toBe(MATCH.sounds);
    expect(match("Al Mazzah", "Mezzeh")).toBe(MATCH.sounds);
    expect(match("Sidnaya", "Saydnaya")).toBe(MATCH.sounds);
    expect(match("مستشفى المواساة الجامعي", "مشفى المواساة")).toBe(MATCH.prefix);
    expect(match("Ma'arrat Sidnaya", "saydnaya")).toBe(MATCH.similar);
  });

  it("does not match unrelated names or empty queries", () => {
    expect(match("دوما", "داريا")).toBeNull();
    expect(match("قطنا", "قطيفة")).toBeNull();
    expect(match("يبرود", "بردى")).toBeNull();
    expect(match("Al-Batmi", "Bab Touma")).toBeNull();
    expect(match("Arḑ Umm at Tūm", "Bab Touma")).toBeNull();
    expect(match("المزة", "ال")).toBeNull();
    expect(match("المزة", " ")).toBeNull();
    // Spelling matches need four typed letters, so short queries stay precise.
    expect(match("Mazzah", "mez")).toBeNull();
  });
});
