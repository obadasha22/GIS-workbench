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
 * Tracing parcels in the field without satellite imagery relies on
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
