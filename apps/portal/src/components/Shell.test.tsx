import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeAll, describe, expect, it } from "vitest";
import { PortalSessionProvider } from "../data/session";
import LandingPage from "../pages/LandingPage";
import Shell from "./Shell";

beforeAll(async () => {
  await import("../i18n");
});

describe("Portal Shell & LandingPage (Brandkit v1.0)", () => {
  it("renders Summit Navy header with BrandMark, theme toggle, and accessible labels", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/"]}>
        <PortalSessionProvider>
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<LandingPage />} />
            </Route>
          </Routes>
        </PortalSessionProvider>
      </MemoryRouter>,
    );

    expect(html).toContain("gis-header");
    expect(html).toContain("gis-header__logo-img");
    expect(html).toContain('data-testid="theme-toggle"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain("الوضع الداكن");
  });

  it("renders official stacked light & on-dark logos, .gis-display headline, .gis-body subtitle, and on-primary CTA on LandingPage", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/"]}>
        <PortalSessionProvider>
          <LandingPage />
        </PortalSessionProvider>
      </MemoryRouter>,
    );

    expect(html).toContain("gis-logo--stacked");
    expect(html).toContain("dark:hidden");
    expect(html).toContain("dark:inline-block");
    expect(html).toContain("gis-display");
    expect(html).toContain("gis-body");
    expect(html).toContain("bg-primary");
    expect(html).toContain("text-on-primary");
    expect(html).not.toContain("#0284c7");
    expect(html).not.toContain("text-white");
  });
});
