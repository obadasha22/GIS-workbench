import type { ListingPublic } from "@damascus/shared";
import type { Feature, Polygon } from "geojson";
import { LngLatBounds, Map as MapLibreMap, NavigationControl } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  loadBasemapStyle,
  loadWhenZoomed,
  ownerCredit,
  REGION_BBOX,
  registerBasemapProtocol,
} from "./basemap";

const COLOR = "#037E87";
/** Radius of the circle drawn for an approximate listing (the grid is about 300 m). */
const APPROXIMATE_RADIUS_M = 300;

function circle([lon, lat]: [number, number], radiusM: number): Feature<Polygon> {
  const ring: [number, number][] = [];
  const dLat = radiusM / 111_320;
  const dLon = dLat / Math.cos((lat * Math.PI) / 180);
  for (let i = 0; i <= 48; i++) {
    const angle = (i / 48) * 2 * Math.PI;
    ring.push([lon + dLon * Math.cos(angle), lat + dLat * Math.sin(angle)]);
  }
  return { type: "Feature", geometry: { type: "Polygon", coordinates: [ring] }, properties: {} };
}

/**
 * Where the listing is: the parcel outline when the listing has a published parcel (dashed
 * while it is approximate), a circle of about 300 m for an approximate location, else a pin.
 */
export default function LocationMap({ listing }: { listing: ListingPublic }) {
  const { t, i18n } = useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    let instance: MapLibreMap | undefined;
    const controller = new AbortController();
    const point = listing.location.coordinates as [number, number];
    const approximate = listing.locationPrecision === "approximate";
    const outline = listing.parcel?.geometry;
    registerBasemapProtocol();
    loadBasemapStyle(i18n.language, controller.signal)
      .then(({ style, deferred }) => {
        if (disposed || !container.current) return;
        const area = outline
          ? ({ type: "Feature", geometry: outline, properties: {} } as Feature)
          : approximate
            ? circle(point, APPROXIMATE_RADIUS_M)
            : null;
        style.sources.place = {
          type: "geojson",
          data: area ?? {
            type: "Feature",
            geometry: { type: "Point", coordinates: point },
            properties: {},
          },
        };
        if (area)
          style.layers.push(
            {
              id: "place-fill",
              type: "fill",
              source: "place",
              paint: { "fill-color": COLOR, "fill-opacity": 0.15 },
            },
            {
              id: "place-line",
              type: "line",
              source: "place",
              paint: {
                "line-color": COLOR,
                "line-width": 2.5,
                ...((approximate || listing.parcel?.approximate) && { "line-dasharray": [2, 1.5] }),
              },
            },
          );
        else
          style.layers.push({
            id: "place-pin",
            type: "circle",
            source: "place",
            paint: {
              "circle-color": COLOR,
              "circle-radius": 9,
              "circle-stroke-color": "#ffffff",
              "circle-stroke-width": 3,
            },
          });
        const bounds = new LngLatBounds(point, point);
        if (area && area.geometry.type !== "Point" && "coordinates" in area.geometry)
          for (const ring of area.geometry.type === "Polygon"
            ? area.geometry.coordinates
            : area.geometry.type === "MultiPolygon"
              ? area.geometry.coordinates.flat()
              : [])
            for (const position of ring) bounds.extend(position as [number, number]);
        instance = new MapLibreMap({
          container: container.current,
          style,
          bounds,
          fitBoundsOptions: { padding: 48, maxZoom: 16 },
          maxBounds: REGION_BBOX,
          // SAAE first; the credits fold into MapLibre's "i" button at every width.
          attributionControl: { compact: true, customAttribution: ownerCredit(t("map.owner")) },
          dragRotate: false,
          pitchWithRotate: false,
          cooperativeGestures: true,
          locale: {
            "Map.Title": t("map.title"),
            "CooperativeGesturesHandler.WindowsHelpText": t("map.gestureDesktop"),
            "CooperativeGesturesHandler.MacHelpText": t("map.gestureMac"),
            "CooperativeGesturesHandler.MobileHelpText": t("map.gesturePhone"),
          },
        });
        instance.addControl(new NavigationControl({ showCompass: false }));
        instance.on("load", () => {
          if (!instance) return;
          // Compact credits start open in MapLibre 6; fold them to the "i" button.
          instance
            .getContainer()
            .querySelector(".maplibregl-ctrl-attrib")
            ?.classList.remove("maplibregl-compact-show");
          loadWhenZoomed(instance, deferred);
        });
      })
      .catch(() => !disposed && setFailed(true));
    return () => {
      disposed = true;
      controller.abort();
      instance?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing.id, i18n.language]);

  return (
    <div className="relative h-72 overflow-hidden rounded-[4px] border border-line bg-surface sm:h-80">
      <div ref={container} className="h-full w-full" />
      {failed && (
        <p className="absolute inset-x-3 top-3 rounded-[4px] bg-warn-subtle p-3 text-sm text-warn">
          {t("map.failed")}
        </p>
      )}
    </div>
  );
}
