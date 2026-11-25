import type { ListingCard } from "@damascus/shared";
import { BadgeCheck, BedDouble, MapPin, Ruler } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import Photo from "../components/Photo";
import { catalogColor, catalogLabel, formatDate, formatMoney, formatNumber } from "../lib/format";
import { localized } from "../lib/text";

export function Price({
  item,
  className = "",
}: {
  item: Pick<ListingCard, "price" | "rentPeriod"> & Partial<Pick<ListingCard, "offerMethod">>;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  if (!item.price)
    return (
      <span className={className}>
        {t(
          item.offerMethod && item.offerMethod !== "direct"
            ? "listing.byBid"
            : "listing.priceOnRequest",
        )}
      </span>
    );
  return (
    <span className={className}>
      <span className="ltr-nums">{formatMoney(item.price, t, i18n.language)}</span>
      {item.rentPeriod && (
        <span className="text-sm font-normal text-ink-muted">
          {" "}
          {t(item.rentPeriod === "month" ? "listing.perMonth" : "listing.perYear")}
        </span>
      )}
    </span>
  );
}

/** The owner kind with its catalog colour, as on the map. */
export function OwnerTag({ kind }: { kind: string }) {
  const { i18n } = useTranslation();
  return (
    <span className="flex items-center gap-1.5 rounded-md border border-line px-2 py-0.5 text-sm font-medium text-ink">
      <span
        className="size-2.5 shrink-0 rounded-sm"
        style={{ background: catalogColor("owner_kind", kind) }}
        aria-hidden
      />
      {catalogLabel("owner_kind", kind, i18n.language)}
    </span>
  );
}

export default function ResultCard({
  item,
  areaName,
  active,
  onHover,
  search,
}: {
  item: ListingCard;
  areaName: string | null;
  active: boolean;
  onHover: (id: string | null) => void;
  /** The current search, kept so "back to results" returns to it. */
  search: string;
}) {
  const { t, i18n } = useTranslation();
  return (
    <li>
      <Link
        to={`/listings/${item.id}`}
        state={{ search }}
        onMouseEnter={() => onHover(item.id)}
        onMouseLeave={() => onHover(null)}
        onFocus={() => onHover(item.id)}
        onBlur={() => onHover(null)}
        data-listing={item.id}
        className={`flex gap-3 rounded-xl border bg-surface-elevated p-3 shadow-sm transition-colors hover:shadow-md dark:shadow-none dark:hover:shadow-none ${
          active ? "border-primary ring-2 ring-primary/30" : "border-line hover:border-line-strong"
        }`}
      >
        <Photo
          category={item.category}
          coverKey={item.coverKey}
          className="h-28 w-28 shrink-0 rounded-lg sm:h-32 sm:w-36"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap gap-1.5 text-sm">
            <span className="rounded-full bg-primary-subtle px-2.5 py-0.5 font-bold text-primary-strong">
              {catalogLabel("listing_subtype", item.subtype, i18n.language)} ·{" "}
              {catalogLabel("deal_type", item.dealType, i18n.language)}
            </span>
            {item.status === "under_offer" && (
              <span className="rounded-full bg-warn-subtle px-2.5 py-0.5 font-bold text-warn">
                {t("listing.underOffer")}
              </span>
            )}
          </div>
          <h3 className="gis-h3 line-clamp-2 text-ink">{localized(item.title, i18n.language)}</h3>
          <Price item={item} className="gis-number text-ink" />
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-muted">
            <span className="flex items-center gap-1">
              <Ruler className="size-4 shrink-0" aria-hidden />
              <span className="ltr-nums">{formatNumber(item.areaM2, i18n.language)}</span>
              {t("listing.m2")}
            </span>
            {item.rooms !== null && (
              <span className="flex items-center gap-1">
                <BedDouble className="size-4 shrink-0" aria-hidden />
                {t("listing.roomsValue", { value: item.rooms })}
              </span>
            )}
            {areaName && (
              <span className="flex items-center gap-1">
                <MapPin className="size-4 shrink-0" aria-hidden />
                {areaName}
                {item.locationPrecision === "approximate" && ` (${t("listing.approximate")})`}
              </span>
            )}
          </div>
          <div className="mt-auto flex flex-wrap items-center gap-2 text-sm">
            <OwnerTag kind={item.ownerKind} />
            {item.offerDeadline && (
              <span className="rounded-md bg-gold-subtle px-2 py-0.5 font-bold text-gold-ink">
                {t("listing.deadline", { value: formatDate(item.offerDeadline, i18n.language) })}
              </span>
            )}
            {item.legalClass && (
              <span className="rounded-md border border-line px-2 py-0.5 text-ink-muted">
                {catalogLabel("legal_class", item.legalClass, i18n.language)}
              </span>
            )}
            {item.agentVerified && (
              <span className="flex items-center gap-1 font-medium text-ok">
                <BadgeCheck className="size-4 shrink-0" aria-hidden />
                {t("listing.verifiedAgent")}
              </span>
            )}
          </div>
        </div>
      </Link>
    </li>
  );
}
