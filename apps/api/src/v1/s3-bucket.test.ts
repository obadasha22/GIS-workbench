import { describe, expect, it } from "vitest";
import { memoryBucket } from "../testing/memory-bucket";
import { s3Bucket, withObjectStorage } from "./s3-bucket";

const settings = {
  S3_ENDPOINT: "https://br-test.storage.example.test/",
  S3_REGION: "eu-central-1",
  S3_ACCESS_KEY_ID: "test-key",
  S3_SECRET_ACCESS_KEY: "test-secret",
  S3_MEDIA_BUCKET: "media",
  S3_PRIVATE_MEDIA_BUCKET: "private-media",
};

/** A path-style S3 server in memory that pages listings two keys at a time. */
function fakeStore() {
  const objects = new Map<string, { bytes: Uint8Array<ArrayBuffer>; type: string }>();
  const requests: Request[] = [];
  const send = async (request: Request) => {
    requests.push(request);
    const url = new URL(request.url);
    const [, bucket, ...rest] = url.pathname.split("/");
    const key = `${bucket}/${rest.map(decodeURIComponent).join("/")}`;
    if (request.method === "PUT") {
      const bytes = new Uint8Array(await request.arrayBuffer());
      objects.set(key, { bytes, type: request.headers.get("Content-Type") ?? "" });
      return new Response(null, { status: 200 });
    }
    if (request.method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    if (url.searchParams.get("list-type") === "2") {
      const prefix = `${bucket}/${url.searchParams.get("prefix") ?? ""}`;
      const all = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
      const from = Number(url.searchParams.get("continuation-token") ?? 0);
      const page = all.slice(from, from + 2);
      const more = from + 2 < all.length;
      const xml =
        `<ListBucketResult>${page
          .map((k) => `<Contents><Key>${k.slice(bucket!.length + 1)}</Key></Contents>`)
          .join("")}<IsTruncated>${more}</IsTruncated>` +
        (more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : "") +
        "</ListBucketResult>";
      return new Response(xml, { headers: { "Content-Type": "application/xml" } });
    }
    const object = objects.get(key);
    return object
      ? new Response(object.bytes, { headers: { "Content-Type": object.type } })
      : new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
  };
  return { objects, requests, send };
}

describe("s3Bucket", () => {
  it("is null without every setting", () => {
    expect(s3Bucket({ ...settings, S3_SECRET_ACCESS_KEY: "" }, "media")).toBeNull();
    expect(s3Bucket(settings, undefined)).toBeNull();
  });

  it("puts, gets and deletes signed, path-style objects", async () => {
    const store = fakeStore();
    const bucket = s3Bucket(settings, "media", store.send)!;
    await bucket.put("listing/a/1.webp", new Uint8Array([1, 2, 3]), {
      httpMetadata: { contentType: "image/webp", cacheControl: "public, max-age=60" },
    });
    const put = store.requests[0]!;
    expect(put.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(put.url).toBe("https://br-test.storage.example.test/media/listing/a/1.webp");
    expect(put.headers.get("Authorization")).toMatch(
      /^AWS4-HMAC-SHA256 Credential=test-key\/\d{8}\/eu-central-1\/s3\/aws4_request/,
    );
    const object = await bucket.get("listing/a/1.webp");
    expect(object?.httpMetadata?.contentType).toBe("image/webp");
    expect(new Uint8Array(await new Response(object!.body).arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    await bucket.delete("listing/a/1.webp");
    expect(await bucket.get("listing/a/1.webp")).toBeNull();
    // Deleting a missing object is not an error, as in R2.
    await expect(bucket.delete("listing/a/1.webp")).resolves.toBeUndefined();
  });

  it("lists across pages and applies startAfter and limit itself", async () => {
    const store = fakeStore();
    const bucket = s3Bucket(settings, "private-media", store.send)!;
    const put = (key: string) =>
      bucket.put(key, new Uint8Array([0]), { httpMetadata: { contentType: "image/jpeg" } });
    for (const stamp of ["20261101", "20261102", "20261103", "20261104", "20261105"])
      await put(`id/u1/${stamp}.jpg`);
    await put("id/u2/20261105.jpg");
    const all = await bucket.list({ prefix: "id/u1/" });
    expect(all.objects.map((o) => o.key)).toHaveLength(5);
    const recent = await bucket.list({ prefix: "id/u1/", startAfter: "id/u1/20261102", limit: 2 });
    expect(recent.objects.map((o) => o.key)).toEqual(["id/u1/20261102.jpg", "id/u1/20261103.jpg"]);
    expect(store.requests.at(-1)!.url).toContain("list-type=2");
  });

  it("throws on a failed write so the route answers an error", async () => {
    const bucket = s3Bucket(settings, "media", async () => new Response(null, { status: 403 }))!;
    await expect(
      bucket.put("k", new Uint8Array([1]), { httpMetadata: { contentType: "image/png" } }),
    ).rejects.toThrow("object storage put failed: 403");
  });
});

describe("withObjectStorage", () => {
  it("keeps R2 bindings and the env itself when nothing is missing", () => {
    const r2 = { MEDIA: memoryBucket().bucket, PRIVATE_MEDIA: memoryBucket().bucket };
    const env = { ...settings, ...r2 };
    expect(withObjectStorage(env)).toBe(env);
  });

  it("adds both buckets from the settings", () => {
    const env = withObjectStorage({ ...settings });
    expect(env.MEDIA).toBeDefined();
    expect(env.PRIVATE_MEDIA).toBeDefined();
  });

  it("leaves the buckets out without settings", () => {
    const env = { DATABASE_URL: "x" } as { MEDIA?: unknown; PRIVATE_MEDIA?: unknown };
    expect(withObjectStorage(env as never)).toBe(env);
  });
});
