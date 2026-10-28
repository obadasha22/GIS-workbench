import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ApiError } from "@damascus/shared";

/** An `{ error }` body from the contract's code list; errors are never cached. */
export function fail(c: Context, code: ApiError["error"], status: ContentfulStatusCode) {
  c.header("Cache-Control", "private, no-store");
  return c.json({ error: code }, status);
}

// Raised by the triggers in 002_realestate.sql. Only an exact message match is passed on, so no
// other database text can reach a response.
const TRIGGER_ERRORS = ["outside_region", "parcel_overlap", "shares_exceeded"] as const;
export function triggerError(error: unknown): (typeof TRIGGER_ERRORS)[number] | null {
  const message = error instanceof Error ? error.message : "";
  return TRIGGER_ERRORS.find((code) => code === message) ?? null;
}
