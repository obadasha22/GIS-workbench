// Neon Auth in the browser. The client talks to /api/auth, which the Worker forwards to Neon Auth,
// so the session cookie is first-party: Safari blocks it on Neon's own domain. The API takes the
// short-lived JWT, which is kept in memory only. The SDK loads when first needed: the first paint
// doesn't wait for it, and sample mode never pays for it.

/** Empty means sample mode: development, unit tests, E2E and demos. */
export const API_BASE: string = import.meta.env.VITE_API_URL ?? "";
export const API_MODE = API_BASE !== "";

/** The error code (a key of `auth.errors`), or null when the call worked. */
export type AuthResult = { error: string | null; emailVerified: boolean };

async function createClient() {
  const { createAuthClient } = await import("@neondatabase/auth");
  return createAuthClient(new URL("/api/auth", window.location.origin).href);
}
let client: ReturnType<typeof createClient> | null = null;
const authClient = () => (client ??= createClient());

// The SDK renames Better Auth's codes (INVALID_EMAIL_OR_PASSWORD is invalid_credentials) and folds
// the ones it doesn't know into these two; only their message still tells them apart.
const FOLDED_CODES = ["validation_failed", "feature_not_supported"];
const CODE_BY_MESSAGE: [RegExp, string][] = [
  [/already exists/i, "user_already_exists"],
  [/too many/i, "too_many_attempts"],
  [/expired/i, "otp_expired"],
  [/otp/i, "invalid_otp"],
  [/origin/i, "invalid_origin"],
];

export function authErrorCode(error: unknown): string {
  const { code, message = "" } = (error ?? {}) as { code?: string; message?: string };
  if (code && !FOLDED_CODES.includes(code)) return code;
  return CODE_BY_MESSAGE.find(([pattern]) => pattern.test(message))?.[1] ?? code ?? "failed";
}

/** The SDK throws its errors rather than returning them: this gives one answer for both. */
async function attempt<T>(call: () => Promise<{ data?: T | null; error?: unknown }>) {
  try {
    const { data, error } = await call();
    return { data: data ?? null, error: error ? authErrorCode(error) : null };
  } catch (error) {
    return { data: null, error: authErrorCode(error) };
  }
}

/** Renew this long before expiry, so a token never dies on the way to the API. */
const RENEW_MS = 60_000;
let cached: { token: string; expiresAt: number } | null = null;
let renewing: Promise<string | null> | null = null;

function expiryOf(token: string): number {
  try {
    const payload = token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(atob(payload)) as { exp: number }).exp * 1000;
  } catch {
    return 0;
  }
}

/** The signed-in user's JWT, or null without a session. */
export function authToken(): Promise<string | null> {
  if (cached && cached.expiresAt - RENEW_MS > Date.now()) return Promise.resolve(cached.token);
  renewing ??= authClient()
    .then((auth) => auth.token())
    .then(({ data }) => {
      const token = data?.token ?? null;
      cached = token ? { token, expiresAt: expiryOf(token) } : null;
      return token;
    })
    .catch(() => null)
    .finally(() => {
      renewing = null;
    });
  return renewing;
}

export async function signIn(email: string, password: string): Promise<AuthResult> {
  cached = null;
  const auth = await authClient();
  const { data, error } = await attempt(() => auth.signIn.email({ email, password }));
  return { error, emailVerified: Boolean(data?.user?.emailVerified) };
}

export async function signUp(email: string, password: string): Promise<AuthResult> {
  cached = null;
  const auth = await authClient();
  const name = email.split("@")[0] || email;
  const { data, error } = await attempt(() => auth.signUp.email({ email, password, name }));
  return { error, emailVerified: Boolean(data?.user?.emailVerified) };
}

export async function sendVerificationCode(email: string): Promise<string | null> {
  const auth = await authClient();
  const { error } = await attempt(() =>
    auth.emailOtp.sendVerificationOtp({ email, type: "email-verification" }),
  );
  return error;
}

export async function verifyEmail(email: string, otp: string): Promise<string | null> {
  cached = null;
  const auth = await authClient();
  const { error } = await attempt(() => auth.emailOtp.verifyEmail({ email, otp }));
  return error;
}

export async function sendResetCode(email: string): Promise<string | null> {
  const auth = await authClient();
  const { error } = await attempt(() => auth.forgetPassword.emailOtp({ email }));
  return error;
}

export async function resetPassword(
  email: string,
  otp: string,
  password: string,
): Promise<string | null> {
  const auth = await authClient();
  const { error } = await attempt(() => auth.emailOtp.resetPassword({ email, otp, password }));
  return error;
}

export async function signOut(): Promise<void> {
  cached = null;
  if (API_MODE) await (await authClient()).signOut().catch(() => undefined);
}

/**
 * Where to go after signing in: a path on this site only, so a crafted link can't send someone
 * elsewhere (`//evil.example` and `/\evil.example` are other sites to a browser).
 */
export function safeNext(next: string | null): string | null {
  return next && /^\/(?![/\\])/.test(next) ? next : null;
}
