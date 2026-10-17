import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate } from "react-router";
import { authClient } from "../lib/auth-client";

type Mode = "signIn" | "signUp";

export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const session = authClient.useSession();
  const [mode, setMode] = useState<Mode>("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [showError, setShowError] = useState(false);
  const [showNotice, setShowNotice] = useState(false);

  if (session.data?.user) {
    return <Navigate to="/" replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setPending(true);
    setShowError(false);
    setShowNotice(false);

    try {
      const result =
        mode === "signUp"
          ? await authClient.signUp.email({
              name: email.split("@")[0] || email,
              email,
              password,
            })
          : await authClient.signIn.email({ email, password });

      if (result.error) {
        setPending(false);
        setShowError(true);
        return;
      }

      const { data } = await authClient.getSession();
      setPending(false);

      if (data?.user) {
        navigate("/");
        return;
      }

      if (mode === "signUp") {
        setShowNotice(true);
        setMode("signIn");
        return;
      }

      setShowError(true);
    } catch {
      setPending(false);
      setShowError(true);
    }
  }

  function toggleMode(): void {
    setMode((current) => (current === "signIn" ? "signUp" : "signIn"));
    setShowError(false);
    setShowNotice(false);
  }

  return (
    <div className="mx-auto mt-16 max-w-sm">
      <form
        className="rounded-lg border border-line bg-white p-6"
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        <h1 className="text-xl font-bold">
          {mode === "signIn" ? t("login.title") : t("login.signUpTitle")}
        </h1>
        <label className="mt-4 block text-sm">
          {t("login.email")}
          <input
            type="email"
            autoComplete="email"
            required
            data-testid="login-email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={pending}
            className="mt-1 w-full rounded border border-line bg-white px-3 py-2"
          />
        </label>
        <label className="mt-4 block text-sm">
          {t("login.password")}
          <input
            type="password"
            autoComplete={mode === "signUp" ? "new-password" : "current-password"}
            required
            data-testid="login-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={pending}
            className="mt-1 w-full rounded border border-line bg-white px-3 py-2"
          />
        </label>
        <button
          type="submit"
          data-testid="login-submit"
          disabled={pending}
          className={`mt-6 w-full rounded bg-primary py-2 text-white ${
            pending ? "opacity-60" : ""
          }`}
        >
          {pending
            ? t("login.loading")
            : mode === "signIn"
              ? t("login.submit")
              : t("login.submitSignUp")}
        </button>
        {showError ? (
          <p
            role="alert"
            data-testid="login-error"
            className="mt-4 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {t("login.error")}
          </p>
        ) : null}
        {showNotice ? (
          <p
            role="status"
            data-testid="login-notice"
            className="mt-4 rounded border border-line bg-surface px-3 py-2 text-sm text-muted"
          >
            {t("login.verifyNote")}
          </p>
        ) : null}
        <button
          type="button"
          data-testid="login-toggle"
          onClick={toggleMode}
          className="mt-4 w-full text-center text-sm text-muted underline"
        >
          {mode === "signIn" ? t("login.toggleToSignUp") : t("login.toggleToSignIn")}
        </button>
      </form>
    </div>
  );
}
