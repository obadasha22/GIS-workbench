import type { ListingCard, ListingCategory, ListingPublic, Money } from "@damascus/shared";
import { Ruler } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import Photo from "../components/Photo";
import { portalData } from "../data";
import { formatNumber } from "../lib/format";
import { galleryMedia } from "../lib/media";
import { localized } from "../lib/text";
import { OwnerTag, Price } from "../search/ResultCard";

/** What the hover card shows, from a list card or from the listing's own route. */
export type HoverListing = {
  id: string;
  category: ListingCategory;
  coverKey: string | null;
  title: ListingCard["title"];
  adminArea: string | null;
  areaM2: number;
  price: Money | null;
  rentPeriod: ListingCard["rentPeriod"];
  offerMethod?: ListingCard["offerMethod"];
  ownerKind: string;
};

const fromCard = (card: ListingCard): HoverListing => ({
  id: card.id,
  category: card.category,
  coverKey: card.coverKey,
  title: card.title,
  adminArea: card.adminArea,
  areaM2: card.areaM2,
  price: card.price,
  rentPeriod: card.rentPeriod,
  offerMethod: card.offerMethod,
  ownerKind: card.ownerKind,
});
const fromListing = (listing: ListingPublic): HoverListing => ({
  id: listing.id,
  category: listing.category,
  coverKey: galleryMedia(listing.media)[0]?.key ?? null,
  title: listing.title,
  adminArea: listing.adminArea,
  areaM2: listing.areaM2,
  price: listing.price,
  rentPeriod: listing.rentPeriod,
  offerMethod: listing.offerMethod,
  ownerKind: listing.owner.kind,
});

// Listings already hovered in this visit; pins outside the list page are read once each.
const cache = new Map<string, HoverListing>();

/** The listing for a hovered pin: from the list when it holds it, else the cache or the API. */
export function useHoverListing(id: string | null, cards: ListingCard[]): HoverListing | null {
  const card = id ? cards.find((item) => item.id === id) : undefined;
  const [loaded, setLoaded] = useState<HoverListing | null>(null);
  useEffect(() => {
    setLoaded(null);
    if (!id || card || cache.has(id)) return;
    const controller = new AbortController();
    portalData
      .listing(id, controller.signal)
      .then((listing) => {
        if (!listing) return;
        const entry = fromListing(listing);
        cache.set(id, entry);
        if (!controller.signal.aborted) setLoaded(entry);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [id, card]);
  if (!id) return null;
  if (card) return fromCard(card);
  return cache.get(id) ?? (loaded?.id === id ? loaded : null);
}

const WIDTH = 256;
const HEIGHT = 224;
const GAP = 18;

/**
 * A compact card beside a hovered tag, dot or outline (desktop pointers only). It takes no
 * pointer events, so the map keeps the hover and a click still opens the mini card.
 */
export default function HoverCard({
  listing,
  point,
  bounds,
  areaName,
}: {
  listing: HoverListing;
  /** The pointer in the map's pixels. */
  point: { x: number; y: number };
  /** The map's size, to keep the card inside it. */
  bounds: { width: number; height: number };
  areaName: string | null;
}) {
  const { t, i18n } = useTranslation();
  const left = Math.min(Math.max(point.x - WIDTH / 2, 8), Math.max(8, bounds.width - WIDTH - 8));
  // Above the pointer when there is room, else below it.
  const top = point.y - HEIGHT - GAP >= 8 ? point.y - HEIGHT - GAP : point.y + GAP;
  return (
    <div
      data-testid="hover-card"
      className="pointer-events-none absolute z-[7] overflow-hidden rounded-[4px] border border-primary bg-surface-raised shadow-md dark:shadow-none"
      style={{ left, top, width: WIDTH }}
    >
      <Photo category={listing.category} coverKey={listing.coverKey} className="h-28 w-full" />
      <div className="flex flex-col gap-1.5 p-3">
        <span className="line-clamp-1 text-base font-bold text-ink">
          {localized(listing.title, i18n.language)}
        </span>
        <span className="flex items-center gap-1 text-sm text-ink-muted">
          <Ruler className="size-4 shrink-0" aria-hidden />
          <span className="ltr-nums">{formatNumber(listing.areaM2, i18n.language)}</span>
          {t("listing.m2")}
          {areaName && <span className="truncate"> · {areaName}</span>}
        </span>
        <Price item={listing} className="gis-number text-ink" />
        <span className="flex text-sm">
          <OwnerTag kind={listing.ownerKind} />
        </span>
      </div>
    </div>
  );
}
