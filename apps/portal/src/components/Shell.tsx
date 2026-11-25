import { useCatalog } from "../lib/catalog";
import { applyTheme, BrandMark, Header, storedTheme, type Theme } from "@damascus/ui";
import { Languages, LogOut, Moon, Sun, User as UserIcon } from "lucide-react";
import { useState } from "react";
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
  const [theme, setTheme] = useState<Theme>(storedTheme);
  const next: Locale = i18n.language === "ar" ? "en" : "ar";
  const nextTheme: Theme = theme === "dark" ? "light" : "dark";
  const themeLabel = t(nextTheme === "dark" ? "theme.dark" : "theme.light");

  const toggleTheme = () => {
    applyTheme(nextTheme);
    setTheme(nextTheme);
  };

  return (
    <div className="portal-shell flex min-h-screen flex-col">
      <Header
        brand={
          <Link to="/" className="gis-header__brand min-w-0 shrink-0">
            <BrandMark name={t("app.name")} short={t("app.shortName")} />
          </Link>
        }
      >
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {user ? (
            <>
              <span className="hidden items-center gap-2 text-sm text-on-header md:flex">
                <UserIcon className="size-4 shrink-0" aria-hidden />
                <span className="max-w-36 truncate font-medium">
                  {user.displayName || user.email}
                </span>
                <span className="rounded-full border border-white/25 bg-white/12 px-2.5 py-0.5 text-sm font-bold text-on-header">
                  {/* No role until the team approves the account. */}
                  {user.role
                    ? t(`roles.${user.role}`)
                    : t(user.status === "pending" ? "pending.title" : "pending.blockedTitle")}
                </span>
              </span>

              {user.status === "active" && user.role && BACK_OFFICE_ROLES.includes(user.role) && (
                <a href="/admin" className="gis-header__action whitespace-nowrap">
                  {t("nav.backOffice")}
                </a>
              )}

              <button
                type="button"
                onClick={() => void signOut()}
                className="gis-header__action gis-header__action--compact"
                title={t("account.signOut")}
                aria-label={t("account.signOut")}
              >
                <LogOut className="size-4 gis-icon-rtl" aria-hidden />
                <span className="hidden sm:inline">{t("account.signOut")}</span>
              </button>
            </>
          ) : (
            <Link to="/sign-in" className="gis-header__action whitespace-nowrap">
              {t("landing.signIn")}
            </Link>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="gis-header__action gis-header__action--icon"
            title={themeLabel}
            aria-label={themeLabel}
            aria-pressed={theme === "dark"}
            data-testid="theme-toggle"
          >
            {theme === "dark" ? (
              <Sun className="size-4" aria-hidden />
            ) : (
              <Moon className="size-4" aria-hidden />
            )}
          </button>

          <button
            type="button"
            onClick={() => applyLocale(next)}
            className="gis-header__action whitespace-nowrap"
            lang={next}
          >
            <Languages className="hidden size-4 min-[390px]:inline sm:inline" aria-hidden />
            <span>{t("app.switchLanguage")}</span>
          </button>
        </div>
      </Header>
      <main className="portal-main flex min-h-0 flex-1 flex-col">
        <Outlet key={catalog.version} />
      </main>
    </div>
  );
}
