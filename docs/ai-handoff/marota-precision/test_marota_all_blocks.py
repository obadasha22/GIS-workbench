import json
import math
import unittest
from pathlib import Path

from shapely.geometry import box
from shapely.ops import unary_union

from marota_all_blocks import PLOTS, build_features, polygon_from_vertices, split_street_edge


class MarotaAllBlocksTest(unittest.TestCase):
    def test_bulged_cad_polygon_preserves_area_within_2mm_chord(self):
        vertices = [
            {"x": 0, "y": 0, "bulge": 0},
            {"x": 10, "y": 0, "bulge": 1},
            {"x": 10, "y": 10, "bulge": 0},
            {"x": 0, "y": 10, "bulge": 0},
        ]
        result = polygon_from_vertices(vertices)
        self.assertTrue(result.is_valid)
        self.assertAlmostEqual(result.area, 100 + 25 * math.pi / 2, delta=0.03)

    def test_split_street_edge_handles_two_islands_hole_free(self):
        outer = box(0, 0, 40, 20)
        island1 = box(4, 4, 14, 16)
        island2 = box(22, 4, 36, 16)
        pieces = split_street_edge([island1, island2], outer)
        self.assertTrue(all(not p.interiors and p.is_valid for p in pieces))
        expected = outer.difference(unary_union([island1, island2]))
        self.assertLess(unary_union(pieces).symmetric_difference(expected).area, 1e-10)

    def test_all_three_real_dwg_blocks_include_s158_s159_and_pass_checks(self):
        raw_path = Path(__file__).with_name("marota-all3-raw.json")
        raw = json.loads(raw_path.read_text(encoding="utf-8"))
        result = build_features(raw)
        features = result["features"]
        by_kind = {}
        for f in features:
            k = f["properties"]["النوع"]
            by_kind[k] = by_kind.get(k, 0) + 1
        self.assertEqual(by_kind["مقسم مخطط"], 25)
        self.assertEqual(by_kind["مسقط مخطط"], 25)
        self.assertEqual(by_kind["رواق تجاري مخطط"], 12)
        self.assertEqual(by_kind["حد الكتلة المخطط"], 3)
        self.assertEqual(by_kind["الحد الخارجي للرصيف"], 3)
        self.assertGreaterEqual(by_kind["تعبئة الرصيف حتى حافة الشارع"], 6)
        parcel_names = {f["properties"].get("name") for f in features if f["properties"]["النوع"] == "مقسم مخطط"}
        self.assertEqual(parcel_names, set(PLOTS))
        self.assertIn("S158", parcel_names)
        self.assertIn("S159", parcel_names)
        # No duplicate gis:layers
        layer_keys = [(l["name"], l["color"]) for l in result["gis:layers"]]
        self.assertEqual(len(layer_keys), len(set(layer_keys)))


if __name__ == "__main__":
    unittest.main()
