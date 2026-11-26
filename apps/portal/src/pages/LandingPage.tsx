import { GisLogo } from "@damascus/ui";
import { BadgeCheck, MapPin, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { usePortalSession } from "../data/session";

const primaryCta =
  "gis-button-text inline-flex min-h-11 items-center justify-center rounded-[4px] bg-primary px-6 py-2.5 text-on-primary shadow-sm transition-colors hover:bg-primary-hover dark:shadow-none";
const secondaryCta =
  "gis-button-text inline-flex min-h-11 items-center justify-center rounded-[4px] border border-line-strong bg-surface-elevated px-6 py-2.5 text-ink transition-colors hover:border-primary hover:text-primary";

export default function LandingPage() {
  const { t } = useTranslation();
  const { user, status } = usePortalSession();

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:py-14">
      <div className="w-full max-w-4xl text-center">
        {/* Official stacked logo with clear space; switches cleanly between light and dark variants */}
        <div className="portal-landing-logo mx-auto mb-5 flex justify-center py-3">
          <span className="inline-block dark:hidden">
            <GisLogo variant="stacked" alt={t("app.name")} />
          </span>
          <span className="hidden dark:inline-block">
            <GisLogo variant="stacked" onDark alt={t("app.name")} />
          </span>
        </div>

        <h1 className="gis-display text-ink">{t("app.name")}</h1>
        <p className="gis-body mx-auto mt-3 max-w-2xl text-ink-body">{t("landing.subtitle")}</p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {status === "authenticated" && user?.status === "active" ? (
            <Link to="/" className={primaryCta}>
              {t("landing.enterPortal")}
            </Link>
          ) : status === "pending" || status === "blocked" ? (
            // Signed in, not approved yet: the account page, not another sign-in.
            <Link to="/pending" className={primaryCta}>
              {t("pending.checkStatus")}
            </Link>
          ) : (
            <>
              <Link to="/sign-in" className={primaryCta}>
                {t("landing.signIn")}
              </Link>
              <Link to="/request-access" className={secondaryCta}>
                {t("landing.requestAccess")}
              </Link>
            </>
          )}
        </div>

        {/* Cartographic cadastral visual in GIS Brandkit v1.0 colours (Navy, Teal Water, Land Green) */}
        <div className="mx-auto mt-10 max-w-xl overflow-hidden rounded-[4px] border border-line bg-surface-elevated shadow-sm dark:shadow-none">
          <svg
            viewBox="0 0 440 240"
            className="h-52 w-full bg-surface text-ink-muted/35 sm:h-56"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <defs>
              <pattern id="gis-street-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path
                  d="M 40 0 L 0 0 0 40"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="0.6"
                  strokeOpacity="0.32"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#gis-street-grid)" />

            {/* Subtle Qasioun ridge contours (Summit Navy #14305E / Ridge Blue #4A7BB7) */}
            <path
              d="M0 32 C95 16, 175 44, 275 26 C345 14, 395 28, 440 18"
              stroke="#4A7BB7"
              strokeWidth="1.25"
              strokeOpacity="0.32"
              strokeDasharray="4 4"
            />
            <path
              d="M0 54 C105 38, 185 64, 285 48 C355 36, 400 50, 440 42"
              stroke="#14305E"
              strokeWidth="1"
              strokeOpacity="0.22"
              strokeDasharray="3 4"
            />

            {/* Land Green (Ghouta & park zones: #76923A / #93AE4F) */}
            <rect
              x="28"
              y="154"
              width="72"
              height="52"
              rx="4"
              fill="#76923A"
              fillOpacity="0.16"
              stroke="#76923A"
              strokeOpacity="0.55"
              strokeWidth="1.2"
            />
            <rect
              x="336"
              y="26"
              width="78"
              height="44"
              rx="4"
              fill="#93AE4F"
              fillOpacity="0.18"
              stroke="#76923A"
              strokeOpacity="0.5"
              strokeWidth="1.2"
            />
            <rect
              x="292"
              y="162"
              width="98"
              height="46"
              rx="4"
              fill="#76923A"
              fillOpacity="0.14"
              stroke="#93AE4F"
              strokeOpacity="0.55"
              strokeWidth="1.2"
            />

            {/* Cadastral parcels (Mist / Dark Navy surface + Slate borders) */}
            <rect
              x="34"
              y="28"
              width="52"
              height="38"
              rx="3"
              className="fill-surface-elevated stroke-line-strong"
              strokeWidth="1"
            />
            <rect
              x="92"
              y="28"
              width="48"
              height="38"
              rx="3"
              className="fill-surface-elevated stroke-line-strong"
              strokeWidth="1"
            />
            <rect
              x="146"
              y="28"
              width="62"
              height="38"
              rx="3"
              className="fill-surface-elevated stroke-line-strong"
              strokeWidth="1"
            />
            <rect
              x="34"
              y="72"
              width="78"
              height="44"
              rx="3"
              className="fill-surface-elevated stroke-line-strong"
              strokeWidth="1"
            />
            {/* Highlighted active parcel (Teal Water #0E98A3 / #38AEB7) */}
            <rect
              x="118"
              y="72"
              width="90"
              height="44"
              rx="3"
              fill="#38AEB7"
              fillOpacity="0.18"
              stroke="#0E98A3"
              strokeWidth="1.75"
            />

            <rect
              x="240"
              y="40"
              width="86"
              height="42"
              rx="3"
              className="fill-surface-elevated stroke-line-strong"
              strokeWidth="1"
            />
            <rect
              x="240"
              y="88"
              width="86"
              height="44"
              rx="3"
              fill="#4A7BB7"
              fillOpacity="0.14"
              stroke="#4A7BB7"
              strokeWidth="1.4"
            />
            <rect
              x="332"
              y="88"
              width="76"
              height="44"
              rx="3"
              className="fill-surface-elevated stroke-line-strong"
              strokeWidth="1"
            />
            <rect
              x="110"
              y="156"
              width="94"
              height="44"
              rx="3"
              className="fill-surface-elevated stroke-line-strong"
              strokeWidth="1"
            />
            <rect
              x="212"
              y="156"
              width="72"
              height="44"
              rx="3"
              className="fill-surface-elevated stroke-line-strong"
              strokeWidth="1"
            />

            {/* Barada river ribbon in Brandkit Teal Water (#5CC3CB -> #38AEB7 -> #0E98A3) */}
            <path
              d="M0 140 C95 128, 152 152, 224 136 C298 118, 360 144, 440 128"
              stroke="#5CC3CB"
              strokeWidth="11"
              strokeOpacity="0.28"
              strokeLinecap="round"
            />
            <path
              d="M0 140 C95 128, 152 152, 224 136 C298 118, 360 144, 440 128"
              stroke="#38AEB7"
              strokeWidth="5.5"
              strokeOpacity="0.55"
              strokeLinecap="round"
            />
            <path
              d="M0 140 C95 128, 152 152, 224 136 C298 118, 360 144, 440 128"
              stroke="#0E98A3"
              strokeWidth="2.2"
              strokeOpacity="0.85"
              strokeLinecap="round"
            />

            {/* Primary avenues (Summit Navy / Slate) */}
            <line
              x1="224"
              y1="14"
              x2="224"
              y2="226"
              stroke="#14305E"
              strokeWidth="2.5"
              strokeOpacity="0.45"
            />
            <line
              x1="14"
              y1="126"
              x2="426"
              y2="126"
              stroke="#4A7BB7"
              strokeWidth="1.8"
              strokeOpacity="0.38"
            />
            <line
              x1="14"
              y1="210"
              x2="426"
              y2="210"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeOpacity="0.45"
            />

            {/* Active focal parcel marker */}
            <circle cx="163" cy="94" r="12" stroke="#0E98A3" strokeWidth="1.5" strokeDasharray="3 2" />
            <circle cx="163" cy="94" r="5.5" className="fill-primary" />
            {/* Secondary Ridge Blue reference pin */}
            <circle cx="283" cy="110" r="4.5" fill="#4A7BB7" />
          </svg>
          <div className="border-t border-line bg-surface-elevated px-4 py-2.5 text-center text-sm font-medium text-ink-muted">
            {t("landing.closedPilotNotice")}
          </div>
        </div>

        {/* Three Brandkit pillars (Navy, Teal, Green) */}
        <div className="mt-8 grid grid-cols-1 gap-4 text-start sm:grid-cols-3">
          <div className="rounded-[4px] border border-t-2 border-line border-t-gold bg-surface-elevated p-5 shadow-sm dark:shadow-none">
            <div className="mb-3 flex size-10 items-center justify-center rounded-[2px] bg-gold-subtle text-gold-ink">
              <ShieldCheck className="size-5" aria-hidden />
            </div>
            <h2 className="gis-h3 text-ink">{t("landing.pillarClosedTitle")}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-body">
              {t("landing.pillarClosedText")}
            </p>
          </div>

          <div className="rounded-[4px] border border-t-2 border-line border-t-primary bg-surface-elevated p-5 shadow-sm dark:shadow-none">
            <div className="mb-3 flex size-10 items-center justify-center rounded-[2px] bg-primary-subtle text-primary">
              <MapPin className="size-5" aria-hidden />
            </div>
            <h2 className="gis-h3 text-ink">{t("landing.pillarGisTitle")}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-body">
              {t("landing.pillarGisText")}
            </p>
          </div>

          <div className="rounded-[4px] border border-t-2 border-line border-t-ok bg-surface-elevated p-5 shadow-sm dark:shadow-none">
            <div className="mb-3 flex size-10 items-center justify-center rounded-[2px] bg-ok-subtle text-ok">
              <BadgeCheck className="size-5" aria-hidden />
            </div>
            <h2 className="gis-h3 text-ink">{t("landing.pillarVerifiedTitle")}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-body">
              {t("landing.pillarVerifiedText")}
            </p>
          </div>
        </div>

        <p className="mt-10 text-sm text-ink-muted">{t("landing.closedPilotNotice")}</p>
      </div>
    </div>
  );
}
