// The one place that decides whether a database URL may be used by the local test harness.
// It only reads the URL: it never connects, so the checks work without a database.
// Shared by scripts/local-db.mjs and src/testing/pg-db.ts, so the script and the database
// tests cannot drift apart.

export const TEST_DATABASE_NAME = "gis_test";
export const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "::1"];

/**
 * Throws unless the URL points at the local test database: a postgres URL on a loopback host
 * with the database `gis_test`, without query parameters or a fragment.
 */
export function assertTestDbTarget(url) {
  if (typeof url !== "string" || url.trim() === "")
    throw new Error(
      "TEST_DATABASE_URL is not set. The database tests only run against the local test " +
        `database ${TEST_DATABASE_NAME} on a loopback port.`,
    );
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("TEST_DATABASE_URL is not a valid URL.");
  }
  // The pg driver can use query parameters in place of the URL's host and port.
  if (url.includes("?") || url.includes("#"))
    throw new Error("TEST_DATABASE_URL must not contain query parameters or a fragment.");
  const scheme = parsed.protocol.replace(/:$/, "");
  if (scheme !== "postgres" && scheme !== "postgresql")
    throw new Error("TEST_DATABASE_URL must use postgres:// or postgresql://.");
  // An IPv6 host keeps its brackets in the URL.
  const host = parsed.hostname.replace(/^\[/, "").replace(/\]$/, "");
  if (!LOOPBACK_HOSTS.includes(host))
    throw new Error(
      `TEST_DATABASE_URL must point at a loopback host (${LOOPBACK_HOSTS.join(", ")}).`,
    );
  if (parsed.pathname !== `/${TEST_DATABASE_NAME}`)
    throw new Error(`TEST_DATABASE_URL must use the database ${TEST_DATABASE_NAME}.`);
}
