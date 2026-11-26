import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  USER_ROLES,
  USER_STATUSES,
  type User,
  type UserEvent,
  type UserRole,
  type UserStatus,
} from "@damascus/shared";
import { RequireAccess } from "./AdminLayout";
import { AccessSummary, ClientAccessFields, type ClientAccessValue } from "./AccessEditor";
import { errorCode, useLoad, useSession } from "./session";
import { useFormat } from "./format";
import { Button, Field, FormMessage, inputClass, StatusBadge } from "./ui";

export default function UsersPage() {
  return (
    <RequireAccess page="users">
      <UsersList />
    </RequireAccess>
  );
}

function UsersList() {
  const { t } = useTranslation();
  const { user: currentUser, data, changed } = useSession();

  const [roleFilter, setRoleFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [eventsUser, setEventsUser] = useState<User | null>(null);
  const [clientUser, setClientUser] = useState<User | null>(null);
  const [events, setEvents] = useState<UserEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);

  const users =
    useLoad(
      (back) =>
        back.users({
          role: (roleFilter || undefined) as UserRole | undefined,
          status: (statusFilter || undefined) as UserStatus | undefined,
          q: search.trim() || undefined,
        }),
      [roleFilter, statusFilter, search],
    ).data ?? [];

  const agencies = useLoad((back) => back.agencies(), []).data ?? [];

  async function openHistory(user: User) {
    setEventsUser(user);
    setLoadingEvents(true);
    try {
      const list = await data.userEvents(user.id);
      setEvents(list);
    } catch {
      setEvents([]);
    } finally {
      setLoadingEvents(false);
    }
  }

  return (
    <div className="p-4 md:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">{t("admin.nav.users")}</h1>
          <p className="text-base text-ink-muted">{t("admin.users.subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("admin.users.searchPlaceholder")}
            className="rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
            aria-label={t("admin.users.searchPlaceholder")}
          />

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none"
            aria-label={t("admin.users.filterRole")}
          >
            <option value="">{t("admin.users.allRoles")}</option>
            {USER_ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`admin.roles.${r}`)}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-[4px] border border-line-strong bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none"
            aria-label={t("admin.users.filterStatus")}
          >
            <option value="">{t("admin.users.allStatuses")}</option>
            {USER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`admin.statuses.${s}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-[4px] border border-line-strong bg-surface-elevated">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-sm text-ink">
            <thead className="border-b border-line bg-surface text-ink-muted">
              <tr>
                <th className="px-4 py-3 text-start font-bold">{t("admin.users.name")}</th>
                <th className="px-4 py-3 text-start font-bold">{t("admin.users.email")}</th>
                <th className="px-4 py-3 text-start font-bold">{t("admin.users.role")}</th>
                <th className="px-4 py-3 text-start font-bold">{t("admin.users.status")}</th>
                <th className="px-4 py-3 text-end font-bold">{t("admin.users.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users.map((user) => (
                <tr key={user.id} className="hover:bg-surface/50">
                  <td className="px-4 py-3 font-bold text-ink">
                    {user.displayName}
                    {user.phone && (
                      <a
                        href={`tel:${user.phone}`}
                        className="mt-0.5 block text-sm font-medium text-link hover:underline"
                        dir="ltr"
                        title={t("admin.users.callFirst")}
                      >
                        {user.phone}
                      </a>
                    )}
                  </td>
                  <td className="px-4 py-3 text-ink-muted">
                    {user.email ? (
                      <>
                        <span dir="ltr">{user.email}</span>{" "}
                        <span className="rounded-[2px] bg-warn-subtle px-2 py-0.5 text-sm font-bold text-warn">
                          {t("admin.users.emailUnverified")}
                        </span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {user.role ? (
                      <span className="rounded-[2px] border border-line bg-surface px-2.5 py-0.5 font-bold text-ink">
                        {t(`admin.roles.${user.role}`)}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={user.status} />
                  </td>
                  <td className="px-4 py-3 text-end">
                    <div className="flex items-center justify-end gap-1.5">
                      {user.id === currentUser?.id ? (
                        <span className="text-sm text-ink-muted italic">
                          {t("admin.users.cannotEditSelf")}
                        </span>
                      ) : (
                        <Button onClick={() => setSelectedUser(user)}>
                          {t("admin.users.editAccess")}
                        </Button>
                      )}
                      {user.role === "member" && user.id !== currentUser?.id && (
                        <Button onClick={() => setClientUser(user)}>
                          {t("admin.users.clientAccess")}
                        </Button>
                      )}
                      <Button onClick={() => openHistory(user)}>{t("admin.users.history")}</Button>
                    </div>
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                    {t("admin.users.noUsers")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedUser && (
        <AccessModal
          user={selectedUser}
          agencies={agencies}
          onClose={() => setSelectedUser(null)}
          onSuccess={() => {
            setSelectedUser(null);
            changed();
          }}
        />
      )}

      {clientUser && (
        <ClientAccessModal
          user={clientUser}
          onClose={() => setClientUser(null)}
          onSuccess={() => {
            setClientUser(null);
            changed();
          }}
        />
      )}

      {eventsUser && (
        <HistoryModal
          user={eventsUser}
          events={events}
          loading={loadingEvents}
          onClose={() => setEventsUser(null)}
        />
      )}
    </div>
  );
}

function AccessModal({
  user,
  agencies,
  onClose,
  onSuccess,
}: {
  user: User;
  agencies: { id: string; name: { ar: string; en?: string } }[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { t } = useTranslation();
  const { data } = useSession();

  const [role, setRole] = useState<UserRole>(user.role ?? "member");
  const [status, setStatus] = useState<"active" | "suspended" | "closed">(
    user.status === "pending" ? "active" : (user.status as "active" | "suspended" | "closed"),
  );
  const [agencyId, setAgencyId] = useState<string | null>(user.agencyId);
  const [agentVerified, setAgentVerified] = useState(user.agentVerified);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsReason = status === "suspended" || status === "closed";

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (needsReason && !reason.trim()) {
      setError(t("admin.users.reasonRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await data.changeUserAccess(user.id, {
        role,
        status,
        agencyId: role === "agent" ? agencyId : null,
        agentVerified: role === "agent" ? agentVerified : false,
        reason: needsReason ? reason.trim() : null,
        version: user.version,
      });
      onSuccess();
    } catch (err) {
      setError(t(`admin.errors.${errorCode(err)}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="solid-panel w-full max-w-md rounded-[4px] border border-line-strong bg-surface-raised p-6">
        <h2 className="text-lg font-bold text-ink">
          {t("admin.users.editAccessTitle", { name: user.displayName })}
        </h2>

        {error && (
          <div className="mt-3">
            <FormMessage tone="error">{error}</FormMessage>
          </div>
        )}

        <form onSubmit={handleSave} className="mt-4 space-y-3">
          <Field label={t("admin.users.role")}>
            <select
              className={inputClass}
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
            >
              {/* Only an admin invitation another admin approved makes someone an admin. */}
              {USER_ROLES.filter((r) => r !== "admin" || user.role === "admin").map((r) => (
                <option key={r} value={r}>
                  {t(`admin.roles.${r}`)}
                </option>
              ))}
            </select>
            {user.role !== "admin" && (
              <span className="mt-1 block text-sm text-ink-muted">
                {t("admin.users.adminByInvitation")}
              </span>
            )}
          </Field>

          <Field label={t("admin.users.status")}>
            <select
              className={inputClass}
              value={status}
              onChange={(e) => setStatus(e.target.value as "active" | "suspended" | "closed")}
            >
              <option value="active">{t("admin.statuses.active")}</option>
              <option value="suspended">{t("admin.statuses.suspended")}</option>
              <option value="closed">{t("admin.statuses.closed")}</option>
            </select>
          </Field>

          {role === "agent" && (
            <>
              <Field label={t("admin.users.agency")}>
                <select
                  className={inputClass}
                  value={agencyId ?? ""}
                  onChange={(e) => setAgencyId(e.target.value || null)}
                >
                  <option value="">{t("admin.users.noAgency")}</option>
                  {agencies.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name.ar}
                      {a.name.en ? ` / ${a.name.en}` : ""}
                    </option>
                  ))}
                </select>
              </Field>

              <label className="flex items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={agentVerified}
                  onChange={(e) => setAgentVerified(e.target.checked)}
                />
                <span>{t("admin.users.agentVerified")}</span>
              </label>
            </>
          )}

          {needsReason && (
            <Field label={t("admin.users.reason")}>
              <textarea
                className={inputClass}
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("admin.users.reasonPlaceholder")}
                required
              />
            </Field>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" onClick={onClose} disabled={busy}>
              {t("admin.cancel")}
            </Button>
            <Button type="submit" tone="primary" disabled={busy}>
              {busy ? t("admin.saving") : t("admin.save")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function HistoryModal({
  user,
  events,
  loading,
  onClose,
}: {
  user: User;
  events: UserEvent[];
  loading: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="solid-panel w-full max-w-lg rounded-[4px] border border-line-strong bg-surface-raised p-6">
        <h2 className="text-lg font-bold text-ink">
          {t("admin.users.historyTitle", { name: user.displayName })}
        </h2>

        <div className="mt-4 max-h-80 overflow-y-auto">
          {loading ? (
            <p className="py-4 text-center text-sm text-ink-muted">
              {t("admin.users.loadingHistory")}
            </p>
          ) : events.length === 0 ? (
            <p className="py-4 text-center text-sm text-ink-muted">{t("admin.users.noHistory")}</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {events.map((e) => (
                <li key={e.id} className="py-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-ink">{t(`admin.userEvents.${e.kind}`)}</span>
                    <span className="text-sm text-ink-muted">
                      {format.dateTime(e.createdAt)}
                    </span>
                  </div>
                  {e.toRole && (
                    <p className="mt-0.5 text-ink-muted">
                      {t("admin.users.role")}: {t(`admin.roles.${e.toRole}`)}
                    </p>
                  )}
                  {e.toStatus && (
                    <p className="mt-0.5 text-ink-muted">
                      {t("admin.users.status")}: {t(`admin.statuses.${e.toStatus}`)}
                    </p>
                  )}
                  {e.reason && <p className="mt-1 rounded-[2px] bg-surface p-2 text-ink-body">{e.reason}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-4 flex justify-end">
          <Button onClick={onClose}>{t("admin.close")}</Button>
        </div>
      </div>
    </div>
  );
}

/** A client's access package, personal tweak and end date (migration 011). */
function ClientAccessModal({
  user,
  onClose,
  onSuccess,
}: {
  user: User;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { t } = useTranslation();
  const { data } = useSession();
  const packages = useLoad((back) => back.accessPackages(), []);
  const stored = useLoad((back) => back.clientAccess(user.id), [user.id]);
  const [value, setValue] = useState<ClientAccessValue | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current =
    value ??
    (stored.data
      ? {
          packageId: stored.data.packageId,
          overrides: stored.data.overrides,
          until: stored.data.until,
        }
      : null);
  const loadError = packages.error ?? stored.error;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!current || !stored.data) return;
    setBusy(true);
    setError(null);
    try {
      await data.setClientAccess(user.id, { ...current, version: stored.data.version });
      onSuccess();
    } catch (err) {
      setError(t(`admin.errors.${errorCode(err)}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <form
        onSubmit={save}
        className="solid-panel flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-[4px] border border-line-strong bg-surface-raised"
      >
        <div className="border-b border-line px-4 py-3 sm:px-6">
          <h2 className="text-lg font-bold text-ink">
            {t("admin.users.clientAccessTitle", { name: user.displayName })}
          </h2>
          {stored.data && (
            <p className="mt-0.5 text-sm text-ink-muted">
              {stored.data.expired ? `${t("admin.access.expired")} · ` : ""}
              <AccessSummary rules={stored.data.effective} />
            </p>
          )}
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          {(error || loadError) && (
            <FormMessage tone="error">{error ?? t(`admin.errors.${loadError}`)}</FormMessage>
          )}
          {!current && !loadError && <p className="text-sm text-ink-muted">{t("admin.loading")}</p>}
          {current && packages.data && (
            <ClientAccessFields value={current} onChange={setValue} packages={packages.data} />
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-4 py-3 sm:px-6">
          <Button onClick={onClose} disabled={busy}>
            {t("admin.cancel")}
          </Button>
          <Button type="submit" tone="primary" disabled={busy || !current}>
            {busy ? t("admin.saving") : t("admin.save")}
          </Button>
        </div>
      </form>
    </div>
  );
}
