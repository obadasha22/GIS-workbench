import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { AlertCircle, CheckCircle2, Clock, Mail, ShieldAlert } from "lucide-react";
import type { InvitationPreview } from "@damascus/shared";
import { usePortalSession } from "../data/session";
import { formatDate } from "../lib/format";

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { api, status, refreshUser } = usePortalSession();

  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    if (!token) {
      setError(t("invite.invalid"));
      setLoading(false);
      return;
    }
    let live = true;
    api
      .invitationPreview(token)
      .then((data) => {
        if (live) setPreview(data);
      })
      .catch(() => {
        if (live) setError(t("invite.invalid"));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [api, token, t]);

  async function handleAccept() {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await api.acceptInvitation(token);
      setAccepted(true);
      await refreshUser();
      setTimeout(() => {
        navigate("/", { replace: true });
      }, 1500);
    } catch (err: unknown) {
      const code = (err as Error).message;
      setError(t(`invite.errors.${code}`, { defaultValue: t("invite.acceptFailed") }));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated p-6 text-center shadow-sm">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-primary-subtle text-primary">
          <Mail className="size-6" aria-hidden />
        </div>

        <h1 className="mt-4 text-xl font-bold text-ink">{t("invite.title")}</h1>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-start text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
            <AlertCircle className="size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </div>
        )}

        {accepted && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-start text-xs text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
            <span>{t("invite.acceptedSuccess")}</span>
          </div>
        )}

        {preview && (
          <div className="mt-5 rounded-xl border border-line bg-surface p-4 text-start text-xs">
            <p className="text-ink-muted">
              {t("invite.from")}:{" "}
              <strong className="text-ink font-semibold">{preview.inviterName}</strong>
            </p>
            <p className="mt-1.5 text-ink-muted">
              {t("invite.role")}:{" "}
              <span className="rounded bg-surface-elevated px-2 py-0.5 font-medium text-primary">
                {t(`roles.${preview.role}`)}
              </span>
            </p>
            <p className="mt-1.5 flex items-center gap-1 text-[11px] text-ink-muted">
              <Clock className="size-3.5" aria-hidden />
              {t("invite.expiresAt", { date: formatDate(preview.expiresAt, i18n.language) })}
            </p>
          </div>
        )}

        {preview && preview.status !== "open" && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400">
            {preview.status === "accepted" && t("invite.alreadyAccepted")}
            {preview.status === "expired" && t("invite.expired")}
            {preview.status === "revoked" && t("invite.revoked")}
          </div>
        )}

        {preview && preview.status === "open" && !accepted && (
          <div className="mt-6 flex flex-col gap-3">
            {status === "unauthenticated" ? (
              <div className="space-y-3">
                <p className="text-xs text-ink-muted leading-relaxed">{t("invite.signInFirst")}</p>
                <Link
                  to={`/sign-in?next=/invite/${token}`}
                  className="block w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-primary/90"
                >
                  {t("landing.signIn")}
                </Link>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleAccept}
                disabled={busy}
                className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-primary/90 disabled:opacity-50"
              >
                {busy ? t("invite.accepting") : t("invite.acceptButton")}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
