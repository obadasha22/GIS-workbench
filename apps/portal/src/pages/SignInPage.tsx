import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import { usePortalSession } from "../data/session";

export default function SignInPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, status, signIn } = usePortalSession();

  const [tokenInput, setTokenInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "authenticated" && user?.status === "active") {
      navigate("/search", { replace: true });
    } else if (status === "pending") {
      navigate("/pending", { replace: true });
    }
  }, [status, user, navigate]);

  useEffect(() => {
    const urlToken = searchParams.get("token");
    const hash = window.location.hash;
    const hashToken = hash.includes("access_token=")
      ? new URLSearchParams(hash.slice(1)).get("access_token")
      : null;

    const token = urlToken || hashToken;
    if (token) {
      handleSignIn(token);
    }
  }, [searchParams]);

  async function handleSignIn(token: string) {
    setBusy(true);
    setError(null);
    try {
      await signIn(token);
    } catch (err: unknown) {
      const msg = (err as Error).message;
      if (msg === "not_approved") {
        navigate("/pending", { replace: true });
      } else {
        setError(t("auth.signInFailed"));
      }
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    await handleSignIn(tokenInput.trim());
  }

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated p-6 shadow-sm">
        <h1 className="text-xl font-bold text-ink">{t("auth.signInTitle")}</h1>
        <p className="mt-1 text-xs text-ink-muted">{t("auth.signInSubtitle")}</p>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-ink">
              {t("auth.tokenLabel")}
            </label>
            <textarea
              className="mt-1.5 w-full rounded-xl border border-line bg-surface p-2.5 font-mono text-xs text-ink outline-none focus:border-primary"
              rows={3}
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Neon Auth JWT / Bearer Token"
              disabled={busy}
              required
            />
          </div>

          <button
            type="submit"
            disabled={busy || !tokenInput.trim()}
            className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-primary/90 disabled:opacity-50"
          >
            {busy ? t("auth.verifying") : t("auth.signInButton")}
          </button>
        </form>

        {import.meta.env.DEV && (
          <div className="mt-6 border-t border-line pt-4">
            <p className="text-[11px] font-semibold text-ink-muted">{t("auth.devSwitchTitle")}</p>
            <div className="mt-2 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => handleSignIn("sample-member-1")}
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-start text-xs text-ink hover:bg-surface-elevated"
              >
                {t("auth.devSampleMember")} (sample-member-1)
              </button>
              <button
                type="button"
                onClick={() => handleSignIn("sample-agent-1")}
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-start text-xs text-ink hover:bg-surface-elevated"
              >
                {t("auth.devSampleAgent")} (sample-agent-1)
              </button>
              <button
                type="button"
                onClick={() => handleSignIn("sample-pending-1")}
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-start text-xs text-ink hover:bg-surface-elevated"
              >
                {t("auth.devSamplePending")} (sample-pending-1)
              </button>
            </div>
          </div>
        )}

        <div className="mt-6 text-center text-xs text-ink-muted">
          <span>{t("auth.noAccountPrompt")}</span>{" "}
          <Link to="/request-access" className="font-semibold text-primary underline">
            {t("auth.requestAccessLink")}
          </Link>
        </div>
      </div>
    </div>
  );
}
