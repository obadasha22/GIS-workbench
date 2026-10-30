import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MapPin, Trash2, Undo2 } from "lucide-react";
import type { AreaGeometry } from "@damascus/shared";
import { averageReadings, cornersToPolygon, type GpsCorner, type GpsPoint } from "./gps";
import { Button, FormMessage } from "./ui";

const SAMPLES_TARGET = 5;

export default function GpsCornerTracker({
  onApply,
}: {
  onApply: (geometry: AreaGeometry) => void;
}) {
  const { t } = useTranslation();

  const [corners, setCorners] = useState<GpsCorner[]>([]);
  const [sampling, setSampling] = useState(false);
  const [sampleCount, setSampleCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function captureCorner() {
    if (!navigator.geolocation) {
      setError(t("admin.gps.notSupported"));
      return;
    }
    setSampling(true);
    setSampleCount(0);
    setError(null);

    const readings: GpsPoint[] = [];

    // Capture multiple GPS readings with high accuracy
    for (let i = 0; i < SAMPLES_TARGET; i++) {
      try {
        const pos = await getPosition();
        readings.push({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        setSampleCount(readings.length);
        // Small delay between samples
        await new Promise((r) => setTimeout(r, 400));
      } catch (err: unknown) {
        const geoErr = err as GeolocationPositionError;
        setError(geoErr.message || t("admin.gps.captureFailed"));
        setSampling(false);
        return;
      }
    }

    if (readings.length > 0) {
      const avg = averageReadings(readings);
      const newCorner: GpsCorner = {
        ...avg,
        samples: readings.length,
        recordedAt: new Date().toISOString(),
      };
      setCorners((prev) => [...prev, newCorner]);
    }
    setSampling(false);
  }

  function getPosition(): Promise<GeolocationPosition> {
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      });
    });
  }

  function removeLast() {
    setCorners((prev) => prev.slice(0, -1));
  }

  function clearAll() {
    setCorners([]);
  }

  function applyPolygon() {
    const polygon = cornersToPolygon(corners);
    if (polygon) {
      onApply(polygon);
    }
  }

  return (
    <div className="rounded-xl border border-line bg-surface p-3.5 text-xs text-ink">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 font-bold text-ink">
          <MapPin className="size-4 text-primary" aria-hidden="true" />
          {t("admin.gps.title")}
        </span>
        <span className="text-[11px] text-ink-muted">
          {t("admin.gps.cornersCount", { count: corners.length })}
        </span>
      </div>

      <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">{t("admin.gps.hint")}</p>

      {error && (
        <div className="mt-2">
          <FormMessage tone="error">{error}</FormMessage>
        </div>
      )}

      {corners.length > 0 && (
        <div className="mt-3 max-h-40 overflow-y-auto space-y-1.5 rounded-lg border border-line bg-surface-elevated p-2">
          {corners.map((c, i) => (
            <div key={i} className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-ink">
                {t("admin.gps.cornerItem", { index: i + 1 })}:
              </span>
              <span className="font-mono text-ink-muted">
                {c.lat.toFixed(6)}, {c.lng.toFixed(6)}
              </span>
              <span className="text-[10px] text-primary">±{c.accuracy}m</span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Button onClick={captureCorner} disabled={sampling} tone="primary">
          <MapPin className="size-3.5" aria-hidden="true" />
          {sampling
            ? t("admin.gps.samplingProgress", { current: sampleCount, total: SAMPLES_TARGET })
            : t("admin.gps.capture")}
        </Button>

        {corners.length > 0 && (
          <Button onClick={removeLast} disabled={sampling} title={t("admin.gps.removeLast")}>
            <Undo2 className="size-3.5" aria-hidden="true" />
            {t("admin.gps.removeLast")}
          </Button>
        )}

        {corners.length > 0 && (
          <Button onClick={clearAll} disabled={sampling} title={t("admin.gps.clear")}>
            <Trash2 className="size-3.5" aria-hidden="true" />
          </Button>
        )}
      </div>

      {corners.length >= 3 && (
        <div className="mt-2.5">
          <Button onClick={applyPolygon} disabled={sampling} tone="primary" className="w-full">
            {t("admin.gps.applyShape")}
          </Button>
        </div>
      )}
    </div>
  );
}
