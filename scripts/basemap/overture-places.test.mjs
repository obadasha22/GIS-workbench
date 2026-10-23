import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { PLACE_KINDS } from "../../packages/shared/src/search.ts";
import { dataDir, sources } from "./lib.mjs";
import {
  extract,
  MIN_CONFIDENCE,
  overtureKind,
  overturePlace,
  splitName,
} from "./overture-places.mjs";

const meta = (confidence) =>
  JSON.stringify([
    { dataset: "meta", license: "CDLA-Permissive-2.0", confidence },
    { dataset: "Overture", license: "CDLA-Permissive-2.0", property: "/properties/confidence" },
  ]);
const place = (overrides = {}) => ({
  id: "08f2d1a2b3c4d5e6",
  names: JSON.stringify({ primary: "مطعم المير" }),
  basic_category: "restaurant",
  taxonomy: JSON.stringify({ primary: "restaurant", hierarchy: ["food_and_drink", "restaurant"] }),
  confidence: 0.84,
  sources: meta(0.84),
  phones: '["+963 11 000 0000"]',
  emails: '["info@example.org"]',
  ...overrides,
});

test("Overture categories become search kinds; gazetteer copies and unknowns do not", () => {
  assert.equal(overtureKind("restaurant", ["food_and_drink"]), "restaurant");
  assert.equal(overtureKind("coffee_shop", ["food_and_drink"]), "cafe");
  assert.equal(overtureKind("dental_clinic", ["health_care"]), "clinic");
  assert.equal(overtureKind("hospital", ["health_care"]), "hospital");
  assert.equal(overtureKind("electronics_store", ["shopping"]), "shop");
  assert.equal(overtureKind("pharmacy_and_drug_store", ["shopping"]), "pharmacy");
  assert.equal(overtureKind("muslim_place_of_worship", ["cultural_and_historic"]), "mosque");
  assert.equal(overtureKind("gym", ["sports_and_recreation"]), "sport");
  assert.equal(overtureKind("historic_site", ["cultural_and_historic"]), null);
  assert.equal(overtureKind("mountain", ["geographic_entities"]), null);
  assert.equal(overtureKind("library", ["education"]), null);
  assert.equal(overtureKind(undefined, []), null);
  for (const kind of [
    ...["restaurant", "cafe", "shop", "pharmacy", "clinic", "hotel", "bank", "fuel"],
    ...["business", "organization", "sport", "entertainment"],
  ])
    assert.ok(PLACE_KINDS.includes(kind), kind);
});

test("bilingual names split into Arabic and English only when they split cleanly", () => {
  assert.deepEqual(splitName("صيدلية أنس - Anas Pharmacy "), {
    ar: "صيدلية أنس",
    en: "Anas Pharmacy",
  });
  assert.deepEqual(splitName("Golden Age School مدرسة العمر الذهبي"), {
    ar: "مدرسة العمر الذهبي",
    en: "Golden Age School",
  });
  assert.deepEqual(splitName("شركة الكبرا للمقاولات.  Al-Kabra Construction Company"), {
    ar: "شركة الكبرا للمقاولات",
    en: "Al-Kabra Construction Company",
  });
  assert.deepEqual(splitName("Academy School / المدرسة الأكاديمية السورية"), {
    ar: "المدرسة الأكاديمية السورية",
    en: "Academy School",
  });
  // A one-word Latin tail is not an English name.
  assert.deepEqual(splitName("مركز الخشي الطبي Kmc"), { ar: "مركز الخشي الطبي Kmc" });
  assert.deepEqual(splitName("جامع أبي ذر الغفاري ."), { ar: "جامع أبي ذر الغفاري" });
  assert.deepEqual(splitName("Shrebaty Dental Clinic"), { en: "Shrebaty Dental Clinic" });
  assert.equal(splitName("  "), null);
});

test("a kept place carries no contact details", () => {
  const kept = overturePlace(place());
  assert.deepEqual(kept, {
    id: "08f2d1a2b3c4d5e6",
    kind: "restaurant",
    ar: "مطعم المير",
    confidence: 0.84,
    dataset: "meta",
  });
});

test("places are dropped for licence, category, confidence, gazetteer names and junk", () => {
  const foursquare = JSON.stringify([{ dataset: "Foursquare", license: "Apache-2.0" }]);
  assert.deepEqual(overturePlace(place({ sources: foursquare })), { drop: "license" });
  assert.deepEqual(overturePlace(place({ basic_category: "historic_site" })), {
    drop: "category",
  });
  assert.deepEqual(overturePlace(place({ confidence: MIN_CONFIDENCE - 0.01 })), {
    drop: "confidence",
  });
  assert.deepEqual(overturePlace(place({ confidence: undefined })), { drop: "confidence" });
  assert.deepEqual(
    overturePlace(place({ names: JSON.stringify({ primary: "Jabal Sa‘d as Salām" }) })),
    { drop: "gazetteer" },
  );
  assert.deepEqual(
    overturePlace(place({ names: JSON.stringify({ primary: "Tall Sulţān (kulle i Syrien)" }) })),
    { drop: "gazetteer" },
  );
  assert.deepEqual(overturePlace(place({ names: JSON.stringify({ primary: "." }) })), {
    drop: "name",
  });
  assert.deepEqual(overturePlace(place({ operating_status: "permanently_closed" })), {
    drop: "closed",
  });
});

test("the committed extract follows the pinned release and holds no contact details", () => {
  const file = JSON.parse(readFileSync(extract, "utf8"));
  const region = JSON.parse(readFileSync(join(dataDir, "damascus-rif-union.geojson"), "utf8"))
    .features[0];
  assert.equal(file.version, 1);
  assert.deepEqual(file.source, sources.overturePlaces);
  assert.ok(sources.overturePlaces.url.includes(`/${sources.overturePlaces.release}/`));
  // Places come from the same Overture release as the buildings.
  assert.equal(sources.overturePlaces.release, sources.overture.release);
  assert.equal(file.counts.kept, file.places.length);
  assert.ok(file.places.length > 1000);
  const allowed = ["id", "kind", "ar", "en", "confidence", "dataset", "point"];
  for (const p of file.places) {
    assert.deepEqual(
      Object.keys(p).filter((key) => !allowed.includes(key)),
      [],
      p.id,
    );
    assert.ok(PLACE_KINDS.includes(p.kind), p.kind);
    assert.ok(p.ar || p.en, p.id);
    assert.ok(p.confidence >= MIN_CONFIDENCE, p.id);
    assert.ok(booleanPointInPolygon(p.point, region), p.id);
  }
});
