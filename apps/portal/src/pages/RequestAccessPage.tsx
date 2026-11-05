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
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface-elevated p-6 shadow-sm">
        <h1 className="text-xl font-bold text-ink">{t("accessRequest.title")}</h1>
        <p className="mt-1 text-xs text-ink-muted">{t("accessRequest.subtitle")}</p>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
            {error}
            {hasAccount && (
              <>
                {" "}
                <Link to="/sign-in?next=/request-access" className="font-semibold underline">
                  {t("auth.signInButton")}
                </Link>
              </>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4 text-xs">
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

          {!signedOut && (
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
          )}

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
            disabled={busy || !ready}
            className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-primary/90 disabled:opacity-50"
          >
            {busy ? t("accessRequest.submitting") : t("accessRequest.submitButton")}
          </button>
        </form>
      </div>
    </div>
  );
}
