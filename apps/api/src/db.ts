import { neon } from "@neondatabase/serverless";

// The real-estate routes talk to PostgreSQL through this small interface, so the same SQL runs
// on Neon's HTTP driver in the Worker and on a local PostGIS in the database tests. Neon over
// HTTP has no interactive transactions: a write is one statement (CTEs) or one batch.
export type Row = Record<string, unknown>;
export type Query = { text: string; params: unknown[] };
export type Db = {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
  /** Runs the statements in one transaction and returns each statement's rows. */
  transaction(queries: Query[], options?: { readOnly?: boolean }): Promise<Row[][]>;
};

export function neonDb(url: string): Db {
  const sql = neon(url, { fetchOptions: { signal: AbortSignal.timeout(10000) } });
  return {
    query: async <T extends Row>(text: string, params: unknown[] = []) =>
      (await sql.query(text, params)) as T[],
    transaction: async (queries, options) =>
      (await sql.transaction(
        queries.map((q) => sql.query(q.text, q.params)),
        { isolationLevel: "RepeatableRead", readOnly: options?.readOnly ?? false },
      )) as Row[][],
  };
}

/** A timestamptz column as the contract's UTC ISO string, whatever the driver's type parsing. */
export function iso(column: string): string {
  return `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
}
