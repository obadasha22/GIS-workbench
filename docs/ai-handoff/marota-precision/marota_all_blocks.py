import json
import math
import sys
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import unary_union


# All 25 parcels across the 3 Marota City blocks (parcel_handle, footprint_handle)
PLOTS = {
    # Block 1 — East / Right (curb 52CA)
    "H14": ("113F38", "113F34"),
    "H15": ("113F37", "113F35"),
    "H16": ("113F32", "113F33"),
    "S166": ("113F49", "113F42"),
    "S167": ("113F4A", "113F43"),
    "S168": ("113F4B", "113F40"),
    "M57": ("113F88", "113F73"),
    # Block 2 — Lower-Left (curb 52B5)
    "H5": ("127011", "137BAB"),
    "H6": ("126FF9", "137BAC"),
    "H7": ("113F79", "113F6F"),
    "H8": ("113F7A", "113F6E"),
    "S162": ("113F44", "113F3E"),
    "S163": ("113F46", "113F3D"),
    "S164": ("113F47", "113F3B"),
    "S165": ("113F48", "113F3C"),
    "M86": ("113F7B", "113F4F"),
    "M87": ("127010", "113F4C"),
    # Block 3 — Upper-Left (curb 52B6) — includes S158 & S159!
    "H9": ("132F85", "114204"),
    "H10": ("1141EA", "114201"),
    "H11": ("11420D", "114202"),
    "B121": ("132F84", "132F6E"),
    "B122": ("1141EB", "1141FF"),
    "B123": ("114212", "1141FD"),
    "S158": ("1141F9", "1141F3"),
    "S159": ("1141FA", "1141F5"),
}

ARCADES = {
    "S166": "11892C",
    "S167": "113F84",
    "S168": "113F86",
    "M57": "113F93",
    "S162": "113F83",
    "S163": "113F81",
    "S164": "113F7D",
    "S165": "113F7F",
    "M86": "113F94",
    "M87": "113F90",
    "S158": "11423C",
    "S159": "11423A",
}

# (curb_handle, [(boundary_id, boundary_handle_or_None, parcel_codes), ...])
BLOCKS = {
    "east-H14-M57": (
        "52CA",
        [("1AEAD5", "1AEAD5", ["H14", "H15", "H16", "S166", "S167", "S168", "M57"])],
    ),
    "lower-H5-M87": (
        "52B5",
        [("1AEACD", "1AEACD", ["H5", "H6", "H7", "H8", "S162", "S163", "S164", "S165", "M86", "M87"])],
    ),
    "upper-H9-S159": (
        "52B6",
        [
            ("1D1A69", "1D1A69", ["H9", "H10", "H11", "B121", "B122", "B123"]),
            (None, None, ["S158"]),
            (None, None, ["S159"]),
        ],
    ),
}

LAYERS = {
    "sidewalk": ("ماروتا سيتي · الرصيف حتى حافة الشارع", "#a58351"),
    "B": ("ماروتا سيتي · مقاسم أبنية سكن عالٍ (B)", "#8a734f"),
    "H": ("ماروتا سيتي · مقاسم سكن متصل (H)", "#347d70"),
    "S": ("ماروتا سيتي · مقاسم سكن تجاري عالٍ (S)", "#b46d36"),
    "M": ("ماروتا سيتي · مقسم سكن تجاري متصل (M)", "#755192"),
    "footprints": ("ماروتا سيتي · مساقط البناء المخططة", "#496486"),
    "arcades": ("ماروتا سيتي · الأروقة التجارية", "#b43b3d"),
    "boundary": ("ماروتا سيتي · حدود الكتلة", "#263948"),
    "curb": ("ماروتا سيتي · الحد الخارجي للرصيف", "#847761"),
}

TO_METRIC = Transformer.from_crs(22780, 32637, always_xy=True)
TO_WGS84 = Transformer.from_crs(32637, 4326, always_xy=True)

# 4-parameter Helmert similarity calibrated on 4 zero-parallax ESRI World Imagery (z19)
# ground control points (SW roundabout + 3 paved 4-way road intersections).
# RMS residual = 0.518 m, max residual = 0.640 m across the full 600 m x 260 m site.
SRC_PIVOT_E = 245378.471
SRC_PIVOT_N = 3709401.041
DST_PIVOT_E = 245349.124
DST_PIVOT_N = 3709432.218
ROT_DEG = 0.1849
SCALE = 1.003468
_COS = SCALE * math.cos(math.radians(ROT_DEG))
_SIN = SCALE * math.sin(math.radians(ROT_DEG))
EAST_SHIFT = round(DST_PIVOT_E - SRC_PIVOT_E, 3)
NORTH_SHIFT = round(DST_PIVOT_N - SRC_PIVOT_N, 3)


def to_map(x, y):
    east, north = TO_METRIC.transform(x, y)
    de = east - SRC_PIVOT_E
    dn = north - SRC_PIVOT_N
    ee = DST_PIVOT_E + _COS * de - _SIN * dn
    nn = DST_PIVOT_N + _SIN * de + _COS * dn
    return TO_WGS84.transform(ee, nn)


def polygon_from_vertices(vertices, chord_error=0.002):
    ring = []
    for start, end in zip(vertices, vertices[1:] + vertices[:1]):
        x, y = start["x"], start["y"]
        dx, dy = end["x"] - x, end["y"] - y
        ring.append((x, y))
        bulge = start.get("bulge") or 0
        if not bulge or math.hypot(dx, dy) < 1e-6:
            continue
        sweep = 4 * math.atan(bulge)
        offset = (1 - bulge * bulge) / (4 * bulge)
        cx, cy = x + dx / 2 - dy * offset, y + dy / 2 + dx * offset
        radius = math.hypot(x - cx, y - cy)
        bearing = math.atan2(y - cy, x - cx)
        step = 2 * math.acos(max(-1.0, 1.0 - chord_error / radius))
        parts = max(2, math.ceil(abs(sweep) / step))
        for part in range(1, parts):
            angle = bearing + sweep * part / parts
            ring.append((cx + radius * math.cos(angle), cy + radius * math.sin(angle)))
    clean = []
    for point in ring:
        if not clean or math.dist(point, clean[-1]) > 0.01:
            clean.append(point)
    if len(clean) > 1 and math.dist(clean[0], clean[-1]) <= 0.01:
        clean.pop()
    result = orient(Polygon(clean), sign=1.0)
    assert result.is_valid and result.area > 0 and len(result.exterior.coords) <= 500
    return result


def split_hole_free(geom):
    """Recursively split any polygon with interior holes along its holes' x-midpoints into valid hole-free polygons."""
    if geom.is_empty:
        return []
    if geom.geom_type == "MultiPolygon":
        out = []
        for part in geom.geoms:
            out.extend(split_hole_free(part))
        return out
    if geom.geom_type == "GeometryCollection":
        out = []
        for part in geom.geoms:
            if part.geom_type in ("Polygon", "MultiPolygon"):
                out.extend(split_hole_free(part))
        return out
    assert geom.geom_type == "Polygon", geom.geom_type
    if not geom.interiors:
        return [orient(geom, sign=1.0)]
    # Pick the largest hole and split along its centroid x (or y if degenerate)
    hole = max(geom.interiors, key=lambda r: Polygon(r).area)
    h_poly = Polygon(hole)
    minx, miny, maxx, maxy = geom.bounds
    cut_x = h_poly.centroid.x
    left = geom.intersection(box(minx - 1, miny - 1, cut_x, maxy + 1))
    right = geom.intersection(box(cut_x, miny - 1, maxx + 1, maxy + 1))
    return split_hole_free(left) + split_hole_free(right)


def split_street_edge(inner_polys, outer):
    """Compute outer - union(inner_polys) and split into valid, non-overlapping, hole-free polygons."""
    assert outer.is_valid
    inner_union = unary_union(inner_polys)
    assert inner_union.is_valid and outer.buffer(0.05).covers(inner_union)
    sidewalk = outer.difference(inner_union)
    pieces = split_hole_free(sidewalk)
    assert pieces and all(p.geom_type == "Polygon" and p.is_valid and not p.interiors and p.area > 0.1 for p in pieces)
    for i, a in enumerate(pieces):
        for b in pieces[i + 1 :]:
            assert a.intersection(b).area < 1e-8
        assert a.intersection(inner_union).area < 1e-6
    assert unary_union(pieces).symmetric_difference(sidewalk).area < 1e-6
    return pieces


def coordinates(shape):
    result = []
    for x, y in list(shape.exterior.coords)[:-1]:
        point = [round(value, 9) for value in to_map(x, y)]
        if not result or point != result[-1]:
            result.append(point)
    if len(result) > 1 and result[-1] == result[0]:
        result.pop()
    assert len(set(map(tuple, result))) == len(result), "Duplicate vertices in ring"
    result.append(result[0])
    return result


def layer_entry(key):
    name, color = LAYERS[key]
    return {"name": name, "color": color}


def make_feature(
    feature_id,
    shape,
    key,
    name,
    kind,
    cad_layer,
    parcel=None,
    reference=None,
    description=None,
):
    properties = {
        "النوع": kind,
        "مرجع CAD": reference or feature_id,
        "طبقة CAD": cad_layer,
        "المصدر": "المخطط التنظيمي الكامل (DWG)",
        "حالة المطابقة": "مطابقة على صور الأقمار الصناعية Esri World Imagery (z19) عبر 4 نقاط ضبط أرضية (RMS = 0.52 م)",
        "CRS المصدر": "EPSG:22780",
        "إزاحة المطابقة شرقاً (م)": EAST_SHIFT,
        "إزاحة المطابقة شمالاً (م)": NORTH_SHIFT,
        "زاوية الدوران (درجة)": ROT_DEG,
        "معامل المقياس": SCALE,
    }
    if name:
        properties["name"] = name
    if description:
        properties["الوصف"] = description
    if parcel:
        properties["رقم المقسم"] = parcel
    if key not in {"boundary", "curb"}:
        properties["المساحة في المخطط (م²)"] = round(shape.area, 2)
    ring = coordinates(shape)
    return {
        "type": "Feature",
        "id": feature_id,
        "properties": properties,
        "gis:layer": layer_entry(key),
        "geometry": {
            "type": "LineString" if key in {"boundary", "curb"} else "Polygon",
            "coordinates": ring if key in {"boundary", "curb"} else [ring],
        },
    }


def build_features(raw):
    entities = {item["entity"]["handle"]: item for item in raw["entities"]}
    labels = {}
    for item in raw["entities"]:
        if item["type"] == "TEXT" and item["layer"] == "أرقام المقاسم بعد التعديل2":
            code = str(item.get("text") or "").strip()
            pt = item["entity"].get("startPoint") or item["entity"].get("insertionPoint")
            if code in PLOTS and pt:
                labels[code] = Point(pt["x"], pt["y"])
    assert set(PLOTS) <= set(labels), f"Missing labels: {set(PLOTS) - set(labels)}"

    def polygon(handle):
        item = entities[handle]
        assert item["type"] == "LWPOLYLINE" and not item["layerOff"] and not item["layerFrozen"], handle
        return polygon_from_vertices(item["entity"]["vertices"])

    parcels = {}
    parcel_features = []
    footprint_features = []
    arcade_features = []

    for code, (parcel_handle, footprint_handle) in PLOTS.items():
        parcel = polygon(parcel_handle)
        footprint = polygon(footprint_handle)
        assert parcel.covers(labels[code]), f"Label outside parcel: {code}"
        assert parcel.buffer(0.02).covers(footprint), f"Footprint outside parcel: {code}"
        for other_code, other_poly in parcels.items():
            ov = parcel.intersection(other_poly).area
            assert ov / min(parcel.area, other_poly.area) < 0.001, f"Overlap {code}/{other_code}: {ov:.3f}"
        parcels[code] = parcel
        parcel_features.append(
            make_feature(
                parcel_handle,
                parcel,
                code[0],
                code,
                "مقسم مخطط",
                entities[parcel_handle]["layer"],
                parcel=code,
            )
        )
        footprint_features.append(
            make_feature(
                footprint_handle,
                footprint,
                "footprints",
                None,
                "مسقط مخطط",
                entities[footprint_handle]["layer"],
                parcel=code,
                description=f"{code} · مسقط البناء",
            )
        )
        if code in ARCADES:
            arcade_handle = ARCADES[code]
            arcade = polygon(arcade_handle)
            assert footprint.buffer(0.02).covers(arcade), f"Arcade outside footprint: {code}"
            arcade_features.append(
                make_feature(
                    arcade_handle,
                    arcade,
                    "arcades",
                    None,
                    "رواق تجاري مخطط",
                    entities[arcade_handle]["layer"],
                    parcel=code,
                    description=f"{code} · رواق تجاري",
                )
            )

    sidewalk_features = []
    outline_features = []

    for block_name, (curb_handle, subblocks) in BLOCKS.items():
        curb = polygon(curb_handle)
        all_block_codes = [c for _, _, codes in subblocks for c in codes]
        block_parcel_polys = [parcels[c] for c in all_block_codes]
        subblock_unions = []

        for b_id, b_handle, codes in subblocks:
            u = unary_union([parcels[c] for c in codes])
            if b_handle is not None:
                boundary = polygon(b_handle)
                diff = u.symmetric_difference(boundary).area
                assert diff / boundary.area < 0.0002, f"{block_name}/{b_id}: sym_diff={diff:.3f}"
                subblock_unions.append(boundary)
                outline_features.append(
                    make_feature(
                        b_id,
                        boundary,
                        "boundary",
                        None,
                        "حد الكتلة المخطط",
                        entities[b_handle]["layer"],
                        reference=b_handle,
                    )
                )
            else:
                assert u.geom_type == "Polygon" and u.is_valid
                subblock_unions.append(orient(u, sign=1.0))

        assert curb.buffer(0.02).covers(unary_union(subblock_unions)), block_name
        lon, lat = to_map(curb.centroid.x, curb.centroid.y)
        assert 36.25 < lon < 36.27 and 33.48 < lat < 33.51, (block_name, lon, lat)

        for idx, piece in enumerate(split_street_edge(subblock_unions, curb), start=1):
            sidewalk_features.append(
                make_feature(
                    f"marota-{block_name}-sidewalk-{idx}",
                    piece,
                    "sidewalk",
                    None,
                    "تعبئة الرصيف حتى حافة الشارع",
                    "حد مقسم  كامل / poly rods",
                    reference=f"{curb_handle}",
                )
            )

        outline_features.append(
            make_feature(
                curb_handle,
                curb,
                "curb",
                None,
                "الحد الخارجي للرصيف",
                entities[curb_handle]["layer"],
            )
        )

    features = sidewalk_features + parcel_features + footprint_features + arcade_features + outline_features
    # Verify unique IDs
    ids = [f["id"] for f in features]
    assert len(set(ids)) == len(ids), "Duplicate feature IDs"

    return {
        "type": "FeatureCollection",
        "gis:layers": [layer_entry(key) for key in LAYERS],
        "features": features,
    }


def main():
    root = Path(__file__).resolve().parent.parent
    raw_path = Path(sys.argv[1]) if len(sys.argv) > 1 else root / "work" / "marota-all3-raw.json"
    out_path = Path(sys.argv[2]) if len(sys.argv) > 2 else root / "outputs" / "marota-city-three-blocks-esri.geojson"
    raw = json.loads(raw_path.read_text(encoding="utf-8"))
    result = build_features(raw)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    # Also update outputs/marota-city-three-blocks.geojson so downstream links stay consistent
    canonical = root / "outputs" / "marota-city-three-blocks.geojson"
    if canonical != out_path:
        canonical.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # Compute total vertex count
    total_v = 0
    for f in result["features"]:
        g = f["geometry"]
        total_v += len(g["coordinates"][0]) if g["type"] == "Polygon" else len(g["coordinates"])
    print(f"Generated {len(result['features'])} features across {len(result['gis:layers'])} layers ({total_v} total vertices)")
    for code in PLOTS:
        feat = next(
            x for x in result["features"]
            if x["properties"].get("رقم المقسم") == code and x["properties"]["النوع"] == "مقسم مخطط"
        )
        print(f"  {code:4s}: {feat['properties']['المساحة في المخطط (م²)']:.2f} m2")


if __name__ == "__main__":
    main()
