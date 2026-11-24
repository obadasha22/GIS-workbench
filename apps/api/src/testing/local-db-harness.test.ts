import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { discoverMigrations } from "../../scripts/migrations.mjs";
import { assertTestDbTarget } from "../../scripts/test-db-target.mjs";
import { testDbPool } from "./pg-db";

// The local database harness, without a database: the guard that says which URL the tests may
// use, and the discovery of the migrations folder.

const DEFAULT_URL = "postgres://postgres:postgres@127.0.0.1:54329/gis_test";

const folders: string[] = [];

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "gis-migrations-"));
  folders.push(dir);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("the local database target", () => {
  it("takes the default url and the other loopback forms", () => {
    expect(() => assertTestDbTarget(DEFAULT_URL)).not.toThrow();
    expect(() =>
      assertTestDbTarget("postgresql://postgres:postgres@localhost:5432/gis_test"),
    ).not.toThrow();
    expect(() =>
      assertTestDbTarget("postgres://postgres:postgres@[::1]:54329/gis_test"),
    ).not.toThrow();
  });

  it("refuses a missing url", () => {
    expect(() => assertTestDbTarget(undefined)).toThrow(/TEST_DATABASE_URL is not set/);
    expect(() => assertTestDbTarget("")).toThrow(/TEST_DATABASE_URL is not set/);
  });

  it("refuses a url that is not a url", () => {
    expect(() => assertTestDbTarget("not a url with a password")).toThrow(
      /^TEST_DATABASE_URL is not a valid URL\.$/,
    );
  });

  it.each(["?host=example.invalid", "?port=5432", "?sslkey=unexpected.pem", "#fragment"])(
    "rejects unsafe connection string suffix %s before it reaches pg",
    (suffix) => {
      expect(() => testDbPool(`${DEFAULT_URL}${suffix}`)).toThrow(/query parameters or a fragment/);
    },
  );

  it("refuses another scheme", () => {
    expect(() => assertTestDbTarget("mysql://postgres:postgres@127.0.0.1:54329/gis_test")).toThrow(
      /postgres/,
    );
  });

  it("refuses a host that is not loopback", () => {
    expect(() =>
      assertTestDbTarget("postgres://user:pass@ep-cool-name.us-east-2.aws.neon.tech/gis_test"),
    ).toThrow(/loopback/);
  });

  it("refuses another database", () => {
    expect(() => assertTestDbTarget("postgres://postgres:postgres@127.0.0.1:54329/gis")).toThrow(
      /gis_test/,
    );
  });
});

describe("the migrations folder", () => {
  it("takes the files in order", () => {
    const dir = folder({ "001_first.sql": "SELECT 1;", "002_second.sql": "SELECT 2;" });
    const migrations = discoverMigrations(dir);
    expect(migrations.map((migration) => migration.name)).toEqual([
      "001_first.sql",
      "002_second.sql",
    ]);
    expect(migrations.map((migration) => migration.ordinal)).toEqual([1, 2]);
    expect(migrations[0]?.sql).toBe("SELECT 1;");
  });

  it("gives the same checksum every time", () => {
    const dir = folder({ "001_first.sql": "SELECT 1;" });
    expect(discoverMigrations(dir)[0]?.sha256).toBe(discoverMigrations(dir)[0]?.sha256);
    expect(discoverMigrations(dir)[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses a gap in the numbers", () => {
    const dir = folder({ "001_first.sql": "SELECT 1;", "003_third.sql": "SELECT 3;" });
    expect(() => discoverMigrations(dir)).toThrow(/without gaps/);
  });

  it("refuses two migrations with the same number", () => {
    const dir = folder({ "001_first.sql": "SELECT 1;", "001_other.sql": "SELECT 2;" });
    expect(() => discoverMigrations(dir)).toThrow(/share the number/);
  });

  it("refuses a file that is not named like a migration", () => {
    const dir = folder({ "001_first.sql": "SELECT 1;", "notes.txt": "hello" });
    expect(() => discoverMigrations(dir)).toThrow(/Unexpected file/);
  });

  it("refuses a folder inside the migrations folder", () => {
    const dir = folder({ "001_first.sql": "SELECT 1;" });
    mkdirSync(join(dir, "old"));
    expect(() => discoverMigrations(dir)).toThrow(/Unexpected entry/);
  });

  it("takes the migrations of this repository", () => {
    const dir = fileURLToPath(new URL("../../migrations/", import.meta.url));
    const migrations = discoverMigrations(dir);
    expect(migrations.length).toBeGreaterThan(0);
    expect(migrations.map((migration) => migration.ordinal)).toEqual(
      migrations.map((_, index) => index + 1),
    );
  });
});
