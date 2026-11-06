// Uploads (or deletes) the demo photos in the pilot's public media bucket, as the API stores an
// upload: the photo at its key and the 480 px copy beside it, cached for a year.
// The keys come from demo-media.json (build-demo-sql.mjs); the storage keys from the API's local
// .dev.vars, never printed.
//
// Usage: node scripts/demo/demo-photos.mjs upload|delete <demo-media.json> <dir with .dev.vars>
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const [mode, mediaFile, varsDir] = process.argv.slice(2);
if (!["upload", "delete"].includes(mode)) throw new Error("mode must be upload or delete");

const vars = Object.fromEntries(
  readFileSync(path.join(varsDir, ".dev.vars"), "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z0-9_]+=/.test(l))
    .map((l) => [
      l.slice(0, l.indexOf("=")),
      l
        .slice(l.indexOf("=") + 1)
        .trim()
        .replace(/^['"]|['"]$/g, ""),
    ]),
);
// The pilot-v1 store and its public bucket, as in apps/api/wrangler.jsonc (env.preview).
const ENDPOINT = "https://br-red-dream-bamiiklc.storage.c-8.eu-central-1.aws.neon.tech";
const BUCKET = "media";
const CACHE = "public, max-age=31536000, immutable";

const { AwsClient } = createRequire(path.join(root, "apps/api/package.json"))("aws4fetch");
const client = new AwsClient({
  accessKeyId: vars.S3_ACCESS_KEY_ID,
  secretAccessKey: vars.S3_SECRET_ACCESS_KEY,
  region: "eu-central-1",
  service: "s3",
});
const url = (key) => `${ENDPOINT}/${BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`;
const small = (key) => key.replace(/(\.[a-z0-9]+)$/, "-480$1");

const media = JSON.parse(readFileSync(mediaFile, "utf8"));
let ok = 0;
for (const m of media) {
  const pairs = [
    [m.key, m.file],
    [small(m.key), m.thumb],
  ];
  for (const [key, file] of pairs) {
    const init =
      mode === "upload"
        ? {
            method: "PUT",
            body: readFileSync(file),
            headers: { "Content-Type": "image/jpeg", "Cache-Control": CACHE },
          }
        : { method: "DELETE" };
    // A slow link times out now and then: retry network errors as well as failed answers.
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(await client.sign(url(key), init)).catch((e) => ({
        ok: false,
        status: e.cause?.code ?? e.message,
      }));
      if (res.ok || (mode === "delete" && res.status === 404)) break;
      if (attempt === 5) throw new Error(`${mode} ${key}: ${res.status}`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
    ok++;
  }
}
console.log(`${mode}: ${ok} objects`);
