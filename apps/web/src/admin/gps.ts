import type { AreaGeometry } from "@damascus/shared";

export type GpsPoint = {
  lat: number;
  lng: number;
  accuracy: number;
};

export type GpsCorner = GpsPoint & {
  samples: number;
  recordedAt: string;
};

/**
 * Averages multiple GPS readings into a single high-accuracy point.
 * Tracing parcels in the field with phone GPS relies on
 * multi-sample GPS averaging at each parcel vertex.
 */
export function averageReadings(readings: GpsPoint[]): GpsPoint {
  if (readings.length === 0) {
    throw new Error("no_readings");
  }
  let sumLat = 0;
  let sumLng = 0;
  let sumAcc = 0;
  for (const r of readings) {
    sumLat += r.lat;
    sumLng += r.lng;
    sumAcc += r.accuracy;
  }
  const count = readings.length;
  return {
    lat: Number((sumLat / count).toFixed(7)),
    lng: Number((sumLng / count).toFixed(7)),
    accuracy: Number((sumAcc / count).toFixed(1)),
  };
}

export type GpsAverageResult =
  | { ok: true; corner: GpsPoint; count: number }
  | { ok: false; reason: "not_enough_readings"; bestAccuracy: number | null; count: number };

/**
 * Filters readings with accuracy <= maxAccuracyM (default 10m).
 * Returns the averaged corner when at least minSamples (default 3) kept readings exist,
 * or "not enough" with the best accuracy recorded so the user can retry.
 */
export function evaluateReadings(
  readings: GpsPoint[],
  maxAccuracyM: number = 10,
  minSamples: number = 3,
): GpsAverageResult {
  const kept = readings.filter((r) => r.accuracy <= maxAccuracyM);
  if (kept.length >= minSamples) {
    return { ok: true, corner: averageReadings(kept), count: kept.length };
  }
  const bestAccuracy =
    readings.length > 0
      ? Math.min(...readings.map((r) => r.accuracy))
      : null;
  return {
    ok: false,
    reason: "not_enough_readings",
    bestAccuracy: bestAccuracy !== null ? Number(bestAccuracy.toFixed(1)) : null,
    count: kept.length,
  };
}

/**
 * Converts a sequence of 3 or more GPS corners into a closed GeoJSON Polygon.
 * GeoJSON polygon coordinates are [longitude, latitude] and the first and last
 * coordinate must be identical to close the linear ring.
 */
export function cornersToPolygon(corners: { lat: number; lng: number }[]): AreaGeometry | null {
  if (corners.length < 3) return null;
  const ring: [number, number][] = corners.map((c) => [c.lng, c.lat]);
  // Close the ring if not already closed
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  return {
    type: "Polygon",
    coordinates: [ring],
  };
}
