import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import { sampleUsers, usePortalSession } from "../data/session";
import { API_MODE, resetPassword, safeNext, sendResetCode, signIn } from "../lib/auth";

// New accounts start on /request-access (or on an invitation link), never here.
type Mode = "signIn" | "forgot" | "reset";
const PASSWORD_MIN = 8;
const field = "gis-input mt-1.5";
const primary =
  "gis-button-text min-h-11 w-full rounded-[4px] bg-primary px-4 py-2.5 text-on-primary shadow-sm transition-colors hover:bg-primary-hover disabled:opacity-50 dark:shadow-none";
const textLink = "font-bold text-link underline hover:text-primary-hover";

export default function SignInPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, status, refreshUser, useSample } = usePortalSession();
  const next = safeNext(searchParams.get("next"));

  const [mode, setMode] = useState<Mode>("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Already signed in, or just finished: on to `next`, or to the page for this account's status.
  useEffect(() => {
    if (status === "loading" || status === "unauthenticated" || !user) return;
    if (next?.startsWith("/admin")) window.location.assign(next);
    else navigate(next ?? (status === "authenticated" ? "/" : "/pending"), { replace: true });
  }, [status, user, next, navigate]);

  const show = (code: string | null) =>
    setError(code && t(`auth.errors.${code}`, { defaultValue: t("auth.errors.failed") }));

  /** Runs one step, with the button busy and any thrown network error shown as a failure. */
  async function step(run: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await run();
    } catch {
      show("failed");
    } finally {
      setBusy(false);
    }
  }

  /**
   * After Neon Auth accepted the email and password: load the account, which the effect above
   * then follows. Signed in but no account means the API refused or failed, so say so instead
   * of leaving the form as it was.
   */
  async function enter(failed: string | null) {
    if (failed) return show(failed);
    if (!(await refreshUser())) show("account_unavailable");
  }

  const submitSignIn = () => step(async () => enter(await signIn(email, password)));
  const submitForgot = () =>
    step(async () => {
      const failed = await sendResetCode(email);
      if (failed) return show(failed);
      setMode("reset");
      setNotice(t("auth.codeSent", { email }));
    });

  const submitReset = () =>
    step(async () => {
      const failed = await resetPassword(email, code, password);
      if (failed) return show(failed);
      setCode("");
      setPassword("");
      setMode("signIn");
      setNotice(t("auth.passwordChanged"));
    });

  const submit = {
    signIn: submitSignIn,
    forgot: submitForgot,
    reset: submitReset,
  }[mode];
  const needsPassword = mode === "signIn" || mode === "reset";
  const needsCode = mode === "reset";
  const ready =
    email.trim() !== "" &&
    (!needsPassword || password.length >= (mode === "signIn" ? 1 : PASSWORD_MIN)) &&
    (!needsCode || code.trim() !== "");

  const go = (target: Mode) => {
    setMode(target);
    setError(null);
    setNotice(null);
  };

  if (!API_MODE) {
    return (
      <Card title={t("auth.signInTitle")} subtitle={t("auth.sampleSubtitle")}>
        <div className="mt-5 flex flex-col gap-2">
          {sampleUsers.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => useSample(sample.id)}
              className="min-h-11 rounded-[4px] border border-line bg-surface-sunken px-3.5 py-2.5 text-start text-sm font-medium text-ink transition-colors hover:border-primary hover:bg-primary-subtle"
            >
              {sample.displayName}
            </button>
          ))}
        </div>
      </Card>
    );
  }

  return (
    <Card title={t(`auth.${mode}Title`)} subtitle={t(`auth.${mode}Subtitle`)}>
      {error && (
        <div
          role="alert"
          className="mt-4 rounded-[4px] border border-danger/30 bg-danger-subtle p-3 text-sm font-medium text-danger"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="mt-4 rounded-[4px] border border-primary/25 bg-primary-subtle p-3 text-sm font-medium text-primary-strong"
        >
          {notice}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !busy) void submit();
        }}
        className="mt-5 space-y-4"
      >
        <label className="block text-sm font-medium text-ink">
          {t("auth.email")}
          <input
            type="email"
            dir="ltr"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
            className={field}
          />
        </label>
        {needsCode && (
          <label className="block text-sm font-medium text-ink">
            {t("auth.code")}
            <input
              inputMode="numeric"
              dir="ltr"
              autoComplete="one-time-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              disabled={busy}
              className={field}
            />
          </label>
        )}
        {needsPassword && (
          <label className="block text-sm font-medium text-ink">
            {t(mode === "reset" ? "auth.newPassword" : "auth.password")}
            <input
              type="password"
              dir="ltr"
              autoComplete={mode === "signIn" ? "current-password" : "new-password"}
              minLength={mode === "signIn" ? undefined : PASSWORD_MIN}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
              className={field}
            />
            {mode !== "signIn" && (
              <span className="mt-1.5 block text-sm font-medium text-ink-muted">
                {t("auth.passwordHint", { count: PASSWORD_MIN })}
              </span>
            )}
          </label>
        )}

        <button type="submit" disabled={busy || !ready} className={primary}>
          {busy ? t("auth.working") : t(`auth.${mode}Button`)}
        </button>
      </form>

      <div className="mt-5 space-y-2.5 text-center text-sm text-ink-muted">
        {mode === "signIn" && (
          <>
            <p>
              <button type="button" className={textLink} onClick={() => go("forgot")}>
                {t("auth.forgotLink")}
              </button>
            </p>
            <p>
              {t("auth.noAccountPrompt")}{" "}
              <Link to="/request-access" className={textLink}>
                {t("auth.requestAccessLink")}
              </Link>
            </p>
          </>
        )}
        {mode !== "signIn" && (
          <p>
            <button type="button" className={textLink} onClick={() => go("signIn")}>
              {t("auth.backToSignIn")}
            </button>
          </p>
        )}
      </div>
    </Card>
  );
}

function Card({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-[4px] border border-line bg-surface-elevated p-6 shadow-sm dark:shadow-none">
        <h1 className="gis-h2 text-ink">{title}</h1>
        <p className="mt-1.5 text-sm text-ink-muted">{subtitle}</p>
        {children}
      </div>
    </div>
  );
}
