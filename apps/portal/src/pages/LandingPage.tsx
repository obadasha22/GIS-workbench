import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { usePortalSession } from "../data/session";

export default function LandingPage() {
  const { t } = useTranslation();
  const { user, status } = usePortalSession();

  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-2xl text-center">
        {/* Project Basemap Visual */}
        <div className="mx-auto mb-8 overflow-hidden rounded-2xl border border-line bg-surface-elevated shadow-sm sm:max-w-md">
          <svg
            viewBox="0 0 400 240"
            className="h-48 w-full bg-surface text-ink-muted/30"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            {/* Grid pattern / Cadastral background */}
            <defs>
              <pattern id="street-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path
                  d="M 40 0 L 0 0 0 40"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="0.5"
                  strokeOpacity="0.3"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#street-grid)" />

            {/* Cadastral parcels */}
            <rect
              x="35"
              y="30"
              width="45"
              height="35"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />
            <rect
              x="85"
              y="30"
              width="40"
              height="35"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />
            <rect
              x="130"
              y="30"
              width="55"
              height="35"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />
            <rect
              x="35"
              y="70"
              width="70"
              height="45"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />
            <rect
              x="110"
              y="70"
              width="75"
              height="45"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />

            <rect
              x="220"
              y="45"
              width="60"
              height="40"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />
            <rect
              x="285"
              y="45"
              width="75"
              height="40"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />
            <rect
              x="220"
              y="90"
              width="80"
              height="50"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />
            <rect
              x="305"
              y="90"
              width="55"
              height="50"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />

            <rect
              x="60"
              y="145"
              width="85"
              height="40"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />
            <rect
              x="150"
              y="145"
              width="75"
              height="40"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />
            <rect
              x="250"
              y="160"
              width="90"
              height="45"
              rx="2"
              className="fill-surface-elevated stroke-line"
              strokeWidth="1"
            />

            {/* Barada river ribbon */}
            <path
              d="M0 135 C90 125, 140 145, 200 130 C270 115, 330 135, 400 120"
              stroke="#0284c7"
              strokeWidth="5"
              strokeOpacity="0.45"
              strokeLinecap="round"
            />

            {/* Primary thoroughfares / Streets */}
            <line
              x1="20"
              y1="20"
              x2="20"
              y2="220"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeOpacity="0.6"
            />
            <line
              x1="195"
              y1="15"
              x2="195"
              y2="225"
              stroke="currentColor"
              strokeWidth="3"
              strokeOpacity="0.7"
            />
            <line
              x1="375"
              y1="20"
              x2="375"
              y2="220"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeOpacity="0.6"
            />
            <line
              x1="10"
              y1="125"
              x2="390"
              y2="125"
              stroke="currentColor"
              strokeWidth="2"
              strokeOpacity="0.5"
            />
            <line
              x1="15"
              y1="195"
              x2="385"
              y2="195"
              stroke="currentColor"
              strokeWidth="2"
              strokeOpacity="0.5"
            />

            {/* Active focal marker */}
            <circle cx="155" cy="85" r="5" className="fill-primary" />
            <circle
              cx="155"
              cy="85"
              r="10"
              className="stroke-primary"
              strokeWidth="1.5"
              strokeDasharray="3 2"
            />
          </svg>
          <div className="border-t border-line px-3 py-1.5 text-center text-[11px] text-ink-muted">
            {t("landing.closedPilotNotice")}
          </div>
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          {t("app.name")}
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-base text-ink-muted leading-relaxed sm:text-lg">
          {t("landing.subtitle")}
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          {status === "authenticated" && user?.status === "active" ? (
            <Link
              to="/"
              className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-primary/90"
            >
              {t("landing.enterPortal")}
            </Link>
          ) : status === "pending" || status === "blocked" ? (
            // Signed in, not approved yet: the account page, not another sign-in.
            <Link
              to="/pending"
              className="rounded-full bg-primary px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-primary/90"
            >
              {t("pending.checkStatus")}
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

        <p className="mt-12 text-xs text-ink-faint">{t("landing.closedPilotNotice")}</p>
      </div>
    </div>
  );
}
