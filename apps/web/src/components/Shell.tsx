import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import { applyLocale, storedLocale, type Locale } from "../i18n";

export default function Shell() {
  const { t } = useTranslation();

  function toggleLocale(): void {
    const next: Locale = storedLocale() === "ar" ? "en" : "ar";
    applyLocale(next);
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-white/70">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="size-6 rounded-full bg-primary" />
            <strong className="text-lg">{t("appName")}</strong>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted">{t("tools.localBadge")}</span>
            <button
              type="button"
              data-testid="lang-toggle"
              onClick={toggleLocale}
              className="rounded border border-line px-3 py-1.5 text-sm hover:bg-surface"
            >
              {t("language.switch")}
            </button>
          </div>
        </div>
      </header>
      <main className="w-full flex-1 px-3 py-4 sm:px-5">
        <Outlet />
      </main>
      <footer className="border-t border-line py-4">
        <p className="mx-auto w-full max-w-5xl px-4 text-sm text-muted">{t("tagline")}</p>
      </footer>
    </div>
  );
}
