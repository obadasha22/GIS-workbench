import { createAuthClient } from "@neondatabase/auth";
import { BetterAuthReactAdapter } from "@neondatabase/auth/react/adapters";

function validAuthUrl(value: string | undefined): string | null {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" ? url.href.replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}
export const authUrl = validAuthUrl(import.meta.env.VITE_NEON_AUTH_URL);
// App's setup gate prevents mounting auth consumers when configuration is absent.
export const authClient = createAuthClient(authUrl ?? "https://configuration.invalid/auth", {
  adapter: BetterAuthReactAdapter(),
});
