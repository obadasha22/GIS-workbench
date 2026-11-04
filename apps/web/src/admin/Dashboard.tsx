import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { hasAccess, type Dashboard as Counts } from "@damascus/shared";
import { API_MODE } from "../lib/auth";
import { useFormat } from "./format";
import { useLoad, useSession } from "./session";

/** /admin: one card per action that waits, and nothing else. Zero counts stay off the page. */
export default function Dashboard() {
  const { t } = useTranslation();
  const { user } = useSession();
  const format = useFormat();
  const { data } = useLoad((back) => back.dashboard(), []);
  if (!user) return null;
  const cards: { key: keyof Counts; to: string }[] = [
    { key: "joinRequests", to: "/admin/requests" },
    {
      key: "listingsInReview",
      to: hasAccess(user, "supervisor") ? "/admin/review" : "/admin/listings",
    },
    { key: "invitationsAwaiting", to: "/admin/invitations" },
    { key: "offersClosingSoon", to: "/admin/listings" },
    { key: "interestedOpen", to: "/admin/interested" },
    { key: "pendingAccounts", to: "/admin/users" },
  ];
  const waiting = cards.filter((card) => (data?.[card.key] ?? 0) > 0);
  return (
    <section className="mx-auto max-w-4xl p-4 md:p-6">
      <h1 className="text-lg font-bold text-ink">
        {t("admin.home.welcome", { name: t(`admin.roles.${user.role}`) })}
      </h1>
      {/* Sample mode only: on the API the data is real and shared. */}
      {!API_MODE && <p className="mt-1 text-sm text-ink-muted">{t("admin.sampleData")}</p>}
      {!data ? (
        <p className="mt-4 text-sm text-ink-muted">{t("admin.loading")}</p>
      ) : waiting.length === 0 ? (
        <p className="mt-4 rounded-xl border border-line bg-surface-elevated p-4 text-sm text-ink-muted">
          {t("admin.home.nothingWaiting")}
        </p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {waiting.map((card) => (
            <Link
              key={card.key}
              to={card.to}
              className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-elevated p-4 transition-colors hover:border-primary"
            >
              <span className="text-sm text-ink">{t(`admin.home.${card.key}`)}</span>
              <span className="text-2xl font-bold text-primary ltr-nums">
                {format.number(data[card.key])}
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
