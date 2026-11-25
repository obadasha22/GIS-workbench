import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import { Globe, Sun, Moon } from "lucide-react";
import { GisLogo } from "@damascus/ui";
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
      {/* Summit Navy Header Bar (identical #14305E in light & dark; 1px #2C3B55 bottom border in dark) */}
      <header className="gis-no-print relative z-40 flex min-h-[60px] w-full shrink-0 items-center justify-between gap-2 bg-header text-on-header border-b border-header-line px-3 md:px-4">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <GisLogo
            variant="horizontal"
            onDark
            alt={t("shortName")}
            className="h-9 sm:h-10 w-auto shrink-0"
          />
          <span
            aria-hidden="true"
            className="hidden sm:inline-block h-5 w-px shrink-0 bg-white/25"
          />
          {/* Truncated beside the controls; below 360px only the official horizontal logo stays visible. */}
          <div className="block min-w-0 max-[359px]:hidden">
            {t("appName").trim().toUpperCase() !== "GIS" && (
              <span className="block truncate text-sm sm:text-base font-bold text-on-header leading-tight">
                {t("appName")}
              </span>
            )}
            <span className="hidden lg:inline-block text-sm font-medium text-on-header/80 leading-tight">
              {t("tools.workspaceBadge")}
            </span>
          </div>
        </div>

        {/* Page controls, such as the map's place search */}
        {/* On phones the slot holds the search trigger button; wider screens centre the search field. */}
        <div
          ref={setSlot}
          className="flex max-md:size-9 max-md:shrink-0 justify-end md:min-w-0 md:flex-1 md:justify-center md:px-3"
        />

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            data-testid="theme-toggle"
            onClick={toggleTheme}
            title={t(isDark ? "theme.light" : "theme.dark")}
            aria-label={t(isDark ? "theme.light" : "theme.dark")}
            className="flex size-9 items-center justify-center rounded-full border border-white/25 text-on-header hover:bg-white/12 hover:border-white/45 transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>

          <button
            type="button"
            data-testid="lang-toggle"
            onClick={toggleLocale}
            title={t("language.switch")}
            className="gis-header__action"
          >
            <Globe className="size-4 shrink-0" />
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
