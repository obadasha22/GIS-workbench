import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate } from "react-router";
import type { AccessRequestKind } from "@damascus/shared";
import { usePortalSession } from "../data/session";

export default function RequestAccessPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { api, status } = usePortalSession();

  const [kind, setKind] = useState<AccessRequestKind>("member");
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("+963");
  const [reason, setReason] = useState("");
  const [agencyName, setAgencyName] = useState("");
  const [licenseNo, setLicenseNo] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The request carries the signed-in, verified email, so the account comes first.
  if (status === "unauthenticated")
    return <Navigate to="/sign-in?mode=signUp&next=/request-access" replace />;
  if (status === "authenticated") return <Navigate to="/" replace />;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 10) {
      setError(t("accessRequest.reasonTooShort"));
      return;
    }
    if (kind === "agent" && !agencyName.trim()) {
      setError(t("accessRequest.agencyRequired"));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await api.submitAccessRequest({
        kind,
        displayName: displayName.trim(),
        phone: phone.trim(),
        reason: reason.trim(),
        agencyName: kind === "agent" ? agencyName.trim() : null,
        licenseNo: kind === "agent" && licenseNo.trim() ? licenseNo.trim() : null,
      });
      navigate("/pending", { replace: true });
    } catch (err: unknown) {
      const code = (err as Error).message;
      // Already asked: the pending page shows that request.
      if (code === "conflict") navigate("/pending", { replace: true });
      else setError(t(`accessRequest.errors.${code}`, { defaultValue: t("accessRequest.failed") }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-8">
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface-elevated p-6 shadow-sm">
        <h1 className="text-xl font-bold text-ink">{t("accessRequest.title")}</h1>
        <p className="mt-1 text-xs text-ink-muted">{t("accessRequest.subtitle")}</p>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4 text-xs">
          <div>
            <label className="block font-medium text-ink">{t("accessRequest.kindLabel")}</label>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setKind("member")}
                className={`rounded-xl border p-2.5 text-center font-medium transition-colors ${
                  kind === "member"
                    ? "border-primary bg-primary-subtle text-primary"
                    : "border-line bg-surface text-ink hover:bg-surface-elevated"
                }`}
              >
                {t("accessRequest.kindMember")}
              </button>
              <button
                type="button"
                onClick={() => setKind("agent")}
                className={`rounded-xl border p-2.5 text-center font-medium transition-colors ${
                  kind === "agent"
                    ? "border-primary bg-primary-subtle text-primary"
                    : "border-line bg-surface text-ink hover:bg-surface-elevated"
                }`}
              >
                {t("accessRequest.kindAgent")}
              </button>
            </div>
          </div>

          <div>
            <label className="block font-medium text-ink">{t("accessRequest.nameLabel")}</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={t("accessRequest.namePlaceholder")}
              className="mt-1 w-full rounded-xl border border-line bg-surface p-2.5 text-xs text-ink outline-none focus:border-primary"
              required
              maxLength={100}
            />
          </div>

          <div>
            <label className="block font-medium text-ink">{t("accessRequest.phoneLabel")}</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+963911223344"
              className="mt-1 w-full rounded-xl border border-line bg-surface p-2.5 font-mono text-xs text-ink outline-none focus:border-primary"
              required
            />
          </div>

          {kind === "agent" && (
            <>
              <div>
                <label className="block font-medium text-ink">
                  {t("accessRequest.agencyLabel")}
                </label>
                <input
                  type="text"
                  value={agencyName}
                  onChange={(e) => setAgencyName(e.target.value)}
                  placeholder={t("accessRequest.agencyPlaceholder")}
                  className="mt-1 w-full rounded-xl border border-line bg-surface p-2.5 text-xs text-ink outline-none focus:border-primary"
                  required
                />
              </div>

              <div>
                <label className="block font-medium text-ink">
                  {t("accessRequest.licenseLabel")}
                </label>
                <input
                  type="text"
                  value={licenseNo}
                  onChange={(e) => setLicenseNo(e.target.value)}
                  placeholder={t("accessRequest.licensePlaceholder")}
                  className="mt-1 w-full rounded-xl border border-line bg-surface p-2.5 text-xs text-ink outline-none focus:border-primary"
                />
              </div>
            </>
          )}

          <div>
            <label className="block font-medium text-ink">{t("accessRequest.reasonLabel")}</label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("accessRequest.reasonPlaceholder")}
              className="mt-1 w-full rounded-xl border border-line bg-surface p-2.5 text-xs text-ink outline-none focus:border-primary"
              rows={3}
              required
              minLength={10}
              maxLength={500}
            />
            <span className="text-[10px] text-ink-faint">{t("accessRequest.reasonHint")}</span>
          </div>

          <button
            type="submit"
            disabled={busy || !displayName.trim() || !phone.trim() || reason.trim().length < 10}
            className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-primary/90 disabled:opacity-50"
          >
            {busy ? t("accessRequest.submitting") : t("accessRequest.submitButton")}
          </button>
        </form>
      </div>
    </div>
  );
}
