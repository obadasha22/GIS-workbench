import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalogSeed } from "@damascus/shared";
import { catalogSeedSql, SEED_BEGIN, SEED_END } from "./catalog-sql";

const file = new URL("../../migrations/005_catalog.sql", import.meta.url);

describe("migration 005", () => {
  it("seeds exactly the compiled catalog", () => {
    const sql = readFileSync(file, "utf8");
    const start = sql.indexOf(SEED_BEGIN);
    const end = sql.indexOf(SEED_END) + SEED_END.length;
    expect(start).toBeGreaterThan(0);
    const expected = catalogSeedSql(catalogSeed);
    if (process.env.UPDATE_CATALOG_SQL === "1")
      writeFileSync(file, sql.slice(0, start) + expected + sql.slice(end));
    else expect(sql.slice(start, end)).toBe(expected);
  });
});
