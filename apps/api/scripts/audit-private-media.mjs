#!/usr/bin/env node
// Dry-run-only audit of legacy private media rows in `realestate.media`.
// READ-ONLY: never deletes or mutates database rows or bucket objects.
//
// Usage:
//   DATABASE_URL="postgres://..." node apps/api/scripts/audit-private-media.mjs [--json]
//   node apps/api/scripts/audit-private-media.mjs <postgres-url> [--json]
import { fileURLToPath } from "node:url";
import pg from "pg";

const EXTENSIONS = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/pdf": "pdf",
  "video/mp4": "mp4",
};

const VALID_OWNERS = new Set(["listing", "project", "parcel"]);

/**
 * Classifies one `realestate.media` row for private-media key naming compliance.
 * Expected private key format: `staff/<owner_type>/<owner_id>/<id>.<ext>`.
 */
export function classifyMediaRow(row) {
  const issues = [];
  const isPrivate = row.visibility === "staff" || row.kind === "document";

  if (row.kind === "document" && row.visibility !== "staff") {
    issues.push("public_document");
  }

  if (isPrivate) {
    if (!row.key.startsWith("staff/")) {
      issues.push("missing_staff_prefix");
    }
    const ext = EXTENSIONS[row.content_type];
    const expected =
      ext && VALID_OWNERS.has(row.owner_type)
        ? `staff/${row.owner_type}/${row.owner_id}/${row.id}.${ext}`
        : null;
    if (!expected || row.key !== expected) {
      issues.push("unexpected_private_naming");
    }
  } else if (row.visibility === "public" && row.key.startsWith("staff/")) {
    issues.push("public_with_staff_prefix");
  }

  return issues;
}

/**
 * Runs a strictly read-only audit against `realestate.media` on a connected pg client.
 * Returns summary counts and details of all non-compliant rows.
 */
export async function auditPrivateMedia(client) {
  await client.query("BEGIN TRANSACTION READ ONLY");
  let rows;
  try {
    const result = await client.query(`
      SELECT
        id,
        owner_type,
        owner_id,
        kind,
        visibility,
        key,
        content_type,
        deleted_at
      FROM realestate.media
      WHERE visibility = 'staff'
         OR kind = 'document'
         OR key LIKE 'staff/%'
      ORDER BY created_at ASC, id ASC
    `);
    rows = result.rows;
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
  }

  const counts = {
    missingStaffPrefix: 0,
    unexpectedPrivateNaming: 0,
    publicDocument: 0,
    publicWithStaffPrefix: 0,
  };
  let totalPrivateRows = 0;
  let activePrivateRows = 0;
  let deletedPrivateRows = 0;
  let compliantCount = 0;
  const anomalies = [];

  for (const row of rows) {
    const isPrivate = row.visibility === "staff" || row.kind === "document";
    const isDeleted = row.deleted_at !== null && row.deleted_at !== undefined;
    if (isPrivate) {
      totalPrivateRows += 1;
      if (isDeleted) deletedPrivateRows += 1;
      else activePrivateRows += 1;
    }

    const issues = classifyMediaRow(row);
    if (issues.length === 0) {
      if (isPrivate) compliantCount += 1;
      continue;
    }

    if (issues.includes("missing_staff_prefix")) counts.missingStaffPrefix += 1;
    if (issues.includes("unexpected_private_naming")) counts.unexpectedPrivateNaming += 1;
    if (issues.includes("public_document")) counts.publicDocument += 1;
    if (issues.includes("public_with_staff_prefix")) counts.publicWithStaffPrefix += 1;

    anomalies.push({
      id: row.id,
      ownerType: row.owner_type,
      ownerId: row.owner_id,
      kind: row.kind,
      visibility: row.visibility,
      key: row.key,
      contentType: row.content_type,
      deletedAt: row.deleted_at ? new Date(row.deleted_at).toISOString() : null,
      issues,
    });
  }

  return {
    dryRun: true,
    totalPrivateRows,
    activePrivateRows,
    deletedPrivateRows,
    compliantCount,
    anomalyCount: anomalies.length,
    counts,
    anomalies,
  };
}

function formatSummary(report) {
  const lines = [
    "=== Private Media Audit (DRY-RUN / READ-ONLY) ===",
    `Total private rows (visibility='staff' or kind='document'): ${report.totalPrivateRows} (active: ${report.activePrivateRows}, deleted: ${report.deletedPrivateRows})`,
    `Compliant private rows: ${report.compliantCount}`,
    `Anomalies found: ${report.anomalyCount}`,
    `  - missing_staff_prefix: ${report.counts.missingStaffPrefix}`,
    `  - unexpected_private_naming: ${report.counts.unexpectedPrivateNaming}`,
    `  - public_document: ${report.counts.publicDocument}`,
    `  - public_with_staff_prefix: ${report.counts.publicWithStaffPrefix}`,
  ];
  if (report.anomalies.length > 0) {
    lines.push("", "Non-compliant rows:");
    for (const item of report.anomalies) {
      lines.push(
        `  - ${item.id} | ${item.ownerType}/${item.ownerId} | ${item.kind}/${item.visibility} | key=${item.key} | issues=${item.issues.join(",")}${item.deletedAt ? " | deleted" : ""}`,
      );
    }
  }
  lines.push("", JSON.stringify(report, null, 2));
  return lines.join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const jsonOnly = args.includes("--json");
  const positional = args.find((arg) => !arg.startsWith("--"));
  const url = positional || process.env.DATABASE_URL;
  if (!url) {
    console.error(
      "Usage: DATABASE_URL=<postgres-url> node scripts/audit-private-media.mjs [--json]",
    );
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const report = await auditPrivateMedia(client);
    console.log(jsonOnly ? JSON.stringify(report, null, 2) : formatSummary(report));
  } finally {
    await client.end();
  }
}
