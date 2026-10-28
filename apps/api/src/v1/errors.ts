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

// Refusals a schema-valid input can still meet in the database, by SQLSTATE. Only the code is
// read, never the message.
const STATE_ERRORS: Record<string, [ApiError["error"], ContentfulStatusCode]> = {
  "23503": ["invalid_input", 400], // foreign_key_violation: the input names a missing record
  "23505": ["conflict", 409], // unique_violation: e.g. a unit label taken in the project
  "23514": ["invalid_input", 400], // check_violation: a table rule the schema does not cover
};
export function stateError(error: unknown): [ApiError["error"], ContentfulStatusCode] | null {
  const state = (error as { code?: unknown } | null)?.code;
  return typeof state === "string" ? (STATE_ERRORS[state] ?? null) : null;
}
