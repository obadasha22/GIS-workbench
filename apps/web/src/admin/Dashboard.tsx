import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { hasAccess } from "@damascus/shared";
import { API_MODE } from "../lib/auth";
import { useFormat } from "./format";
import { useLoad, useSession } from "./session";

/** /admin: what waits for this user, by page their role opens. */
export default function Dashboard() {
  const { t } = useTranslation();
  const { user } = useSession();
  const format = useFormat();
  const { data } = useLoad(async (back) => {
    const listings = await back.listings();
    const staff = user && hasAccess(user, "staff_read");
    return {
      drafts: listings.filter((l) => l.status === "draft").length,
      listingsInReview: listings.filter((l) => l.status === "in_review").length,
      listings: listings.length,
      parcels: staff ? (await back.parcels()).length : null,
    };
  }, []);
  if (!user) return null;
  const cards = [
    { to: "/admin/listings", label: t("admin.home.listings"), value: data?.listings },
    { to: "/admin/listings", label: t("admin.home.drafts"), value: data?.drafts },
    {
      to: hasAccess(user, "supervisor") ? "/admin/review" : "/admin/listings",
      label: t("admin.home.inReview"),
      value: data?.listingsInReview,
    },
    ...(data?.parcels != null
      ? [{ to: "/admin/parcels", label: t("admin.home.parcels"), value: data.parcels }]
      : []),
  ];
  return (
    <section className="mx-auto max-w-4xl p-4 md:p-6">
      <h1 className="text-lg font-bold text-ink">
        {t("admin.home.welcome", { name: t(`admin.roles.${user.role}`) })}
      </h1>
      {/* Sample mode only: on the API the data is real and shared. */}
      {!API_MODE && <p className="mt-1 text-sm text-ink-muted">{t("admin.sampleData")}</p>}
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map((card) => (
          <Link
            key={card.label}
            to={card.to}
            className="rounded-xl border border-line bg-surface-elevated p-4 transition-colors hover:border-primary"
          >
            <span className="block text-2xl font-bold text-ink">
              {card.value == null ? "…" : format.number(card.value)}
            </span>
            <span className="mt-1 block text-xs text-ink-muted">{card.label}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
