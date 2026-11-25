import { useTranslation } from "react-i18next";
import type { LineString, MultiLineString, MultiPolygon, Polygon } from "geojson";
import { gisNumberLocale } from "@damascus/ui";
import { measurement } from "../map/spatial";

interface MeasurementSummaryProps {
  geometry: LineString | Polygon | MultiLineString | MultiPolygon;
  /** One row for the floating readout over the map; a two-column grid elsewhere. */
  inline?: boolean;
}

/** A line's length, or an area's perimeter, area, dunums, hectares, and vertex count, in the interface language. */
export default function MeasurementSummary({ geometry, inline }: MeasurementSummaryProps) {
  const { t, i18n } = useTranslation();
  const { length, area, dunums, hectares, vertices } = measurement(geometry);
  const isArea = geometry.type === "Polygon" || geometry.type === "MultiPolygon";
  const numberLocale = gisNumberLocale(i18n.language);
  const format = (value: number, digits: number) =>
    new Intl.NumberFormat(numberLocale, { maximumFractionDigits: digits }).format(value);
  const items: [string, string][] = [
    [
      t(isArea ? "tools.perimeter" : "tools.distance"),
      length < 1000
        ? `${format(length, length < 100 ? 1 : 0)} ${t("tools.meters")}`
        : `${format(length / 1000, 2)} ${t("tools.kilometers")}`,
    ],
  ];
  if (isArea)
    items.push(
      [
        t("tools.area"),
        area < 1_000_000
          ? `${format(area, area < 100 ? 1 : 0)} ${t("tools.squareMeters")}`
          : `${format(area / 1_000_000, 2)} ${t("tools.squareKilometers")}`,
      ],
      [t("tools.dunum"), format(dunums, 2)],
      [t("tools.hectares"), format(hectares, 2)],
    );
  items.push([t("tools.vertices"), format(vertices, 0)]);
  return (
    <dl
      className={
        inline
          ? "flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm"
          : "grid grid-cols-2 gap-x-3 gap-y-2 text-sm"
      }
    >
      {items.map(([label, value]) => (
        <div key={label} className={inline ? "flex items-baseline gap-1.5" : undefined}>
          <dt className="font-medium text-ink-muted">{label}</dt>
          <dd className="font-bold text-ink tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
