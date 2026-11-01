import type { ListingCategory } from "@damascus/shared";
import { Building2, Factory, House, LandPlot, Trees, type LucideIcon } from "lucide-react";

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
 * Stand-in for the cover photo: the sample data has no media yet. Phase 3 shows
 * `MEDIA_BASE_URL` + `coverKey` here when a listing has one.
 */
export default function Photo({
  category,
  className = "",
}: {
  category: ListingCategory;
  className?: string;
}) {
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
