import { describe, expect, it, vi } from "vitest";
import type { Db } from "../db";
import { jpeg, mp4, pdf, png, webp, webpLossless, webpLossy } from "../testing/files";
import { memoryBucket } from "../testing/memory-bucket";
import { v1Routes } from "./app";
import { imageSize, sniff } from "./files";
import { ID_IMAGE_MAX_BYTES, ID_UPLOADS_PER_DAY } from "./media";

// File checks and the upload routes' refusals before any write reaches the database. Stored
// media are in media.db.test.ts.
const base = {
  DATABASE_URL: "postgres://not-used",
  NEON_AUTH_URL: "https://auth.example.test/auth",
  WEB_ORIGINS: "",
};
const user = (role: string) => ({
  id: "bob",
  role,
  status: "active",
  email: "bob@example.test",
  displayName: "Bob",
  phone: null,
  agencyId: null,
  agentVerified: false,
  idVerified: false,
  version: 1,
  createdAt: "2026-10-28T08:00:00.000Z",
  updatedAt: "2026-10-28T08:00:00.000Z",
});
function setup(role = "agent", withBuckets = true) {
  // The first query loads the caller; anything after it is the route's own.
  const query = vi.fn(async (): Promise<unknown[]> => [user(role)]);
  const db = { query, transaction: vi.fn() } as unknown as Db;
  const verify = async (header: string | undefined) =>
    header === "Bearer bob" ? { sub: "bob", name: "Bob", email: null, emailVerified: true } : null;
  const routes = v1Routes({ db: () => db, verify, legacyRoutes: true });
  const pub = memoryBucket();
  const priv = memoryBucket();
  const env = withBuckets ? { ...base, MEDIA: pub.bucket, PRIVATE_MEDIA: priv.bucket } : base;
  const send = (path: string, parts: Record<string, Blob | string>, method = "POST") => {
    const form = new FormData();
    for (const [name, value] of Object.entries(parts)) form.append(name, value);
    return routes.request(
      path,
      { method, headers: { Authorization: "Bearer bob" }, body: form },
      env,
    );
  };
  return { query, send, routes, env, pub, priv };
}
const OWNER = "00000000-0000-4000-8000-000000000501";
const MEDIA = {
  ownerType: "listing",
  ownerId: OWNER,
  kind: "photo",
  position: 0,
  visibility: "public",
};
const blob = (data: Uint8Array) => new Blob([data as Uint8Array<ArrayBuffer>]);

describe("file checks", () => {
  it("knows files by their first bytes", () => {
    expect(sniff(png(1, 1))).toBe("image/png");
    expect(sniff(jpeg(1, 1))).toBe("image/jpeg");
    expect(sniff(webp(1, 1))).toBe("image/webp");
    expect(sniff(pdf())).toBe("application/pdf");
    expect(sniff(mp4())).toBe("video/mp4");
    expect(sniff(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(sniff(new Uint8Array(0))).toBeNull();
  });

  it("reads image sizes from the headers", () => {
    expect(imageSize(png(1600, 1200), "image/png")).toEqual({ width: 1600, height: 1200 });
    expect(imageSize(jpeg(1024, 768), "image/jpeg")).toEqual({ width: 1024, height: 768 });
    expect(imageSize(webp(4000, 3000), "image/webp")).toEqual({ width: 4000, height: 3000 });
    expect(imageSize(webpLossy(800, 600), "image/webp")).toEqual({ width: 800, height: 600 });
    expect(imageSize(webpLossless(1280, 720), "image/webp")).toEqual({ width: 1280, height: 720 });
    expect(imageSize(pdf(), "application/pdf")).toBeNull();
    // Sizes the table refuses are left out rather than stored.
    expect(imageSize(png(30_000, 10), "image/png")).toBeNull();
    expect(imageSize(png(1, 1).slice(0, 20), "image/png")).toBeNull();
  });
});

describe("POST /uploads/id", () => {
  it("stores an ID image in the private bucket under the caller's id", async () => {
    const { send, pub, priv } = setup("member");
    const res = await send("/uploads/id", { file: blob(jpeg(800, 500)) });
    expect(res.status).toBe(200);
    const { key } = (await res.json()) as { key: string };
    expect(key).toMatch(/^id\/bob\/\d{14}-[0-9a-f-]{36}\.jpg$/);
    expect(priv.objects.get(key)?.contentType).toBe("image/jpeg");
    expect(pub.objects.size).toBe(0);
  });

  it("refuses files that are not images, too large or missing", async () => {
    const { send } = setup("member");
    expect((await send("/uploads/id", { file: blob(pdf()) })).status).toBe(400);
    expect((await send("/uploads/id", { file: "not a file" })).status).toBe(400);
    expect((await send("/uploads/id", { other: blob(png(1, 1)) })).status).toBe(400);
    const big = new Uint8Array(ID_IMAGE_MAX_BYTES + 1);
    big.set(png(10, 10));
    expect((await send("/uploads/id", { file: blob(big) })).status).toBe(413);
  });

  it(`allows ${ID_UPLOADS_PER_DAY} uploads a day`, async () => {
    const { send, priv } = setup("member");
    for (let i = 0; i < ID_UPLOADS_PER_DAY; i++)
      expect((await send("/uploads/id", { file: blob(png(10, 10)) })).status).toBe(200);
    const res = await send("/uploads/id", { file: blob(png(10, 10)) });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
    // Uploads older than a day no longer count.
    const old = [...priv.objects.keys()].slice(0, 3);
    for (const key of old) {
      const object = priv.objects.get(key)!;
      priv.objects.delete(key);
      priv.objects.set(key.replace(/\/\d{14}-/, "/20200101000000-"), object);
    }
    expect((await send("/uploads/id", { file: blob(png(10, 10)) })).status).toBe(200);
  });

  it("needs a signed-in caller and the bucket", async () => {
    const { routes, env } = setup("member");
    const form = new FormData();
    form.append("file", blob(png(1, 1)));
    expect((await routes.request("/uploads/id", { method: "POST", body: form }, env)).status).toBe(
      403,
    );
    const unset = setup("member", false);
    expect((await unset.send("/uploads/id", { file: blob(png(1, 1)) })).status).toBe(503);
  });
});

describe("POST /manage/media", () => {
  const input = (fields: Record<string, unknown> = {}) => JSON.stringify({ ...MEDIA, ...fields });

  it("checks the input, the file type for its kind and the size before the database", async () => {
    const { send, query, pub } = setup("agent");
    const cases: [Record<string, Blob | string>, number][] = [
      [{ file: blob(png(1, 1)) }, 400], // no input
      [{ file: blob(png(1, 1)), input: "{" }, 400],
      [{ file: blob(png(1, 1)), input: input({ extra: 1 }) }, 400],
      [{ input: input() }, 400], // no file
      [{ file: blob(pdf()), input: input() }, 400], // a PDF is no photo
      [{ file: blob(png(1, 1)), input: input({ kind: "video" }) }, 400],
      [{ file: blob(mp4()), input: input({ kind: "document", visibility: "staff" }) }, 400],
      [{ file: blob(pdf()), input: input({ kind: "document" }) }, 400], // documents are staff-only
      [{ file: blob(new Uint8Array(1_000_001).fill(1, 0)), input: input() }, 413],
      [{ file: blob(png(1, 1)), input: input({ ownerType: "parcel" }) }, 403], // agents: no parcels
    ];
    for (const [parts, status] of cases)
      expect((await send("/manage/media", parts)).status).toBe(status);
    expect(query).toHaveBeenCalledTimes(cases.length); // only the caller lookups
    expect(pub.objects.size).toBe(0);
  });

  it("refuses bodies above the largest upload", async () => {
    const { routes, env } = setup("agent");
    const res = await routes.request(
      "/manage/media",
      {
        method: "POST",
        headers: { Authorization: "Bearer bob", "Content-Length": String(60_000_000) },
        body: "x",
      },
      env,
    );
    expect(res.status).toBe(413);
  });

  it("needs the bucket for the media's visibility", async () => {
    const { send } = setup("agent", false);
    expect((await send("/manage/media", { file: blob(png(1, 1)), input: input() })).status).toBe(
      503,
    );
  });

  it("is closed to members", async () => {
    const { send } = setup("member");
    expect((await send("/manage/media", { file: blob(png(1, 1)), input: input() })).status).toBe(
      403,
    );
  });
});

describe("GET /manage/media/:id/file", () => {
  const MEDIA_ID = "00000000-0000-4000-8000-000000000777";
  const get = (
    s: ReturnType<typeof setup>,
    path = `/manage/media/${MEDIA_ID}/file`,
    auth = "Bearer bob",
  ) =>
    s.routes.request(
      path,
      { headers: auth ? { Authorization: auth } : {} },
      s.env,
    );

  it("refuses unauthenticated callers, members, bad ids and an unbound private bucket", async () => {
    const agent = setup("agent");
    expect((await get(agent, `/manage/media/${MEDIA_ID}/file`, "")).status).toBe(403);
    expect((await get(setup("member"))).status).toBe(403);
    expect((await get(agent, "/manage/media/not-a-uuid/file")).status).toBe(400);
    const noBucket = setup("agent", false);
    const unconfigured = await get(noBucket);
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toEqual({ error: "setup_required" });
  });

  it("returns 404 when the database row or private object is missing", async () => {
    const missingRow = setup("supervisor");
    missingRow.query.mockResolvedValueOnce([user("supervisor")]).mockResolvedValueOnce([]);
    const res1 = await get(missingRow);
    expect(res1.status).toBe(404);
    expect(res1.headers.get("Cache-Control")).toBe("private, no-store");

    const missingObj = setup("supervisor");
    missingObj.query
      .mockResolvedValueOnce([user("supervisor")])
      .mockResolvedValueOnce([{ key: `staff/listing/${OWNER}/${MEDIA_ID}.pdf`, content_type: "application/pdf" }]);
    const res2 = await get(missingObj);
    expect(res2.status).toBe(404);
    expect(res2.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("streams staff media bytes with private no-store, inline and nosniff headers", async () => {
    const s = setup("agent");
    const key = `staff/listing/${OWNER}/${MEDIA_ID}.pdf`;
    const bytes = pdf();
    await s.priv.bucket.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
    s.query
      .mockResolvedValueOnce([user("agent")])
      .mockResolvedValueOnce([{ key, content_type: "application/pdf" }]);

    const res = await get(s);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe("inline");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    // Passes the agent's own user id to scope the DB lookup.
    expect(s.query).toHaveBeenNthCalledWith(2, expect.stringContaining("m.visibility = 'staff'"), [
      MEDIA_ID,
      "bob",
    ]);
  });

  it("passes null owner scope for staff_read roles and falls back to bucket metadata contentType", async () => {
    const s = setup("observer");
    const key = `staff/parcel/${OWNER}/${MEDIA_ID}.png`;
    const bytes = png(12, 12);
    await s.priv.bucket.put(key, bytes, { httpMetadata: { contentType: "image/png" } });
    s.query
      .mockResolvedValueOnce([user("observer")])
      .mockResolvedValueOnce([{ key, content_type: null }]);

    const res = await get(s);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Content-Disposition")).toBe("inline");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    expect(s.query).toHaveBeenNthCalledWith(2, expect.stringContaining("m.visibility = 'staff'"), [
      MEDIA_ID,
      null,
    ]);
  });
});

describe("GET /manage/id-verifications/:id/documents/:n", () => {
  it("is for supervisors, with a document number from 1 to 3", async () => {
    const editor = setup("editor");
    const path = `/manage/id-verifications/${OWNER}/documents/1`;
    const get = (s: ReturnType<typeof setup>, p: string) =>
      s.routes.request(p, { headers: { Authorization: "Bearer bob" } }, s.env);
    expect((await get(editor, path)).status).toBe(403);
    const supervisor = setup("supervisor");
    for (const p of ["0", "4", "x"].map((n) => path.replace(/1$/, n)))
      expect((await get(supervisor, p)).status).toBe(400);
    expect((await get(supervisor, "/manage/id-verifications/nope/documents/1")).status).toBe(400);
  });
});
