import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { Clock, LogOut, ShieldAlert } from "lucide-react";
import type { AccessRequest, Invitation } from "@damascus/shared";
import { usePortalSession } from "../data/session";

export default function PendingPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { api, status, signOut, refreshUser } = usePortalSession();
  const blocked = status === "blocked";

  const [req, setReq] = useState<AccessRequest | null>(null);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .myAccessRequest()
      .then((data) => {
        if (live) setReq(data);
      })
      .catch(() => {
        // ignore
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    // A staff invitation accepted by this account waits for an admin's yes.
    api
      .myInvitation()
      .then((data) => {
        if (live) setInvitation(data);
      })
      .catch(() => {
        // The notice is optional: the rest of the page still works.
      });
    return () => {
      live = false;
    };
  }, [api]);

  async function handleCheckStatus() {
    setBusy(true);
    setError(null);
    try {
      const u = await refreshUser();
      if (u && u.status === "active") {
        navigate("/", { replace: true });
        return;
      }
      const latestReq = await api.myAccessRequest();
      setReq(latestReq);
    } catch {
      setError(t("pending.checkFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function handleWithdraw() {
    if (!confirm(t("pending.withdrawConfirm"))) return;
    setBusy(true);
    try {
      await api.withdrawAccessRequest();
      await signOut();
      navigate("/", { replace: true });
    } catch {
      setError(t("pending.withdrawFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated p-6 text-center shadow-sm">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
          <Clock className="size-6" aria-hidden />
        </div>

        <h1 className="mt-4 text-xl font-bold text-ink">
          {t(blocked ? "pending.blockedTitle" : "pending.title")}
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-ink-muted">
          {blocked
            ? t("pending.blockedDescription")
            : invitation?.status === "awaiting_approval"
              ? t("pending.awaitingApproval")
              : t(req ? "pending.description" : "pending.noRequest")}
        </p>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
            {error}
          </div>
        )}

        {req && (
          <div className="mt-5 rounded-xl border border-line bg-surface p-3.5 text-start text-xs">
            <div className="flex items-center justify-between font-medium text-ink">
              <span>{req.displayName}</span>
              <span className="rounded bg-surface-elevated px-2 py-0.5 text-[11px] text-primary">
                {t(`accessRequest.kind${req.kind === "agent" ? "Agent" : "Member"}`)}
              </span>
            </div>
            {req.agencyName && (
              <p className="mt-1 text-ink-muted">
                {t("accessRequest.agencyLabel")}: {req.agencyName}
              </p>
            )}
            <p className="mt-1 text-ink-muted">
              {t("accessRequest.phoneLabel")}: {req.phone}
            </p>
            <p className="mt-2 line-clamp-2 rounded bg-surface-elevated p-2 text-[11px] text-ink-muted">
              "{req.reason}"
            </p>
            <p className="mt-2 text-[10px] text-ink-faint">
              {t("pending.submittedAt", { date: new Date(req.createdAt).toLocaleDateString() })}
            </p>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2">
          {!blocked && !loading && !req && (
            <Link
              to="/request-access"
              className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-primary/90"
            >
              {t("landing.requestAccess")}
            </Link>
          )}
          <button
            type="button"
            onClick={handleCheckStatus}
            disabled={busy}
            className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-primary/90 disabled:opacity-50"
          >
            {busy ? t("pending.checking") : t("pending.checkStatus")}
          </button>

          {req && req.status === "pending" && (
            <button
              type="button"
              onClick={handleWithdraw}
              disabled={busy}
              className="w-full rounded-xl border border-line py-2 text-xs font-medium text-red-600 hover:bg-surface dark:text-red-400"
            >
              {t("pending.withdrawButton")}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              void signOut().then(() => navigate("/", { replace: true }));
            }}
            className="flex items-center justify-center gap-1.5 py-2 text-xs text-ink-muted hover:text-ink"
          >
            <LogOut className="size-3.5" aria-hidden />
            {t("account.signOut")}
          </button>
        </div>
      </div>
    </div>
  );
}
