import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  INVITER_ROLES,
  type Invitation,
  type InvitationCreated,
  type UserRole,
} from "@damascus/shared";
import { RequireAccess } from "./AdminLayout";
import { useFormat } from "./format";
import { errorCode, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass, StatusBadge } from "./ui";

export default function InvitationsPage() {
  return (
    <RequireAccess page="invitations">
      <InvitationsList />
    </RequireAccess>
  );
}

function InvitationsList() {
  const { t } = useTranslation();
  const format = useFormat();
  const { user, data, changed } = useSession();

  const [statusFilter, setStatusFilter] = useState<string>("");
  const [showCreate, setShowCreate] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<InvitationCreated | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const invitations = useLoad((back) => back.invitations(), []).data ?? [];
  const agencies = useLoad((back) => back.agencies(), []).data ?? [];

  const filtered = invitations.filter((inv) => !statusFilter || inv.status === statusFilter);

  async function handleRevoke(id: string) {
    setRevokingId(id);
    try {
      await data.revokeInvitation(id);
      changed();
    } catch {
      // ignore
    } finally {
      setRevokingId(null);
    }
  }

  // A staff invitation waits for an admin; the version stops a second decision.
  async function decide(inv: Invitation, approve: boolean) {
    setDecidingId(inv.id);
    try {
      if (approve) await data.approveInvitation(inv.id, inv.version);
      else await data.rejectInvitation(inv.id, inv.version);
      changed();
    } catch {
      // ignore
    } finally {
      setDecidingId(null);
    }
  }

  return (
    <div className="p-4 md:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-ink">{t("admin.nav.invitations")}</h1>
          <p className="text-xs text-ink-muted">{t("admin.invitations.subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
            aria-label={t("admin.invitations.filterStatus")}
          >
            <option value="">{t("admin.invitations.allStatuses")}</option>
            <option value="open">{t("admin.invitationStatuses.open")}</option>
            <option value="awaiting_approval">
              {t("admin.invitationStatuses.awaiting_approval")}
            </option>
            <option value="accepted">{t("admin.invitationStatuses.accepted")}</option>
            <option value="revoked">{t("admin.invitationStatuses.revoked")}</option>
            <option value="expired">{t("admin.invitationStatuses.expired")}</option>
          </select>

          <Button tone="primary" onClick={() => setShowCreate(true)}>
            {t("admin.invitations.new")}
          </Button>
        </div>
      </div>

      {createdInvite && (
        <div className="mt-4 rounded-xl border border-line bg-surface-elevated p-4">
          <p className="text-sm font-bold text-ink">{t("admin.invitations.createdTitle")}</p>
          <p className="mt-1 text-xs text-ink-muted">{t("admin.invitations.createdHint")}</p>
          <p className="mt-1 text-xs text-ink-muted">
            {t("admin.invitations.expiresOn", {
              date: format.dateTime(createdInvite.expiresAt),
            })}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <input
              type="text"
              readOnly
              className={`${inputClass} font-mono text-xs`}
              value={`${window.location.origin}/invite/${createdInvite.token}`}
            />
            <Button
              onClick={() => {
                navigator.clipboard.writeText(
                  `${window.location.origin}/invite/${createdInvite.token}`,
                );
              }}
            >
              {t("admin.invitations.copyLink")}
            </Button>
            <Button onClick={() => setCreatedInvite(null)}>{t("admin.close")}</Button>
          </div>
        </div>
      )}

      <div className="mt-4 overflow-hidden rounded-xl border border-line bg-surface-elevated">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs text-ink">
            <thead className="border-b border-line bg-surface text-ink-muted">
              <tr>
                <th className="px-4 py-3 text-start font-medium">{t("admin.invitations.email")}</th>
                <th className="px-4 py-3 text-start font-medium">{t("admin.invitations.role")}</th>
                <th className="px-4 py-3 text-start font-medium">
                  {t("admin.invitations.status")}
                </th>
                <th className="px-4 py-3 text-start font-medium">
                  {t("admin.invitations.expiresAt")}
                </th>
                <th className="px-4 py-3 text-end font-medium">{t("admin.invitations.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((inv) => (
                <tr key={inv.id} className="hover:bg-surface/50">
                  <td className="px-4 py-3 font-medium text-ink">{inv.email}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-md bg-surface px-2 py-0.5 font-medium text-ink">
                      {t(`admin.roles.${inv.role}`)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={inv.status} />
                  </td>
                  <td className="px-4 py-3 text-ink-muted">{format.dateTime(inv.expiresAt)}</td>
                  <td className="px-4 py-3 text-end">
                    {inv.status === "open" && (
                      <Button
                        tone="danger"
                        onClick={() => handleRevoke(inv.id)}
                        disabled={revokingId === inv.id}
                      >
                        {revokingId === inv.id
                          ? t("admin.invitations.revoking")
                          : t("admin.invitations.revoke")}
                      </Button>
                    )}
                    {inv.status === "awaiting_approval" && user?.role === "admin" && (
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          tone="primary"
                          onClick={() => void decide(inv, true)}
                          disabled={decidingId === inv.id}
                        >
                          {t("admin.invitations.approve")}
                        </Button>
                        <Button
                          tone="danger"
                          onClick={() => void decide(inv, false)}
                          disabled={decidingId === inv.id}
                        >
                          {t("admin.invitations.reject")}
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                    {t("admin.invitations.noInvitations")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showCreate && user && (
        <CreateModal
          callerRole={user.role as "admin" | "supervisor"}
          agencies={agencies}
          onClose={() => setShowCreate(false)}
          onSuccess={(invite) => {
            setShowCreate(false);
            setCreatedInvite(invite);
            changed();
          }}
        />
      )}
    </div>
  );
}

function CreateModal({
  callerRole,
  agencies,
  onClose,
  onSuccess,
}: {
  callerRole: "admin" | "supervisor";
  agencies: { id: string; name: { ar: string; en?: string } }[];
  onClose: () => void;
  onSuccess: (invite: InvitationCreated) => void;
}) {
  const { t } = useTranslation();
  const { data } = useSession();

  const allowedRoles = INVITER_ROLES[callerRole] || (["agent", "member"] as const);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>(allowedRoles[0] || "member");
  const [agencyId, setAgencyId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await data.createInvitation({
        email: email.trim().toLowerCase(),
        role,
        agencyId: role === "agent" ? agencyId : null,
        note: note.trim() || null,
      });
      onSuccess(created);
    } catch (err) {
      setError(t(`admin.errors.${errorCode(err)}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated p-6 shadow-xl">
        <h2 className="text-base font-bold text-ink">{t("admin.invitations.newTitle")}</h2>

        {error && (
          <div className="mt-3">
            <FormMessage tone="error">{error}</FormMessage>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <Field label={t("admin.invitations.email")}>
            <input
              type="email"
              className={inputClass}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="user@example.com"
              required
            />
          </Field>

          <Field label={t("admin.invitations.role")}>
            <select
              className={inputClass}
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
            >
              {allowedRoles.map((r) => (
                <option key={r} value={r}>
                  {t(`admin.roles.${r}`)}
                </option>
              ))}
            </select>
          </Field>

          {role === "agent" && (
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
          )}

          <Field label={t("admin.invitations.note")}>
            <input
              type="text"
              className={inputClass}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("admin.invitations.notePlaceholder")}
            />
          </Field>

          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" onClick={onClose} disabled={busy}>
              {t("admin.cancel")}
            </Button>
            <Button type="submit" tone="primary" disabled={busy}>
              {busy ? t("admin.saving") : t("admin.invitations.send")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
