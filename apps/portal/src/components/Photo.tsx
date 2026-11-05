import type { ListingCategory } from "@damascus/shared";
import { Building2, Factory, House, LandPlot, Trees, type LucideIcon } from "lucide-react";
import { useState } from "react";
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
// The map's green for land, its gold for buildings.
const LAND = "from-primary-subtle to-surface text-primary";
const BUILT = "from-gold-subtle to-surface text-gold-ink";
const TINTS: Record<string, string> = {
  land_agricultural: LAND,
  residential: BUILT,
  commercial: BUILT,
  mixed_use: BUILT,
};

/**
 * The listing's cover photo from the public media address, as its small copy (about 25 KB; the
 * photo itself when an older photo has none), or a stand-in in the category's tint when there is
 * none (no cover, no media address, or the image fails to load).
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
  return (
    <div
      className={`flex items-center justify-center bg-gradient-to-br ${TINTS[category] ?? LAND} ${className}`}
      aria-hidden
    >
      <Icon className="size-1/3 max-h-16 max-w-16 opacity-70" strokeWidth={1.5} />
    </div>
  );
}
