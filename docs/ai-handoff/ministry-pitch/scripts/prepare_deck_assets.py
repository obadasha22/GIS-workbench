# -*- coding: utf-8 -*-
"""
Prepare verified SAAE-only deck assets inside the active session artifact folder:
  1. syria_adm1_svg.json       — Official 14-governorate Syria SVG paths from origin/feat/syria-open-gis
  2. saae-douma-drone.jpg      — Stitched 2.9 cm real Douma aerial orthomosaic from SAAE's drone.pmtiles
  3. saae-main-map-clean.jpg   — Cleanly cropped SAAE emerald GIS workspace (zero dev/sample sidebar)
  4. saae-mezzeh-buildings.jpg — Cleanly cropped SAAE Mezzeh buildings & client portal (zero Sample member 1)
  5. saae-named-areas-clean.jpg— Cleanly cropped SAAE Named Areas editor (zero Test area / Sample admin 1)
  6. saae-access-modal-clean.jpg — Cleanly cropped SAAE Access Package modal (large readable controls)
  7. saae-mobile-clean.jpg     — Cleanly cropped SAAE mobile portal
"""

import gzip
import io
import json
import math
import os
import struct
import subprocess
from collections import defaultdict
from PIL import Image

SRC_V1 = r"C:\Users\LENOVO\.gemini\antigravity\brain\9f1b90aa-b96d-49e3-920b-29bdb8d53079"
GIS_REPO = r"C:\Users\LENOVO\.gemini\antigravity\scratch\GIS"
CODEX_DIR = r"C:\Users\LENOVO\Documents\Codex\2026-11-04\https-github-com-obadasha22-gis-https\outputs"
OUT_ASSETS = r"C:\Users\LENOVO\.gemini\antigravity\brain\34114f41-deed-4729-9493-a34a2d15fd8b\scratch\saae-deck-assets"

os.makedirs(OUT_ASSETS, exist_ok=True)


# ---------------------------------------------------------------------------
# 1. Official 14-Governorate Syria ADM1 SVG Paths
# ---------------------------------------------------------------------------
GOV_AR = {
    "SYR-DI": "دمشق",
    "SYR-RD": "ريف دمشق",
    "SYR-HL": "حلب",
    "SYR-HI": "حمص",
    "SYR-HM": "حماة",
    "SYR-LA": "اللاذقية",
    "SYR-ID": "إدلب",
    "SYR-HA": "الحسكة",
    "SYR-DY": "دير الزور",
    "SYR-TA": "طرطوس",
    "SYR-RA": "الرقة",
    "SYR-DR": "درعا",
    "SYR-SU": "السويداء",
    "SYR-QU": "القنيطرة",
}


def dp_simplify(pts, eps):
    if len(pts) < 3:
        return pts
    ax, ay = pts[0]
    bx, by = pts[-1]
    dx = bx - ax
    dy = by - ay
    denom = math.hypot(dx, dy)
    max_d = -1.0
    idx = 0
    for i in range(1, len(pts) - 1):
        px, py = pts[i]
        if denom == 0.0:
            d = math.hypot(px - ax, py - ay)
        else:
            d = abs(dy * px - dx * py + bx * ay - by * ax) / denom
        if d > max_d:
            max_d = d
            idx = i
    if max_d > eps:
        left = dp_simplify(pts[: idx + 1], eps)
        right = dp_simplify(pts[idx:], eps)
        return left[:-1] + right
    return [pts[0], pts[-1]]


def poly_area_centroid(ring):
    if len(ring) < 3:
        return 0.0, (ring[0][0], ring[0][1]) if ring else (0.0, 0.0)
    area2 = 0.0
    cx = cy = 0.0
    for i in range(len(ring)):
        x0, y0 = ring[i]
        x1, y1 = ring[(i + 1) % len(ring)]
        cross = x0 * y1 - x1 * y0
        area2 += cross
        cx += (x0 + x1) * cross
        cy += (y0 + y1) * cross
    if abs(area2) < 1e-6:
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        return 0.0, (sum(xs) / len(xs), sum(ys) / len(ys))
    return abs(area2) * 0.5, (cx / (3.0 * area2), cy / (3.0 * area2))


def build_syria_adm1_svg():
    raw = subprocess.check_output(
        ["git", "-C", GIS_REPO, "show", "origin/feat/syria-open-gis:apps/web/public/data/syria-ADM1.geojson"]
    )
    gj = json.loads(raw)

    cos_lat = math.cos(math.radians(35.0))
    all_pts = []
    for feat in gj["features"]:
        geom = feat["geometry"]
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        for poly in polys:
            for ring in poly:
                for lon, lat in ring:
                    all_pts.append((lon * cos_lat, -lat))

    min_x = min(p[0] for p in all_pts)
    max_x = max(p[0] for p in all_pts)
    min_y = min(p[1] for p in all_pts)
    max_y = max(p[1] for p in all_pts)

    W, H, PAD = 560.0, 460.0, 22.0
    scale = min((W - 2 * PAD) / (max_x - min_x), (H - 2 * PAD) / (max_y - min_y))
    ox = (W - (max_x - min_x) * scale) / 2.0
    oy = (H - (max_y - min_y) * scale) / 2.0

    def proj(lon, lat):
        x = (lon * cos_lat - min_x) * scale + ox
        y = (-lat - min_y) * scale + oy
        return (round(x, 1), round(y, 1))

    out = {"viewBox": "0 0 560 460", "width": 560, "height": 460, "governorates": {}}
    for feat in gj["features"]:
        props = feat["properties"]
        iso = props["shapeISO"]
        geom = feat["geometry"]
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        path_parts = []
        best_area = -1.0
        best_cen = (0.0, 0.0)
        for poly in polys:
            for r_idx, ring in enumerate(poly):
                p_ring = [proj(lon, lat) for lon, lat in ring]
                simp = dp_simplify(p_ring, 0.85)
                if len(simp) < 3:
                    continue
                if r_idx == 0:
                    area, cen = poly_area_centroid(simp)
                    if area > best_area:
                        best_area = area
                        best_cen = cen
                cmds = [f"M{simp[0][0]},{simp[0][1]}"] + [f"L{x},{y}" for x, y in simp[1:]] + ["Z"]
                path_parts.append("".join(cmds))

        # Manual fine-tuning offsets for tight SW corner governorates so labels never overlap
        lx, ly = round(best_cen[0], 1), round(best_cen[1], 1)
        if iso == "SYR-DI":
            # Damascus sits right inside Rif Dimashq; keep beacon coords exact and nudge label
            pass
        elif iso == "SYR-RD":
            lx += 16
            ly -= 10
        elif iso == "SYR-QU":
            lx -= 16
            ly -= 4
        elif iso == "SYR-DR":
            lx += 4
            ly += 10
        elif iso == "SYR-SU":
            lx += 10
            ly += 6
        elif iso == "SYR-LA":
            lx -= 12
            ly -= 4
        elif iso == "SYR-TA":
            lx -= 10
            ly += 4

        out["governorates"][iso] = {
            "iso": iso,
            "name_en": props["shapeName"],
            "name_ar": GOV_AR.get(iso, props["shapeName"]),
            "d": " ".join(path_parts),
            "cx": round(best_cen[0], 1),
            "cy": round(best_cen[1], 1),
            "lx": round(lx, 1),
            "ly": round(ly, 1),
        }

    out_path = os.path.join(OUT_ASSETS, "syria_adm1_svg.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    print(f"Wrote {out_path}: {len(out['governorates'])} governorates")


# ---------------------------------------------------------------------------
# 2. Pure-Python PMTiles v3 Reader for 2.9 cm Douma Drone Orthomosaic
# ---------------------------------------------------------------------------
def read_varint(buf, pos):
    val = shift = 0
    while True:
        b = buf[pos]
        pos += 1
        val |= (b & 0x7F) << shift
        if not (b & 0x80):
            return val, pos
        shift += 7


def parse_directory(raw_bytes):
    pos = 0
    n, pos = read_varint(raw_bytes, pos)
    tids = []
    tid = 0
    for _ in range(n):
        d, pos = read_varint(raw_bytes, pos)
        tid += d
        tids.append(tid)
    runs = []
    for _ in range(n):
        r, pos = read_varint(raw_bytes, pos)
        runs.append(r)
    lengths = []
    for _ in range(n):
        l, pos = read_varint(raw_bytes, pos)
        lengths.append(l)
    offsets = []
    prev_off = 0
    prev_len = 0
    for i in range(n):
        v, pos = read_varint(raw_bytes, pos)
        if v == 0:
            off = prev_off + prev_len
        else:
            off = v - 1
        offsets.append(off)
        prev_off = off
        prev_len = lengths[i]
    return list(zip(tids, runs, offsets, lengths))


def id_to_zxy(tid):
    z = 0
    acc = 0
    while True:
        num = 1 << (2 * z)
        if tid < acc + num:
            pos = tid - acc
            break
        acc += num
        z += 1
    n = 1 << z
    x = y = 0
    s = 1
    t = pos
    while s < n:
        rx = 1 & (t // 2)
        ry = 1 & (t ^ rx)
        if ry == 0:
            if rx == 1:
                x = s - 1 - x
                y = s - 1 - y
            x, y = y, x
        x += s * rx
        y += s * ry
        t //= 4
        s *= 2
    return z, x, y


def build_douma_drone_mosaic():
    pm_path = os.path.join(GIS_REPO, "apps", "web", "basemap", "drone.pmtiles")
    with open(pm_path, "rb") as f:
        hdr = f.read(127)
        root_off, root_len, meta_off, meta_len, leaf_off, leaf_len, tile_off, tile_len, n_addr, n_ent, n_cont = struct.unpack(
            "<11Q", hdr[8:96]
        )
        clustered, int_comp, tile_comp, tile_type, min_z, max_z = struct.unpack("<6B", hdr[96:102])

        f.seek(meta_off)
        meta_raw = f.read(meta_len)
        if int_comp == 2:
            meta_raw = gzip.decompress(meta_raw)
        print("drone.pmtiles metadata:", meta_raw.decode("utf-8", "ignore")[:300])

        f.seek(root_off)
        root_raw = f.read(root_len)
        if int_comp == 2:
            root_raw = gzip.decompress(root_raw)
        entries = parse_directory(root_raw)

        tiles_by_z = defaultdict(dict)
        def collect(entry_list):
            for tid, run, off, ln in entry_list:
                if run == 0:
                    f.seek(leaf_off + off)
                    sub_raw = f.read(ln)
                    if int_comp == 2:
                        sub_raw = gzip.decompress(sub_raw)
                    collect(parse_directory(sub_raw))
                else:
                    for k in range(run):
                        z, x, y = id_to_zxy(tid + k)
                        # If run > 1, PMTiles only collapses identical tiles; offset/len apply to each
                        tiles_by_z[z][(x, y)] = (off, ln)

        collect(entries)
        for z in sorted(tiles_by_z):
            print(f"  z={z}: {len(tiles_by_z[z])} tiles")

        # Choose zoom level with dense coverage for crisp urban block view (z=18 or z=19)
        target_z = 19 if len(tiles_by_z.get(19, {})) >= 20 else (18 if len(tiles_by_z.get(18, {})) >= 12 else max(tiles_by_z.keys()))
        grid = tiles_by_z[target_z]
        # Filter out tiny nearly-empty transparent border tiles by preferring largest-byte tiles
        # Find 4x3 (or 3x2) window maximizing total tile bytes (dense buildings & streets)
        xs = sorted({x for x, _ in grid})
        ys = sorted({y for _, y in grid})
        gw, gh = 4, 3
        best_score = -1
        best_win = None
        for x0 in range(min(xs), max(xs) - gw + 2):
            for y0 in range(min(ys), max(ys) - gh + 2):
                score = 0
                ok = True
                for dx in range(gw):
                    for dy in range(gh):
                        val = grid.get((x0 + dx, y0 + dy))
                        if not val:
                            ok = False
                            break
                        score += val[1]
                    if not ok:
                        break
                if ok and score > best_score:
                    best_score = score
                    best_win = (x0, y0)

        if not best_win:
            gw, gh = 3, 2
            for x0 in range(min(xs), max(xs) - gw + 2):
                for y0 in range(min(ys), max(ys) - gh + 2):
                    score = 0
                    ok = True
                    for dx in range(gw):
                        for dy in range(gh):
                            val = grid.get((x0 + dx, y0 + dy))
                            if not val:
                                ok = False
                                break
                            score += val[1]
                        if not ok:
                            break
                    if ok and score > best_score:
                        best_score = score
                        best_win = (x0, y0)

        print(f"Stitching z={target_z} {gw}x{gh} window at {best_win}, total_bytes={best_score}")
        x0, y0 = best_win
        sample_im = None
        canvas = None
        for dx in range(gw):
            for dy in range(gh):
                off, ln = grid[(x0 + dx, y0 + dy)]
                f.seek(tile_off + off)
                tbytes = f.read(ln)
                if tile_comp == 2:
                    tbytes = gzip.decompress(tbytes)
                im = Image.open(io.BytesIO(tbytes)).convert("RGBA")
                if canvas is None:
                    tw, th = im.size
                    canvas = Image.new("RGBA", (tw * gw, th * gh), (239, 236, 228, 255))
                bg = Image.new("RGBA", im.size, (239, 236, 228, 255))
                comp = Image.alpha_composite(bg, im)
                canvas.paste(comp, (dx * tw, dy * th))

        rgb = canvas.convert("RGB")
        # Resize smoothly to crisp 880x660 (4:3) or 840x560 (3:2)
        rgb = rgb.resize((880, 660), Image.Resampling.LANCZOS)
        out_p = os.path.join(OUT_ASSETS, "saae-douma-drone.jpg")
        rgb.save(out_p, "JPEG", quality=90, optimize=True)
        print(f"Wrote {out_p} ({os.path.getsize(out_p):,} bytes)")


# ---------------------------------------------------------------------------
# 3. Clean SAAE-Only Emerald UI Crops (Zero Sample/Test/Dev Labels)
# ---------------------------------------------------------------------------
def build_clean_crops():
    # A. Main admin map (1770x1140) -> remove right-hand Sample admin 1 sidebar (x > 1445)
    im = Image.open(os.path.join(SRC_V1, "scratch", "saae-screenshots", "p13_img06_1770x1140.jpeg"))
    # Keep top search bar, emerald drawing toolbar, layers drawer, and full Damascus map
    crop_a = im.crop((0, 0, 1442, 1140))
    crop_a.save(os.path.join(OUT_ASSETS, "saae-main-map-clean.jpg"), "JPEG", quality=90, optimize=True)

    # B. Mezzeh buildings & client portal (1280x720) -> remove top Sample member 1 bar (y < 60) & bottom Test map focus (y > 662)
    im_b = Image.open(os.path.join(CODEX_DIR, "client-area-after.jpg"))
    crop_b = im_b.crop((0, 60, 1280, 660))
    crop_b.save(os.path.join(OUT_ASSETS, "saae-mezzeh-buildings.jpg"), "JPEG", quality=90, optimize=True)

    # C. Named areas editor (1200x600) -> remove right sidebar (x > 990), top Test area inputs (y < 238), and left half containing center label 'منطقة اختبار'
    im_c = Image.open(os.path.join(SRC_V1, "scratch", "saae-deck-assets", "saae-named-areas.jpg"))
    crop_c = im_c.crop((355, 238, 990, 598))
    crop_c.save(os.path.join(OUT_ASSETS, "saae-named-areas-clean.jpg"), "JPEG", quality=90, optimize=True)

    # D. Access package modal (1770x1140) -> isolate crisp white centered modal cleanly inside frame
    im_d = Image.open(os.path.join(SRC_V1, "scratch", "saae-screenshots", "p17_img10_1770x1140.jpeg"))
    crop_d = im_d.crop((384, 52, 1386, 1088))
    crop_d.save(os.path.join(OUT_ASSETS, "saae-access-modal-clean.jpg"), "JPEG", quality=90, optimize=True)

    # E. Mobile client portal (585x1266) -> clean mobile frame (0, 0, 585, 1100)
    im_e = Image.open(os.path.join(SRC_V1, "scratch", "saae-screenshots", "p06_mob1.jpeg"))
    crop_e = im_e.crop((0, 0, 585, 1100))
    crop_e.save(os.path.join(OUT_ASSETS, "saae-mobile-clean.jpg"), "JPEG", quality=90, optimize=True)

    print("Wrote all 5 clean SAAE UI crops to", OUT_ASSETS)


def build_damascus_100_svg():
    """Project official OCHA Damascus City 100-neighbourhoods GeoJSON to crisp SVG paths for Slide 07."""
    gj_path = os.path.join(GIS_REPO, "apps", "web", "public", "data", "damascus-rif-neighbourhoods.geojson")
    with open(gj_path, "r", encoding="utf-8") as f:
        gj = json.load(f)

    cos_lat = math.cos(math.radians(33.5138))
    all_pts = []
    for feat in gj["features"]:
        geom = feat["geometry"]
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        for poly in polys:
            for ring in poly:
                for lon, lat in ring:
                    all_pts.append((lon * cos_lat, -lat))

    min_x = min(p[0] for p in all_pts)
    max_x = max(p[0] for p in all_pts)
    min_y = min(p[1] for p in all_pts)
    max_y = max(p[1] for p in all_pts)

    W, H, PAD = 380.0, 280.0, 12.0
    scale = min((W - 2 * PAD) / (max_x - min_x), (H - 2 * PAD) / (max_y - min_y))
    ox = (W - (max_x - min_x) * scale) / 2.0
    oy = (H - (max_y - min_y) * scale) / 2.0

    def proj(lon, lat):
        x = (lon * cos_lat - min_x) * scale + ox
        y = (-lat - min_y) * scale + oy
        return (round(x, 1), round(y, 1))

    areas = []
    for feat in gj["features"]:
        props = feat["properties"]
        pcode = props.get("pcode", "")
        geom = feat["geometry"]
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        path_parts = []
        best_area = -1.0
        best_cen = (0.0, 0.0)
        for poly in polys:
            for r_idx, ring in enumerate(poly):
                p_ring = [proj(lon, lat) for lon, lat in ring]
                simp = dp_simplify(p_ring, 0.55)
                if len(simp) < 3:
                    continue
                if r_idx == 0:
                    area, cen = poly_area_centroid(simp)
                    if area > best_area:
                        best_area = area
                        best_cen = cen
                cmds = [f"M{simp[0][0]},{simp[0][1]}"] + [f"L{x},{y}" for x, y in simp[1:]] + ["Z"]
                path_parts.append("".join(cmds))
        areas.append({
            "pcode": pcode,
            "name_ar": props.get("name:ar") or props.get("name") or pcode,
            "name_en": props.get("name:en") or "",
            "d": " ".join(path_parts),
            "cx": round(best_cen[0], 1),
            "cy": round(best_cen[1], 1),
            "area": round(best_area, 1),
        })

    out = {"viewBox": "0 0 380 280", "width": 380, "height": 280, "count": len(areas), "areas": areas}
    out_path = os.path.join(OUT_ASSETS, "damascus_100_svg.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    print(f"Wrote {out_path}: {len(areas)} neighbourhoods")


if __name__ == "__main__":
    build_syria_adm1_svg()
    build_damascus_100_svg()
    build_douma_drone_mosaic()
    build_clean_crops()
