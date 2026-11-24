import type { Context, Hono } from "hono";
import {
  hasAccess,
  idSchema,
  MEDIA_MAX_BYTES,
  mediaInputSchema,
  mediaUpdateSchema,
  MEDIA_CACHE_CONTROL,
  THUMB_LONGEST_SIDE,
  THUMB_MAX_BYTES,
  thumbKey,
} from "@damascus/shared";
import type { Access, V1Env } from "./app";
import { fail } from "./errors";
import { EXTENSIONS, ID_IMAGE_TYPES, imageSize, KIND_TYPES, sniff } from "./files";
import { caller, ownOnly, readBody } from "./input";
import {
  deleted,
  insertFromValues,
  listingRecord,
  mediaRecord,
  mediaRecords,
  valuesCte,
  withHistory,
} from "./records";
import { Params } from "./sql";

// Files in R2 or Neon Object Storage (s3-bucket.ts). Public media go to the public bucket and are served from MEDIA_BASE_URL, never
// through the Worker; ID images and staff-only media go to the private bucket and are read
// only through the routes below, which check the role.

/** The part of an R2 bucket binding the API uses (a memory fake in the tests). */
export type Bucket = {
  put(
    key: string,
    value: Uint8Array,
    options: { httpMetadata: { contentType: string; cacheControl?: string } },
  ): Promise<unknown>;
  get(
    key: string,
  ): Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string } } | null>;
  delete(key: string): Promise<void>;
  list(options: { prefix: string; startAfter?: string; limit?: number }): Promise<{
    objects: { key: string }[];
  }>;
};

export const ID_IMAGE_MAX_BYTES = 2_000_000;
export const ID_UPLOADS_PER_DAY = 10;
/** Media of one listing, project or parcel; the public listing shows up to 100. */
export const MEDIA_PER_OWNER = 100;
// Multipart framing around the file.
const FORM_OVERHEAD = 64 * 1024;
/** Body limits of the upload routes; every other route keeps 128 KB. */
export const UPLOAD_LIMITS: [path: string, bytes: number][] = [
  ["/manage/media", Math.max(...Object.values(MEDIA_MAX_BYTES)) + THUMB_MAX_BYTES + FORM_OVERHEAD],
  ["/uploads/id", ID_IMAGE_MAX_BYTES + FORM_OVERHEAD],
];

const KEY = /^[a-z0-9][a-z0-9/_.-]{0,199}$/;

/**
 * The `file` part of a multipart body, an optional `thumb` part (a photo's small copy) and the
 * other parts as text; null when there is no file.
 */
async function readForm(c: Context) {
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !file || typeof file === "string") return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const thumb = form.get("thumb");
  const thumbBytes =
    thumb && typeof thumb !== "string" ? new Uint8Array(await thumb.arrayBuffer()) : null;
  return bytes.length ? { bytes, thumb: thumbBytes, text: (name: string) => form.get(name) } : null;
}

/** UTC time as YYYYMMDDHHMMSS, so ID image keys sort by upload time. */
const stamp = (time: Date) => time.toISOString().replace(/\D/g, "").slice(0, 14);

/**
 * The listing an agent changes the public gallery of goes back to review when it is published,
 * as a content edit does. `o` holds `listing_id` and `listing_status` as read before the write.
 */
function reviewAgain(back: string, actor: string): string {
  return `lw AS (UPDATE realestate.listings l SET status = 'in_review', version = l.version + 1,
      updated_at = now(), updated_by = ${actor}
    FROM w, o WHERE l.id = o.listing_id AND ${back} AND w.visibility = 'public'
      AND o.listing_status IN ('active','under_offer')
    RETURNING l.*),
  lh AS (INSERT INTO realestate.history (entity_type, entity_id, version, snapshot, actor_id)
    SELECT 'listing', lw.id, lw.version, (${listingRecord("lw")})::jsonb, ${actor} FROM lw),
  lev AS (INSERT INTO realestate.status_events
      (entity_type, entity_id, from_status, to_status, actor_id)
    SELECT 'listing', lw.id, o.listing_status, 'in_review', ${actor} FROM lw, o)`;
}

export function mediaRoutes(app: Hono<V1Env>, access: Access) {
  app.post("/uploads/id", access("member"), async (c) => {
    const bucket = c.env.PRIVATE_MEDIA;
    if (!bucket) return fail(c, "setup_required", 503);
    const user = caller(c);
    const form = await readForm(c);
    if (!form) return fail(c, "invalid_input", 400);
    if (form.bytes.length > ID_IMAGE_MAX_BYTES) return fail(c, "payload_too_large", 413);
    const type = sniff(form.bytes);
    if (!type || !ID_IMAGE_TYPES.includes(type)) return fail(c, "invalid_input", 400);
    const prefix = `id/${user.id}/`;
    const now = new Date();
    const key = `${prefix}${stamp(now)}-${crypto.randomUUID()}.${EXTENSIONS[type]}`;
    // POST /me/id-verification accepts only keys of this form.
    if (!KEY.test(key)) return fail(c, "invalid_input", 400);
    // The bucket is the log: keys sort by time, so the last day's uploads follow this one.
    const recent = await bucket.list({
      prefix,
      startAfter: `${prefix}${stamp(new Date(now.getTime() - 86_400_000))}`,
      limit: ID_UPLOADS_PER_DAY,
    });
    if (recent.objects.length >= ID_UPLOADS_PER_DAY) return fail(c, "rate_limited", 429);
    await bucket.put(key, form.bytes, { httpMetadata: { contentType: type } });
    return c.json({ key });
  });

  app.post("/manage/media", access("agent"), async (c) => {
    const user = caller(c);
    const form = await readForm(c);
    const text = form?.text("input");
    let parsed: unknown;
    try {
      parsed = typeof text === "string" ? JSON.parse(text) : undefined;
    } catch {
      parsed = undefined;
    }
    const input = mediaInputSchema.safeParse(parsed);
    if (!form || !input.success) return fail(c, "invalid_input", 400);
    const media = input.data;
    if (media.ownerType === "parcel" && !hasAccess(user, "editor"))
      return fail(c, "access_denied", 403);
    if (form.bytes.length > MEDIA_MAX_BYTES[media.kind]) return fail(c, "payload_too_large", 413);
    const type = sniff(form.bytes);
    if (!type || !KIND_TYPES[media.kind].includes(type)) return fail(c, "invalid_input", 400);
    const staff = media.visibility === "staff";
    // A public photo may bring its small copy, of the same type and at most THUMB_LONGEST_SIDE.
    const thumb = form.thumb;
    if (thumb) {
      if (media.kind !== "photo" || staff || sniff(thumb) !== type)
        return fail(c, "invalid_input", 400);
      if (thumb.length > THUMB_MAX_BYTES) return fail(c, "payload_too_large", 413);
      const small = imageSize(thumb, type);
      if (!small || Math.max(small.width, small.height) > THUMB_LONGEST_SIDE)
        return fail(c, "invalid_input", 400);
    }
    const bucket = staff ? c.env.PRIVATE_MEDIA : c.env.MEDIA;
    if (!bucket) return fail(c, "setup_required", 503);

    const id = crypto.randomUUID();
    const key = `${staff ? "staff/" : ""}${media.ownerType}/${media.ownerId}/${id}.${EXTENSIONS[type]}`;
    const size = imageSize(form.bytes, type);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const ownerId = `${p.add(media.ownerId)}::uuid`;
    // Parcels are for data entry and up, checked above.
    const own = media.ownerType === "parcel" ? "" : `${p.add(ownOnly(user))}::text`;
    const owner = {
      listing: `SELECT l.id AS listing_id, l.status AS listing_status FROM realestate.listings l
        WHERE l.id = ${ownerId} AND (${own} IS NULL OR l.author_id = ${own})`,
      project: `SELECT NULL::uuid AS listing_id, NULL::text AS listing_status
        FROM realestate.projects pr
        WHERE pr.id = ${ownerId} AND (${own} IS NULL OR pr.created_by = ${own})`,
      parcel: `SELECT NULL::uuid AS listing_id, NULL::text AS listing_status
        FROM realestate.parcels pa WHERE pa.id = ${ownerId}`,
    }[media.ownerType];
    const values = {
      owner_type: `${p.add(media.ownerType)}::text`,
      owner_id: ownerId,
      kind: `${p.add(media.kind)}::text`,
      caption_ar: `${p.add(media.caption?.ar ?? null)}::text`,
      caption_en: `${p.add(media.caption?.en ?? null)}::text`,
      position: `${p.add(media.position)}::smallint`,
      visibility: `${p.add(media.visibility)}::text`,
      key: `${p.add(key)}::text`,
      content_type: `${p.add(type)}::text`,
      bytes: `${p.add(form.bytes.length)}::int`,
      width: `${p.add(size?.width ?? null)}::int`,
      height: `${p.add(size?.height ?? null)}::int`,
    };
    const back = `${p.add(!hasAccess(user, "supervisor"))}::boolean`;
    // A closed listing is not editable, its gallery included.
    const sql = `${withHistory(
      "media",
      [
        valuesCte({ id: `${p.add(id)}::uuid`, ...values }),
        `o AS (${owner})`,
        `room AS (SELECT count(*) < ${MEDIA_PER_OWNER} AS ok FROM realestate.media m
          WHERE m.owner_type = ${values.owner_type} AND m.owner_id = ${ownerId}
            AND m.deleted_at IS NULL)`,
        `w AS (INSERT INTO realestate.media ${insertFromValues(values, {
          id: "v.id",
          created_by: actor,
          updated_by: actor,
        })}, o, room WHERE room.ok AND o.listing_status IS DISTINCT FROM 'closed' RETURNING *)`,
      ],
      mediaRecord,
      actor,
    )},
      ${reviewAgain(back, actor)}
      SELECT (SELECT record FROM j) AS record, o.listing_status AS status,
        EXISTS (SELECT 1 FROM o) AS found
      FROM (SELECT 1) one LEFT JOIN o ON true`;

    // The files go first, so a stored row always has its object; a refused row removes them.
    // Keys never change hands, so public files may be cached for a year.
    const httpMetadata = {
      contentType: type,
      ...(staff ? {} : { cacheControl: MEDIA_CACHE_CONTROL }),
    };
    const keys = thumb ? [key, thumbKey(key)] : [key];
    const removeFiles = () => Promise.all(keys.map((k) => bucket.delete(k).catch(() => undefined)));
    let row: { record: unknown; status: string | null; found: boolean } | undefined;
    try {
      await bucket.put(key, form.bytes, { httpMetadata });
      if (thumb) await bucket.put(thumbKey(key), thumb, { httpMetadata });
      [row] = await c.get("db").query<NonNullable<typeof row>>(sql, p.values);
    } catch (error) {
      await removeFiles();
      throw error;
    }
    if (row?.record) return c.json(row.record);
    await removeFiles();
    if (!row?.found) return fail(c, "not_found", 404);
    if (row.status === "closed") return fail(c, "invalid_transition", 409);
    // Otherwise the owner already has MEDIA_PER_OWNER items.
    return fail(c, "invalid_input", 400);
  });

  // A parcel's gallery, staff-only media included; parcels have no other read with media.
  app.get("/manage/parcels/:id/media", access("staff_read"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c.get("db").query<{ found: boolean; media: unknown[] }>(
      `SELECT EXISTS (SELECT 1 FROM realestate.parcels WHERE id = $1::uuid) AS found,
        ${mediaRecords("parcel", "$1::uuid")} AS media`,
      [id.data],
    );
    return row?.found ? c.json({ media: row.media }) : fail(c, "not_found", 404);
  });

  // Streams a staff-only item from the private bucket to whoever may reach its owner: staff_read
  // (observer and up) read any staff media; agents read only staff media on their own listings or
  // projects, never parcel media or another agent's media. Public items answer 404 here.
  app.get("/manage/media/:id/file", access("back_office_read"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const bucket = c.env.PRIVATE_MEDIA;
    if (!bucket) return fail(c, "setup_required", 503);
    const own = ownOnly(caller(c));
    const [row] = await c.get("db").query<{ key: string; content_type: string | null }>(
      `SELECT m.key, m.content_type
       FROM realestate.media m
       LEFT JOIN realestate.listings l ON m.owner_type = 'listing' AND l.id = m.owner_id
       LEFT JOIN realestate.projects pr ON m.owner_type = 'project' AND pr.id = m.owner_id
       WHERE m.id = $1::uuid
         AND m.deleted_at IS NULL
         AND m.visibility = 'staff'
         AND ($2::text IS NULL OR l.author_id = $2::text OR pr.created_by = $2::text)`,
      [id.data, own],
    );
    const object = row?.key ? await bucket.get(row.key) : null;
    if (!object) return fail(c, "not_found", 404);
    return c.body(object.body, 200, {
      "Content-Type":
        row?.content_type || object.httpMetadata?.contentType || "application/octet-stream",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    });
  });

  // Caption and gallery place only; the cover is position 0. A public item of an agent's live
  // listing sends it back to review, as an upload does.
  app.put("/manage/media/:id", access("agent"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, mediaUpdateSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const own = `${p.add(ownOnly(user))}::text`;
    const back = `${p.add(!hasAccess(user, "supervisor"))}::boolean`;
    const sql = `${withHistory(
      "media",
      [
        `o AS (SELECT m.id, m.version, l.id AS listing_id, l.status AS listing_status
          FROM realestate.media m
          LEFT JOIN realestate.listings l ON m.owner_type = 'listing' AND l.id = m.owner_id
          LEFT JOIN realestate.projects pr ON m.owner_type = 'project' AND pr.id = m.owner_id
          WHERE m.id = ${p.add(id.data)}::uuid AND m.deleted_at IS NULL
            AND (${own} IS NULL OR l.author_id = ${own} OR pr.created_by = ${own}))`,
        `w AS (UPDATE realestate.media m SET position = ${p.add(input.position)}::smallint,
            caption_ar = ${p.add(input.caption?.ar ?? null)}::text,
            caption_en = ${p.add(input.caption?.en ?? null)}::text,
            version = m.version + 1, updated_at = now(), updated_by = ${actor}
          FROM o WHERE m.id = o.id AND m.version = ${p.add(input.version)}::int
            AND o.listing_status IS DISTINCT FROM 'closed'
          RETURNING m.*)`,
      ],
      mediaRecord,
      actor,
    )},
      ${reviewAgain(back, actor)}
      SELECT (SELECT record FROM j) AS record, o.listing_status AS status,
        EXISTS (SELECT 1 FROM o) AS found
      FROM (SELECT 1) one LEFT JOIN o ON true`;
    const [row] = await c
      .get("db")
      .query<{ record: unknown; status: string | null; found: boolean }>(sql, p.values);
    if (row?.record) return c.json(row.record);
    if (!row?.found) return fail(c, "not_found", 404);
    if (row.status === "closed") return fail(c, "invalid_transition", 409);
    return fail(c, "conflict", 409);
  });

  app.delete("/manage/media/:id", access("agent"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const own = `${p.add(ownOnly(user))}::text`;
    const back = `${p.add(!hasAccess(user, "supervisor"))}::boolean`;
    const sql = `${withHistory(
      "media",
      [
        `o AS (SELECT m.id, l.id AS listing_id, l.status AS listing_status
          FROM realestate.media m
          LEFT JOIN realestate.listings l ON m.owner_type = 'listing' AND l.id = m.owner_id
          LEFT JOIN realestate.projects pr ON m.owner_type = 'project' AND pr.id = m.owner_id
          WHERE m.id = ${p.add(id.data)}::uuid
            AND (${own} IS NULL OR l.author_id = ${own} OR pr.created_by = ${own}))`,
        `w AS (UPDATE realestate.media m SET deleted_at = now(), version = m.version + 1,
            updated_at = now(), updated_by = ${actor}
          FROM o WHERE m.id = o.id AND m.deleted_at IS NULL
            AND o.listing_status IS DISTINCT FROM 'closed'
          RETURNING m.*)`,
      ],
      deleted(mediaRecord),
      actor,
    )},
      ${reviewAgain(back, actor)}
      SELECT (SELECT key FROM w) AS key, (SELECT visibility FROM w) AS visibility,
        o.listing_status AS status, EXISTS (SELECT 1 FROM o) AS found
      FROM (SELECT 1) one LEFT JOIN o ON true`;
    const [row] = await c.get("db").query<{
      key: string | null;
      visibility: "public" | "staff" | null;
      status: string | null;
      found: boolean;
    }>(sql, p.values);
    if (!row?.found) return fail(c, "not_found", 404);
    if (!row.key && row.status === "closed") return fail(c, "invalid_transition", 409);
    // The row stays (soft delete, with history); the file goes, so a public link stops working.
    // A public photo's small copy goes with it (it may not exist; deleting nothing is fine).
    const bucket = row.visibility === "staff" ? c.env.PRIVATE_MEDIA : c.env.MEDIA;
    if (row.key && bucket)
      for (const key of row.visibility === "staff" ? [row.key] : [row.key, thumbKey(row.key)])
        await bucket
          .delete(key)
          .catch(() => console.error(JSON.stringify({ event: "media_object_delete_failed" })));
    return c.body(null, 204);
  });

  app.get("/manage/id-verifications/:id/documents/:n", access("supervisor"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    const n = /^[1-3]$/.test(c.req.param("n")) ? Number(c.req.param("n")) : 0;
    if (!id.success || !n) return fail(c, "invalid_input", 400);
    const bucket = c.env.PRIVATE_MEDIA;
    if (!bucket) return fail(c, "setup_required", 503);
    const [row] = await c
      .get("db")
      .query<{ key: string | null }>(
        "SELECT document_keys[$2::int] AS key FROM realestate.id_verifications WHERE id = $1",
        [id.data, n],
      );
    const object = row?.key ? await bucket.get(row.key) : null;
    if (!object) return fail(c, "not_found", 404);
    return c.body(object.body, 200, {
      "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    });
  });
}
