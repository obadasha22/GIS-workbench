import { useTranslation } from "react-i18next";
import Turnstile, { TURNSTILE_ENABLED } from "./Turnstile";
import { API_MODE } from "../lib/auth";

export const PASSWORD_MIN = 8;
export const fieldClass =
  "mt-1.5 w-full rounded-xl border border-line bg-surface p-2.5 text-sm text-ink outline-none focus:border-primary";

export type AccountValues = {
  name: string;
  email: string;
  password: string;
  turnstileToken: string | null;
};
export const emptyAccount: AccountValues = {
  name: "",
  email: "",
  password: "",
  turnstileToken: null,
};

/** Every field filled in: a new account's, or the email and password to sign in. */
export function accountReady(values: AccountValues, newAccount: boolean): boolean {
  return (
    values.email.trim() !== "" &&
    (newAccount
      ? values.name.trim() !== "" &&
        values.password.length >= PASSWORD_MIN &&
        (!API_MODE || !TURNSTILE_ENABLED || values.turnstileToken !== null)
      : values.password.length >= 1)
  );
}

/**
 * The name, email and password of a new account (or the email and password to sign in), shared
 * by the invitation page and the request-access page. `challenge` remounts the Turnstile widget,
 * whose token works once (UX-13).
 */
export default function AccountFields({
  values,
  onChange,
  newAccount,
  disabled,
  challenge,
}: {
  values: AccountValues;
  /** A patch, so the Turnstile callback never writes back stale values. */
  onChange: (patch: Partial<AccountValues>) => void;
  newAccount: boolean;
  disabled: boolean;
  challenge: number;
}) {
  const { t } = useTranslation();
  const set = onChange;
  return (
    <>
      {newAccount && (
        <label className="block text-xs font-medium text-ink">
          {t("auth.name")}
          <input
            type="text"
            autoComplete="name"
            required
            maxLength={100}
            value={values.name}
            onChange={(e) => set({ name: e.target.value })}
            disabled={disabled}
            className={fieldClass}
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
          value={values.email}
          onChange={(e) => set({ email: e.target.value })}
          disabled={disabled}
          className={fieldClass}
        />
      </label>
      <label className="block text-xs font-medium text-ink">
        {t("auth.password")}
        <input
          type="password"
          dir="ltr"
          autoComplete={newAccount ? "new-password" : "current-password"}
          minLength={newAccount ? PASSWORD_MIN : undefined}
          required
          value={values.password}
          onChange={(e) => set({ password: e.target.value })}
          disabled={disabled}
          className={fieldClass}
        />
        {newAccount && (
          <span className="mt-1 block text-[11px] font-normal text-ink-muted">
            {t("auth.passwordHint", { count: PASSWORD_MIN })}
          </span>
        )}
      </label>
      {newAccount && API_MODE && (
        <Turnstile key={challenge} onToken={(token) => set({ turnstileToken: token })} />
      )}
    </>
  );
}
