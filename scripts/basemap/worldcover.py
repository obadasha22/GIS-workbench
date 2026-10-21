#!/usr/bin/env python3
"""Generalize ESA WorldCover 2021 v200 to a small, clipped vector baseline.

The four 3-degree source tiles are mosaicked with majority resampling, clipped to the
Damascus/Rif Dimashq union, vectorized and simplified per class. The output is a
FeatureCollection with only a numeric `class` property; provenance and checksums live in
the sidecar metadata so the GeoJSON stays small.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from datetime import date
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.features import geometry_mask, shapes
from rasterio.merge import merge
from shapely import make_valid
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

CLASS_NAMES = {
    10: "Tree cover",
    20: "Shrubland",
    30: "Grassland",
    40: "Cropland",
    50: "Built-up",
    60: "Bare / sparse vegetation",
    80: "Permanent water bodies",
    90: "Herbaceous wetland",
    95: "Mangroves",
    100: "Moss and lichen",
}
# Metres per degree at the region's latitude; only used for human-readable metadata.
METRES_PER_DEGREE = 111_320 * np.cos(np.deg2rad(33.4))
# Douglas-Peucker tolerance in degrees at the 0.0009 degree output grid.
BASE_TOLERANCE = {
    10: 0.0006,
    20: 0.0008,
    30: 0.0008,
    40: 0.0009,
    50: 0.0005,
    60: 0.0012,
    80: 0.0002,
    90: 0.0004,
}
# Keep small water/wetland patches; drop tiny vegetation fragments that are just noise.
MIN_CELLS = {80: 1, 90: 1}
DEFAULT_MIN_CELLS = 4


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def rounded(value):
    if isinstance(value, float):
        return round(value, 5)
    if isinstance(value, (list, tuple)):
        return [rounded(item) for item in value]
    # shapely's mapping() returns a dict; without this branch nothing was rounded.
    if isinstance(value, dict):
        return {key: rounded(item) for key, item in value.items()}
    return value


def polygons(geometry):
    if geometry.is_empty:
        return []
    if geometry.geom_type == "Polygon":
        return [geometry]
    if geometry.geom_type == "MultiPolygon":
        return list(geometry.geoms)
    return [part for part in getattr(geometry, "geoms", []) if part.geom_type == "Polygon"]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, default=Path(".cache/basemap"))
    parser.add_argument(
        "--union", type=Path, default=Path("apps/web/public/data/damascus-rif-union.geojson")
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("apps/web/public/data/landcover/worldcover-2021-v200-100m.geojson"),
    )
    parser.add_argument("--meta", type=Path)
    parser.add_argument("--resolution-deg", type=float, default=0.0009)
    parser.add_argument("--max-bytes", type=int, default=8 * 1024 * 1024)
    args = parser.parse_args()
    meta_path = args.meta or args.output.with_suffix(".meta.json")

    sources = json.loads(Path("scripts/basemap/sources.json").read_text(encoding="utf8"))
    worldcover = sources["worldcover"]
    union_bytes = args.union.read_bytes()
    union = json.loads(union_bytes)
    geometry = shape(union["features"][0]["geometry"])
    if not geometry.is_valid:
        raise SystemExit("The region union is not a valid polygon")

    source_files = []
    for tile in worldcover["tiles"]:
        path = args.cache / tile["file"]
        if not path.exists():
            raise SystemExit(f"Missing {path}; run pnpm build:landcover to download it")
        actual = sha256(path)
        if actual != tile["sha256"]:
            raise SystemExit(f"Checksum mismatch for {path}: {actual} != {tile['sha256']}")
        source_files.append((path, tile))

    resolution = args.resolution_deg
    print(f"[worldcover] mosaicking {len(source_files)} tiles at {resolution} deg")
    datasets = [rasterio.open(path) for path, _ in source_files]
    try:
        array, transform = merge(
            datasets,
            bounds=geometry.bounds,
            res=(resolution, resolution),
            nodata=0,
            resampling=Resampling.mode,
            dtype="uint8",
        )
    finally:
        for dataset in datasets:
            dataset.close()
    inside = geometry_mask(
        [mapping(geometry)],
        out_shape=(array.shape[1], array.shape[2]),
        transform=transform,
        invert=True,
    )
    array = np.where(inside, array[0], 0)
    cells = {int(value): int(count) for value, count in zip(*np.unique(array, return_counts=True))}
    cells.pop(0, None)
    print(f"[worldcover] clipped cells {int(inside.sum())}; classes {cells}")

    tolerance_scale = resolution / 0.0009
    min_area = resolution * resolution * 2
    features = []
    dropped = 0
    for geojson_geometry, value in shapes(array, transform=transform, connectivity=4):
        code = int(value)
        if code == 0:
            continue
        polygon = shape(geojson_geometry)
        if not polygon.is_valid:
            polygon = make_valid(polygon)
        if polygon.area < min_area * MIN_CELLS.get(code, DEFAULT_MIN_CELLS):
            dropped += 1
            continue
        polygon = polygon.simplify(
            BASE_TOLERANCE.get(code, 0.001) * tolerance_scale, preserve_topology=True
        )
        if not geometry.covers(polygon):
            polygon = polygon.intersection(geometry)
        for part in polygons(polygon):
            if part.is_empty or part.area < min_area * MIN_CELLS.get(code, DEFAULT_MIN_CELLS):
                continue
            features.append(
                {
                    "type": "Feature",
                    "properties": {"class": code},
                    "geometry": rounded(mapping(part)),
                }
            )

    args.output.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(
        {"type": "FeatureCollection", "features": features},
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf8")
    if len(payload) > args.max_bytes:
        raise SystemExit(
            f"Output is {len(payload)} bytes, over the {args.max_bytes} byte gate; "
            "raise --resolution-deg deliberately or document the size tradeoff"
        )
    args.output.write_bytes(payload)
    vertex_count = sum(
        len(ring) for feature in features for ring in feature["geometry"]["coordinates"]
    )
    metadata = {
        "id": "worldcover-2021-v200-100m",
        "title": "ESA WorldCover 2021 v200 generalized land-cover baseline",
        "source": worldcover["title"],
        "publisher": worldcover["publisher"],
        "license": worldcover["license"],
        "licenseUrl": worldcover["licenseUrl"],
        "attribution": worldcover["attribution"],
        "vintage": worldcover["vintage"],
        "version": worldcover["version"],
        "sourceResolutionM": 10,
        "outputResolutionDeg": resolution,
        "outputResolutionMApprox": round(resolution * METRES_PER_DEGREE),
        "resampling": "mode",
        "simplification": (
            "class-aware Douglas-Peucker; "
            f"minimum {DEFAULT_MIN_CELLS} cells for land cover, 1 cell for water/wetland"
        ),
        "classes": {str(code): CLASS_NAMES[code] for code in sorted(cells)},
        "classCells": {str(code): count for code, count in sorted(cells.items())},
        "featureCount": len(features),
        "vertexCount": vertex_count,
        "droppedFragments": dropped,
        "bytes": len(payload),
        "sha256": hashlib.sha256(payload).hexdigest(),
        "built": date.today().isoformat(),
        "bounds": list(geometry.bounds),
        "union": str(args.union).replace(os.sep, "/"),
        "unionSha256": hashlib.sha256(union_bytes).hexdigest(),
        "sources": [
            {
                "tile": tile["tile"],
                "url": tile["url"],
                "file": tile["file"],
                "bytes": path.stat().st_size,
                "sha256": tile["sha256"],
            }
            for path, tile in source_files
        ],
    }
    meta_path.parent.mkdir(parents=True, exist_ok=True)
    meta_path.write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf8")
    print(
        f"[worldcover] wrote {args.output} ({len(payload)} bytes, {len(features)} features, "
        f"{vertex_count} vertices); metadata {meta_path}"
    )


if __name__ == "__main__":
    main()
