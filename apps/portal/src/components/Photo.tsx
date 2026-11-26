import type { ListingCategory } from "@damascus/shared";
import { Building2, Factory, House, LandPlot, Trees, type LucideIcon } from "lucide-react";
import { useId, useState } from "react";
import { thumbKey } from "@damascus/shared";
import { mediaUrl } from "../lib/media";

// Categories the team adds in the back office fall back to a plain plot.
const ICONS: Record<string, LucideIcon> = {
  land_agricultural: Trees,
  residential: House,
  commercial: Building2,
  projects_investment: Factory,
  industrial: Factory,
};

// Architectural cadastral footprint colours aligned with Brandkit v1.0.
const CATEGORY_STYLES: Record<string, { stroke: string; text: string }> = {
  land_agricultural: { stroke: "var(--gis-ok)", text: "text-ok" },
  residential: { stroke: "var(--gis-primary)", text: "text-primary" },
  commercial: { stroke: "var(--gis-gold)", text: "text-gold-ink" },
  projects_investment: { stroke: "var(--gis-warn)", text: "text-warn" },
  industrial: { stroke: "var(--gis-gold)", text: "text-gold-ink" },
};

const FOOTPRINTS: Record<string, string> = {
  land_agricultural: "M10,16 L64,16 L64,34 L10,34 Z M10,41 L64,41 L64,58 L10,58 Z",
  residential: "M14,18 L60,18 L60,56 L14,56 Z M14,36 L38,36 M38,18 L38,56",
  commercial: "M14,22 L60,22 L60,54 L14,54 Z M26,54 L26,44 L48,44 L48,54",
  projects_investment: "M14,56 L14,18 L34,18 L34,56 M40,56 L40,26 L60,26 L60,56",
  industrial: "M12,20 L62,14 L62,56 L12,56 Z",
};

/**
 * The listing's cover photo from the public media address, as its small copy (about 25 KB; the
 * photo itself when an older photo has none), or an architectural cadastral footprint diagram
 * in the category's Brandkit colour when there is no photo yet.
 */
export default function Photo({
  category,
  coverKey,
  className = "",
}: {
  category: ListingCategory;
  coverKey?: string | null;
  className?: string;
}) {
  const patternId = useId();
  // Keys that failed: the small copy first, then the photo.
  const [failed, setFailed] = useState<string[]>([]);
  const key = coverKey
    ? [thumbKey(coverKey), coverKey].find((k) => !failed.includes(k))
    : undefined;
  const src = key ? mediaUrl(key) : null;
  if (src)
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed((keys) => [...keys, key!])}
        className={`bg-surface object-cover ${className}`}
      />
    );
  const Icon = ICONS[category] ?? LandPlot;
  const style = CATEGORY_STYLES[category] ?? CATEGORY_STYLES.land_agricultural!;
  const path = FOOTPRINTS[category] ?? "M16,14 L58,14 L58,60 L16,60 Z";
  return (
    <div
      className={`relative flex items-center justify-center overflow-hidden border border-line bg-surface-sunken ${style.text} ${className}`}
      aria-hidden
    >
      <svg viewBox="0 0 74 74" className="absolute inset-0 size-full">
        <defs>
          <pattern id={patternId} width="12" height="12" patternUnits="userSpaceOnUse">
            <path
              d="M12 0H0V12"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.1"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="74" height="74" fill={`url(#${patternId})`} />
        <path
          d={path}
          fill={style.stroke}
          fillOpacity="0.14"
          stroke={style.stroke}
          strokeWidth="1.75"
        />
      </svg>
      <Icon className="relative size-6 opacity-80" strokeWidth={2} />
    </div>
  );
}
