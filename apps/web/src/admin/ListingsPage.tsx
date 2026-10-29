import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Plus } from "lucide-react";
import { LISTING_STATUSES, type ListingStatus } from "@damascus/shared";
import { RequireAccess } from "./AdminLayout";
import { useFormat } from "./format";
import { useLoad } from "./session";
import { StatusBadge } from "./ui";

/** /admin/listings: the user's listings (all of them for staff), filtered by status. */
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
  const [status, setStatus] = useState<ListingStatus | "">("");
  const listings = useLoad((back) => back.listings(status || undefined), [status]).data;
  return (
    <section className="mx-auto max-w-4xl p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold text-ink">{t("admin.nav.listings")}</h1>
        <Link
          to="/admin/listings/new"
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white hover:bg-primary-strong"
        >
          <Plus className="size-4" aria-hidden="true" />
          {t("admin.listings.new")}
        </Link>
      </div>
      <label className="mt-4 flex items-center gap-2 text-xs text-ink-muted">
        {t("admin.listings.statusFilter")}
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as ListingStatus | "")}
          className="rounded-lg border border-line bg-surface-elevated px-2 py-1.5 text-sm text-ink"
        >
          <option value="">{t("admin.listings.allStatuses")}</option>
          {LISTING_STATUSES.map((code) => (
            <option key={code} value={code}>
              {t(`admin.status.${code}`)}
            </option>
          ))}
        </select>
      </label>
      <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface-elevated">
        {listings?.length === 0 && (
          <li className="p-4 text-sm text-ink-muted">{t("admin.listings.none")}</li>
        )}
        {listings?.map((listing) => (
          <li key={listing.id}>
            <Link
              to={`/admin/listings/${listing.id}`}
              className="flex items-center justify-between gap-3 p-3 hover:bg-surface"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-ink">
                  {listing.title.ar}
                </span>
                <span className="block text-xs text-ink-muted">
                  {format.label("listing_subtype", listing.subtype)} ·{" "}
                  {format.label("deal_type", listing.dealType)} ·{" "}
                  {listing.price
                    ? format.money(listing.price.amount, listing.price.currency)
                    : t("admin.listings.onRequest")}
                </span>
              </span>
              <StatusBadge status={listing.status} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
