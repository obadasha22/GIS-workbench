import { AwsClient } from "aws4fetch";
import type { Bucket } from "./media";

// The media buckets on an S3-compatible store (Neon Object Storage) where R2 is not available.
// It speaks only the four calls the API makes; Neon supports path-style requests only.

export type S3Settings = {
  /** The branch's storage endpoint, https://…, no trailing slash. */
  S3_ENDPOINT?: string;
  S3_REGION?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  /** Bucket names: the public one is served from MEDIA_BASE_URL, the private one never is. */
  S3_MEDIA_BUCKET?: string;
  S3_PRIVATE_MEDIA_BUCKET?: string;
};

type Fetcher = (request: Request) => Promise<Response>;

/** Pages read per listing at most; Neon has no start-after, so later keys need more pages. */
const LIST_PAGES = 10;

const unescapeXml = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

const tags = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, "g"))].map((m) => unescapeXml(m[1]!));

/** A bucket on the store, or null when any setting is missing. */
export function s3Bucket(
  settings: S3Settings,
  name: string | undefined,
  send: Fetcher = (request) => fetch(request),
): Bucket | null {
  const { S3_ENDPOINT: endpoint, S3_REGION: region } = settings;
  const { S3_ACCESS_KEY_ID: accessKeyId, S3_SECRET_ACCESS_KEY: secretAccessKey } = settings;
  if (!endpoint || !region || !accessKeyId || !secretAccessKey || !name) return null;
  const client = new AwsClient({ accessKeyId, secretAccessKey, region, service: "s3" });
  const base = `${endpoint.replace(/\/+$/, "")}/${encodeURIComponent(name)}`;
  const objectUrl = (key: string) => `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;
  const call = async (url: string, init: RequestInit = {}) => send(await client.sign(url, init));
  const failed = (op: string, response: Response) =>
    new Error(`object storage ${op} failed: ${response.status}`);

  return {
    async put(key, value, options) {
      const response = await call(objectUrl(key), {
        method: "PUT",
        body: value.slice(),
        headers: {
          "Content-Type": options.httpMetadata.contentType,
          // Stored with the object and sent back on every read of it.
          ...(options.httpMetadata.cacheControl
            ? { "Cache-Control": options.httpMetadata.cacheControl }
            : {}),
        },
      });
      if (!response.ok) throw failed("put", response);
    },
    async get(key) {
      const response = await call(objectUrl(key));
      if (response.status === 404) return null;
      if (!response.ok || !response.body) throw failed("get", response);
      const contentType = response.headers.get("Content-Type") ?? undefined;
      return { body: response.body, httpMetadata: { contentType } };
    },
    async delete(key) {
      const response = await call(objectUrl(key), { method: "DELETE" });
      if (!response.ok && response.status !== 404) throw failed("delete", response);
    },
    async list({ prefix, startAfter, limit = 1000 }) {
      const keys: string[] = [];
      let token: string | undefined;
      for (let page = 0; page < LIST_PAGES && keys.length < limit; page++) {
        const query = new URLSearchParams({ "list-type": "2", prefix, "max-keys": "1000" });
        if (token) query.set("continuation-token", token);
        const response = await call(`${base}?${query}`);
        if (!response.ok) throw failed("list", response);
        const xml = await response.text();
        keys.push(
          ...tags(xml, "Key").filter((key) => startAfter === undefined || key > startAfter),
        );
        token = tags(xml, "IsTruncated")[0] === "true" ? tags(xml, "NextContinuationToken")[0] : "";
        if (!token) break;
      }
      return {
        objects: keys
          .sort()
          .slice(0, limit)
          .map((key) => ({ key })),
      };
    },
  };
}

/** The bindings with the store's buckets where R2 bindings are absent. */
export function withObjectStorage<
  E extends S3Settings & { MEDIA?: Bucket; PRIVATE_MEDIA?: Bucket },
>(env: E, send?: Fetcher): E & { MEDIA?: Bucket; PRIVATE_MEDIA?: Bucket } {
  if (env.MEDIA && env.PRIVATE_MEDIA) return env;
  const media = env.MEDIA ?? s3Bucket(env, env.S3_MEDIA_BUCKET, send) ?? undefined;
  const privateMedia =
    env.PRIVATE_MEDIA ?? s3Bucket(env, env.S3_PRIVATE_MEDIA_BUCKET, send) ?? undefined;
  if (!media && !privateMedia) return env;
  return { ...env, MEDIA: media, PRIVATE_MEDIA: privateMedia };
}
