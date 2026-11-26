import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { Clock, LogOut } from "lucide-react";
import type { AccessRequest } from "@damascus/shared";
import { usePortalSession } from "../data/session";
import { formatDate } from "../lib/format";

export default function PendingPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { api, status, signOut, refreshUser } = usePortalSession();
  const blocked = status === "blocked";

  const [req, setReq] = useState<AccessRequest | null>(null);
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

  // What the person can do next: wait, or ask (again) after a rejection or a withdrawal.
  const waiting = req?.status === "pending";
  const rejected = req?.status === "rejected";
  const canAsk = !blocked && !loading && !waiting;
  const message = blocked
    ? "pending.blockedDescription"
    : waiting
      ? "pending.description"
      : rejected
        ? "pending.rejected"
        : "pending.noRequest";

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-[4px] border border-line bg-surface-elevated p-6 text-center shadow-sm dark:shadow-none">
        <div className="mx-auto flex size-12 items-center justify-center rounded-[4px] bg-warn-subtle text-warn">
          <Clock className="size-6" aria-hidden />
        </div>

        <h1 className="gis-h2 mt-4 text-ink">
          {t(
            blocked ? "pending.blockedTitle" : waiting ? "pending.title" : "pending.noAccessTitle",
          )}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-body">{t(message)}</p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-[4px] border border-danger/30 bg-danger-subtle p-3 text-sm font-medium text-danger"
          >
            {error}
          </div>
        )}

        {rejected && req?.rejectionReason && (
          <p className="mt-3 rounded-[4px] border border-line bg-surface-sunken p-3 text-start text-sm text-ink">
            {t("pending.rejectionReason")}: {req?.rejectionReason}
          </p>
        )}

        {waiting && req && (
          <div className="mt-5 rounded-[4px] border border-line bg-surface-sunken p-4 text-start text-sm">
            <div className="flex items-center justify-between gap-2 font-bold text-ink">
              <span>{req.displayName}</span>
              <span className="rounded-[2px] border border-primary/25 bg-primary-subtle px-2 py-0.5 text-sm font-bold text-primary-strong">
                {t(`accessRequest.kind${req.kind === "agent" ? "Agent" : "Member"}`)}
              </span>
            </div>
            {req.agencyName && (
              <p className="mt-1.5 text-ink-body">
                {t("accessRequest.agencyLabel")}: {req.agencyName}
              </p>
            )}
            <p className="mt-1.5 text-ink-body">
              {t("accessRequest.phoneLabel")}: <span className="ltr-nums">{req.phone}</span>
            </p>
            <p className="mt-2.5 line-clamp-2 rounded-[4px] border border-line bg-surface-elevated p-2.5 text-sm text-ink-muted">
              "{req.reason}"
            </p>
            <p className="mt-2.5 text-sm text-ink-muted">
              {t("pending.submittedAt", { date: formatDate(req.createdAt, i18n.language) })}
            </p>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2.5">
          {canAsk && (
            <Link
              to="/request-access"
              className="gis-button-text inline-flex min-h-11 w-full items-center justify-center rounded-[4px] bg-primary px-4 py-2.5 text-on-primary shadow-sm transition-colors hover:bg-primary-hover dark:shadow-none"
            >
              {t(rejected ? "pending.askAgain" : "landing.requestAccess")}
            </Link>
          )}
          <button
            type="button"
            onClick={handleCheckStatus}
            disabled={busy}
            className="gis-button-text min-h-11 w-full rounded-[4px] bg-primary px-4 py-2.5 text-on-primary shadow-sm transition-colors hover:bg-primary-hover disabled:opacity-50 dark:shadow-none"
          >
            {busy ? t("pending.checking") : t("pending.checkStatus")}
          </button>

          {waiting && (
            <button
              type="button"
              onClick={handleWithdraw}
              disabled={busy}
              className="gis-button-text min-h-11 w-full rounded-[4px] border border-danger/35 bg-surface-elevated px-4 py-2.5 text-danger transition-colors hover:bg-danger-subtle"
            >
              {t("pending.withdrawButton")}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              void signOut().then(() => navigate("/", { replace: true }));
            }}
            className="flex min-h-11 items-center justify-center gap-2 py-2 text-sm font-medium text-ink-muted hover:text-ink"
          >
            <LogOut className="size-4 gis-icon-rtl" aria-hidden />
            {t("account.signOut")}
          </button>
        </div>
      </div>
    </div>
  );
}
