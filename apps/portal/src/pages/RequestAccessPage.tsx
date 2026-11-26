import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate } from "react-router";
import type { AccessRequestKind } from "@damascus/shared";
import AccountFields, { accountReady, emptyAccount } from "../components/AccountFields";
import { usePortalSession } from "../data/session";
import { signUp } from "../lib/auth";

/**
 * The door for someone without an invitation: one screen that creates the account and sends
 * the request together. A signed-in pending account (say, after a rejection) only sends the
 * request.
 */
export default function RequestAccessPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { api, status, user, refreshUser } = usePortalSession();

  const [account, setAccount] = useState(emptyAccount);
  const [challenge, setChallenge] = useState(0);
  const [kind, setKind] = useState<AccessRequestKind>("member");
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [phone, setPhone] = useState("+963");
  const [reason, setReason] = useState("");
  const [agencyName, setAgencyName] = useState("");
  const [licenseNo, setLicenseNo] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasAccount, setHasAccount] = useState(false);

  // The account's name, once it has loaded.
  useEffect(() => {
    if (user?.displayName) setDisplayName((current) => current || user.displayName);
  }, [user?.displayName]);

  if (status === "loading") return null;
  if (status === "authenticated") return <Navigate to="/" replace />;
  if (status === "blocked") return <Navigate to="/pending" replace />;
  const signedOut = status === "unauthenticated";
  const name = signedOut ? account.name : displayName;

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
    setHasAccount(false);
    try {
      if (signedOut) {
        const failed = await signUp(
          account.email,
          account.password,
          account.name,
          account.turnstileToken,
        );
        setAccount((current) => ({ ...current, turnstileToken: null }));
        setChallenge((count) => count + 1);
        if (failed) {
          setHasAccount(failed === "user_already_exists" || failed === "email_exists");
          setError(t(`auth.errors.${failed}`, { defaultValue: t("auth.errors.failed") }));
          return;
        }
        // From here the page shows the signed-in form, with everything typed kept.
        setDisplayName(account.name);
        const created = await refreshUser();
        if (!created) {
          setError(t("auth.errors.account_unavailable"));
          return;
        }
        if (created.status !== "pending") return;
      }
      await api.submitAccessRequest({
        kind,
        displayName: name.trim(),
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

  const ready =
    (signedOut ? accountReady(account, true) : displayName.trim() !== "") &&
    phone.trim() !== "" &&
    reason.trim().length >= 10;

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-8">
      <div className="w-full max-w-lg rounded-[4px] border border-line bg-surface-elevated p-6 shadow-sm dark:shadow-none">
        <h1 className="gis-h2 text-ink">{t("accessRequest.title")}</h1>
        <p className="mt-1.5 text-sm text-ink-muted">{t("accessRequest.subtitle")}</p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-[4px] border border-danger/30 bg-danger-subtle p-3 text-sm font-medium text-danger"
          >
            {error}
            {hasAccount && (
              <>
                {" "}
                <Link to="/sign-in?next=/request-access" className="font-bold underline">
                  {t("auth.signInButton")}
                </Link>
              </>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4 text-sm">
          {signedOut && (
            <AccountFields
              values={account}
              onChange={(patch) => setAccount((current) => ({ ...current, ...patch }))}
              newAccount
              disabled={busy}
              challenge={challenge}
            />
          )}

          <div>
            <label className="block text-sm font-medium text-ink">
              {t("accessRequest.kindLabel")}
            </label>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setKind("member")}
                className={`min-h-11 rounded-[4px] border p-2.5 text-center text-sm font-bold transition-colors ${
                  kind === "member"
                    ? "border-primary bg-primary-subtle text-primary-strong"
                    : "border-line bg-surface-sunken text-ink hover:border-line-strong"
                }`}
              >
                {t("accessRequest.kindMember")}
              </button>
              <button
                type="button"
                onClick={() => setKind("agent")}
                className={`min-h-11 rounded-[4px] border p-2.5 text-center text-sm font-bold transition-colors ${
                  kind === "agent"
                    ? "border-primary bg-primary-subtle text-primary-strong"
                    : "border-line bg-surface-sunken text-ink hover:border-line-strong"
                }`}
              >
                {t("accessRequest.kindAgent")}
              </button>
            </div>
          </div>

          {!signedOut && (
            <div>
              <label className="block text-sm font-medium text-ink">
                {t("accessRequest.nameLabel")}
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t("accessRequest.namePlaceholder")}
                className="gis-input mt-1.5"
                required
                maxLength={100}
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-ink">
              {t("accessRequest.phoneLabel")}
            </label>
            <input
              type="tel"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+963911223344"
              className="gis-input mt-1.5 ltr-nums"
              required
            />
          </div>

          {kind === "agent" && (
            <>
              <div>
                <label className="block text-sm font-medium text-ink">
                  {t("accessRequest.agencyLabel")}
                </label>
                <input
                  type="text"
                  value={agencyName}
                  onChange={(e) => setAgencyName(e.target.value)}
                  placeholder={t("accessRequest.agencyPlaceholder")}
                  className="gis-input mt-1.5"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-ink">
                  {t("accessRequest.licenseLabel")}
                </label>
                <input
                  type="text"
                  value={licenseNo}
                  onChange={(e) => setLicenseNo(e.target.value)}
                  placeholder={t("accessRequest.licensePlaceholder")}
                  className="gis-input mt-1.5"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-sm font-medium text-ink">
              {t("accessRequest.reasonLabel")}
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("accessRequest.reasonPlaceholder")}
              className="gis-input mt-1.5 py-2.5"
              rows={3}
              required
              minLength={10}
              maxLength={500}
            />
            <span className="mt-1.5 block text-sm text-ink-muted">
              {t("accessRequest.reasonHint")}
            </span>
          </div>

          <button
            type="submit"
            disabled={busy || !ready}
            className="gis-button-text min-h-11 w-full rounded-[4px] bg-primary px-4 py-2.5 text-on-primary shadow-sm transition-colors hover:bg-primary-hover disabled:opacity-50 dark:shadow-none"
          >
            {busy ? t("accessRequest.submitting") : t("accessRequest.submitButton")}
          </button>
        </form>
      </div>
    </div>
  );
}
