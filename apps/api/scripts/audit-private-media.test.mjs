import { describe, expect, it, vi } from "vitest";
import { auditPrivateMedia, classifyMediaRow } from "./audit-private-media.mjs";

const OWNER = "00000000-0000-4000-8000-000000000501";
const ID1 = "00000000-0000-4000-8000-000000000701";
const ID2 = "00000000-0000-4000-8000-000000000702";
const ID3 = "00000000-0000-4000-8000-000000000703";
const ID4 = "00000000-0000-4000-8000-000000000704";

describe("audit-private-media", () => {
  it("flags missing staff/ prefix, unexpected private naming, and misplaced prefixes", () => {
    expect(
      classifyMediaRow({
        id: ID1,
        owner_type: "listing",
        owner_id: OWNER,
        kind: "document",
        visibility: "staff",
        key: `staff/listing/${OWNER}/${ID1}.pdf`,
        content_type: "application/pdf",
      }),
    ).toEqual([]);

    expect(
      classifyMediaRow({
        id: ID2,
        owner_type: "listing",
        owner_id: OWNER,
        kind: "document",
        visibility: "staff",
        key: `listing/${OWNER}/${ID2}.pdf`,
        content_type: "application/pdf",
      }),
    ).toEqual(["missing_staff_prefix", "unexpected_private_naming"]);

    expect(
      classifyMediaRow({
        id: ID3,
        owner_type: "parcel",
        owner_id: OWNER,
        kind: "photo",
        visibility: "staff",
        key: `staff/legacy-folder/${ID3}.png`,
        content_type: "image/png",
      }),
    ).toEqual(["unexpected_private_naming"]);

    expect(
      classifyMediaRow({
        id: ID4,
        owner_type: "listing",
        owner_id: OWNER,
        kind: "photo",
        visibility: "public",
        key: `staff/listing/${OWNER}/${ID4}.webp`,
        content_type: "image/webp",
      }),
    ).toEqual(["public_with_staff_prefix"]);
  });

  it("runs inside a read-only transaction and summarizes counts and anomaly IDs", async () => {
    const query = vi.fn(async (sql) => {
      if (typeof sql === "string" && sql.includes("FROM realestate.media")) {
        return {
          rows: [
            {
              id: ID1,
              owner_type: "listing",
              owner_id: OWNER,
              kind: "document",
              visibility: "staff",
              key: `staff/listing/${OWNER}/${ID1}.pdf`,
              content_type: "application/pdf",
              deleted_at: null,
            },
            {
              id: ID2,
              owner_type: "listing",
              owner_id: OWNER,
              kind: "document",
              visibility: "staff",
              key: `listing/${OWNER}/${ID2}.pdf`,
              content_type: "application/pdf",
              deleted_at: null,
            },
            {
              id: ID3,
              owner_type: "parcel",
              owner_id: OWNER,
              kind: "photo",
              visibility: "staff",
              key: `staff/501/old.png`,
              content_type: "image/png",
              deleted_at: "2026-11-01T00:00:00.000Z",
            },
            {
              id: ID4,
              owner_type: "listing",
              owner_id: OWNER,
              kind: "photo",
              visibility: "public",
              key: `staff/listing/${OWNER}/${ID4}.webp`,
              content_type: "image/webp",
              deleted_at: null,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const report = await auditPrivateMedia({ query });
    expect(query).toHaveBeenNthCalledWith(1, "BEGIN TRANSACTION READ ONLY");
    expect(query).toHaveBeenLastCalledWith("ROLLBACK");
    expect(report).toMatchObject({
      dryRun: true,
      totalPrivateRows: 3,
      activePrivateRows: 2,
      deletedPrivateRows: 1,
      compliantCount: 1,
      anomalyCount: 3,
      counts: {
        missingStaffPrefix: 1,
        unexpectedPrivateNaming: 2,
        publicDocument: 0,
        publicWithStaffPrefix: 1,
      },
    });
    expect(report.anomalies.map((a) => a.id)).toEqual([ID2, ID3, ID4]);
  });
});
