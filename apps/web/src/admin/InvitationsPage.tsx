import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  INVITATION_STATUSES,
  INVITER_ROLES,
  type Invitation,
  type InvitationCreated,
  type InvitationStatus,
  type UserRole,
} from "@damascus/shared";
import { ClientAccessFields, type ClientAccessValue } from "./AccessEditor";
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

const inviteUrl = (token: string) => `${window.location.origin}/invite/${token}`;

function InvitationsList() {
  const { t } = useTranslation();
  const format = useFormat();
  const { user, data, changed } = useSession();

  const [status, setStatus] = useState<InvitationStatus | "">("");
  const [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);
  const [link, setLink] = useState<InvitationCreated | null>(null);
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const list = useLoad(
    (back) => back.invitations({ status: status || undefined, page }),
    [status, page],
  );
  const items = list.data?.items ?? [];
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;

  /** Runs one row action; its error shows above the list instead of vanishing. */
  async function act(id: string, run: () => Promise<void>) {
    setWorkingId(id);
    setError(null);
    try {
      await run();
      changed();
    } catch (err) {
      setError(t(`admin.errors.${errorCode(err)}`));
    } finally {
      setWorkingId(null);
    }
  }

  return (
    <div className="p-4 md:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">{t("admin.nav.invitations")}</h1>
          <p className="text-base text-ink-muted">{t("admin.invitations.subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as InvitationStatus | "");
              setPage(1);
            }}
            className="rounded-[4px] border border-line bg-surface-sunken px-3 py-2 text-base font-medium text-ink"
            aria-label={t("admin.invitations.filterStatus")}
          >
            <option value="">{t("admin.invitations.allStatuses")}</option>
            {INVITATION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`admin.invitationStatuses.${s}`)}
              </option>
            ))}
          </select>

          <Button tone="primary" onClick={() => setShowCreate(true)}>
            {t("admin.invitations.new")}
          </Button>
        </div>
      </div>

      {link && <LinkBox invitation={link} onClose={() => setLink(null)} />}

      {(error || list.error) && (
        <div className="mt-4">
          <FormMessage tone="error">
            {error ?? t(`admin.errors.${list.error ?? "invalid_input"}`)}
          </FormMessage>
        </div>
      )}

      <div className="mt-4 overflow-hidden rounded-[4px] border border-line bg-surface-elevated">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-sm text-ink">
            <thead className="border-b border-line bg-surface text-ink-muted">
              <tr>
                <th className="px-4 py-3 text-start font-bold">{t("admin.invitations.email")}</th>
                <th className="px-4 py-3 text-start font-bold">{t("admin.invitations.role")}</th>
                <th className="px-4 py-3 text-start font-bold">
                  {t("admin.invitations.status")}
                </th>
                <th className="px-4 py-3 text-start font-bold">
                  {t("admin.invitations.expiresAt")}
                </th>
                <th className="px-4 py-3 text-end font-bold">{t("admin.invitations.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((inv) => (
                <tr key={inv.id} className="hover:bg-surface/50">
                  <td className="px-4 py-3 font-bold text-ink" dir="ltr">
                    {inv.email}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-[2px] bg-surface px-2.5 py-0.5 font-bold text-ink">
                      {t(`admin.roles.${inv.role}`)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={inv.status} />
                  </td>
                  <td className="px-4 py-3 text-ink-muted">{format.dateTime(inv.expiresAt)}</td>
                  <td className="px-4 py-3">
                    <RowActions
                      inv={inv}
                      mine={inv.invitedBy === user?.id}
                      isAdmin={user?.role === "admin"}
                      busy={workingId === inv.id}
                      onRenew={() =>
                        act(inv.id, async () => setLink(await data.renewInvitation(inv.id)))
                      }
                      onRevoke={() => act(inv.id, () => data.revokeInvitation(inv.id))}
                      onApprove={() =>
                        act(inv.id, async () => {
                          await data.approveInvitation(inv.id, inv.version);
                        })
                      }
                      onReject={() =>
                        act(inv.id, async () => {
                          await data.rejectInvitation(inv.id, inv.version);
                        })
                      }
                    />
                  </td>
                </tr>
              ))}
              {list.data && items.length === 0 && (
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

      {pages > 1 && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm text-ink-muted">
          <Button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            {t("admin.invitations.previous")}
          </Button>
          <span>{t("admin.invitations.pageOf", { page, pages })}</span>
          <Button disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            {t("admin.invitations.next")}
          </Button>
        </div>
      )}

      {showCreate && user && (
        <CreateModal
          callerRole={user.role as "admin" | "supervisor"}
          onClose={() => setShowCreate(false)}
          onSuccess={(invite) => {
            setShowCreate(false);
            setLink(invite);
            changed();
          }}
        />
      )}
    </div>
  );
}

/**
 * What a row offers: a fresh link for a live or lapsed invitation, cancelling a live one, and
 * on an admin invitation still waiting, a second admin's approve or reject.
 */
function RowActions({
  inv,
  mine,
  isAdmin,
  busy,
  onRenew,
  onRevoke,
  onApprove,
  onReject,
}: {
  inv: Invitation;
  mine: boolean;
  isAdmin: boolean;
  busy: boolean;
  onRenew: () => void;
  onRevoke: () => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  const { t } = useTranslation();
  const canManage = mine || isAdmin;
  const waiting = inv.status === "awaiting_approval";
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {waiting && isAdmin && !mine && (
        <>
          <Button tone="primary" onClick={onApprove} disabled={busy}>
            {t("admin.invitations.approve")}
          </Button>
          <Button tone="danger" onClick={onReject} disabled={busy}>
            {t("admin.invitations.reject")}
          </Button>
        </>
      )}
      {waiting && mine && (
        <span className="text-sm text-ink-muted">{t("admin.invitations.waitingSecond")}</span>
      )}
      {canManage && (inv.status === "open" || inv.status === "expired" || waiting) && (
        <Button onClick={onRenew} disabled={busy}>
          {t("admin.invitations.newLink")}
        </Button>
      )}
      {canManage && (inv.status === "open" || (waiting && mine)) && (
        <Button tone="danger" onClick={onRevoke} disabled={busy}>
          {busy ? t("admin.invitations.revoking") : t("admin.invitations.revoke")}
        </Button>
      )}
    </div>
  );
}

/** The link, shown once: copy it or open WhatsApp with it. Nothing is sent by the platform. */
function LinkBox({ invitation, onClose }: { invitation: InvitationCreated; onClose: () => void }) {
  const { t } = useTranslation();
  const format = useFormat();
  const [copied, setCopied] = useState(false);
  const url = inviteUrl(invitation.token);
  const message = t("admin.invitations.shareText", { url });
  return (
    <div className="mt-4 rounded-[4px] border border-line bg-surface-elevated p-4">
      <p className="text-base font-bold text-ink">{t("admin.invitations.createdTitle")}</p>
      <p className="mt-1 text-sm text-ink-muted">
        {t(
          invitation.status === "awaiting_approval"
            ? "admin.invitations.createdWaiting"
            : "admin.invitations.createdHint",
        )}
      </p>
      <p className="mt-1 text-sm text-ink-muted">
        {t("admin.invitations.expiresOn", { date: format.dateTime(invitation.expiresAt) })}
      </p>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="text"
          readOnly
          dir="ltr"
          className={`${inputClass} font-mono text-sm`}
          value={url}
          onFocus={(e) => e.currentTarget.select()}
        />
        <div className="flex shrink-0 gap-2">
          <Button
            onClick={() => {
              void navigator.clipboard.writeText(url).then(() => setCopied(true));
            }}
          >
            {copied ? t("admin.invitations.copied") : t("admin.invitations.copyLink")}
          </Button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center rounded-[4px] border border-line px-3.5 py-2 text-[15px] font-bold text-ink hover:bg-surface"
          >
            {t("admin.invitations.whatsapp")}
          </a>
          <Button onClick={onClose}>{t("admin.close")}</Button>
        </div>
      </div>
    </div>
  );
}

function CreateModal({
  callerRole,
  onClose,
  onSuccess,
}: {
  callerRole: "admin" | "supervisor";
  onClose: () => void;
  onSuccess: (invite: InvitationCreated) => void;
}) {
  const { t } = useTranslation();
  const { data } = useSession();
  const agencies = useLoad((back) => back.agencies(), []).data ?? [];
  const packages = useLoad((back) => back.accessPackages(), []);

  const allowedRoles = INVITER_ROLES[callerRole] ?? (["agent", "member"] as const);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>(
    allowedRoles.includes("member") ? "member" : allowedRoles[0]!,
  );
  const [agencyId, setAgencyId] = useState<string | null>(null);
  // A client's access package (migration 011); left as is, they follow the default.
  const [access, setAccess] = useState<ClientAccessValue>({
    packageId: null,
    overrides: null,
    until: null,
  });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const custom = access.packageId || access.overrides || access.until;
      const created = await data.createInvitation({
        email: email.trim().toLowerCase(),
        role,
        agencyId: role === "agent" ? agencyId : null,
        note: note.trim() || null,
        access: role === "member" && custom ? access : null,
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
      <div className="solid-panel max-h-full w-full max-w-md overflow-y-auto rounded-[4px] border border-line-strong bg-surface-raised p-6">
        <h2 className="text-lg font-bold text-ink">{t("admin.invitations.newTitle")}</h2>
        <p className="mt-1 text-sm text-ink-muted">{t("admin.invitations.newHint")}</p>

        {error && (
          <div className="mt-3">
            <FormMessage tone="error">{error}</FormMessage>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <Field label={t("admin.invitations.email")}>
            <input
              type="email"
              dir="ltr"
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

          {role === "admin" && (
            <p className="text-sm text-ink-muted">{t("admin.invitations.adminHint")}</p>
          )}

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

          {role === "member" && packages.data && (
            <ClientAccessFields value={access} onChange={setAccess} packages={packages.data} />
          )}
          {role === "member" && packages.error && (
            <FormMessage tone="error">{t(`admin.errors.${packages.error}`)}</FormMessage>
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
