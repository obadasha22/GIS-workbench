import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { ApiBackOffice } from "./data/api";
import { errorCode, useSession } from "./session";
import { Button, Field, FormMessage, inputClass } from "./ui";

export default function SignInPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, signIn } = useSession();

  const [tokenInput, setTokenInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // If already signed in, redirect to admin home
  useEffect(() => {
    if (user && user.status === "active") {
      navigate("/admin", { replace: true });
    }
  }, [user, navigate]);

  // Handle token passed via URL parameter or hash from Neon Auth callback
  useEffect(() => {
    const urlToken = searchParams.get("token");
    const hash = window.location.hash;
    const hashToken = hash.includes("access_token=")
      ? new URLSearchParams(hash.slice(1)).get("access_token")
      : null;

    const token = urlToken || hashToken;
    if (token) {
      handleTokenSignIn(token);
    }
  }, [searchParams]);

  async function handleTokenSignIn(token: string) {
    setBusy(true);
    setError(null);
    try {
      const api = new ApiBackOffice("/api/v1", () => token);
      const profile = await api.me();
      if (profile.status !== "active") {
        setError(t("admin.signIn.notApproved"));
        return;
      }
      signIn(token, profile);
      navigate("/admin", { replace: true });
    } catch (err) {
      const code = errorCode(err);
      if (code === "not_approved") {
        setError(t("admin.signIn.notApproved"));
      } else {
        setError(t("admin.signIn.failed"));
      }
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    await handleTokenSignIn(tokenInput.trim());
  }

  return (
    <div className="flex min-h-[70vh] items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated p-6 shadow-sm">
        <h1 className="text-xl font-bold text-ink">{t("admin.signIn.title")}</h1>
        <p className="mt-1 text-sm text-ink-muted">{t("admin.signIn.subtitle")}</p>

        {error && (
          <div className="mt-4">
            <FormMessage tone="error">{error}</FormMessage>
          </div>
        )}

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <Field label={t("admin.signIn.tokenLabel")}>
            <textarea
              className={`${inputClass} font-mono text-xs`}
              rows={3}
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Bearer token / Neon Auth JWT"
              disabled={busy}
              required
            />
          </Field>

          <Button type="submit" tone="primary" disabled={busy || !tokenInput.trim()}>
            {busy ? t("admin.signIn.loading") : t("admin.signIn.submit")}
          </Button>
        </form>
      </div>
    </div>
  );
}
