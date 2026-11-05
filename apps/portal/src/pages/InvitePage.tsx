import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { AlertCircle, CheckCircle2, Clock, Mail } from "lucide-react";
import { STAFF_ROLES, type InvitationPreview, type User } from "@damascus/shared";
import AccountFields, { accountReady, emptyAccount } from "../components/AccountFields";
import { usePortalSession } from "../data/session";
import { signIn, signUp } from "../lib/auth";
import { formatDate } from "../lib/format";

const primary =
  "w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-primary/90 disabled:opacity-50";
const textLink = "font-semibold text-primary underline";

/**
 * The one page an invited person needs. The link is the key: signed out, they create their
 * account here (or sign in) and the invitation is accepted in the same step; signed in and
 * pending, one button accepts it. An active account only takes an admin invitation.
 */
export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { api, status, user, refreshUser } = usePortalSession();

  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [newAccount, setNewAccount] = useState(true);
  const [account, setAccount] = useState(emptyAccount);
  const [challenge, setChallenge] = useState(0);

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
        if (!live) return;
        setPreview(data);
        // The address the team typed, as a starting point; any address works.
        setAccount((current) => (current.email ? current : { ...current, email: data.email }));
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

  /** Accepts with the account now signed in, then opens the back office or the map. */
  async function accept() {
    if (!token) return;
    try {
      const joined: User = await api.acceptInvitation(token);
      setAccepted(true);
      await refreshUser();
      const staff = (STAFF_ROLES as readonly string[]).includes(joined.role ?? "");
      setTimeout(() => {
        if (staff) window.location.assign("/admin/");
        else navigate("/", { replace: true });
      }, 1200);
    } catch (err: unknown) {
      const code = (err as Error).message;
      setError(t(`invite.errors.${code}`, { defaultValue: t("invite.acceptFailed") }));
    }
  }

  async function run(step: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await step();
    } catch {
      setError(t("auth.errors.failed"));
    } finally {
      setBusy(false);
    }
  }

  // Create the account (or sign in), load it, then accept: one press for the invitee.
  const submitAccount = () =>
    run(async () => {
      const failed = newAccount
        ? await signUp(account.email, account.password, account.name, account.turnstileToken)
        : await signIn(account.email, account.password);
      if (newAccount) {
        setAccount((current) => ({ ...current, turnstileToken: null }));
        setChallenge((count) => count + 1);
      }
      if (failed) {
        // The address already has an account: offer to sign in with it instead.
        if (failed === "user_already_exists" || failed === "email_exists") setNewAccount(false);
        setError(t(`auth.errors.${failed}`, { defaultValue: t("auth.errors.failed") }));
        return;
      }
      const signedIn = await refreshUser();
      if (!signedIn) {
        setError(t("auth.errors.account_unavailable"));
        return;
      }
      // An account that is already active only takes an admin invitation.
      if (signedIn.status === "active" && (preview?.role !== "admin" || signedIn.role === "admin"))
        return;
      await accept();
    });

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="size-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  const open = preview?.status === "open" && !accepted;
  // An active account takes only an admin invitation (becoming an admin).
  const promotion = preview?.role === "admin" && user?.role !== "admin";

  return (
    <div className="flex flex-1 items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated p-6 shadow-sm">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-primary-subtle text-primary">
          <Mail className="size-6" aria-hidden />
        </div>
        <h1 className="mt-4 text-center text-xl font-bold text-ink">{t("invite.title")}</h1>

        {preview && (
          <div className="mt-5 rounded-xl border border-line bg-surface p-4 text-start text-xs">
            <p className="text-ink-muted">
              {t("invite.from")}:{" "}
              <strong className="font-semibold text-ink">{preview.inviterName}</strong>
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

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-start text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"
          >
            <AlertCircle className="size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </div>
        )}

        {accepted && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-start text-xs text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
          >
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
            <span>{t("invite.acceptedSuccess")}</span>
          </div>
        )}

        {preview && preview.status !== "open" && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400">
            {t(`invite.state.${preview.status}`)}
          </div>
        )}

        {open && status === "unauthenticated" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy && accountReady(account, newAccount)) void submitAccount();
            }}
            className="mt-5 space-y-4"
          >
            <p className="text-xs leading-relaxed text-ink-muted">
              {t(newAccount ? "invite.createHint" : "invite.signInHint")}
            </p>
            <AccountFields
              values={account}
              onChange={(patch) => setAccount((current) => ({ ...current, ...patch }))}
              newAccount={newAccount}
              disabled={busy}
              challenge={challenge}
            />
            <button
              type="submit"
              disabled={busy || !accountReady(account, newAccount)}
              className={primary}
            >
              {busy
                ? t("invite.accepting")
                : t(newAccount ? "invite.createAndJoin" : "invite.signInAndJoin")}
            </button>
            <p className="text-center text-xs text-ink-muted">
              <button
                type="button"
                className={textLink}
                onClick={() => {
                  setNewAccount((value) => !value);
                  setError(null);
                }}
              >
                {t(newAccount ? "invite.haveAccount" : "invite.needAccount")}
              </button>
            </p>
          </form>
        )}

        {open && (status === "pending" || (status === "authenticated" && promotion)) && (
          <button
            type="button"
            onClick={() => void run(accept)}
            disabled={busy}
            className={`mt-6 ${primary}`}
          >
            {busy ? t("invite.accepting") : t("invite.acceptButton")}
          </button>
        )}

        {open && status === "authenticated" && !promotion && (
          <div className="mt-5 space-y-3 text-center text-xs text-ink-muted">
            <p>{t("invite.alreadyMember")}</p>
            <Link to="/" className={textLink}>
              {t("invite.goHome")}
            </Link>
          </div>
        )}

        {open && status === "blocked" && (
          <p className="mt-5 text-center text-xs text-ink-muted">
            {t("pending.blockedDescription")}
          </p>
        )}
      </div>
    </div>
  );
}
