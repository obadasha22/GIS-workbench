import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ImageOff, Plus, Search } from "lucide-react";
import { catalogCodes, LISTING_STATUSES, type ListingStatus } from "@damascus/shared";
import { useCatalog } from "../lib/catalog";
import { RequireAccess } from "./AdminLayout";
import { useFormat } from "./format";
import { MediaImage } from "./PhotoGallery";
import { useLoad } from "./session";
import { inputClass, StatusBadge } from "./ui";

/** /admin/listings: the user's listings (all of them for staff), with search and filters. */
export default function ListingsPage() {
  return (
    <RequireAccess page="listings">
      <ListingList />
    </RequireAccess>
  );
}

function ListingList() {
  const { t } = useTranslation();
  const format = useFormat();
  const catalog = useCatalog();
  const [status, setStatus] = useState<ListingStatus | "">("");
  const [category, setCategory] = useState("");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  // The search waits for a pause in typing, so each key press is not a request.
  useEffect(() => {
    const timer = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const loaded = useLoad(
    (back) => back.listings(status || undefined, { q, category: category || undefined }),
    [status, q, category],
  );
  const listings = loaded.data;
  const filtered = !!(status || q || category);
  const select =
    "rounded-[4px] border border-line bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none";
  return (
    <section className="mx-auto max-w-4xl p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-ink">{t("admin.nav.listings")}</h1>
        <Link
          to="/admin/listings/new"
          className="inline-flex items-center gap-1.5 rounded-[4px] bg-primary px-3.5 py-2 text-[15px] font-bold text-on-primary transition-colors hover:bg-primary-hover"
        >
          <Plus className="size-4" aria-hidden="true" />
          {t("admin.listings.new")}
        </Link>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-56">
          <span className="sr-only">{t("admin.listings.search")}</span>
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={t("admin.listings.search")}
            maxLength={100}
            className={`${inputClass} ps-9`}
          />
        </label>
        <label className="flex items-center gap-1.5 text-sm text-ink-muted">
          <span className="sr-only">{t("admin.listings.categoryFilter")}</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={select}>
            <option value="">{t("admin.listings.allCategories")}</option>
            {catalogCodes(catalog, "listing_category").map((code) => (
              <option key={code} value={code}>
                {format.label("listing_category", code)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-sm text-ink-muted">
          <span className="sr-only">{t("admin.listings.statusFilter")}</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as ListingStatus | "")}
            className={select}
          >
            <option value="">{t("admin.listings.allStatuses")}</option>
            {LISTING_STATUSES.map((code) => (
              <option key={code} value={code}>
                {t(`admin.status.${code}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ul className="mt-3 divide-y divide-line rounded-[4px] border border-line bg-surface-elevated">
        {loaded.error ? (
          <li className="p-4 text-base text-danger">{t(`admin.errors.${loaded.error}`)}</li>
        ) : (
          !listings && <li className="p-4 text-base text-ink-muted">{t("admin.loading")}</li>
        )}
        {listings?.length === 0 && (
          <li className="p-4 text-base text-ink-muted">
            {t(filtered ? "admin.listings.noMatch" : "admin.listings.none")}
          </li>
        )}
        {listings?.map((listing) => {
          return (
            <li key={listing.id}>
              <Link
                to={`/admin/listings/${listing.id}`}
                className="flex items-center gap-3 p-3.5 transition-colors hover:bg-surface"
              >
                <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[4px] bg-surface">
                  {listing.cover ? (
                    <MediaImage key={listing.cover.id} media={listing.cover} />
                  ) : (
                    <ImageOff
                      className="size-5 text-ink-muted"
                      aria-label={t("admin.photos.none")}
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-bold text-ink">
                    {listing.title.ar}
                  </span>
                  <span className="block truncate text-sm font-medium text-ink-muted">
                    {format.label("listing_subtype", listing.subtype)} ·{" "}
                    {format.label("deal_type", listing.dealType)} ·{" "}
                    <span className="ltr-nums">
                      {listing.price
                        ? format.money(listing.price.amount, listing.price.currency)
                        : t("admin.listings.onRequest")}
                    </span>
                  </span>
                </span>
                <StatusBadge status={listing.status} />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
