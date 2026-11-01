import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import { Globe, Sun, Moon } from "lucide-react";
import { applyLocale, storedLocale, type Locale } from "../i18n";
import { applyTheme, storedTheme } from "../lib/theme";
import { HeaderSlot } from "./header-slot";

export default function Shell() {
  const { t } = useTranslation();
  const [isDark, setIsDark] = useState(() => storedTheme() === "dark");
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);

  function toggleLocale(): void {
    const next: Locale = storedLocale() === "ar" ? "en" : "ar";
    applyLocale(next);
  }

  function toggleTheme(): void {
    const next = !isDark;
    setIsDark(next);
    applyTheme(next ? "dark" : "light");
  }

  return (
    <div className="gis-shell relative min-h-screen w-full md:h-screen md:w-screen md:overflow-hidden bg-surface flex flex-col">
      {/* Top Glass Header Bar; a printed page has its own (see MapWorkspace) */}
      <header className="gis-no-print glass-panel relative z-40 flex h-12 w-full shrink-0 items-center justify-between border-b border-line px-3 md:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            aria-hidden="true"
            className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-white shadow-sm shadow-primary/30"
          >
            <span className="font-bold text-xs tracking-tight">أ</span>
          </div>
          {/* Truncated beside the buttons; below 360px only the logo is left. */}
          <div className="block min-w-0 max-[359px]:hidden">
            <span className="block truncate text-xs md:text-sm font-bold text-ink leading-tight">
              {t("appName")}
            </span>
            <span className="hidden lg:inline-block text-[10px] text-ink-muted">
              {t("tools.workspaceBadge")}
            </span>
          </div>
        </div>

        {/* Page controls, such as the map's place search */}
        {/* On phones the slot is only the search button; wider screens centre the search field. */}
        <div
          ref={setSlot}
          className="flex max-md:size-8 max-md:shrink-0 justify-end md:min-w-0 md:flex-1 md:justify-center md:px-2"
        />

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={toggleTheme}
            title={t(isDark ? "theme.light" : "theme.dark")}
            aria-label={t(isDark ? "theme.light" : "theme.dark")}
            className="flex size-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-elevated hover:text-ink transition-colors"
          >
            {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>

          <button
            type="button"
            data-testid="lang-toggle"
            onClick={toggleLocale}
            title={t("language.switch")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-elevated px-2.5 py-1 text-xs font-medium text-ink hover:bg-surface transition-colors active:scale-95 shadow-xs max-md:h-8"
          >
            <Globe className="size-3.5 text-primary" />
            <span>{t("language.short")}</span>
          </button>
        </div>
      </header>

      {/* Main Workspace / Route Container */}
      <main className="gis-shell-main relative flex-1 md:overflow-hidden">
        <HeaderSlot.Provider value={slot}>
          <Outlet />
        </HeaderSlot.Provider>
      </main>
    </div>
  );
}
