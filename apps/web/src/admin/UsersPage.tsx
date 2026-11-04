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
          <h1 className="text-xl font-bold text-ink">{t("admin.nav.users")}</h1>
          <p className="text-xs text-ink-muted">{t("admin.users.subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("admin.users.searchPlaceholder")}
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted"
            aria-label={t("admin.users.searchPlaceholder")}
          />

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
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
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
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

      <div className="mt-4 overflow-hidden rounded-xl border border-line bg-surface-elevated">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs text-ink">
            <thead className="border-b border-line bg-surface text-ink-muted">
              <tr>
                <th className="px-4 py-3 text-start font-medium">{t("admin.users.name")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("admin.users.email")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("admin.users.role")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("admin.users.status")}</th>
                <th className="px-4 py-3 text-end font-medium">{t("admin.users.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users.map((user) => (
                <tr key={user.id} className="hover:bg-surface/50">
                  <td className="px-4 py-3 font-medium text-ink">
                    {user.displayName}
                    {user.phone && (
                      <a
                        href={`tel:${user.phone}`}
                        className="mt-0.5 block text-[11px] font-normal text-primary"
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
                        <span className="rounded bg-warn-subtle px-1.5 py-0.5 text-[10px] text-warn">
                          {t("admin.users.emailUnverified")}
                        </span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {user.role ? (
                      <span className="rounded-md bg-surface px-2 py-0.5 font-medium text-ink">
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
                        <span className="text-[11px] text-ink-muted italic">
                          {t("admin.users.cannotEditSelf")}
                        </span>
                      ) : (
                        <Button onClick={() => setSelectedUser(user)}>
                          {t("admin.users.editAccess")}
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
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated p-6 shadow-xl">
        <h2 className="text-base font-bold text-ink">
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
              {USER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(`admin.roles.${r}`)}
                </option>
              ))}
            </select>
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

              <label className="flex items-center gap-2 text-xs text-ink">
                <input
                  type="checkbox"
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
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface-elevated p-6 shadow-xl">
        <h2 className="text-base font-bold text-ink">
          {t("admin.users.historyTitle", { name: user.displayName })}
        </h2>

        <div className="mt-4 max-h-80 overflow-y-auto">
          {loading ? (
            <p className="py-4 text-center text-xs text-ink-muted">
              {t("admin.users.loadingHistory")}
            </p>
          ) : events.length === 0 ? (
            <p className="py-4 text-center text-xs text-ink-muted">{t("admin.users.noHistory")}</p>
          ) : (
            <ul className="divide-y divide-line text-xs">
              {events.map((e) => (
                <li key={e.id} className="py-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink">{t(`admin.userEvents.${e.kind}`)}</span>
                    <span className="text-[11px] text-ink-muted">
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
                  {e.reason && <p className="mt-1 rounded bg-surface p-1.5 text-ink">{e.reason}</p>}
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
