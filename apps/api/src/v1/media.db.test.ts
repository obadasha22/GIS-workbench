import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  listingPublicSchema,
  listingSchema,
  MEDIA_CACHE_CONTROL,
  mediaSchema,
  thumbKey,
} from "@damascus/shared";
import { jpeg, pdf, png, webp } from "../testing/files";
import { memoryBucket } from "../testing/memory-bucket";
import { pgDb, testDbPool } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";
import { MEDIA_PER_OWNER } from "./media";

// Media and ID images against the shared sample data in the local PostGIS (`pnpm db:up`), with
// R2 buckets in memory.
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = testDbPool(url);
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? { sub: header.slice(7), name: null, email: null, emailVerified: true }
    : null;
const routes = v1Routes({ db: () => pgDb(pool), verify, legacyRoutes: true });
let pub = memoryBucket();
let priv = memoryBucket();
const env = () => ({
  DATABASE_URL: url,
  NEON_AUTH_URL: "https://auth.example.test/auth",
  WEB_ORIGINS: "",
  MEDIA: pub.bucket,
  PRIVATE_MEDIA: priv.bucket,
});

const AGENT = "sample-agent-1";
const OTHER_AGENT = "test-agent-2";
const EDITOR = "sample-editor-1";
const SUPERVISOR = "sample-supervisor-1";
const CLIENT = "sample-member-1";
const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const ACTIVE = id(501);
const PROJECT = id(601);
const PARCEL = id(101);

async function call(user: string, method: string, path: string, body?: unknown) {
  const res = await routes.request(
    path,
    {
      method,
      headers: { Authorization: `Bearer ${user}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env(),
  );
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as unknown) : null };
}
async function upload(user: string, path: string, file: Uint8Array, input?: unknown) {
  const form = new FormData();
  form.append("file", new Blob([file as Uint8Array<ArrayBuffer>]));
  if (input !== undefined) form.append("input", JSON.stringify(input));
  const res = await routes.request(
    path,
    { method: "POST", headers: { Authorization: `Bearer ${user}` }, body: form },
    env(),
  );
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
const photo = (ownerId = ACTIVE, fields: Record<string, unknown> = {}) => ({
  ownerType: "listing",
  ownerId,
  kind: "photo",
  caption: { ar: "الواجهة" },
  position: 0,
  visibility: "public",
  ...fields,
});
const listing = async (listingId: string) =>
  (
    await pool.query<{ status: string; version: number }>(
      "SELECT status, version FROM realestate.listings WHERE id = $1",
      [listingId],
    )
  ).rows[0]!;
const events = async (listingId: string) =>
  (
    await pool.query<{ from_status: string; to_status: string; actor_id: string }>(
      `SELECT from_status, to_status, actor_id FROM realestate.status_events
       WHERE entity_id = $1 ORDER BY id`,
      [listingId],
    )
  ).rows;
const history = async (entity: string, entityId: string) =>
  (
    await pool.query<{ version: number; snapshot: Record<string, unknown>; actor_id: string }>(
      `SELECT version, snapshot, actor_id FROM realestate.history
       WHERE entity_type = $1 AND entity_id = $2 ORDER BY version`,
      [entity, entityId],
    )
  ).rows;

beforeEach(async () => {
  pub = memoryBucket();
  priv = memoryBucket();
  await seedFixtures(pool);
  await pool.query(
    `INSERT INTO realestate.users (id, role, status, display_name) VALUES ($1, 'agent', 'active', 'Agent 2')`,
    [OTHER_AGENT],
  );
});
afterAll(async () => {
  await pool.end();
});

describe("POST /manage/media", () => {
  it("stores a photo with its size and history, and sends the agent's listing to review", async () => {
    const { status, body } = await upload(AGENT, "/manage/media", webp(1600, 1200), photo());
    expect(status).toBe(200);
    const media = mediaSchema.parse(body);
    expect(media).toMatchObject({
      ownerType: "listing",
      ownerId: ACTIVE,
      kind: "photo",
      caption: { ar: "الواجهة" },
      visibility: "public",
      contentType: "image/webp",
      width: 1600,
      height: 1200,
      version: 1,
      createdBy: AGENT,
    });
    expect(media.key).toBe(`listing/${ACTIVE}/${media.id}.webp`);
    expect(pub.objects.get(media.key)?.contentType).toBe("image/webp");
    expect(priv.objects.size).toBe(0);
    expect((await history("media", media.id)).map((h) => [h.version, h.snapshot])).toEqual([
      [1, body],
    ]);
    // The new photo has not been reviewed.
    expect(await listing(ACTIVE)).toEqual({ status: "in_review", version: 2 });
    expect(await events(ACTIVE)).toEqual([
      { from_status: "active", to_status: "in_review", actor_id: AGENT },
    ]);
    const versions = await history("listing", ACTIVE);
    expect(versions.map((h) => h.version)).toEqual([2]);
    expect(listingSchema.parse(versions[0]!.snapshot).status).toBe("in_review");
    const read = await call(AGENT, "GET", `/manage/listings/${ACTIVE}`);
    expect((read.body as { media: unknown[] }).media).toEqual([body]);
  });

  it("leaves the listing published for a supervisor, and the public page shows the photo", async () => {
    const { status, body } = await upload(SUPERVISOR, "/manage/media", jpeg(800, 600), photo());
    expect(status).toBe(200);
    expect(await listing(ACTIVE)).toEqual({ status: "active", version: 1 });
    const page = await routes.request(
      `/listings/${ACTIVE}`,
      { headers: { Authorization: "Bearer sample-member-1" } },
      env(),
    );
    const shown = listingPublicSchema.parse(await page.json());
    expect(shown.media).toEqual([
      {
        id: body.id,
        kind: "photo",
        key: body.key,
        contentType: "image/jpeg",
        width: 800,
        height: 600,
        caption: { ar: "الواجهة" },
        position: 0,
      },
    ]);
  });

  it("keeps staff documents in the private bucket, off the public page and out of review", async () => {
    const doc = photo(ACTIVE, { kind: "document", visibility: "staff", caption: null });
    const { status, body } = await upload(AGENT, "/manage/media", pdf(), doc);
    expect(status).toBe(200);
    expect(body).toMatchObject({ contentType: "application/pdf", width: null, height: null });
    expect(body.key).toBe(`staff/listing/${ACTIVE}/${body.id}.pdf`);
    expect([...priv.objects.keys()]).toEqual([body.key]);
    expect(pub.objects.size).toBe(0);
    expect(await listing(ACTIVE)).toEqual({ status: "active", version: 1 });
    const page = listingPublicSchema.parse(
      await (
        await routes.request(
          `/listings/${ACTIVE}`,
          { headers: { Authorization: "Bearer sample-member-1" } },
          env(),
        )
      ).json(),
    );
    expect(page.media).toEqual([]);
  });

  it("reaches only the owners the caller may edit, and removes refused files", async () => {
    expect((await upload(OTHER_AGENT, "/manage/media", png(10, 10), photo())).status).toBe(404);
    expect((await upload(AGENT, "/manage/media", png(10, 10), photo(id(599)))).status).toBe(404);
    const project = photo(PROJECT, { ownerType: "project" });
    expect((await upload(AGENT, "/manage/media", png(10, 10), project)).status).toBe(404);
    expect(pub.objects.size).toBe(0);
    expect((await upload(EDITOR, "/manage/media", png(10, 10), project)).status).toBe(200);
    const parcel = photo(PARCEL, { ownerType: "parcel", kind: "drone" });
    expect((await upload(AGENT, "/manage/media", png(10, 10), parcel)).status).toBe(403);
    expect((await upload(EDITOR, "/manage/media", png(10, 10), parcel)).status).toBe(200);
    expect(pub.objects.size).toBe(2);
  });

  it("refuses a closed listing and an owner that is full", async () => {
    await pool.query("UPDATE realestate.listings SET status = 'closed' WHERE id = $1", [id(502)]);
    const closed = await upload(AGENT, "/manage/media", png(10, 10), photo(id(502)));
    expect(closed).toEqual({ status: 409, body: { error: "invalid_transition" } });
    await pool.query(
      `INSERT INTO realestate.media (id, owner_type, owner_id, kind, position, visibility, key,
         content_type, bytes, created_by, updated_by)
       SELECT gen_random_uuid(), 'listing', $1, 'photo', 0, 'public', 'test/' || g,
         'image/png', 1, $2, $2 FROM generate_series(1, ${MEDIA_PER_OWNER}) g`,
      [id(503), AGENT],
    );
    const full = await upload(AGENT, "/manage/media", png(10, 10), photo(id(503)));
    expect(full).toEqual({ status: 400, body: { error: "invalid_input" } });
    expect(pub.objects.size).toBe(0);
  });
});

describe("DELETE /manage/media/:id", () => {
  async function stored(user: string, input = photo()) {
    const { body } = await upload(user, "/manage/media", png(10, 10), input);
    return body as { id: string; key: string };
  }

  it("soft-deletes with history, removes the file and sends the agent's listing to review", async () => {
    const media = await stored(SUPERVISOR);
    expect((await call(OTHER_AGENT, "DELETE", `/manage/media/${media.id}`)).status).toBe(404);
    expect((await call(AGENT, "DELETE", `/manage/media/${media.id}`)).status).toBe(204);
    expect(pub.objects.has(media.key)).toBe(false);
    const versions = await history("media", media.id);
    expect(versions.map((h) => [h.version, h.actor_id])).toEqual([
      [1, SUPERVISOR],
      [2, AGENT],
    ]);
    expect(versions[1]!.snapshot.deletedAt).toEqual(expect.any(String));
    expect(await listing(ACTIVE)).toEqual({ status: "in_review", version: 2 });
    const read = await call(AGENT, "GET", `/manage/listings/${ACTIVE}`);
    expect((read.body as { media: unknown[] }).media).toEqual([]);
    // Again: nothing changes.
    expect((await call(AGENT, "DELETE", `/manage/media/${media.id}`)).status).toBe(204);
    expect((await history("media", media.id)).length).toBe(2);
  });

  it("deletes staff files from the private bucket without a review", async () => {
    const doc = await stored(AGENT, photo(ACTIVE, { kind: "document", visibility: "staff" }));
    expect((await call(AGENT, "DELETE", `/manage/media/${doc.id}`)).status).toBe(204);
    expect(priv.objects.size).toBe(0);
    expect(await listing(ACTIVE)).toEqual({ status: "active", version: 1 });
  });

  it("keeps parcel media from agents and the gallery of a closed listing", async () => {
    const parcel = await stored(EDITOR, photo(PARCEL, { ownerType: "parcel" }));
    expect((await call(AGENT, "DELETE", `/manage/media/${parcel.id}`)).status).toBe(404);
    expect((await call(EDITOR, "DELETE", `/manage/media/${parcel.id}`)).status).toBe(204);
    const media = await stored(SUPERVISOR);
    await pool.query("UPDATE realestate.listings SET status = 'closed' WHERE id = $1", [ACTIVE]);
    expect((await call(AGENT, "DELETE", `/manage/media/${media.id}`)).body).toEqual({
      error: "invalid_transition",
    });
    expect(pub.objects.has(media.key)).toBe(true);
    expect((await call(AGENT, "DELETE", `/manage/media/${id(599)}`)).status).toBe(404);
  });
});

describe("photo small copies", () => {
  async function withThumb(file: Uint8Array, thumb: Uint8Array, input: unknown = photo()) {
    const form = new FormData();
    form.append("file", new Blob([file as Uint8Array<ArrayBuffer>]));
    form.append("thumb", new Blob([thumb as Uint8Array<ArrayBuffer>]));
    form.append("input", JSON.stringify(input));
    const res = await routes.request(
      "/manage/media",
      { method: "POST", headers: { Authorization: `Bearer ${SUPERVISOR}` }, body: form },
      env(),
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  it("stores the small copy beside the photo, both cached for a year, and deletes both", async () => {
    const { status, body } = await withThumb(webp(1600, 1200), webp(480, 360));
    expect(status).toBe(200);
    const key = String(body.key);
    const small = thumbKey(key);
    expect(small).toBe(key.replace(/\.webp$/, "-480.webp"));
    expect(pub.objects.get(key)?.cacheControl).toBe(MEDIA_CACHE_CONTROL);
    expect(pub.objects.get(small)).toMatchObject({
      contentType: "image/webp",
      cacheControl: MEDIA_CACHE_CONTROL,
    });
    expect((await call(SUPERVISOR, "DELETE", `/manage/media/${String(body.id)}`)).status).toBe(204);
    expect(pub.objects.size).toBe(0);
  });

  it("refuses a small copy that is too large, of another type or for a staff file", async () => {
    expect((await withThumb(webp(1600, 1200), webp(800, 600))).status).toBe(400);
    expect((await withThumb(webp(1600, 1200), png(480, 360))).status).toBe(400);
    const doc = photo(ACTIVE, { kind: "document", visibility: "staff" });
    expect((await withThumb(pdf(), webp(480, 360), doc)).status).toBe(400);
    expect(pub.objects.size + priv.objects.size).toBe(0);
  });
});

describe("PUT /manage/media/:id", () => {
  async function stored(user: string, input = photo()) {
    const { body } = await upload(user, "/manage/media", png(10, 10), input);
    return body as { id: string; version: number };
  }

  it("moves a photo with history, checks the version and sends the agent's listing to review", async () => {
    const media = await stored(SUPERVISOR);
    const move = { position: 3, caption: null, version: media.version };
    expect((await call(OTHER_AGENT, "PUT", `/manage/media/${media.id}`, move)).status).toBe(404);
    const moved = await call(AGENT, "PUT", `/manage/media/${media.id}`, move);
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ position: 3, version: media.version + 1 });
    expect((await history("media", media.id)).map((h) => h.actor_id)).toEqual([SUPERVISOR, AGENT]);
    expect(await listing(ACTIVE)).toEqual({ status: "in_review", version: 2 });
    expect((await call(AGENT, "PUT", `/manage/media/${media.id}`, move)).body).toEqual({
      error: "conflict",
    });
  });

  it("reorders a parcel's photos for data entry, and lists them for staff", async () => {
    const first = await stored(EDITOR, photo(PARCEL, { ownerType: "parcel" }));
    const second = await stored(EDITOR, photo(PARCEL, { ownerType: "parcel", position: 1 }));
    const move = { position: 0, caption: null, version: second.version };
    expect((await call(AGENT, "PUT", `/manage/media/${second.id}`, move)).status).toBe(404);
    expect((await call(EDITOR, "PUT", `/manage/media/${second.id}`, move)).status).toBe(200);
    expect((await call(AGENT, "GET", `/manage/parcels/${PARCEL}/media`)).status).toBe(403);
    const read = await call(EDITOR, "GET", `/manage/parcels/${PARCEL}/media`);
    expect((read.body as { media: { id: string }[] }).media.map((m) => m.id).sort()).toEqual(
      [first.id, second.id].sort(),
    );
    expect((await call(EDITOR, "GET", `/manage/parcels/${id(599)}/media`)).status).toBe(404);
  });

  it("keeps a closed listing's gallery and refuses bad input", async () => {
    const media = await stored(SUPERVISOR);
    expect(
      (await call(AGENT, "PUT", `/manage/media/${media.id}`, { position: 100, version: 1 })).status,
    ).toBe(400);
    await pool.query("UPDATE realestate.listings SET status = 'closed' WHERE id = $1", [ACTIVE]);
    const closed = await call(SUPERVISOR, "PUT", `/manage/media/${media.id}`, {
      position: 1,
      caption: null,
      version: media.version,
    });
    expect(closed.body).toEqual({ error: "invalid_transition" });
  });
});

describe("ID images", () => {
  it("are uploaded by the user and shown to reviewers from the private bucket", async () => {
    const front = png(640, 400);
    const keys = [
      (await upload(CLIENT, "/uploads/id", front)).body.key,
      (await upload(CLIENT, "/uploads/id", jpeg(640, 400))).body.key,
    ];
    expect(keys.every((key) => String(key).startsWith(`id/${CLIENT}/`))).toBe(true);
    const sent = await call(CLIENT, "POST", "/me/id-verification", {
      documentType: "national_id",
      documentKeys: keys,
    });
    expect(sent.status).toBe(200);
    const checkId = (sent.body as { id: string }).id;
    const path = (n: number) => `/manage/id-verifications/${checkId}/documents/${n}`;
    const res = await routes.request(
      path(1),
      { headers: { Authorization: `Bearer ${SUPERVISOR}` } },
      env(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(front);
    expect((await call(SUPERVISOR, "GET", path(3))).status).toBe(404);
    expect((await call(EDITOR, "GET", path(1))).status).toBe(403);
    const missing = `/manage/id-verifications/${id(599)}/documents/1`;
    expect((await call(SUPERVISOR, "GET", missing)).status).toBe(404);
    // A key whose file is gone.
    priv.objects.clear();
    expect((await call(SUPERVISOR, "GET", path(2))).status).toBe(404);
  });
});

describe("GET /manage/media/:id/file", () => {
  const OBSERVER = "sample-observer-1";
  const ADMIN = "sample-admin-1";
  const fetchFile = (user: string | null, mediaId: string) =>
    routes.request(
      `/manage/media/${mediaId}/file`,
      { headers: user ? { Authorization: `Bearer ${user}` } : {} },
      env(),
    );

  it("enforces role and ownership boundaries for listing, project and parcel staff media", async () => {
    const listingBytes = pdf();
    const { body: listingDoc } = await upload(
      AGENT,
      "/manage/media",
      listingBytes,
      photo(ACTIVE, { kind: "document", visibility: "staff", caption: null }),
    );
    const listingDocId = String(listingDoc.id);

    // Unauthenticated & member are denied with 403.
    expect((await fetchFile(null, listingDocId)).status).toBe(403);
    const memberRes = await fetchFile(CLIENT, listingDocId);
    expect(memberRes.status).toBe(403);
    expect(memberRes.headers.get("Cache-Control")).toBe("private, no-store");

    // Another agent cannot read AGENT's listing staff media.
    const otherAgentRes = await fetchFile(OTHER_AGENT, listingDocId);
    expect(otherAgentRes.status).toBe(404);
    expect(otherAgentRes.headers.get("Cache-Control")).toBe("private, no-store");

    // Own agent and all staff_read roles (observer, editor, supervisor, admin) can read it.
    for (const reader of [AGENT, OBSERVER, EDITOR, SUPERVISOR, ADMIN]) {
      const res = await fetchFile(reader, listingDocId);
      expect(res.status, reader).toBe(200);
      expect(res.headers.get("Content-Type"), reader).toBe("application/pdf");
      expect(res.headers.get("Content-Disposition"), reader).toBe("inline");
      expect(res.headers.get("X-Content-Type-Options"), reader).toBe("nosniff");
      expect(res.headers.get("Cache-Control"), reader).toBe("private, no-store");
      expect(new Uint8Array(await res.arrayBuffer()), reader).toEqual(listingBytes);
    }

    // Parcel staff media: denied to agents, readable by observer/editor/supervisor/admin.
    const parcelBytes = png(32, 32);
    const { body: parcelDoc } = await upload(
      EDITOR,
      "/manage/media",
      parcelBytes,
      photo(PARCEL, { ownerType: "parcel", kind: "photo", visibility: "staff" }),
    );
    const parcelDocId = String(parcelDoc.id);
    expect((await fetchFile(AGENT, parcelDocId)).status).toBe(404);
    expect((await fetchFile(OTHER_AGENT, parcelDocId)).status).toBe(404);
    for (const reader of [OBSERVER, EDITOR, SUPERVISOR, ADMIN]) {
      const res = await fetchFile(reader, parcelDocId);
      expect(res.status, reader).toBe(200);
      expect(res.headers.get("Content-Type"), reader).toBe("image/png");
      expect(res.headers.get("Content-Disposition"), reader).toBe("inline");
      expect(res.headers.get("X-Content-Type-Options"), reader).toBe("nosniff");
      expect(res.headers.get("Cache-Control"), reader).toBe("private, no-store");
      expect(new Uint8Array(await res.arrayBuffer()), reader).toEqual(parcelBytes);
    }

    // Project staff media: readable by the project's creator agent and staff_read, not another agent.
    const projectBytes = jpeg(24, 24);
    const { body: projectDoc } = await upload(
      EDITOR,
      "/manage/media",
      projectBytes,
      photo(PROJECT, { ownerType: "project", kind: "photo", visibility: "staff" }),
    );
    const projectDocId = String(projectDoc.id);
    expect((await fetchFile(AGENT, projectDocId)).status).toBe(404);
    await pool.query("UPDATE realestate.projects SET created_by = $1 WHERE id = $2", [
      AGENT,
      PROJECT,
    ]);
    const ownProjectRes = await fetchFile(AGENT, projectDocId);
    expect(ownProjectRes.status).toBe(200);
    expect(new Uint8Array(await ownProjectRes.arrayBuffer())).toEqual(projectBytes);
    expect((await fetchFile(OTHER_AGENT, projectDocId)).status).toBe(404);
    expect((await fetchFile(OBSERVER, projectDocId)).status).toBe(200);
  });

  it("returns 404 for public media, soft-deleted staff media, and missing bucket objects", async () => {
    const { body: pubPhoto } = await upload(SUPERVISOR, "/manage/media", webp(40, 30), photo());
    expect((await fetchFile(SUPERVISOR, String(pubPhoto.id))).status).toBe(404);

    const { body: doc } = await upload(
      AGENT,
      "/manage/media",
      pdf(),
      photo(ACTIVE, { kind: "document", visibility: "staff", caption: null }),
    );
    const docId = String(doc.id);
    expect((await fetchFile(SUPERVISOR, docId)).status).toBe(200);

    // Missing object in private bucket -> 404.
    const saved = priv.objects.get(String(doc.key))!;
    priv.objects.delete(String(doc.key));
    expect((await fetchFile(SUPERVISOR, docId)).status).toBe(404);
    priv.objects.set(String(doc.key), saved);

    // Soft-deleted staff media -> 404 even if object somehow remained.
    expect((await call(AGENT, "DELETE", `/manage/media/${docId}`)).status).toBe(204);
    priv.objects.set(String(doc.key), saved);
    expect((await fetchFile(AGENT, docId)).status).toBe(404);
    expect((await fetchFile(SUPERVISOR, docId)).status).toBe(404);
  });
});
