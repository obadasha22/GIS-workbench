import { useTranslation } from "react-i18next";
import { Outlet, useNavigate } from "react-router";
import { authClient } from "../lib/auth-client";
import { applyLocale, storedLocale, type Locale } from "../i18n";

export default function Shell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const session = authClient.useSession();

  function toggleLocale(): void {
    const next: Locale = storedLocale() === "ar" ? "en" : "ar";
    applyLocale(next);
  }

  async function handleSignOut(): Promise<void> {
    if (!window.dispatchEvent(new Event("gis-before-signout", { cancelable: true }))) return;
    await authClient.signOut();
    navigate("/login");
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
            {session.data?.user ? (
              <>
                <span data-testid="shell-user" className="text-sm text-muted">
                  {session.data.user.email}
                </span>
                <button
                  type="button"
                  data-testid="shell-signout"
                  onClick={() => {
                    void handleSignOut();
                  }}
                  className="rounded border border-line px-3 py-1.5 text-sm hover:bg-surface"
                >
                  {t("account.signOut")}
                </button>
              </>
            ) : null}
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
