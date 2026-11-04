import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import Turnstile, { TURNSTILE_ENABLED } from "../components/Turnstile";
import { sampleUsers, usePortalSession } from "../data/session";
import { API_MODE, resetPassword, safeNext, sendResetCode, signIn, signUp } from "../lib/auth";

type Mode = "signIn" | "signUp" | "forgot" | "reset";
const PASSWORD_MIN = 8;
const field =
  "mt-1.5 w-full rounded-xl border border-line bg-surface p-2.5 text-sm text-ink outline-none focus:border-primary";
const primary =
  "w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-primary/90 disabled:opacity-50";
const textLink = "font-semibold text-primary underline";

export default function SignInPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, status, refreshUser, useSample } = usePortalSession();
  const next = safeNext(searchParams.get("next"));

  const [mode, setMode] = useState<Mode>(
    searchParams.get("mode") === "signUp" ? "signUp" : "signIn",
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  // A Turnstile token works once, so a retry remounts the widget (UX-13).
  const [challenge, setChallenge] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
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
  // New accounts start pending; the effect above sends them to /pending until approved.
  const submitSignUp = () =>
    step(async () => {
      const failed = await signUp(email, password, name.trim(), turnstileToken);
      setTurnstileToken(null);
      setChallenge((count) => count + 1);
      await enter(failed);
    });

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
    signUp: submitSignUp,
    forgot: submitForgot,
    reset: submitReset,
  }[mode];
  const needsPassword = mode === "signIn" || mode === "signUp" || mode === "reset";
  const needsCode = mode === "reset";
  const ready =
    email.trim() !== "" &&
    (!needsPassword || password.length >= (mode === "signIn" ? 1 : PASSWORD_MIN)) &&
    (mode !== "signUp" || !API_MODE || !TURNSTILE_ENABLED || turnstileToken !== null) &&
    (!needsCode || code.trim() !== "") &&
    (mode !== "signUp" || name.trim() !== "");

  const go = (target: Mode) => {
    setMode(target);
    setError(null);
    setNotice(null);
  };

  if (!API_MODE) {
    return (
      <Card title={t("auth.signInTitle")} subtitle={t("auth.sampleSubtitle")}>
        <div className="mt-5 flex flex-col gap-1.5">
          {sampleUsers.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => useSample(sample.id)}
              className="rounded-lg border border-line bg-surface px-3 py-2 text-start text-xs text-ink hover:bg-surface-elevated"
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
          className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="mt-4 rounded-xl border border-line bg-surface p-3 text-xs text-ink"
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
        {mode === "signUp" && (
          <label className="block text-xs font-medium text-ink">
            {t("auth.name")}
            <input
              type="text"
              autoComplete="name"
              required
              minLength={1}
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
              className={field}
            />
          </label>
        )}
        <label className="block text-xs font-medium text-ink">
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
          <label className="block text-xs font-medium text-ink">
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
          <label className="block text-xs font-medium text-ink">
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
              <span className="mt-1 block text-[11px] font-normal text-ink-muted">
                {t("auth.passwordHint", { count: PASSWORD_MIN })}
              </span>
            )}
          </label>
        )}

        {mode === "signUp" && API_MODE && (
          <Turnstile key={challenge} onToken={setTurnstileToken} />
        )}

        <button type="submit" disabled={busy || !ready} className={primary}>
          {busy ? t("auth.working") : t(`auth.${mode}Button`)}
        </button>
      </form>

      <div className="mt-5 space-y-2 text-center text-xs text-ink-muted">
        {mode === "signIn" && (
          <>
            <p>
              <button type="button" className={textLink} onClick={() => go("forgot")}>
                {t("auth.forgotLink")}
              </button>
            </p>
            <p>
              {t("auth.noAccountPrompt")}{" "}
              <button type="button" className={textLink} onClick={() => go("signUp")}>
                {t("auth.signUpLink")}
              </button>
            </p>
            <p>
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
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated p-6 shadow-sm">
        <h1 className="text-xl font-bold text-ink">{title}</h1>
        <p className="mt-1 text-xs text-ink-muted">{subtitle}</p>
        {children}
      </div>
    </div>
  );
}
