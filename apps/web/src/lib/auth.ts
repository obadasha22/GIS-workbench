// Neon Auth in the back office: the JWT for the API and signing out. A trimmed copy of
// apps/portal/src/lib/auth.ts; signing in happens on the members' app page at /sign-in, and the
// session cookie is shared because both apps live on one origin.

/** Empty means sample mode: development, unit tests, E2E and demos. */
export const API_BASE: string = import.meta.env.VITE_API_URL ?? "";
export const API_MODE = API_BASE !== "";

async function createClient() {
  const { createAuthClient } = await import("@neondatabase/auth");
  return createAuthClient(new URL("/api/auth", window.location.origin).href);
}
let client: ReturnType<typeof createClient> | null = null;
const authClient = () => (client ??= createClient());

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

export async function signOut(): Promise<void> {
  cached = null;
  await (await authClient()).signOut().catch(() => undefined);
}
