import type { ListingPublic } from "@damascus/shared";
import {
  ArrowLeft,
  BadgeCheck,
  CalendarClock,
  Check,
  MessageCircle,
  Phone,
  Share2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams } from "react-router";
import ListingGallery from "../components/ListingGallery";
import { portalData } from "../data";
import type { ListingContact } from "../data/types";
import { useAreaName } from "../lib/areas";
import { daysLeft, whatsappUrl } from "../lib/deadline";
import { useNearby } from "../lib/nearby";
import { hashFromView } from "../map/view-hash";
import { catalogColor, catalogLabel, formatDate, formatNumber } from "../lib/format";
import { localized } from "../lib/text";
import LocationMap from "../map/LocationMap";
import { Price } from "../search/ResultCard";
import { useClientAccess } from "../lib/access";

type Row = [label: string, value: React.ReactNode];

function Facts({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className="rounded-[4px] border border-line bg-surface-elevated p-4 shadow-sm dark:shadow-none">
      <h2 className="gis-h3 mb-3 text-ink">{title}</h2>
      <dl className="grid grid-cols-1 gap-x-6 text-sm sm:grid-cols-2">
        {/* Labels can repeat in a language ("Area" is both the size and the place). */}
        {rows.map(([label, value], index) => (
          <div
            key={`${index}:${label}`}
            className="flex justify-between gap-3 border-b border-line py-2.5 last:border-b-0 sm:[&:nth-last-child(2)]:border-b-0"
          >
            <dt className="text-ink-muted">{label}</dt>
            <dd className="text-end font-medium text-ink">{value}</dd>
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
      className="flex min-h-10 items-center gap-1.5 rounded-[4px] border border-line-strong bg-surface-elevated px-3.5 py-1.5 text-sm font-bold text-ink transition-colors hover:border-primary hover:text-primary"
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

/** The deadline of an auction or tender, in Brandkit accent, with the days left or "closed". */
function Deadline({ listing }: { listing: ListingPublic }) {
  const { t, i18n } = useTranslation();
  if (!listing.offerDeadline) return null;
  const left = daysLeft(listing.offerDeadline);
  return (
    <div
      className="rounded-[4px] border border-gold/25 bg-gold-subtle p-3 text-gold-ink"
      data-testid="deadline"
    >
      <p className="flex items-center gap-1.5 text-sm font-bold">
        <CalendarClock className="size-4 shrink-0" aria-hidden />
        {t("listing.closesOn", { value: formatDate(listing.offerDeadline, i18n.language) })}
      </p>
      <p className="mt-0.5 text-sm">
        {left === null ? (
          t("listing.closed")
        ) : (
          <span className="ltr-nums">{t("listing.daysLeft", { value: left })}</span>
        )}
      </p>
      {listing.announcementRef && (
        <p className="mt-1 text-sm">
          {t("listing.announcement", { value: listing.announcementRef })}
        </p>
      )}
    </div>
  );
}

/**
 * Call and WhatsApp. The first tap asks `POST /listings/:id/contact`, which logs it and
 * answers the number; the buttons then become the `tel:` and `wa.me` links. (A browser
 * does not open the dialler or a new tab from the end of a request: it is no longer a tap.)
 */
function Contact({ listing }: { listing: ListingPublic }) {
  const { t, i18n } = useTranslation();
  const { rules } = useClientAccess();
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
  const button =
    "gis-button-text flex min-h-11 flex-1 items-center justify-center gap-2 rounded-[4px] py-2.5 transition-colors disabled:opacity-60";
  return (
    <section className="flex flex-col gap-3 rounded-[4px] border border-line bg-surface-elevated p-4 shadow-sm dark:shadow-none lg:sticky lg:top-20">
      <Deadline listing={listing} />
      <Price item={listing} className="gis-h2 text-ink" />
      {listing.negotiable && (
        <span className="text-sm text-ink-muted">{t("listing.negotiable")}</span>
      )}
      {!rules.contact ? (
        <p className="border-t border-line pt-3 text-sm text-ink-muted">
          {t("listing.contactOff")}
        </p>
      ) : (
        <>
          <div className="border-t border-line pt-3">
            <p className="text-sm text-ink-muted">{t("listing.advertiser")}</p>
            <p className="text-base font-bold text-ink">{listing.contactName}</p>
            {listing.agency && (
              <p className="flex items-center gap-1 text-sm text-ink-body">
                {localized(listing.agency.name, i18n.language)}
                {listing.agency.verified && (
                  <BadgeCheck className="size-4 text-ok" aria-label={t("listing.verifiedAgency")} />
                )}
              </p>
            )}
            {listing.agentVerified && (
              <p className="mt-1 flex items-center gap-1 text-sm font-medium text-ok">
                <BadgeCheck className="size-4" aria-hidden />
                {t("listing.verifiedAgent")}
              </p>
            )}
          </div>
          {contact ? (
            <div className="flex flex-col gap-2">
              <div className="flex gap-2">
                <a
                  href={`tel:${contact.phone}`}
                  className={`${button} bg-primary text-on-primary hover:bg-primary-hover`}
                >
                  <Phone className="size-4" aria-hidden />
                  {t("listing.call")}
                </a>
                {contact.whatsapp && (
                  <a
                    href={whatsappUrl(contact.phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${button} border border-primary text-primary hover:bg-primary-subtle`}
                  >
                    <MessageCircle className="size-4" aria-hidden />
                    {t("listing.whatsapp")}
                  </a>
                )}
              </div>
              <p dir="ltr" className="text-center text-base font-bold text-ink ltr-nums">
                {contact.phone}
              </p>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void reveal()}
                className={`${button} bg-primary text-on-primary hover:bg-primary-hover`}
              >
                <Phone className="size-4" aria-hidden />
                {t("listing.call")}
              </button>
              {listing.contactWhatsapp && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void reveal()}
                  className={`${button} border border-primary text-primary hover:bg-primary-subtle`}
                >
                  <MessageCircle className="size-4" aria-hidden />
                  {t("listing.whatsapp")}
                </button>
              )}
            </div>
          )}
          {failure ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {t(failure)}
            </p>
          ) : (
            <p className="text-sm text-ink-muted">{t("listing.contactLogged")}</p>
          )}
        </>
      )}
    </section>
  );
}

function Nearby({ listing }: { listing: ListingPublic }) {
  const { t, i18n } = useTranslation();
  const places = useNearby(listing.location.coordinates as [number, number]);
  if (places === null) return null;
  const distance = (m: number) =>
    m < 1000
      ? t("listing.distanceM", { value: formatNumber(Math.round(m / 10) * 10, i18n.language) })
      : t("listing.distanceKm", {
          value: formatNumber(m / 1000, i18n.language, { maximumFractionDigits: 1 }),
        });
  return (
    <section
      className="rounded-[4px] border border-line bg-surface-elevated p-4 shadow-sm dark:shadow-none"
      data-testid="nearby"
    >
      <h2 className="gis-h3 mb-2 text-ink">{t("listing.nearby.title")}</h2>
      {places.length === 0 ? (
        <p className="text-sm text-ink-muted">{t("listing.nearby.none")}</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {places.map((place) => (
            <li key={place.kind} className="flex items-center gap-2">
              <span className="rounded-[2px] border border-primary/25 bg-primary-subtle px-2 py-0.5 text-sm font-bold text-primary-strong">
                {t(`listing.nearby.kinds.${place.kind}`)}
              </span>
              <span className="min-w-0 flex-1 truncate text-ink-body">
                {(i18n.language === "en" && place.nameEn) || place.name}
              </span>
              <span className="text-sm font-medium text-ink-muted ltr-nums">
                {distance(place.distanceM)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2.5 text-sm text-ink-muted">{t("listing.nearby.note")}</p>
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
  const backLink = (
    <Link
      to={{ pathname: "/", search: back }}
      className="flex w-fit items-center gap-1.5 text-sm font-bold text-link hover:text-primary-hover"
    >
      <ArrowLeft className="size-4 gis-icon-rtl" aria-hidden />
      {t("listing.back")}
    </Link>
  );

  if (state.loading) return <p className="p-6 text-sm text-ink-muted">{t("search.loading")}</p>;
  if (!listing)
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-3 p-4">
        {backLink}
        <p className="rounded-[4px] border border-dashed border-line p-6 text-center text-sm text-ink-muted">
          {t(state.failed ? "search.busy" : "listing.notFound")}
        </p>
      </div>
    );

  const missing = t("listing.notGiven");
  const parcel = listing.parcel;
  const area = areaName(listing.adminArea);
  // The breadcrumb starts at the governorate (SY03 for SY030103).
  const governorate = listing.adminArea?.startsWith("SY")
    ? areaName(listing.adminArea.slice(0, 4))
    : null;
  const general: Row[] = [
    [t("listing.facts.type"), catalogLabel("listing_subtype", listing.subtype, language)],
    [t("listing.facts.deal"), catalogLabel("deal_type", listing.dealType, language)],
    [t("listing.facts.offerMethod"), catalogLabel("offer_method", listing.offerMethod, language)],
    [t("listing.facts.availability"), catalogLabel("availability", listing.availability, language)],
    ...(listing.investmentForm
      ? ([
          [
            t("listing.facts.investmentForm"),
            catalogLabel("investment_form", listing.investmentForm, language),
          ],
        ] as Row[])
      : []),
    ...(listing.investmentYears !== null
      ? ([[t("listing.facts.investmentYears"), listing.investmentYears]] as Row[])
      : []),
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
            governorate && governorate !== area ? governorate : null,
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
          <h1 className="gis-h1 text-ink">{title}</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t("listing.number", { value: listing.id.slice(-6) })} ·{" "}
            {t("listing.published", { value: formatDate(listing.publishedAt, language) })}
            {listing.status === "under_offer" && ` · ${t("listing.underOffer")}`}
          </p>
        </div>
        <ShareButton title={title} />
        <div className="flex w-full flex-wrap items-center gap-2 text-sm">
          {[
            catalogLabel("deal_type", listing.dealType, language),
            catalogLabel("offer_method", listing.offerMethod, language),
            catalogLabel("availability", listing.availability, language),
          ].map((tag) => (
            <span
              key={tag}
              className="rounded-[2px] border border-primary/25 bg-primary-subtle px-2.5 py-0.5 font-bold text-primary-strong"
            >
              {tag}
            </span>
          ))}
          <span className="ms-2 flex items-center gap-1.5" data-testid="owner">
            <span
              className="size-3 rounded-[2px]"
              style={{ background: catalogColor("owner_kind", listing.owner.kind) }}
              aria-hidden
            />
            <span className="text-ink-muted">{t("listing.owner")}:</span>
            <span className="font-bold text-ink">
              {listing.owner.name
                ? localized(listing.owner.name, language)
                : listing.owner.kind === "private"
                  ? t("listing.privateOwner")
                  : catalogLabel("owner_kind", listing.owner.kind, language)}
            </span>
          </span>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <ListingGallery listing={listing} />
          <div className="lg:hidden">
            <Contact listing={listing} />
          </div>
          <Facts title={t("listing.facts.title")} rows={general} />
          <Facts title={t("listing.legal.title")} rows={legal} />
          <section className="rounded-[4px] border border-line bg-surface-elevated p-4 shadow-sm dark:shadow-none">
            <h2 className="gis-h3 mb-2 text-ink">{t("listing.description")}</h2>
            <p className="gis-body whitespace-pre-line text-ink-body">
              {localized(listing.description, language)}
            </p>
            {listing.amenities.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {listing.amenities.map((code) => (
                  <li
                    key={code}
                    className="rounded-[2px] border border-line bg-surface px-2.5 py-1 text-sm font-medium text-ink-body"
                  >
                    {catalogLabel("amenity", code, language)}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {listing.terms && (
            <section className="rounded-[4px] border border-line bg-surface-elevated p-4 shadow-sm dark:shadow-none">
              <h2 className="gis-h3 mb-2 text-ink">{t("listing.terms")}</h2>
              <p className="gis-body whitespace-pre-line text-ink-body">
                {localized(listing.terms, language)}
              </p>
            </section>
          )}
          <section className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <h2 className="gis-h3 text-ink">{t("listing.location")}</h2>
              <Link
                to={{
                  pathname: "/",
                  hash: hashFromView(16, ...(listing.location.coordinates as [number, number])),
                }}
                state={{ selected: listing.id }}
                className="ms-auto text-sm font-bold text-link hover:text-primary-hover"
              >
                {t("listing.openFullMap")}
              </Link>
            </div>
            <LocationMap listing={listing} />
            <p className="text-sm text-ink-muted">
              {listing.locationPrecision === "approximate"
                ? t("listing.locationApproximate")
                : parcel?.approximate
                  ? t("listing.parcelApproximate")
                  : t("listing.locationExact")}
            </p>
          </section>
          <Nearby listing={listing} />
        </div>
        <aside className="hidden lg:block">
          <Contact listing={listing} />
        </aside>
      </div>
    </article>
  );
}
