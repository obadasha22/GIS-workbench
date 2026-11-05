import type { Bucket } from "../v1/media";

// An R2 bucket in memory for the tests: keys in order, like R2's listing. Never used by the
// Worker.
export function memoryBucket() {
  const objects = new Map<
    string,
    { bytes: Uint8Array<ArrayBuffer>; contentType: string; cacheControl?: string }
  >();
  const bucket: Bucket = {
    put: async (key, value, options) => {
      objects.set(key, { bytes: value.slice(), ...options.httpMetadata });
    },
    get: async (key) => {
      const object = objects.get(key);
      return object
        ? {
            body: new Response(object.bytes).body!,
            httpMetadata: { contentType: object.contentType },
          }
        : null;
    },
    delete: async (key) => {
      objects.delete(key);
    },
    list: async ({ prefix, startAfter, limit = 1000 }) => ({
      objects: [...objects.keys()]
        .filter((key) => key.startsWith(prefix) && (startAfter === undefined || key > startAfter))
        .sort()
        .slice(0, limit)
        .map((key) => ({ key })),
    }),
  };
  return { bucket, objects };
}
