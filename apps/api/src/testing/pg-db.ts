import type { Pool } from "pg";
import type { Db, Row } from "../db";

// The Db interface over node-postgres, for the database tests against a local PostGIS
// (`pnpm -C apps/api db:up`). Never used by the Worker.
export function pgDb(pool: Pool): Db {
  return {
    query: async <T extends Row>(text: string, params: unknown[] = []) =>
      (await pool.query(text, params)).rows as T[],
    transaction: async (queries, options) => {
      const client = await pool.connect();
      try {
        await client.query(
          `BEGIN ISOLATION LEVEL REPEATABLE READ${options?.readOnly ? " READ ONLY" : ""}`,
        );
        const results: Row[][] = [];
        for (const q of queries) results.push((await client.query(q.text, q.params)).rows);
        await client.query("COMMIT");
        return results;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
