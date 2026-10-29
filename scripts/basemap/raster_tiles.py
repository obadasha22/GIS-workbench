#!/usr/bin/env python3
"""Build raster map tiles for the basemap.

Two subcommands share this module:

``landcover``
    Warp the pinned ESA WorldCover 10 m GeoTIFFs into Web Mercator, read every
    tile at twice the output size with mode resampling, average 2x2, blend the
    class edges lightly and write lossy RGBA WebP.
``terrain``
    Re-encode cached Terrarium PNGs as lossless RGB WebP. ``--round-metres``
    zeroes the blue channel first, rounding the encoded elevations to whole
    metres.
``drone``
    Cut cached OpenAerialMap JPEG tiles to each set's footprint (outside is
    transparent), draw later sets over earlier ones and write lossy WebP.
``population``
    Average the WorldPop people-per-cell GeoTIFF into Web Mercator tiles,
    convert it to people per km2, colour it in six classes, clip it to the
    region and write lossy RGBA WebP.

Progress goes to stderr. The last line on stdout is a JSON summary so the Node
build scripts can pack the tiles and write provenance without parsing log lines.

Only numpy and rasterio are required (rasterio bundles GDAL with the PNG, WebP
and Web Mercator support).
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import warnings
from pathlib import Path

import numpy as np
import rasterio
from rasterio.crs import CRS
from rasterio.enums import Resampling
from rasterio.errors import NotGeoreferencedWarning
from rasterio.features import geometry_mask
from rasterio.io import MemoryFile
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT

# Encoded tiles carry no geotransform on purpose; the tile address is the georeference.
warnings.filterwarnings("ignore", category=NotGeoreferencedWarning)

WEB_MERCATOR = CRS.from_epsg(3857)
WORLD_HALF = 20_037_508.342789244
WEBP_EXTENSION = ".webp"

# ESA WorldCover 2021 v200 classes. Anything else, including nodata 0, stays
# transparent. 95 (mangroves) and 100 (moss/lichen) do not occur in the region.
CLASS_NAMES = {
    10: "Tree cover",
    20: "Shrubland",
    30: "Grassland",
    40: "Cropland",
    50: "Built-up",
    60: "Bare / sparse vegetation",
    80: "Permanent water bodies",
    90: "Herbaceous wetland",
}
PALETTE = {
    10: "#b5d19a",
    20: "#c9d5a3",
    30: "#d5e2b2",
    40: "#e7e0b4",
    50: "#dcd5ca",
    60: "#ece2cb",
    80: "#a9cde1",
    90: "#bcd8ca",
}


# People per km2: lower bound of each class and its colour (a yellow-to-red ramp). Below the
# first bound stays transparent, so empty desert and farmland do not tint the map.
DENSITY_CLASSES = [
    (25, "#fff3b0"),
    (100, "#fed976"),
    (500, "#feb24c"),
    (2_500, "#fd8d3c"),
    (10_000, "#f03b20"),
    (25_000, "#bd0026"),
]


def log(message: str) -> None:
    print(f"[raster] {message}", file=sys.stderr)


def parse_zooms(value: str) -> tuple[int, int]:
    parts = value.replace("\u2013", "-").split("-")
    if len(parts) != 2:
        raise argparse.ArgumentTypeError("zoom range must look like 6-11")
    low, high = int(parts[0]), int(parts[1])
    if low < 0 or high > 24 or low > high:
        raise argparse.ArgumentTypeError(f"invalid zoom range {value}")
    return low, high


def _geometries(node):
    if not node:
        return
    kind = node.get("type")
    if kind == "FeatureCollection":
        for feature in node.get("features", []):
            yield from _geometries(feature)
    elif kind == "Feature":
        yield from _geometries(node.get("geometry"))
    elif kind == "GeometryCollection":
        for child in node.get("geometries", []):
            yield from _geometries(child)
    else:
        yield node


def _positions(coordinates):
    if not coordinates:
        return
    if isinstance(coordinates[0], (int, float)):
        yield coordinates[0], coordinates[1]
        return
    for item in coordinates:
        yield from _positions(item)


def geojson_bbox(document) -> list[float]:
    """Bounding box [west, south, east, north] of any GeoJSON geometry document."""
    west = south = math.inf
    east = north = -math.inf
    for geometry in _geometries(document):
        for lon, lat in _positions(geometry.get("coordinates")):
            west = min(west, lon)
            south = min(south, lat)
            east = max(east, lon)
            north = max(north, lat)
    if not math.isfinite(west) or not math.isfinite(south):
        raise SystemExit("The union GeoJSON has no usable coordinates")
    return [west, south, east, north]


def tile_x(lon: float, zoom: int) -> int:
    count = 2**zoom
    return min(count - 1, max(0, math.floor((lon + 180.0) / 360.0 * count)))


def tile_y(lat: float, zoom: int) -> int:
    count = 2**zoom
    radians = math.radians(lat)
    return min(
        count - 1,
        max(0, math.floor((1.0 - math.asinh(math.tan(radians)) / math.pi) / 2.0 * count)),
    )


def tile_range(bounds: list[float], zoom: int) -> tuple[int, int, int, int]:
    west, south, east, north = bounds
    return (
        tile_x(west, zoom),
        tile_x(east, zoom),
        tile_y(north, zoom),
        tile_y(south, zoom),
    )


def tile_mercator_bounds(zoom: int, x: int, y: int) -> tuple[float, float, float, float]:
    span = (2.0 * WORLD_HALF) / (2**zoom)
    west = -WORLD_HALF + x * span
    north = WORLD_HALF - y * span
    return west, north - span, west + span, north


def tile_lonlat_bounds(zoom: int, x: int, y: int) -> tuple[float, float, float, float]:
    count = 2**zoom
    west = x / count * 360.0 - 180.0
    east = (x + 1) / count * 360.0 - 180.0

    def latitude(row: int) -> float:
        return math.degrees(math.atan(math.sinh(math.pi - row / count * 2.0 * math.pi)))

    return west, latitude(y + 1), east, latitude(y)


def hex_to_rgb(color: str) -> tuple[int, int, int]:
    value = color.lstrip("#")
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def palette_lut() -> np.ndarray:
    lut = np.zeros((256, 4), dtype=np.float32)
    for code, color in PALETTE.items():
        red, green, blue = hex_to_rgb(color)
        lut[code, 0] = red
        lut[code, 1] = green
        lut[code, 2] = blue
        lut[code, 3] = 255.0
    return lut


def blur_axis(values: np.ndarray, axis: int) -> np.ndarray:
    """One light 3-tap pass along an axis with edge padding."""
    padding = [(0, 0)] * values.ndim
    padding[axis] = (1, 1)
    padded = np.pad(values, padding, mode="edge")
    before = [slice(None)] * values.ndim
    middle = [slice(None)] * values.ndim
    after = [slice(None)] * values.ndim
    before[axis] = slice(0, -2)
    middle[axis] = slice(1, -1)
    after[axis] = slice(2, None)
    return (
        0.25 * padded[tuple(before)]
        + 0.50 * padded[tuple(middle)]
        + 0.25 * padded[tuple(after)]
    )


def light_blur(values: np.ndarray) -> np.ndarray:
    return blur_axis(blur_axis(values, 0), 1)


def encode_webp(array: np.ndarray, *, quality: int = 80, lossless: bool = False) -> bytes:
    """Encode a (bands, rows, cols) uint8 array through GDAL's WebP driver."""
    count, height, width = array.shape
    options: dict[str, str] = {"NUM_THREADS": "ALL_CPUS"}
    if lossless:
        options["LOSSLESS"] = "TRUE"
    else:
        options["QUALITY"] = str(quality)
        options["LOSSLESS"] = "FALSE"
    with MemoryFile() as memfile:
        with memfile.open(
            driver="WEBP",
            width=width,
            height=height,
            count=count,
            dtype="uint8",
            **options,
        ) as dataset:
            dataset.write(array)
        return memfile.read()


def write_tile(path: Path, payload: bytes) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)
    return len(payload)


def render_landcover_tile(
    datasets: list,
    zoom: int,
    x: int,
    y: int,
    *,
    size: int,
    quality: int,
    blur: float,
) -> bytes:
    read_size = size * 2
    west, south, east, north = tile_mercator_bounds(zoom, x, y)
    source_bounds = tile_lonlat_bounds(zoom, x, y)
    transform = from_bounds(west, south, east, north, read_size, read_size)
    mosaic = np.zeros((read_size, read_size), dtype=np.uint8)
    for dataset in datasets:
        left, bottom, right, top = dataset.bounds
        if (
            source_bounds[0] > right
            or source_bounds[2] < left
            or source_bounds[1] > top
            or source_bounds[3] < bottom
        ):
            continue
        with WarpedVRT(
            dataset,
            crs=WEB_MERCATOR,
            transform=transform,
            width=read_size,
            height=read_size,
            resampling=Resampling.mode,
            src_nodata=0,
            nodata=0,
        ) as warped:
            band = warped.read(1)
        mosaic = np.where(band != 0, band, mosaic)

    rgba = palette_lut()[mosaic]
    alpha = rgba[..., 3:4] / 255.0
    # Premultiply before averaging so transparent pixels do not darken the edges.
    premultiplied = np.concatenate([rgba[..., :3] * alpha, rgba[..., 3:4]], axis=2)
    averaged = premultiplied.reshape(size, 2, size, 2, 4).mean(axis=(1, 3))
    for _ in range(max(0, int(round(blur)))):
        averaged = light_blur(averaged)
    alpha = np.clip(averaged[..., 3:4] / 255.0, 0.0, 1.0)
    rgb = averaged[..., :3] / np.maximum(alpha, 1e-6)
    output = np.concatenate([rgb, alpha * 255.0], axis=2)
    output = np.clip(np.rint(output), 0, 255).astype(np.uint8)
    return encode_webp(np.ascontiguousarray(output.transpose(2, 0, 1)), quality=quality)


def run_landcover(args: argparse.Namespace) -> dict:
    cache = args.cache.resolve()
    sources = json.loads(args.sources.read_text(encoding="utf8"))
    union = json.loads(args.union.read_text(encoding="utf8"))
    bounds = geojson_bbox(union)
    min_zoom, max_zoom = args.zooms
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)

    paths = []
    for tile in sources["worldcover"]["tiles"]:
        path = cache / tile["file"]
        if not path.exists():
            raise SystemExit(f"Missing {path}; run pnpm build:landcover to download it")
        paths.append(path)

    log(
        f"land cover z{min_zoom}-z{max_zoom}, {args.tile_size}px, "
        f"bbox {bounds[0]:.4f},{bounds[1]:.4f},{bounds[2]:.4f},{bounds[3]:.4f}"
    )
    datasets = [rasterio.open(path) for path in paths]
    count = 0
    total = 0
    try:
        for zoom in range(min_zoom, max_zoom + 1):
            min_x, max_x, min_y, max_y = tile_range(bounds, zoom)
            for x in range(min_x, max_x + 1):
                for y in range(min_y, max_y + 1):
                    payload = render_landcover_tile(
                        datasets,
                        zoom,
                        x,
                        y,
                        size=args.tile_size,
                        quality=args.quality,
                        blur=args.blur,
                    )
                    total += write_tile(output / str(zoom) / str(x) / f"{y}{WEBP_EXTENSION}", payload)
                    count += 1
            log(f"z{zoom}: tiles x {min_x}-{max_x}, y {min_y}-{max_y}")
    finally:
        for dataset in datasets:
            dataset.close()

    log(f"wrote {count} land-cover tiles ({total} bytes) to {output}")
    return {
        "kind": "landcover",
        "tiles": count,
        "bytes": total,
        "zooms": [min_zoom, max_zoom],
        "minzoom": min_zoom,
        "maxzoom": max_zoom,
        "tileSize": args.tile_size,
        "format": "webp",
        "quality": args.quality,
        "blur": args.blur,
        "bounds": [round(value, 6) for value in bounds],
        "center": [
            round((bounds[0] + bounds[2]) / 2, 6),
            round((bounds[1] + bounds[3]) / 2, 6),
        ],
        "palette": {str(code): color for code, color in sorted(PALETTE.items())},
        "classNames": {str(code): CLASS_NAMES[code] for code in sorted(PALETTE)},
        "output": str(output),
    }


def run_terrain(args: argparse.Namespace) -> dict:
    source = args.input.resolve()
    output = args.output.resolve()
    if not source.is_dir():
        raise SystemExit(f"Missing terrain tile folder {source}")
    output.mkdir(parents=True, exist_ok=True)
    zoom_filter = args.zooms

    count = 0
    total = 0
    zooms: set[int] = set()
    for zoom_dir in sorted(source.iterdir(), key=lambda item: item.name):
        if not zoom_dir.is_dir() or not zoom_dir.name.isdigit():
            continue
        zoom = int(zoom_dir.name)
        if zoom_filter and not zoom_filter[0] <= zoom <= zoom_filter[1]:
            continue
        for column_dir in sorted(zoom_dir.iterdir(), key=lambda item: item.name):
            if not column_dir.is_dir() or not column_dir.name.isdigit():
                continue
            x = int(column_dir.name)
            for png in sorted(column_dir.glob("*.png")):
                try:
                    y = int(png.stem)
                except ValueError:
                    continue
                with rasterio.open(png) as dataset:
                    shape = (args.tile_size, args.tile_size)
                    if dataset.count >= 3:
                        data = dataset.read(
                            [1, 2, 3], out_shape=shape, resampling=Resampling.nearest
                        )
                    else:
                        band = dataset.read(1, out_shape=shape, resampling=Resampling.nearest)
                        data = np.repeat(band[np.newaxis, ...], 3, axis=0)
                if args.round_metres:
                    data[2] = 0
                payload = encode_webp(data, lossless=True)
                total += write_tile(
                    output / str(zoom) / str(x) / f"{y}{WEBP_EXTENSION}", payload
                )
                count += 1
                zooms.add(zoom)
            log(f"z{zoom}/{x}: {count} tiles so far")

    if not count:
        raise SystemExit(f"No PNG tiles found under {source}")
    min_zoom, max_zoom = (min(zooms), max(zooms))
    log(
        f"wrote {count} terrain tiles ({total} bytes) to {output}"
        + (" with elevations rounded to whole metres" if args.round_metres else "")
    )
    return {
        "kind": "terrain",
        "tiles": count,
        "bytes": total,
        "zooms": [min_zoom, max_zoom],
        "minzoom": min_zoom,
        "maxzoom": max_zoom,
        "tileSize": args.tile_size,
        "format": "webp",
        "lossless": True,
        "roundedMetres": bool(args.round_metres),
        "output": str(output),
    }


def mercator(lon: float, lat: float) -> tuple[float, float]:
    """Web Mercator metres of a longitude and latitude."""
    return (
        lon * WORLD_HALF / 180.0,
        math.log(math.tan(math.pi / 4.0 + math.radians(lat) / 2.0)) * WORLD_HALF / math.pi,
    )


def run_drone(args: argparse.Namespace) -> dict:
    job = json.loads(args.job.read_text(encoding="utf8"))
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    size = args.tile_size

    # Every cached tile of every set, in set order, so later sets are drawn on top.
    layers: dict[tuple[int, int, int], list[tuple[Path, dict]]] = {}
    for drone_set in job["sets"]:
        source = Path(drone_set["cache"]).resolve()
        footprint = {
            "type": "Polygon",
            "coordinates": [[mercator(lon, lat) for lon, lat in drone_set["footprint"]]],
        }
        for image in sorted([*source.glob("*/*/*.jpg"), *source.glob("*/*/*.png")]):
            key = (int(image.parent.parent.name), int(image.parent.name), int(image.stem))
            layers.setdefault(key, []).append((image, footprint))
    if not layers:
        raise SystemExit("No cached drone tiles; run pnpm build:drone to download them")

    count = 0
    total = 0
    zooms: set[int] = set()
    for (zoom, x, y), tile_layers in sorted(layers.items()):
        transform = from_bounds(*tile_mercator_bounds(zoom, x, y), size, size)
        rgba = np.zeros((4, size, size), dtype=np.uint8)
        for image, footprint in tile_layers:
            with rasterio.open(image) as dataset:
                rgb = dataset.read(
                    [1, 2, 3], out_shape=(size, size), resampling=Resampling.bilinear
                )
                # Edge tiles come as PNG with their own transparency; keep it.
                alpha = (
                    dataset.read(4, out_shape=(size, size), resampling=Resampling.nearest)
                    if dataset.count >= 4
                    else None
                )
            inside = geometry_mask(
                [footprint], out_shape=(size, size), transform=transform, invert=True
            )
            if alpha is not None:
                inside &= alpha > 0
            rgba[:3, inside] = rgb[:, inside]
            rgba[3, inside] = 255
        if not rgba[3].any():
            continue
        # Fully covered tiles need no alpha band.
        bands = rgba[:3] if rgba[3].all() else rgba
        payload = encode_webp(np.ascontiguousarray(bands), quality=args.quality)
        total += write_tile(output / str(zoom) / str(x) / f"{y}{WEBP_EXTENSION}", payload)
        count += 1
        zooms.add(zoom)

    log(f"wrote {count} drone tiles ({total} bytes) to {output}")
    return {
        "kind": "drone",
        "tiles": count,
        "bytes": total,
        "zooms": [min(zooms), max(zooms)],
        "tileSize": size,
        "format": "webp",
        "quality": args.quality,
        "output": str(output),
    }


def mercator_geometry(geometry: dict) -> dict:
    """The same GeoJSON polygon geometry with its positions in Web Mercator metres."""

    def project(node):
        if isinstance(node[0], (int, float)):
            return mercator(node[0], node[1])
        return [project(child) for child in node]

    return {"type": geometry["type"], "coordinates": project(geometry["coordinates"])}


def density_rgba(density: np.ndarray) -> np.ndarray:
    """(4, rows, cols) colours for a people-per-km2 array; below the first class is clear."""
    rgba = np.zeros((4, *density.shape), dtype=np.uint8)
    for bound, color in DENSITY_CLASSES:
        selected = density >= bound
        for band, value in enumerate(hex_to_rgb(color)):
            rgba[band][selected] = value
        rgba[3][selected] = 255
    return rgba


def run_population(args: argparse.Namespace) -> dict:
    union = json.loads(args.union.read_text(encoding="utf8"))
    bounds = geojson_bbox(union)
    clip = [mercator_geometry(geometry) for geometry in _geometries(union)]
    min_zoom, max_zoom = args.zooms
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    size = args.tile_size

    count = 0
    total = 0
    with rasterio.open(args.input) as dataset:
        cell_x, cell_y = dataset.res
        nodata = dataset.nodata
        for zoom in range(min_zoom, max_zoom + 1):
            min_x, max_x, min_y, max_y = tile_range(bounds, zoom)
            for x in range(min_x, max_x + 1):
                for y in range(min_y, max_y + 1):
                    transform = from_bounds(*tile_mercator_bounds(zoom, x, y), size, size)
                    with WarpedVRT(
                        dataset,
                        crs=WEB_MERCATOR,
                        transform=transform,
                        width=size,
                        height=size,
                        resampling=Resampling.average,
                        src_nodata=nodata,
                        nodata=nodata,
                    ) as warped:
                        people = warped.read(1, masked=True).filled(0).astype(np.float64)
                    # Mean people per source cell over each output pixel, divided by the
                    # cell's area at this tile's latitude.
                    west, south, east, north = tile_lonlat_bounds(zoom, x, y)
                    latitude = math.radians((south + north) / 2.0)
                    cell_km2 = (cell_x * 111.32 * math.cos(latitude)) * (cell_y * 110.57)
                    rgba = density_rgba(np.clip(people, 0, None) / cell_km2)
                    inside = geometry_mask(
                        clip, out_shape=(size, size), transform=transform, invert=True
                    )
                    rgba[3][~inside] = 0
                    if not rgba[3].any():
                        continue
                    payload = encode_webp(rgba, quality=args.quality)
                    total += write_tile(
                        output / str(zoom) / str(x) / f"{y}{WEBP_EXTENSION}", payload
                    )
                    count += 1
            log(f"z{zoom}: {count} tiles so far")

    log(f"wrote {count} population tiles ({total} bytes) to {output}")
    return {
        "kind": "population",
        "tiles": count,
        "bytes": total,
        "zooms": [min_zoom, max_zoom],
        "tileSize": size,
        "format": "webp",
        "quality": args.quality,
        "bounds": [round(value, 6) for value in bounds],
        "classes": [{"from": bound, "color": color} for bound, color in DENSITY_CLASSES],
        "output": str(output),
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Build raster basemap tiles.")
    commands = parser.add_subparsers(dest="command", required=True)

    landcover = commands.add_parser("landcover", help="build ESA WorldCover raster tiles")
    landcover.add_argument("--cache", type=Path, required=True, help="basemap cache folder")
    landcover.add_argument(
        "--sources", type=Path, required=True, help="scripts/basemap/sources.json"
    )
    landcover.add_argument("--union", type=Path, required=True, help="region union GeoJSON")
    landcover.add_argument("--output", type=Path, required=True, help="tile output folder")
    landcover.add_argument(
        "--zooms", type=parse_zooms, default=(6, 11), help="inclusive zoom range, e.g. 6-11"
    )
    landcover.add_argument("--tile-size", type=int, default=512, help="output tile size in px")
    landcover.add_argument("--quality", type=int, default=80, help="lossy WebP quality")
    landcover.add_argument("--blur", type=float, default=1.0, help="edge blend radius in px")
    landcover.set_defaults(handler=run_landcover)

    terrain = commands.add_parser("terrain", help="re-encode Terrarium PNGs as lossless WebP")
    terrain.add_argument("--input", type=Path, required=True, help="cached Terrarium folder")
    terrain.add_argument("--output", type=Path, required=True, help="tile output folder")
    terrain.add_argument(
        "--zooms", type=parse_zooms, default=(5, 11), help="inclusive zoom range, e.g. 5-11"
    )
    terrain.add_argument("--tile-size", type=int, default=256, help="output tile size in px")
    terrain.add_argument(
        "--round-metres",
        action="store_true",
        help="zero the Terrarium blue channel, rounding elevations to whole metres",
    )
    terrain.set_defaults(handler=run_terrain)

    drone = commands.add_parser("drone", help="cut OpenAerialMap tiles to their footprints")
    drone.add_argument("--job", type=Path, required=True, help="JSON list of sets to merge")
    drone.add_argument("--output", type=Path, required=True, help="tile output folder")
    drone.add_argument("--tile-size", type=int, default=256, help="output tile size in px")
    drone.add_argument("--quality", type=int, default=75, help="lossy WebP quality")
    drone.set_defaults(handler=run_drone)

    population = commands.add_parser("population", help="build WorldPop density tiles")
    population.add_argument("--input", type=Path, required=True, help="WorldPop GeoTIFF")
    population.add_argument("--union", type=Path, required=True, help="region union GeoJSON")
    population.add_argument("--output", type=Path, required=True, help="tile output folder")
    population.add_argument(
        "--zooms", type=parse_zooms, default=(6, 11), help="inclusive zoom range, e.g. 6-11"
    )
    population.add_argument("--tile-size", type=int, default=256, help="output tile size in px")
    population.add_argument("--quality", type=int, default=80, help="lossy WebP quality")
    population.set_defaults(handler=run_population)
    return parser


def main(argv: list[str] | None = None) -> None:
    args = build_parser().parse_args(argv)
    summary = args.handler(args)
    print(json.dumps(summary, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    main()
