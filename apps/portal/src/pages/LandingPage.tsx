import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Building2, Compass, Lock, MapPinned, ShieldCheck } from "lucide-react";
import { usePortalSession } from "../data/session";

export default function LandingPage() {
  const { t } = useTranslation();
  const { user, status } = usePortalSession();

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-3xl text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary-subtle text-primary shadow-sm">
          <MapPinned className="size-8" aria-hidden />
        </div>

        <h1 className="mt-6 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          {t("landing.title")}
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-base text-ink-muted sm:text-lg">
          {t("landing.subtitle")}
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          {status === "authenticated" && user?.status === "active" ? (
            <Link
              to="/search"
              className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-primary/90"
            >
              {t("landing.enterPortal")}
            </Link>
          ) : (
            <>
              <Link
                to="/sign-in"
                className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-primary/90"
              >
                {t("landing.signIn")}
              </Link>
              <Link
                to="/request-access"
                className="rounded-full border border-line bg-surface-elevated px-6 py-3 text-sm font-semibold text-ink hover:bg-surface"
              >
                {t("landing.requestAccess")}
              </Link>
            </>
          )}
        </div>

        <div className="mt-16 grid grid-cols-1 gap-6 text-start sm:grid-cols-3">
          <div className="rounded-2xl border border-line bg-surface-elevated p-5 shadow-sm">
            <div className="flex size-9 items-center justify-center rounded-xl bg-surface text-primary">
              <Lock className="size-5" aria-hidden />
            </div>
            <h2 className="mt-3 text-sm font-bold text-ink">{t("landing.pillarClosedTitle")}</h2>
            <p className="mt-1.5 text-xs text-ink-muted leading-relaxed">
              {t("landing.pillarClosedText")}
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-surface-elevated p-5 shadow-sm">
            <div className="flex size-9 items-center justify-center rounded-xl bg-surface text-primary">
              <Compass className="size-5" aria-hidden />
            </div>
            <h2 className="mt-3 text-sm font-bold text-ink">{t("landing.pillarGisTitle")}</h2>
            <p className="mt-1.5 text-xs text-ink-muted leading-relaxed">
              {t("landing.pillarGisText")}
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-surface-elevated p-5 shadow-sm">
            <div className="flex size-9 items-center justify-center rounded-xl bg-surface text-primary">
              <ShieldCheck className="size-5" aria-hidden />
            </div>
            <h2 className="mt-3 text-sm font-bold text-ink">{t("landing.pillarVerifiedTitle")}</h2>
            <p className="mt-1.5 text-xs text-ink-muted leading-relaxed">
              {t("landing.pillarVerifiedText")}
            </p>
          </div>
        </div>

        <p className="mt-12 text-xs text-ink-faint">
          {t("landing.closedPilotNotice")}
        </p>
      </div>
    </div>
  );
}
