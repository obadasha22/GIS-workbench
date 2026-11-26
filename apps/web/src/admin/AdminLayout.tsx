import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation } from "react-router";
import {
  ClipboardCheck,
  Tags,
  Settings,
  LayoutDashboard,
  LandPlot,
  Layers,
  Globe,
  LogOut,
  Mail,
  Map,
  MapPinned,
  Megaphone,
  PhoneCall,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import type { AccessLevel } from "@damascus/shared";
import { devUsers, SessionProvider, useCan, useSession } from "./session";
import { entriesFor, MENU_GROUPS, pageLevel, type AdminPage } from "./pages";
import { useAdminPrefs, type AdminPrefs, type MenuEntry } from "./prefs";
import { API_MODE } from "../lib/auth";

const icons: Record<MenuEntry, typeof Megaphone> = {
  map: Map,
  layers: Layers,
  listings: Megaphone,
  parcels: LandPlot,
  areas: MapPinned,
  review: ClipboardCheck,
  interested: PhoneCall,
  requests: UserCheck,
  invitations: Mail,
  access: ShieldCheck,
  users: Users,
  categories: Tags,
  settings: Settings,
};

export default function AdminLayout() {
  return (
    <SessionProvider>
      <AdminFrame />
    </SessionProvider>
  );
}

function AdminFrame() {
  const { t } = useTranslation();
  const { user, loading, signOut } = useSession();
  const location = useLocation();
  const [prefs] = useAdminPrefs(user?.id);
  const current = location.pathname.split("/")[2] ?? "";
  const menu = arrangeMenu(entriesFor(user), prefs, current);

  useEffect(() => {
    const segment = location.pathname.split("/")[2];
    if (segment && segment in icons && segment !== "map") {
      document.title = `${t(`admin.nav.${segment}`)} — ${t("shortName")}`;
    } else {
      document.title = t("admin.title");
    }
  }, [location.pathname, t]);

  // Every page opens at its top: the content column keeps its scroll between pages. On phones
  // the menu is a row that scrolls sideways, so the current page's entry is brought into view.
  const nav = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
    nav.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [location.pathname]);

  // The team map fills the column beside the menu instead of scrolling with the page.
  const mapPage = location.pathname === "/admin/map";
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex shrink-0 items-center gap-2 rounded-[4px] px-3 py-2 text-sm transition-colors ${
      isActive
        ? "border-s-2 border-primary bg-primary-subtle text-primary-strong font-bold"
        : "font-medium text-ink-body hover:bg-surface hover:text-ink"
    }`;

  return (
    <div
      className={`flex min-h-full flex-col md:h-full md:flex-row ${mapPage ? "gis-map-frame" : ""}`}
    >
      <nav
        ref={nav}
        aria-label={t("admin.title")}
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-surface-elevated p-2.5 md:w-60 md:flex-col md:overflow-x-hidden md:overflow-y-auto md:border-b-0 md:border-e"
      >
        <span className="hidden px-3 pb-1.5 pt-1 text-sm font-bold text-ink md:block">
          {t("admin.title")}
        </span>
        {user && (
          <span
            data-testid="signed-in-as"
            className="hidden shrink-0 truncate px-3 pb-2 text-sm font-medium text-ink-muted md:block"
          >
            {t("admin.signedInAs", {
              name: user.displayName,
              role: user.role ? t(`admin.roles.${user.role}`) : "",
            })}
          </span>
        )}
        <NavLink to="/admin" end className={link}>
          <LayoutDashboard className="size-4 shrink-0" aria-hidden="true" />
          {t("admin.nav.home")}
        </NavLink>
        {/* The clients' app lives on the same origin; a plain link crosses over to it. */}
        <a
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-[4px] px-3 py-2 text-sm font-medium text-ink-body transition-colors hover:bg-surface hover:text-ink"
        >
          <Globe className="size-4 shrink-0" aria-hidden="true" />
          {t("admin.nav.clientMap")}
        </a>
        {/* Pinned entries first, then the groups; hidden ones only while open (home lists all). */}
        {menu.pinned.length > 0 && (
          <MenuGroup title={t("admin.menu.pinned")}>
            {menu.pinned.map((entry) => (
              <MenuLink key={entry} entry={entry} className={link} />
            ))}
          </MenuGroup>
        )}
        {menu.groups.map((group) => (
          <MenuGroup key={group.id} title={t(`admin.menu.groups.${group.id}`)}>
            {group.entries.map((entry) => (
              <MenuLink key={entry} entry={entry} className={link} />
            ))}
          </MenuGroup>
        ))}

        {API_MODE && user && (
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex shrink-0 items-center gap-2 rounded-[4px] px-3 py-2 text-sm font-medium text-ink-body hover:bg-surface hover:text-ink md:mt-2"
          >
            <LogOut className="size-4 shrink-0 gis-icon-rtl" aria-hidden="true" />
            {t("account.signOut")}
          </button>
        )}
        {import.meta.env.DEV && <DevRoleSwitcher />}
      </nav>
      <div
        ref={content}
        className={`relative min-w-0 flex-1 ${mapPage ? "min-h-0 overflow-hidden" : "md:overflow-y-auto"}`}
      >
        {loading ? null : user?.status === "active" && user.role !== "member" ? (
          <Outlet />
        ) : user?.status === "active" ? (
          <Notice>
            {t("admin.staffOnly")}{" "}
            <a href="/" className="font-bold text-link underline">
              {t("admin.toMembersApp")}
            </a>
          </Notice>
        ) : user ? (
          <Notice>{t("admin.notApproved")}</Notice>
        ) : (
          <Notice>
            {t("admin.signInPrompt")}{" "}
            <a href="/sign-in?next=/admin" className="font-bold text-link underline">
              {t("login.title")}
            </a>
          </Notice>
        )}
      </div>
    </div>
  );
}

/**
 * The menu for the entries a role opens: pinned ones in their own group, hidden ones left out
 * unless open now. Groups with nothing left are dropped.
 */
export function arrangeMenu(entries: MenuEntry[], prefs: AdminPrefs, current: string) {
  const shown = (entry: MenuEntry) => !prefs.hidden.includes(entry) || entry === current;
  const pinned = prefs.pinned.filter((entry) => entries.includes(entry) && shown(entry));
  const groups = MENU_GROUPS.map((group) => ({
    id: group.id,
    entries: group.entries.filter(
      (entry) => entries.includes(entry) && shown(entry) && !pinned.includes(entry),
    ),
  })).filter((group) => group.entries.length > 0);
  return { pinned, groups };
}

function MenuGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="contents md:block md:pt-2.5">
      <span className="hidden px-3 pb-1 text-sm font-bold text-ink-muted md:block">{title}</span>
      {children}
    </div>
  );
}

function MenuLink({
  entry,
  className,
}: {
  entry: MenuEntry;
  className: (state: { isActive: boolean }) => string;
}) {
  const { t } = useTranslation();
  const Icon = icons[entry];
  return (
    <NavLink to={`/admin/${entry}`} className={className}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {t(`admin.nav.${entry}`)}
    </NavLink>
  );
}

/** Development only: act as a sample user of each role until sign-in exists. */
function DevRoleSwitcher() {
  const { t } = useTranslation();
  const { user, data, switchUser, changed } = useSession();
  return (
    <div className="ms-auto flex shrink-0 items-center gap-1.5 md:ms-0 md:mt-auto md:flex-col md:items-stretch md:gap-2 md:border-t md:border-line md:px-1 md:pt-3">
      <label className="flex items-center gap-1.5 text-sm font-medium text-ink-muted md:flex-col md:items-stretch">
        <span className="max-md:sr-only">{t("admin.devRole")}</span>
        <select
          data-testid="dev-role"
          value={user?.id ?? ""}
          onChange={(event) => switchUser(event.target.value)}
          className="rounded-[4px] border border-line-strong bg-surface-sunken px-2.5 py-1.5 text-sm font-medium text-ink"
        >
          {devUsers.map((u) => (
            <option key={u.id} value={u.id}>
              {t(`admin.roles.${u.role}`)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        title={t("admin.resetSample")}
        onClick={() => {
          if (!confirm(t("admin.resetConfirm"))) return;
          data.reset?.();
          changed();
        }}
        className="flex items-center justify-center gap-1.5 rounded-[4px] px-2 py-1.5 text-sm font-medium text-ink-muted hover:bg-surface hover:text-ink"
      >
        <RotateCcw className="size-4 shrink-0" aria-hidden="true" />
        <span className="max-md:sr-only">{t("admin.resetSample")}</span>
      </button>
      <span className="hidden text-sm leading-snug text-ink-muted md:block">
        {t("admin.devRoleHint")}
      </span>
    </div>
  );
}

/** Shows `page` only to roles its menu entry is shown to; the data layer checks again. */
/** For a page outside the menu's list, such as the map. */
export function RequireLevel({ level, children }: { level: AccessLevel; children: ReactNode }) {
  const { t } = useTranslation();
  return useCan(level) ? children : <Notice>{t("admin.noAccess")}</Notice>;
}

export function RequireAccess({ page, children }: { page: AdminPage; children: React.ReactNode }) {
  const { t } = useTranslation();
  return useCan(pageLevel(page)) ? children : <Notice>{t("admin.noAccess")}</Notice>;
}

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-4 rounded-[4px] border border-line-strong bg-surface-elevated p-4 text-base font-medium text-ink-body">
      {children}
    </p>
  );
}
