import { REGION_BBOX } from "./basemap";

/** The map view in the URL hash, `#map=zoom/lon/lat`, so a shared link opens the same view. */
export function viewFromHash(hash: string): { zoom: number; center: [number, number] } | null {
  const match = /^#map=(\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/.exec(hash);
  if (!match) return null;
  const [zoom, lon, lat] = match.slice(1).map(Number) as [number, number, number];
  const [w, s, e, n] = REGION_BBOX;
  if (zoom > 19 || lon < w || lon > e || lat < s || lat > n) return null;
  return { zoom, center: [lon, lat] };
}
export function hashFromView(zoom: number, lon: number, lat: number): string {
  return `#map=${zoom.toFixed(2)}/${lon.toFixed(5)}/${lat.toFixed(5)}`;
}
