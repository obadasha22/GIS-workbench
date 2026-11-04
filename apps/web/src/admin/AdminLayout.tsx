import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation } from "react-router";
import {
  ClipboardCheck,
  Tags,
  Settings,
  LayoutDashboard,
  LandPlot,
  Globe,
  LogOut,
  Mail,
  Map,
  MapPinned,
  Megaphone,
  PhoneCall,
  RotateCcw,
  UserCheck,
  Users,
} from "lucide-react";
import { hasAccess, type AccessLevel } from "@damascus/shared";
import { devUsers, SessionProvider, useCan, useSession } from "./session";
import { pageLevel, pagesFor, type AdminPage } from "./pages";
import { API_MODE } from "../lib/auth";

const icons: Record<AdminPage, typeof Megaphone> = {
  listings: Megaphone,
  parcels: LandPlot,
  areas: MapPinned,
  review: ClipboardCheck,
  interested: PhoneCall,
  requests: UserCheck,
  invitations: Mail,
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

  useEffect(() => {
    const segment = location.pathname.split("/")[2];
    if (segment && segment in icons) {
      document.title = `${t(`admin.nav.${segment}`)} — ${t("shortName")}`;
    } else {
      document.title = t("admin.title");
    }
  }, [location.pathname, t]);
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      isActive ? "bg-primary-subtle text-primary" : "text-ink-muted hover:bg-surface hover:text-ink"
    }`;

  return (
    <div className="flex min-h-full flex-col md:h-full md:flex-row">
      <nav
        aria-label={t("admin.title")}
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-surface-elevated p-2 md:w-56 md:flex-col md:overflow-visible md:border-b-0 md:border-e"
      >
        <span className="hidden px-3 pb-2 pt-1 text-xs font-bold text-ink-faint md:block">
          {t("admin.title")}
        </span>
        {user && (
          <span
            data-testid="signed-in-as"
            className="hidden truncate px-3 pb-2 text-xs text-ink-muted md:block"
          >
            {t("admin.signedInAs", {
              name: user.displayName,
              role: user.role ? t(`admin.roles.${user.role}`) : "",
            })}
          </span>
        )}
        <NavLink to="/admin" end className={link}>
          <LayoutDashboard className="size-4" aria-hidden="true" />
          {t("admin.nav.home")}
        </NavLink>
        {/* The clients' app lives on the same origin; a plain link crosses over to it. */}
        <a
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink"
        >
          <Globe className="size-4" aria-hidden="true" />
          {t("admin.nav.clientMap")}
        </a>
        {user && hasAccess(user, "staff_read") && (
          <NavLink to="/admin/map" className={link}>
            <Map className="size-4" aria-hidden="true" />
            {t("admin.nav.map")}
          </NavLink>
        )}
        {pagesFor(user).map((page) => {
          const Icon = icons[page];
          return (
            <NavLink key={page} to={`/admin/${page}`} className={link}>
              <Icon className="size-4" aria-hidden="true" />
              {t(`admin.nav.${page}`)}
            </NavLink>
          );
        })}

        {API_MODE && user && (
          <button
            type="button"
            onClick={() => void signOut()}
            className="flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-ink-muted hover:bg-surface hover:text-ink md:mt-2"
          >
            <LogOut className="size-4" aria-hidden="true" />
            {t("account.signOut")}
          </button>
        )}
        {import.meta.env.DEV && <DevRoleSwitcher />}
      </nav>
      <div className="min-w-0 flex-1 md:overflow-y-auto">
        {loading ? null : user?.status === "active" && user.role !== "member" ? (
          <Outlet />
        ) : user?.status === "active" ? (
          <Notice>
            {t("admin.staffOnly")}{" "}
            <a href="/" className="font-semibold text-primary underline">
              {t("admin.toMembersApp")}
            </a>
          </Notice>
        ) : user ? (
          <Notice>{t("admin.notApproved")}</Notice>
        ) : (
          <Notice>
            {t("admin.signInPrompt")}{" "}
            <a href="/sign-in?next=/admin" className="font-semibold text-primary underline">
              {t("login.title")}
            </a>
          </Notice>
        )}
      </div>
    </div>
  );
}

/** Development only: act as a sample user of each role until sign-in exists. */
function DevRoleSwitcher() {
  const { t } = useTranslation();
  const { user, data, switchUser, changed } = useSession();
  return (
    <div className="ms-auto flex shrink-0 items-center gap-1 md:ms-0 md:mt-auto md:flex-col md:items-stretch md:gap-2 md:border-t md:border-line md:px-1 md:pt-3">
      <label className="flex items-center gap-1.5 text-xs text-ink-muted md:flex-col md:items-stretch">
        <span className="max-md:sr-only">{t("admin.devRole")}</span>
        <select
          data-testid="dev-role"
          value={user?.id ?? ""}
          onChange={(event) => switchUser(event.target.value)}
          className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink"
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
        className="flex items-center justify-center gap-1.5 rounded-lg p-1.5 text-xs text-ink-muted hover:bg-surface hover:text-ink"
      >
        <RotateCcw className="size-3.5" aria-hidden="true" />
        <span className="max-md:sr-only">{t("admin.resetSample")}</span>
      </button>
      <span className="hidden text-[10px] leading-snug text-ink-faint md:block">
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
    <p className="m-4 rounded-xl border border-line bg-surface-elevated p-4 text-sm text-ink-muted">
      {children}
    </p>
  );
}
