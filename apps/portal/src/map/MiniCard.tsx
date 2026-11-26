import type { ListingPublic } from "@damascus/shared";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import Photo from "../components/Photo";
import { portalData } from "../data";
import { catalogLabel, formatDate, formatNumber } from "../lib/format";
import { galleryMedia } from "../lib/media";
import { localized } from "../lib/text";
import { OwnerTag, Price } from "../search/ResultCard";

/**
 * The opened pin's card. It reads the listing page's route, which the browser caches for
 * five minutes, so opening the listing afterwards costs no second request.
 */
export default function MiniCard({
  id,
  search,
  onClose,
}: {
  id: string;
  search: string;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [listing, setListing] = useState<ListingPublic | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setListing(null);
    portalData
      .listing(id, controller.signal)
      .then((data) => !controller.signal.aborted && setListing(data))
      .catch(() => undefined);
    return () => controller.abort();
  }, [id]);
  if (!listing) return null;
  return (
    <div className="absolute inset-x-3 bottom-[10rem] z-10 mx-auto max-w-sm lg:bottom-12">
      <div
        data-testid="mini-card"
        className="relative flex gap-3 rounded-[4px] border border-line-strong bg-surface-raised p-3 shadow-md dark:shadow-none"
      >
        <Photo
          category={listing.category}
          coverKey={galleryMedia(listing.media)[0]?.key}
          className="h-20 w-20 shrink-0 rounded-[2px]"
        />
        <Link
          to={`/listings/${listing.id}`}
          state={{ search }}
          className="flex min-w-0 flex-1 flex-col gap-1 pe-6"
        >
          <span className="text-sm text-ink-muted">
            {catalogLabel("listing_subtype", listing.subtype, i18n.language)} ·{" "}
            {catalogLabel("deal_type", listing.dealType, i18n.language)} ·{" "}
            <span className="ltr-nums">{formatNumber(listing.areaM2, i18n.language)}</span>{" "}
            {t("listing.m2")}
          </span>
          <span className="line-clamp-2 text-base font-bold text-ink">
            {localized(listing.title, i18n.language)}
          </span>
          <Price item={listing} className="gis-number text-ink" />
          <span className="flex flex-wrap items-center gap-1.5 text-sm">
            <OwnerTag kind={listing.owner.kind} />
            {listing.offerDeadline && (
              <span className="rounded-[2px] bg-gold-subtle px-2 py-0.5 font-bold text-gold-ink">
                {t("listing.deadline", {
                  value: formatDate(listing.offerDeadline, i18n.language),
                })}
              </span>
            )}
          </span>
        </Link>
        <button
          type="button"
          onClick={onClose}
          className="absolute end-1.5 top-1.5 rounded-[2px] p-1.5 text-ink-muted hover:bg-surface hover:text-ink"
          aria-label={t("filters.close")}
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
