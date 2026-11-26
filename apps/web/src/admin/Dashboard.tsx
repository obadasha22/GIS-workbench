import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import {
  Eye,
  EyeOff,
  ImageOff,
  LandPlot,
  Mail,
  Map,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { hasAccess, type AccessLevel, type Dashboard as Counts } from "@damascus/shared";
import { API_MODE } from "../lib/auth";
import { useFormat } from "./format";
import { MediaImage } from "./PhotoGallery";
import { entriesFor } from "./pages";
import {
  DEFAULT_PREFS,
  HOME_SECTIONS,
  toggle,
  useAdminPrefs,
  type HomeSection,
  type MenuEntry,
} from "./prefs";
import { useLoad, useSession } from "./session";
import { StatusBadge } from "./ui";

const ACTIONS: { key: string; to: string; level: AccessLevel; icon: typeof Plus }[] = [
  { key: "newListing", to: "/admin/listings/new", level: "agent", icon: Plus },
  { key: "drawMap", to: "/admin/map", level: "editor", icon: Map },
  { key: "newParcel", to: "/admin/parcels", level: "editor", icon: LandPlot },
  { key: "invite", to: "/admin/invitations", level: "supervisor", icon: Mail },
  { key: "clientAccess", to: "/admin/access", level: "supervisor", icon: ShieldCheck },
];
const RECENT = 5;

/**
 * /admin: the day's work. Quick actions, what waits (zero counts stay off), the latest listings
 * with their covers, and a panel where each person shapes their own menu and home.
 */
export default function Dashboard() {
  const { t } = useTranslation();
  const { user } = useSession();
  const [prefs] = useAdminPrefs(user?.id);
  if (!user) return null;
  const on = (section: HomeSection) => !prefs.homeOff.includes(section);
  const actions = ACTIONS.filter((action) => hasAccess(user, action.level));
  return (
    <section className="mx-auto max-w-4xl space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">
          {t("admin.home.welcome", { name: t(`admin.roles.${user.role}`) })}
        </h1>
        {/* Sample mode only: on the API the data is real and shared. */}
        {!API_MODE && (
          <p className="mt-1 text-base font-medium text-ink-muted">{t("admin.sampleData")}</p>
        )}
      </div>
      {on("actions") && actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {actions.map(({ key, to, icon: Icon }, index) => (
            <Link
              key={key}
              to={to}
              className={`inline-flex items-center gap-1.5 rounded-[4px] px-3.5 py-2 text-[15px] font-bold transition-colors ${
                index === 0
                  ? "bg-primary text-on-primary hover:bg-primary-hover"
                  : "border border-line-strong bg-surface-elevated text-ink hover:border-primary"
              }`}
            >
              <Icon className="size-4" aria-hidden="true" />
              {t(`admin.home.actions.${key}`)}
            </Link>
          ))}
        </div>
      )}
      {on("waiting") && <Waiting />}
      {on("recent") && <Recent />}
      <Customize />
    </section>
  );
}

function Waiting() {
  const { t } = useTranslation();
  const { user } = useSession();
  const format = useFormat();
  const { data } = useLoad((back) => back.dashboard(), []);
  if (!user) return null;
  const cards: { key: keyof Counts; to: string }[] = [
    { key: "joinRequests", to: "/admin/requests" },
    {
      key: "listingsInReview",
      to: hasAccess(user, "supervisor") ? "/admin/review" : "/admin/listings",
    },
    { key: "invitationsAwaiting", to: "/admin/invitations" },
    { key: "offersClosingSoon", to: "/admin/listings" },
    { key: "interestedOpen", to: "/admin/interested" },
    { key: "pendingAccounts", to: "/admin/users" },
  ];
  const waiting = cards.filter((card) => (data?.[card.key] ?? 0) > 0);
  return (
    <HomeBlock title={t("admin.home.sections.waiting")}>
      {!data ? (
        <p className="text-base text-ink-muted">{t("admin.loading")}</p>
      ) : waiting.length === 0 ? (
        <p className="rounded-[4px] border border-line-strong bg-surface-elevated p-4 text-base text-ink-muted">
          {t("admin.home.nothingWaiting")}
        </p>
      ) : (
        <div className="grid gap-px overflow-hidden rounded-[4px] border border-line-strong bg-line sm:grid-cols-2 lg:grid-cols-3">
          {waiting.map((card) => (
            <Link
              key={card.key}
              to={card.to}
              className="flex items-center justify-between gap-3 bg-surface-elevated p-4 transition-colors hover:bg-surface"
            >
              <span className="text-base font-medium text-ink-body">
                {t(`admin.home.${card.key}`)}
              </span>
              <span className="text-2xl font-bold text-primary ltr-nums">
                {format.number(data[card.key])}
              </span>
            </Link>
          ))}
        </div>
      )}
    </HomeBlock>
  );
}

function Recent() {
  const { t } = useTranslation();
  const format = useFormat();
  const listings = useLoad((back) => back.listings(), []).data?.slice(0, RECENT);
  return (
    <HomeBlock
      title={t("admin.home.sections.recent")}
      more={{ to: "/admin/listings", label: t("admin.home.allListings") }}
    >
      {!listings ? (
        <p className="text-base text-ink-muted">{t("admin.loading")}</p>
      ) : listings.length === 0 ? (
        <p className="rounded-[4px] border border-line-strong bg-surface-elevated p-4 text-base text-ink-muted">
          {t("admin.listings.none")}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {listings.map((listing) => {
            return (
              <li key={listing.id}>
                <Link
                  to={`/admin/listings/${listing.id}`}
                  className="block overflow-hidden rounded-[4px] border border-line-strong bg-surface-elevated transition-colors hover:border-primary"
                >
                  <span className="relative flex aspect-[4/3] items-center justify-center bg-surface">
                    {listing.cover ? (
                      <MediaImage key={listing.cover.id} media={listing.cover} />
                    ) : (
                      <ImageOff className="size-5 text-ink-faint" aria-hidden="true" />
                    )}
                    <span className="absolute end-1.5 top-1.5">
                      <StatusBadge status={listing.status} />
                    </span>
                  </span>
                  <span className="block p-2.5">
                    <span className="block truncate text-sm font-bold text-ink">
                      {listing.title.ar}
                    </span>
                    <span className="block truncate text-sm font-medium text-ink-muted ltr-nums">
                      {listing.price
                        ? format.money(listing.price.amount, listing.price.currency)
                        : t("admin.listings.onRequest")}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </HomeBlock>
  );
}

/** Each person's own layout, kept in this browser: home sections, and pinned or hidden pages. */
function Customize() {
  const { t } = useTranslation();
  const { user } = useSession();
  const [prefs, update] = useAdminPrefs(user?.id);
  const entries = entriesFor(user);
  const button =
    "flex size-9 items-center justify-center rounded-[4px] text-ink-muted hover:bg-surface hover:text-ink";
  const pin = (entry: MenuEntry) => update((p) => ({ ...p, pinned: toggle(p.pinned, entry) }));
  const hide = (entry: MenuEntry) =>
    update((p) => ({
      ...p,
      hidden: toggle(p.hidden, entry),
      // A hidden page is not kept pinned.
      pinned: p.pinned.filter((e) => e !== entry),
    }));
  return (
    <details className="group rounded-[4px] border border-line-strong bg-surface-elevated">
      <summary className="flex cursor-pointer list-none items-center gap-2 p-4 text-base font-bold text-ink">
        <SlidersHorizontal className="size-4 text-primary" aria-hidden="true" />
        {t("admin.home.customize.title")}
      </summary>
      <div className="space-y-5 border-t border-line p-4">
        <fieldset>
          <legend className="text-sm font-bold text-ink-muted">
            {t("admin.home.customize.sections")}
          </legend>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
            {HOME_SECTIONS.map((section) => (
              <label
                key={section}
                className="flex items-center gap-2 text-base font-medium text-ink-body"
              >
                <input
                  type="checkbox"
                  checked={!prefs.homeOff.includes(section)}
                  onChange={() => update((p) => ({ ...p, homeOff: toggle(p.homeOff, section) }))}
                  className="size-4 accent-primary"
                />
                {t(`admin.home.sections.${section}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <p className="text-sm font-bold text-ink-muted">{t("admin.home.customize.menu")}</p>
          <p className="mt-0.5 text-sm text-ink-muted">{t("admin.home.customize.menuHint")}</p>
          <ul className="mt-2 divide-y divide-line rounded-[4px] border border-line-strong">
            {entries.map((entry) => {
              const pinned = prefs.pinned.includes(entry);
              const hidden = prefs.hidden.includes(entry);
              const pinLabel = t(`admin.home.customize.${pinned ? "unpin" : "pin"}`, {
                page: t(`admin.nav.${entry}`),
              });
              const hideLabel = t(`admin.home.customize.${hidden ? "show" : "hide"}`, {
                page: t(`admin.nav.${entry}`),
              });
              return (
                <li key={entry} className="flex items-center gap-2 px-3 py-1.5">
                  <Link
                    to={`/admin/${entry}`}
                    className={`min-w-0 flex-1 truncate text-base font-medium hover:text-primary ${
                      hidden ? "text-ink-disabled line-through" : "text-ink-body"
                    }`}
                  >
                    {t(`admin.nav.${entry}`)}
                  </Link>
                  <button
                    type="button"
                    title={pinLabel}
                    aria-label={pinLabel}
                    aria-pressed={pinned}
                    disabled={hidden}
                    onClick={() => pin(entry)}
                    className={`${button} disabled:opacity-30 ${pinned ? "text-primary" : ""}`}
                  >
                    {pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
                  </button>
                  <button
                    type="button"
                    title={hideLabel}
                    aria-label={hideLabel}
                    aria-pressed={hidden}
                    onClick={() => hide(entry)}
                    className={button}
                  >
                    {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <button
          type="button"
          onClick={() => update(() => DEFAULT_PREFS)}
          className="inline-flex items-center gap-1.5 rounded-[4px] px-2.5 py-1.5 text-sm font-medium text-ink-muted hover:bg-surface hover:text-ink"
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          {t("admin.home.customize.reset")}
        </button>
      </div>
    </details>
  );
}

function HomeBlock(props: {
  title: string;
  more?: { to: string; label: string };
  children: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-ink">{props.title}</h2>
        {props.more && (
          <Link to={props.more.to} className="text-sm font-bold text-link hover:underline">
            {props.more.label}
          </Link>
        )}
      </div>
      {props.children}
    </div>
  );
}
