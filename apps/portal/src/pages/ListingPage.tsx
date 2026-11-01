import type { ListingPublic } from "@damascus/shared";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Check,
  MessageCircle,
  Phone,
  Share2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams } from "react-router";
import Photo from "../components/Photo";
import { portalData } from "../data";
import type { ListingContact } from "../data/types";
import { useAreaName } from "../lib/areas";
import { catalogLabel, formatDate, formatNumber } from "../lib/format";
import { localized } from "../lib/text";
import LocationMap from "../map/LocationMap";
import { Price } from "../search/ResultCard";

type Row = [label: string, value: React.ReactNode];

function Facts({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className="rounded-xl border border-line bg-surface-elevated p-4">
      <h2 className="mb-3 font-semibold">{title}</h2>
      <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
        {/* Labels can repeat in a language ("Area" is both the size and the place). */}
        {rows.map(([label, value], index) => (
          <div
            key={`${index}:${label}`}
            className="flex justify-between gap-3 border-b border-line py-2 last:border-b-0 sm:[&:nth-last-child(2)]:border-b-0"
          >
            <dt className="text-ink-muted">{label}</dt>
            <dd className="text-end font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Copies the page address, or opens the phone's share sheet where there is one. */
function ShareButton({ title }: { title: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      // Closing the share sheet is not an error.
    }
  };
  return (
    <button
      type="button"
      onClick={() => void share()}
      className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-surface"
    >
      {copied ? (
        <Check className="size-4 text-ok" aria-hidden />
      ) : (
        <Share2 className="size-4" aria-hidden />
      )}
      <span aria-live="polite">{t(copied ? "listing.copied" : "listing.share")}</span>
    </button>
  );
}

function Contact({ listing }: { listing: ListingPublic }) {
  const { t, i18n } = useTranslation();
  const [contact, setContact] = useState<ListingContact | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const reveal = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const found = await portalData.revealContact(listing.id);
      if (found) setContact(found);
      else setFailure("listing.phoneFailed");
    } catch (err) {
      setFailure(
        (err as Error).message === "rate_limited"
          ? "listing.phoneRateLimited"
          : "listing.phoneFailed",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-surface-elevated p-4 lg:sticky lg:top-18">
      <Price item={listing} className="text-2xl font-bold" />
      {listing.negotiable && (
        <span className="text-sm text-ink-muted">{t("listing.negotiable")}</span>
      )}
      <div className="border-t border-line pt-3">
        <p className="text-sm text-ink-muted">{t("listing.advertiser")}</p>
        <p className="font-semibold">{listing.contactName}</p>
        {listing.agency && (
          <p className="flex items-center gap-1 text-sm">
            {localized(listing.agency.name, i18n.language)}
            {listing.agency.verified && (
              <BadgeCheck className="size-4 text-ok" aria-label={t("listing.verifiedAgency")} />
            )}
          </p>
        )}
        {listing.agentVerified && (
          <p className="mt-1 flex items-center gap-1 text-sm text-ok">
            <BadgeCheck className="size-4" aria-hidden />
            {t("listing.verifiedAgent")}
          </p>
        )}
      </div>
      {contact ? (
        <a
          href={`tel:${contact.phone}`}
          dir="ltr"
          className="flex items-center justify-center gap-2 rounded-lg bg-primary py-2.5 font-semibold text-white"
          aria-label={t("listing.call")}
        >
          <Phone className="size-4" aria-hidden />
          {contact.phone}
        </a>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void reveal()}
          className="flex items-center justify-center gap-2 rounded-lg bg-primary py-2.5 font-semibold text-white disabled:opacity-60"
        >
          <Phone className="size-4" aria-hidden />
          {t("listing.showPhone")}
        </button>
      )}
      {failure ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {t(failure)}
        </p>
      ) : (
        <p className="text-sm text-ink-muted">{t("listing.phoneLogged")}</p>
      )}
      {listing.contactWhatsapp && (
        <p className="flex items-center gap-1.5 text-sm text-ok">
          <MessageCircle className="size-4" aria-hidden />
          {t("listing.hasWhatsapp")}
        </p>
      )}
    </section>
  );
}

export default function ListingPage() {
  const { id = "" } = useParams();
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const location = useLocation();
  const areaName = useAreaName(language);
  const [state, setState] = useState<{
    listing: ListingPublic | null;
    loading: boolean;
    failed: boolean;
  }>({
    listing: null,
    loading: true,
    failed: false,
  });
  useEffect(() => {
    const controller = new AbortController();
    setState({ listing: null, loading: true, failed: false });
    portalData
      .listing(id, controller.signal)
      .then(
        (listing) =>
          !controller.signal.aborted && setState({ listing, loading: false, failed: false }),
      )
      .catch(
        () =>
          !controller.signal.aborted && setState({ listing: null, loading: false, failed: true }),
      );
    return () => controller.abort();
  }, [id]);

  const listing = state.listing;
  const title = listing ? localized(listing.title, language) : "";
  useEffect(() => {
    document.title = title ? `${title} — ${t("app.shortName")}` : t("app.title");
    return () => {
      document.title = t("app.title");
    };
  }, [title, t]);

  const back = (location.state as { search?: string } | null)?.search ?? "";
  const Arrow = language === "ar" ? ArrowRight : ArrowLeft;
  const backLink = (
    <Link
      to={{ pathname: "/", search: back }}
      className="flex w-fit items-center gap-1 text-sm text-primary"
    >
      <Arrow className="size-4" aria-hidden />
      {t("listing.back")}
    </Link>
  );

  if (state.loading) return <p className="p-6 text-ink-muted">{t("search.loading")}</p>;
  if (!listing)
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 p-4">
        {backLink}
        <p className="rounded-lg border border-dashed border-line p-6 text-center text-ink-muted">
          {t(state.failed ? "search.busy" : "listing.notFound")}
        </p>
      </div>
    );

  const missing = t("listing.notGiven");
  const parcel = listing.parcel;
  const area = areaName(listing.adminArea);
  const general: Row[] = [
    [t("listing.facts.type"), catalogLabel("listing_subtype", listing.subtype, language)],
    [t("listing.facts.deal"), catalogLabel("deal_type", listing.dealType, language)],
    [
      t("listing.facts.area"),
      <>
        <span className="ltr-nums">{formatNumber(listing.areaM2, language)}</span> {t("listing.m2")}
      </>,
    ],
    ...(listing.rooms !== null ? ([[t("listing.facts.rooms"), listing.rooms]] as Row[]) : []),
    ...(listing.bathrooms !== null
      ? ([[t("listing.facts.bathrooms"), listing.bathrooms]] as Row[])
      : []),
    ...(listing.floor !== null ? ([[t("listing.facts.floor"), listing.floor]] as Row[]) : []),
    ...(listing.buildYear !== null
      ? ([[t("listing.facts.buildYear"), listing.buildYear]] as Row[])
      : []),
    [t("listing.facts.place"), area ?? missing],
    [t("listing.facts.validUntil"), formatDate(listing.validUntil, language)],
  ];
  // Always in the same place; a missing fact reads "not given" (wireframes, listing page).
  const legal: Row[] = [
    [
      t("listing.legal.class"),
      parcel?.legalClass ? catalogLabel("legal_class", parcel.legalClass, language) : missing,
    ],
    [
      t("listing.legal.titleDocument"),
      listing.titleDocument
        ? catalogLabel("title_document", listing.titleDocument, language)
        : missing,
    ],
    [
      t("listing.legal.landUse"),
      parcel?.landUse ? catalogLabel("land_use", parcel.landUse, language) : missing,
    ],
    [t("listing.legal.drawn"), parcel ? t(`listing.sources.${parcel.source}`) : missing],
    [
      t("listing.legal.confidence"),
      parcel ? t(`listing.confidence.${parcel.confidence}`) : missing,
    ],
    [
      t("listing.legal.parcelArea"),
      parcel ? (
        <span>
          <span className="ltr-nums">{formatNumber(parcel.areaMeasuredM2, language)}</span>{" "}
          {t("listing.m2")}
          {parcel.approximate && ` (${t("listing.approximateShort")})`}
        </span>
      ) : (
        missing
      ),
    ],
  ];

  return (
    <article className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 pb-10">
      <div className="flex flex-wrap items-center gap-3">
        {backLink}
        <nav className="text-sm text-ink-muted" aria-label={t("listing.breadcrumb")}>
          {[
            area,
            catalogLabel("listing_category", listing.category, language),
            catalogLabel("listing_subtype", listing.subtype, language),
          ]
            .filter(Boolean)
            .join(" › ")}
        </nav>
      </div>
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold sm:text-2xl">{title}</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t("listing.number", { value: listing.id.slice(-6) })} ·{" "}
            {t("listing.published", { value: formatDate(listing.publishedAt, language) })}
            {listing.status === "under_offer" && ` · ${t("listing.underOffer")}`}
          </p>
        </div>
        <ShareButton title={title} />
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <figure className="overflow-hidden rounded-xl border border-line">
            <Photo category={listing.category} className="aspect-[16/9] max-h-72 w-full" />
            <figcaption className="bg-surface-elevated px-3 py-2 text-sm text-ink-muted">
              {t("listing.noPhotos")}
            </figcaption>
          </figure>
          <div className="lg:hidden">
            <Contact listing={listing} />
          </div>
          <Facts title={t("listing.facts.title")} rows={general} />
          <Facts title={t("listing.legal.title")} rows={legal} />
          <section className="rounded-xl border border-line bg-surface-elevated p-4">
            <h2 className="mb-2 font-semibold">{t("listing.description")}</h2>
            <p className="whitespace-pre-line leading-relaxed">
              {localized(listing.description, language)}
            </p>
            {listing.amenities.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {listing.amenities.map((code) => (
                  <li key={code} className="rounded-full bg-surface px-3 py-1 text-sm">
                    {catalogLabel("amenity", code, language)}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="font-semibold">{t("listing.location")}</h2>
            <LocationMap listing={listing} />
            <p className="text-sm text-ink-muted">
              {listing.locationPrecision === "approximate"
                ? t("listing.locationApproximate")
                : parcel?.approximate
                  ? t("listing.parcelApproximate")
                  : t("listing.locationExact")}
            </p>
          </section>
        </div>
        <aside className="hidden lg:block">
          <Contact listing={listing} />
        </aside>
      </div>
    </article>
  );
}
