import { Languages, MapPinned } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, Outlet } from "react-router";
import { applyLocale, type Locale } from "../i18n";

export default function Shell() {
  const { t, i18n } = useTranslation();
  const next: Locale = i18n.language === "ar" ? "en" : "ar";
  return (
    <div className="portal-shell flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface-elevated px-4">
        <Link to="/" className="flex min-w-0 items-center gap-2 font-semibold text-ink">
          <MapPinned className="size-6 shrink-0 text-primary" aria-hidden />
          <span className="truncate">{t("app.name")}</span>
        </Link>
        <span className="ms-auto" />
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
        <Outlet />
      </main>
    </div>
  );
}
