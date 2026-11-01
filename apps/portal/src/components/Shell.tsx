import { useCatalog } from "../lib/catalog";
import { Languages, LogOut, MapPinned, User as UserIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, Outlet } from "react-router";
import { usePortalSession } from "../data/session";
import { applyLocale, type Locale } from "../i18n";

export default function Shell() {
  const { t, i18n } = useTranslation();
  const { user, signOut } = usePortalSession();
  // The pages read labels from the catalog store; a new catalog renders them again.
  const catalog = useCatalog();
  const next: Locale = i18n.language === "ar" ? "en" : "ar";
  return (
    <div className="portal-shell flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface-elevated px-4">
        <Link to="/" className="flex min-w-0 items-center gap-2 font-semibold text-ink">
          <MapPinned className="size-6 shrink-0 text-primary" aria-hidden />
          <span className="truncate sm:hidden">{t("app.shortName")}</span>
          <span className="hidden truncate sm:inline">{t("app.name")}</span>
        </Link>
        <span className="ms-auto" />
        {user ? (
          <div className="flex items-center gap-2 text-xs">
            <span className="hidden items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-ink sm:flex">
              <UserIcon className="size-3.5 text-ink-muted" aria-hidden />
              <span className="font-medium">{user.displayName || user.email}</span>
              <span className="rounded bg-surface-elevated px-1.5 py-0.5 text-[10px] text-primary">
                {t(`roles.${user.role}`)}
              </span>
            </span>

            <button
              type="button"
              onClick={() => void signOut()}
              className="flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-ink-muted hover:bg-surface hover:text-ink"
              title={t("account.signOut")}
            >
              <LogOut className="size-3.5" aria-hidden />
              <span className="hidden sm:inline">{t("account.signOut")}</span>
            </button>
          </div>
        ) : (
          <Link
            to="/sign-in"
            className="rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface"
          >
            {t("landing.signIn")}
          </Link>
        )}
        <button
          type="button"
          onClick={() => applyLocale(next)}
          className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm hover:bg-surface"
          lang={next}
        >
          <Languages className="size-4" aria-hidden />
          {t("app.switchLanguage")}
        </button>
      </header>
      <main className="portal-main flex min-h-0 flex-1 flex-col">
        <Outlet key={catalog.version} />
      </main>
    </div>
  );
}
