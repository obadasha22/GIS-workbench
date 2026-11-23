import type { MapFeature, ZoningPlan } from "@damascus/shared";
import { isMarotaImport } from "../lib/marota-registration";

// CAD entities already represented in the separate plan 101 overlay. Keep
// the shared kerb 1B2964, which carries on around the adjacent parking bays.
const coveredIslands = {
  "island-SA183": [
    "11A957",
    "11113C",
    "11113B",
    "111102",
    "11A9AB",
    "11A9AC",
    "11A9AD",
    "11A9AE",
    "1AEADF / 11113F",
    "E6A7E",
  ],
  "island-SA180": [
    "11148D",
    "111491",
    "111490",
    "111492",
    "11148C",
    "1114C2",
    "11148E",
    "1114C3",
    "11148F",
    "1114B0",
    "111489",
    "11148A",
    "111499",
    "11149A",
    "1263C9",
    "1263CA",
    "1263CB",
    "1263CC",
    "1263CD",
    "1AEAE0",
    "1B23F9",
    "1B23E9",
  ],
  "island-B143": [
    "11110A",
    "111109",
    "11110B",
    "111108",
    "111107",
    "111106",
    "111104",
    "111115",
    "111116",
    "111117",
    "111118",
    "111119",
    "1AEAE8",
  ],
} as const;

// 135 reviewed CAD polygons are already represented by the park inventory.
const coveredParks = new Set(
  `11111E,111126,11112B,111131,111135,11114D,1123B9,11251B,114A69,114A7E,114A82,118486,118487,118490,
118491,12CF1E,132AB4,1BBAD9,1CD35C,1CD35E,1CDB4F,1CE612,1CE640,1CE647,1CE742,1CFF99,1D0079,1D007A,
1D015C,1D016B,1D0D54,1D0D55,1FF74A,200467,201DB2,204C8C,372E,3732,3733,3737,3738 / ECD7A,3739,
373A / E57F0,373B,373C,3C60,3C7F,3C81,401C,4044,43D6,4BE7,4BE9 / DF5E4,4BEC,4BEE / DC4B9 / E4A27 / E4B65,4BF0,
4BF2,4BF7,5620,5621,5E9C,5E9D,5E9E,5E9F,64E3,6506,652E,6547,65577,65594,
655C1,655CE,655E2,655F1,65600,65654,6569A,6569E,65803 / 65810,65804 / 65811,6586D,6586E,6596A,6877,
6878,6879,687A,687B,687C,74CC,74D3,7C2A,AD713,E4A02,E4A04,E4A26,E4A28,E4B8D,
E4FD7 / E4FD9,E4FF8,E92A6,E92A8,E92A9,E92AA,E9FEB,E9FEC,ECD7C,F2613,F274C,F274D,F27B1,FD068,
FD087,FD1BB,FD1C4,FD1C5,FD1C8,FD472,FD473,FD474,FD47C,FD47E,FD490,FD491,FD493,FD494,
FD495,FD499,FD49A,FD980,FD983,FD985,FD987,FD989,FD98B`.split(/,\s*/),
);

type DisplayLayers = { zoning: boolean; parks: boolean };

export function marotaSupplement(
  features: MapFeature[],
  zoningPlans: readonly ZoningPlan[],
  layers: DisplayLayers,
): MapFeature[] {
  const plan = zoningPlans.find(({ id }) => id === "plan-101");
  if (!plan || (!layers.zoning && !layers.parks)) return features;

  const covered = new Set<string>();
  if (layers.zoning) {
    for (const feature of plan.features) {
      if (feature.properties.level !== "island") continue;
      const island = feature.properties.island;
      if (!Object.hasOwn(coveredIslands, island)) continue;
      for (const handle of coveredIslands[island as keyof typeof coveredIslands])
        covered.add(handle);
    }
  }

  // The plan 101 park inventory already covers these broader CAD extracts.
  // The only uncovered extract, a 5 m² piece, remains visible.
  const parks = layers.parks && plan.features.some(({ properties }) => properties.level === "park");
  return features.filter(({ properties }) => {
    if (!isMarotaImport(properties)) return true;
    const handle = String(properties["مرجع CAD"]);
    return (
      !covered.has(handle) &&
      !(parks && properties["النوع"] === "مساحة خضراء مخططة" && coveredParks.has(handle))
    );
  });
}
