// Finds the migrations to apply in the migrations folder: every file there, in number order,
// with a checksum of its content. The folder is the list, so a new migration is picked up
// without touching a list somewhere else.
// Shared by scripts/local-db.mjs and the unit tests, so both agree on what a migration is.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// 001_shared_map.sql: three digits, an underscore, a name, the .sql extension.
const NAME = /^(\d{3})_([a-z0-9_]+)\.sql$/i;

/**
 * Reads the migrations folder. Throws on anything unexpected: a file that is not named like a
 * migration, a folder inside it, a repeated number or a gap in the numbers. The caller checks
 * this before it touches a database.
 */
export function discoverMigrations(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    throw new Error(`Cannot read the migrations folder ${dir}: ${error.message}`);
  }
  const found = [];
  for (const entry of entries) {
    if (!entry.isFile())
      throw new Error(
        `Unexpected entry in the migrations folder: ${entry.name}. ` +
          "Only SQL migration files belong there.",
      );
    const match = NAME.exec(entry.name);
    if (!match)
      throw new Error(
        `Unexpected file in the migrations folder: ${entry.name}. ` +
          "A migration is named like 001_shared_map.sql.",
      );
    found.push({ ordinal: Number(match[1]), name: entry.name });
  }
  const byOrdinal = new Map();
  for (const migration of found) {
    const other = byOrdinal.get(migration.ordinal);
    if (other)
      throw new Error(
        `Two migrations share the number ${pad(migration.ordinal)}: ${other} and ${migration.name}.`,
      );
    byOrdinal.set(migration.ordinal, migration.name);
  }
  const ordered = [...byOrdinal.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([ordinal, name]) => ({ ordinal, name }));
  if (ordered.length === 0) throw new Error(`No migrations found in ${dir}.`);
  for (const [index, migration] of ordered.entries())
    if (migration.ordinal !== index + 1)
      throw new Error(
        "The migrations must be numbered without gaps: expected " +
          `${pad(index + 1)} but found ${pad(migration.ordinal)} (${migration.name}).`,
      );
  return ordered.map((migration) => {
    const path = join(dir, migration.name);
    const content = readFileSync(path);
    return {
      ...migration,
      path,
      sql: content.toString("utf8"),
      sha256: createHash("sha256").update(content).digest("hex"),
    };
  });
}

function pad(ordinal) {
  return String(ordinal).padStart(3, "0");
}
