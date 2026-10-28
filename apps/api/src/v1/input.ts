import type { Context } from "hono";
import type { User } from "@damascus/shared";
import type { V1Env } from "./app";

type Schema<T> = { safeParse(value: unknown): { success: true; data: T } | { success: false } };

/** The JSON body checked against `schema`, or null when it is not JSON or fails the schema. */
export async function readBody<T>(c: Context, schema: Schema<T>): Promise<T | null> {
  const body: unknown = await c.req.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  return parsed.success ? parsed.data : null;
}

/** The caller on a route guarded by a signed-in level. */
export function caller(c: Context<V1Env>): User {
  const user = c.get("user");
  if (!user) throw new Error("signed_in_route_without_user");
  return user;
}

/** A rolling day for the per-user limits in `RATE_LIMITS`, counted from the logs. */
export const RATE_WINDOW = "interval '1 day'";
