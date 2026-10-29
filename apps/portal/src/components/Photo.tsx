import type { ListingCategory } from "@damascus/shared";
import { Building2, Factory, House, Trees, type LucideIcon } from "lucide-react";

const ICONS: Record<ListingCategory, LucideIcon> = {
  land_agricultural: Trees,
  residential: House,
  commercial: Building2,
  projects_investment: Factory,
};
const TINTS: Record<ListingCategory, string> = {
  land_agricultural: "from-emerald-100 to-lime-50 text-emerald-700",
  residential: "from-indigo-100 to-sky-50 text-indigo-700",
  commercial: "from-amber-100 to-orange-50 text-amber-700",
  projects_investment: "from-violet-100 to-fuchsia-50 text-violet-700",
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
  const Icon = ICONS[category];
  return (
    <div
      className={`flex items-center justify-center bg-gradient-to-br ${TINTS[category]} ${className}`}
      aria-hidden
    >
      <Icon className="size-1/3 max-h-16 max-w-16 opacity-70" strokeWidth={1.5} />
    </div>
  );
}
