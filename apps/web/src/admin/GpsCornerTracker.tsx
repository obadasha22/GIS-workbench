import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MapPin, Trash2, Undo2 } from "lucide-react";
import type { AreaGeometry } from "@damascus/shared";
import { cornersToPolygon, evaluateReadings, type GpsCorner, type GpsPoint } from "./gps";
import { Button, FormMessage } from "./ui";

const MAX_DURATION_S = 15;
const ACCURACY_THRESHOLD_M = 10;
const MIN_SAMPLES = 3;

export default function GpsCornerTracker({
  onApply,
}: {
  onApply: (geometry: AreaGeometry) => void;
}) {
  const { t } = useTranslation();

  const [corners, setCorners] = useState<GpsCorner[]>([]);
  const [sampling, setSampling] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [liveAccuracy, setLiveAccuracy] = useState<number | null>(null);
  const [keptCount, setKeptCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const readingsRef = useRef<GpsPoint[]>([]);
  const watchIdRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);

  function stopSampling() {
    if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setSampling(false);
    setLiveAccuracy(null);
  }

  useEffect(() => {
    return () => {
      stopSampling();
    };
  }, []);

  function startCapture() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError(t("admin.gps.notSupported"));
      return;
    }
    setError(null);
    setSampling(true);
    setElapsed(0);
    setKeptCount(0);
    setLiveAccuracy(null);
    readingsRef.current = [];

    const startTime = Date.now();
    timerRef.current = window.setInterval(() => {
      const seconds = Math.floor((Date.now() - startTime) / 1000);
      setElapsed(seconds);
      if (seconds >= MAX_DURATION_S) {
        finishCapture();
      }
    }, 500);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const point: GpsPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
        readingsRef.current.push(point);
        setLiveAccuracy(Number(point.accuracy.toFixed(1)));
        const kept = readingsRef.current.filter((r) => r.accuracy <= ACCURACY_THRESHOLD_M).length;
        setKeptCount(kept);
      },
      (err) => {
        stopSampling();
        if (err.code === 1) {
          setError(t("admin.gps.permissionDenied"));
        } else if (err.code === 2) {
          setError(t("admin.gps.positionUnavailable"));
        } else if (err.code === 3) {
          setError(t("admin.gps.timeout"));
        } else {
          setError(err.message || t("admin.gps.captureFailed"));
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      },
    );
  }

  function finishCapture() {
    const readings = readingsRef.current;
    stopSampling();

    const result = evaluateReadings(readings, ACCURACY_THRESHOLD_M, MIN_SAMPLES);
    if (result.ok) {
      const newCorner: GpsCorner = {
        ...result.corner,
        samples: result.count,
        recordedAt: new Date().toISOString(),
      };
      setCorners((prev) => [...prev, newCorner]);
      setError(null);
    } else {
      const best = result.bestAccuracy !== null ? result.bestAccuracy : "—";
      setError(t("admin.gps.insufficientAccuracy", { best }));
    }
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
    <div className="rounded-[4px] border border-line bg-surface p-3.5 text-sm text-ink">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-bold text-ink">
          <MapPin className="size-4 text-primary" aria-hidden="true" />
          {t("admin.gps.title")}
        </span>
        <span className="text-sm text-ink-muted">
          {t("admin.gps.cornersCount", { count: corners.length })}
        </span>
      </div>

      <p className="mt-1 text-sm leading-relaxed text-ink-muted">{t("admin.gps.hint")}</p>

      {liveAccuracy !== null && (
        <p className="mt-1 font-mono text-sm text-primary">
          {t("admin.gps.liveAccuracy", { accuracy: liveAccuracy })}
        </p>
      )}

      {error && (
        <div className="mt-2">
          <FormMessage tone="error">{error}</FormMessage>
        </div>
      )}

      {corners.length > 0 && (
        <div className="mt-3 max-h-40 overflow-y-auto space-y-1.5 rounded-[4px] border border-line bg-surface-elevated p-2.5">
          {corners.map((c, i) => (
            <div key={i} className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium text-ink">
                {t("admin.gps.cornerItem", { index: i + 1 })}:
              </span>
              <span dir="ltr" className="font-mono text-ink-muted">
                {c.lat.toFixed(6)}, {c.lng.toFixed(6)}
              </span>
              <span dir="ltr" className="font-mono text-sm font-bold text-primary">
                ±{c.accuracy}m
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {sampling ? (
          <Button onClick={finishCapture} tone="primary">
            <MapPin className="size-4 animate-pulse" aria-hidden="true" />
            {t("admin.gps.samplingProgress", { seconds: elapsed, count: keptCount })}
          </Button>
        ) : (
          <Button onClick={startCapture} tone="primary">
            <MapPin className="size-4" aria-hidden="true" />
            {t("admin.gps.capture")}
          </Button>
        )}

        {corners.length > 0 && (
          <Button onClick={removeLast} disabled={sampling} title={t("admin.gps.removeLast")}>
            <Undo2 className="size-4 gis-icon-rtl" aria-hidden="true" />
            {t("admin.gps.removeLast")}
          </Button>
        )}

        {corners.length > 0 && (
          <Button onClick={clearAll} disabled={sampling} title={t("admin.gps.clear")}>
            <Trash2 className="size-4" aria-hidden="true" />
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
