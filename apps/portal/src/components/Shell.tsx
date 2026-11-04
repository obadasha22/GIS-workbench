import { useCatalog } from "../lib/catalog";
import { BrandMark, Header } from "@damascus/ui";
import { Languages, LogOut, User as UserIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, Outlet } from "react-router";
import { STAFF_ROLES } from "@damascus/shared";
import { usePortalSession } from "../data/session";
import { applyLocale, type Locale } from "../i18n";

/** Staff and agents run the back office as well; a plain link, because it is the other app. */
const BACK_OFFICE_ROLES: readonly string[] = [...STAFF_ROLES, "agent"];

export default function Shell() {
  const { t, i18n } = useTranslation();
  const { user, signOut } = usePortalSession();
  // The pages read labels from the catalog store; a new catalog renders them again.
  const catalog = useCatalog();
  const next: Locale = i18n.language === "ar" ? "en" : "ar";
  return (
    <div className="portal-shell flex min-h-screen flex-col">
      <Header
        brand={
          <Link to="/" className="gis-header__brand min-w-0">
            <BrandMark name={t("app.name")} short={t("app.shortName")} />
          </Link>
        }
      >
        {user ? (
          <div className="flex items-center gap-2 text-xs">
            <span className="hidden items-center gap-1.5 sm:flex">
              <UserIcon className="size-3.5" aria-hidden />
              <span className="font-medium">{user.displayName || user.email}</span>
              <span className="rounded bg-gold-subtle px-1.5 py-0.5 text-[10px] font-semibold text-gold-ink">
                {/* No role until the team approves the account. */}
                {user.role
                  ? t(`roles.${user.role}`)
                  : t(user.status === "pending" ? "pending.title" : "pending.blockedTitle")}
              </span>
            </span>

            {user.status === "active" && user.role && BACK_OFFICE_ROLES.includes(user.role) && (
              <a href="/admin" className="gis-header__action font-semibold">
                {t("nav.backOffice")}
              </a>
            )}

            <button
              type="button"
              onClick={() => void signOut()}
              className="gis-header__action"
              title={t("account.signOut")}
            >
              <LogOut className="size-3.5" aria-hidden />
              <span className="hidden sm:inline">{t("account.signOut")}</span>
            </button>
          </div>
        ) : (
          <Link to="/sign-in" className="gis-header__action font-semibold">
            {t("landing.signIn")}
          </Link>
        )}
        <button
          type="button"
          onClick={() => applyLocale(next)}
          className="gis-header__action"
          lang={next}
        >
          <Languages className="size-4" aria-hidden />
          {t("app.switchLanguage")}
        </button>
      </Header>
      <main className="portal-main flex min-h-0 flex-1 flex-col">
        <Outlet key={catalog.version} />
      </main>
    </div>
  );
}
