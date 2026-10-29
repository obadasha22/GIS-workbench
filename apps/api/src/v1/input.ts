import type { Context } from "hono";
import { hasAccess, type User } from "@damascus/shared";
import type { V1Env } from "./app";

type Schema<T> = { safeParse(value: unknown): { success: true; data: T } | { success: false } };

/** The JSON body checked against `schema`, or null when it is not JSON or fails the schema. */
export async function readBody<T>(c: Context, schema: Schema<T>): Promise<T | null> {
  const body: unknown = await c.req.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  return parsed.success ? parsed.data : null;
}

/** The URL query when every key is one of `allowed` and appears once; null otherwise. */
export function readQuery<K extends string>(
  c: Context,
  allowed: readonly K[],
): Partial<Record<K, string>> | null {
  const query = c.req.queries();
  const keys = Object.keys(query);
  if (keys.some((key) => !(allowed as readonly string[]).includes(key) || query[key]!.length > 1))
    return null;
  return Object.fromEntries(keys.map((key) => [key, query[key]![0]])) as Partial<Record<K, string>>;
}

/** Rows per page of a back-office list (`pageOf`). */
export const PAGE_SIZE = 50;
/** A `page` parameter: 1 when left out, null when it is not a whole number from 1 to 1000. */
export function pageNumber(text: string | undefined): number | null {
  if (text === undefined) return 1;
  const page = /^[1-9][0-9]{0,3}$/.test(text) ? Number(text) : 0;
  return page >= 1 && page <= 1000 ? page : null;
}

/** The caller on a route guarded by a signed-in level. */
export function caller(c: Context<V1Env>): User {
  const user = c.get("user");
  if (!user) throw new Error("signed_in_route_without_user");
  return user;
}

/**
 * Agents reach only the records they authored; data entry and above reach all. The answer is
 * the author id to filter on, or null for no filter.
 */
export function ownOnly(user: User): string | null {
  return hasAccess(user, "data_entry") ? null : user.id;
}

/** A rolling day for the per-user limits in `RATE_LIMITS`, counted from the logs. */
export const RATE_WINDOW = "interval '1 day'";
