import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ACCESS_REQUEST_STATUSES,
  type AccessRequest,
  type AccessRequestKind,
  type AccessRequestStatus,
} from "@damascus/shared";
import { RequireAccess } from "./AdminLayout";
import { ClientAccessFields, type ClientAccessValue } from "./AccessEditor";
import { errorCode, useLoad, useSession } from "./session";
import { Button, Field, FormMessage, inputClass, StatusBadge } from "./ui";

export default function AccessRequestsPage() {
  return (
    <RequireAccess page="requests">
      <RequestsList />
    </RequireAccess>
  );
}

function RequestsList() {
  const { t } = useTranslation();
  const { user, data, changed } = useSession();

  const [statusFilter, setStatusFilter] = useState<string>("pending");
  const [decidingRequest, setDecidingRequest] = useState<{
    request: AccessRequest;
    decision: "approve" | "reject";
  } | null>(null);

  const requests =
    useLoad(
      (back) => back.accessRequests((statusFilter || undefined) as AccessRequestStatus | undefined),
      [statusFilter],
    ).data ?? [];

  const agencies = useLoad((back) => back.agencies(), []).data ?? [];

  return (
    <div className="p-4 md:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">{t("admin.nav.requests")}</h1>
          <p className="text-sm text-ink-muted">{t("admin.requests.subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-[4px] border border-line bg-surface-sunken px-3 py-2 text-base font-medium text-ink focus:border-primary focus:outline-none"
            aria-label={t("admin.requests.filterStatus")}
          >
            <option value="">{t("admin.requests.allStatuses")}</option>
            {ACCESS_REQUEST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`admin.requestStatuses.${s}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-[4px] border border-line bg-surface-elevated">
        <div className="overflow-x-auto">
          <table className="w-full text-start text-sm text-ink-body">
            <thead className="border-b border-line bg-surface text-ink-muted">
              <tr>
                <th className="px-4 py-3 text-start font-bold">{t("admin.requests.applicant")}</th>
                <th className="px-4 py-3 text-start font-bold">{t("admin.requests.type")}</th>
                <th className="px-4 py-3 text-start font-bold">{t("admin.requests.reason")}</th>
                <th className="px-4 py-3 text-start font-bold">{t("admin.requests.status")}</th>
                <th className="px-4 py-3 text-end font-bold">{t("admin.requests.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {requests.map((req) => (
                <tr key={req.id} className="hover:bg-surface/50">
                  <td className="px-4 py-3">
                    <p className="font-bold text-ink">{req.displayName}</p>
                    <p className="text-sm text-ink-muted">
                      <span dir="ltr">{req.email}</span>{" "}
                      <span className="rounded-[2px] bg-warn-subtle px-2 py-0.5 text-sm font-bold text-warn">
                        {t("admin.requests.emailUnverified")}
                      </span>
                    </p>
                    {/* Anyone can type someone else's address: the call is the check. */}
                    <a
                      href={`tel:${req.phone}`}
                      className="text-sm font-bold text-link hover:underline"
                      dir="ltr"
                    >
                      {req.phone}
                    </a>
                    <p className="text-sm font-medium text-warn">{t("admin.requests.callFirst")}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-[2px] bg-surface px-2.5 py-0.5 font-bold text-ink">
                      {t(`admin.roles.${req.kind}`)}
                    </span>
                    {req.agencyName && (
                      <p className="mt-1 text-sm text-ink-muted">
                        {req.agencyName}
                        {req.licenseNo ? ` (${req.licenseNo})` : ""}
                      </p>
                    )}
                  </td>
                  <td className="max-w-xs px-4 py-3">
                    <p className="line-clamp-2 text-ink-body">{req.reason}</p>
                    {req.rejectionReason && (
                      <p className="mt-1 text-sm font-medium text-danger">
                        {t("admin.requests.rejectionNote")}: {req.rejectionReason}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={req.status} />
                  </td>
                  <td className="px-4 py-3 text-end">
                    {req.status === "pending" && (
                      <div className="flex items-center justify-end gap-1.5">
                        {req.userId === user?.id ? (
                          <span className="text-sm text-ink-muted italic">
                            {t("admin.requests.cannotDecideSelf")}
                          </span>
                        ) : (
                          <>
                            <Button
                              tone="primary"
                              onClick={() =>
                                setDecidingRequest({ request: req, decision: "approve" })
                              }
                            >
                              {t("admin.requests.approve")}
                            </Button>
                            <Button
                              tone="danger"
                              onClick={() =>
                                setDecidingRequest({ request: req, decision: "reject" })
                              }
                            >
                              {t("admin.requests.reject")}
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {requests.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-base text-ink-muted">
                    {t("admin.requests.noRequests")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {decidingRequest && (
        <DecisionModal
          request={decidingRequest.request}
          decision={decidingRequest.decision}
          agencies={agencies}
          onClose={() => setDecidingRequest(null)}
          onSuccess={() => {
            setDecidingRequest(null);
            changed();
          }}
        />
      )}
    </div>
  );
}

function DecisionModal({
  request,
  decision,
  agencies,
  onClose,
  onSuccess,
}: {
  request: AccessRequest;
  decision: "approve" | "reject";
  agencies: { id: string; name: { ar: string; en?: string } }[];
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { t } = useTranslation();
  const { data } = useSession();

  const [role, setRole] = useState<AccessRequestKind>(request.kind);
  // A client's access package (migration 011); left as is, they follow the default.
  const [access, setAccess] = useState<ClientAccessValue>({
    packageId: null,
    overrides: null,
    until: null,
  });
  const packages = useLoad((back) => back.accessPackages(), []);
  const choosingAccess = decision === "approve" && role === "member";
  const [agencyId, setAgencyId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDecision(e: React.FormEvent) {
    e.preventDefault();
    if (decision === "reject" && !reason.trim()) {
      setError(t("admin.requests.reasonRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await data.decideAccessRequest(request.id, {
        decision,
        role: decision === "approve" ? role : null,
        agencyId: decision === "approve" && role === "agent" ? agencyId : null,
        reason: decision === "reject" ? reason.trim() : null,
        version: request.version,
        access:
          choosingAccess && (access.packageId || access.overrides || access.until) ? access : null,
      });
      onSuccess();
    } catch (err) {
      setError(t(`admin.errors.${errorCode(err)}`));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div
        className={`solid-panel max-h-[92dvh] w-full overflow-y-auto rounded-[4px] border border-line-strong bg-surface-raised p-5 sm:p-6 ${
          choosingAccess ? "max-w-2xl" : "max-w-md"
        }`}
      >
        <h2 className="text-lg font-bold text-ink">
          {decision === "approve"
            ? t("admin.requests.approveTitle", { name: request.displayName })
            : t("admin.requests.rejectTitle", { name: request.displayName })}
        </h2>

        {error && (
          <div className="mt-3">
            <FormMessage tone="error">{error}</FormMessage>
          </div>
        )}

        <form onSubmit={handleDecision} className="mt-4 space-y-3">
          {decision === "approve" ? (
            <>
              <Field label={t("admin.requests.assignedRole")}>
                <select
                  className={inputClass}
                  value={role}
                  onChange={(e) => setRole(e.target.value as AccessRequestKind)}
                >
                  <option value="member">{t("admin.roles.member")}</option>
                  <option value="agent">{t("admin.roles.agent")}</option>
                </select>
              </Field>

              {choosingAccess && packages.data && (
                <ClientAccessFields value={access} onChange={setAccess} packages={packages.data} />
              )}
              {choosingAccess && packages.error && (
                <FormMessage tone="error">{t(`admin.errors.${packages.error}`)}</FormMessage>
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
            </>
          ) : (
            <Field label={t("admin.requests.rejectionReason")}>
              <textarea
                className={inputClass}
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("admin.requests.rejectionPlaceholder")}
                required
              />
            </Field>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" onClick={onClose} disabled={busy}>
              {t("admin.cancel")}
            </Button>
            <Button
              type="submit"
              tone={decision === "approve" ? "primary" : "danger"}
              disabled={busy}
            >
              {busy
                ? t("admin.saving")
                : decision === "approve"
                  ? t("admin.requests.confirmApprove")
                  : t("admin.requests.confirmReject")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
