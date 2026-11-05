import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import listingsFile from "@damascus/shared/fixtures/listings.json";
import {
  historySchema,
  inquirySchema,
  listingRowSchema,
  listingSchema,
  mediaSchema,
  notificationSchema,
  pageOf,
  type Money,
} from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { SAMPLE_SYP_PER_USD, seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";
import { priceUsd } from "./derived";

// The back-office listing routes against the shared sample data in the local PostGIS
// (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = new pg.Pool({ connectionString: url });
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? { sub: header.slice(7), name: null, email: null, emailVerified: true }
    : null;
const routes = v1Routes({ db: () => pgDb(pool), verify, legacyRoutes: true });

const CLIENT = "sample-member-1";
const AGENT = "sample-agent-1";
const OTHER_AGENT = "test-agent-2";
const EDITOR = "sample-editor-1";
const SUPERVISOR = "sample-supervisor-1";
async function call(user: string, method: string, path: string, body?: unknown) {
  const res = await routes.request(
    path,
    {
      method,
      headers: { Authorization: `Bearer ${user}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as unknown) : null };
}
const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const count = async (sql: string, params: unknown[] = []) =>
  (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, params)).rows[0]!.n;

/** A sample listing as the back office would send it. */
function inputOf(n: number, version = 1, changes: Record<string, unknown> = {}) {
  const listing = listingsFile.listings.find((l) => l.id === id(n))!;
  const {
    id: _id,
    createdAt,
    updatedAt,
    createdBy,
    updatedBy,
    status,
    authorId,
    publishedAt,
    priceUsd: _price,
    adminArea,
    ...fields
  } = listing;
  return { ...fields, ...changes, version };
}
const history = (entityId: string) =>
  pool.query<{ version: number; snapshot: unknown; actor_id: string }>(
    `SELECT version, snapshot, actor_id FROM realestate.history
     WHERE entity_type = 'listing' AND entity_id = $1 ORDER BY version`,
    [entityId],
  );

beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query(
    `INSERT INTO realestate.users (id, role, status, display_name) VALUES ($1, 'agent', 'active', 'Agent 2')`,
    [OTHER_AGENT],
  );
});
afterAll(async () => {
  await pool.end();
});

describe("PUT /manage/listings/:id", () => {
  it("creates a draft owned by the caller and keeps its first version", async () => {
    const created = await call(AGENT, "PUT", `/manage/listings/${uuid(1)}`, inputOf(508, 0));
    expect(created.status).toBe(200);
    const listing = listingSchema.parse(created.body);
    expect(listing).toMatchObject({
      id: uuid(1),
      status: "draft",
      authorId: AGENT,
      createdBy: AGENT,
      updatedBy: AGENT,
      version: 1,
      publishedAt: null,
      priceUsd: 180000,
      adminArea: "N0024",
      unitId: id(404),
    });
    const { rows } = await history(uuid(1));
    expect(rows).toEqual([{ version: 1, snapshot: created.body, actor_id: AGENT }]);
    // The id is taken now.
    const again = await call(AGENT, "PUT", `/manage/listings/${uuid(1)}`, inputOf(508, 0));
    expect(again).toEqual({ status: 409, body: { error: "conflict" } });
  });

  it("stores priceUsd from the latest exchange rate, per month for rent", async () => {
    const price: Money = { amount: 39_000_000, currency: "SYP" };
    const input = inputOf(502, 0, { price, rentPeriod: "year" });
    const { body } = await call(AGENT, "PUT", `/manage/listings/${uuid(2)}`, input);
    expect(listingSchema.parse(body).priceUsd).toBe(priceUsd(price, "year", SAMPLE_SYP_PER_USD));
    expect(listingSchema.parse(body).priceUsd).toBe(250);
  });

  it("sends an agent's edit of a published listing back to review", async () => {
    const edit = inputOf(501, 1, { title: { ar: "شقة مجددة" } });
    const saved = await call(AGENT, "PUT", `/manage/listings/${id(501)}`, edit);
    expect(saved.status).toBe(200);
    expect(listingSchema.parse(saved.body)).toMatchObject({
      status: "in_review",
      version: 2,
      title: { ar: "شقة مجددة" },
      publishedAt: "2026-10-21T10:00:00.000Z",
    });
    const events = await pool.query(
      `SELECT from_status, to_status, actor_id, note FROM realestate.status_events
       WHERE entity_id = $1`,
      [id(501)],
    );
    expect(events.rows).toEqual([
      { from_status: "active", to_status: "in_review", actor_id: AGENT, note: null },
    ]);
    expect((await history(id(501))).rows.map((r) => r.version)).toEqual([2]);
    // Gone from the portal until approved.
    const page = await routes.request(
      `/listings/${id(501)}`,
      { headers: { Authorization: "Bearer sample-member-1" } },
      env,
    );
    expect(page.status).toBe(404);
  });

  it("lets reviewers edit a published listing without review", async () => {
    const saved = await call(SUPERVISOR, "PUT", `/manage/listings/${id(506)}`, inputOf(506));
    expect(listingSchema.parse(saved.body)).toMatchObject({ status: "active", version: 2 });
    expect(await count("realestate.status_events")).toBe(0);
  });

  it("refuses stale versions, other agents' listings and closed listings", async () => {
    const stale = await call(AGENT, "PUT", `/manage/listings/${id(501)}`, inputOf(501, 2));
    expect(stale).toEqual({ status: 409, body: { error: "conflict" } });
    const foreign = await call(
      OTHER_AGENT,
      "PUT",
      `/manage/listings/${id(501)}`,
      inputOf(501, 1, { agencyId: null }),
    );
    expect(foreign).toEqual({ status: 404, body: { error: "not_found" } });
    const missing = await call(AGENT, "PUT", `/manage/listings/${uuid(9)}`, inputOf(501));
    expect(missing).toEqual({ status: 404, body: { error: "not_found" } });
    await pool.query("UPDATE realestate.listings SET status = 'closed' WHERE id = $1", [id(503)]);
    const closed = await call(AGENT, "PUT", `/manage/listings/${id(503)}`, inputOf(503));
    expect(closed).toEqual({ status: 409, body: { error: "invalid_transition" } });
    expect(await count("realestate.history")).toBe(0);
  });

  it("refuses points outside the region and records that do not exist", async () => {
    const outside = inputOf(508, 0, { location: { type: "Point", coordinates: [36.1, 32.7] } });
    expect(await call(AGENT, "PUT", `/manage/listings/${uuid(3)}`, outside)).toEqual({
      status: 422,
      body: { error: "outside_region" },
    });
    const noParcel = inputOf(508, 0, { parcelId: uuid(404) });
    expect(await call(AGENT, "PUT", `/manage/listings/${uuid(3)}`, noParcel)).toEqual({
      status: 422,
      body: { error: "parcel_unavailable" },
    });
    expect(await call(EDITOR, "PUT", `/manage/listings/${uuid(3)}`, noParcel)).toEqual({
      status: 400,
      body: { error: "invalid_input" },
    });
    expect(await count("realestate.listings WHERE id = $1", [uuid(3)])).toBe(0);
    expect(await count("realestate.history")).toBe(0);
  });
});

describe("listing owners", () => {
  const STATE_BODY = id(209);
  const WAQF = id(205);
  const PERSON = id(201);

  it("checks the owner party's kind", async () => {
    for (const [ownerKind, ownerPartyId] of [
      ["state", WAQF],
      ["waqf", STATE_BODY],
      ["municipality", PERSON],
      ["state", uuid(1)],
    ]) {
      const res = await call(
        EDITOR,
        "PUT",
        `/manage/listings/${id(509)}`,
        inputOf(509, 1, { ownerKind, ownerPartyId }),
      );
      expect([res.status, res.body], `${ownerKind} ${ownerPartyId}`).toEqual([
        422,
        { error: "owner_mismatch" },
      ]);
    }
    const privateWithParty = await call(
      EDITOR,
      "PUT",
      `/manage/listings/${id(509)}`,
      inputOf(509, 1, { ownerKind: "private", ownerPartyId: PERSON }),
    );
    expect(privateWithParty.status).toBe(400);
    const ok = await call(
      EDITOR,
      "PUT",
      `/manage/listings/${id(509)}`,
      inputOf(509, 1, { ownerKind: "waqf", ownerPartyId: WAQF }),
    );
    expect(ok.status).toBe(200);
    expect(listingSchema.parse(ok.body)).toMatchObject({ ownerKind: "waqf", ownerPartyId: WAQF });
  });

  it("lets a draft leave a public owner unlinked, but not a published listing", async () => {
    const draft = await call(
      EDITOR,
      "PUT",
      `/manage/listings/${id(509)}`,
      inputOf(509, 1, { ownerPartyId: null }),
    );
    expect(draft.status).toBe(200);
    const change = (user: string, to: string, version: number) =>
      call(user, "POST", `/manage/listings/${id(509)}/status`, { to, version });
    expect((await change(EDITOR, "in_review", 2)).status).toBe(200);
    expect(await change(SUPERVISOR, "active", 3)).toEqual({
      status: 422,
      body: { error: "owner_required" },
    });
    const linked = await call(
      SUPERVISOR,
      "PUT",
      `/manage/listings/${id(509)}`,
      inputOf(509, 3, { ownerPartyId: STATE_BODY }),
    );
    expect(linked.status).toBe(200);
    expect((await change(SUPERVISOR, "active", 4)).status).toBe(200);

    // A supervisor's edit keeps 503 published, so it cannot unlink its owner.
    const unlinked = await call(
      SUPERVISOR,
      "PUT",
      `/manage/listings/${id(503)}`,
      inputOf(503, 1, { ownerPartyId: null }),
    );
    expect([unlinked.status, unlinked.body]).toEqual([422, { error: "owner_required" }]);
  });

  it("checks the offer: deadline, announcement and investment terms", async () => {
    const put = (changes: Record<string, unknown>) =>
      call(EDITOR, "PUT", `/manage/listings/${id(509)}`, inputOf(509, 1, changes));
    for (const changes of [
      { offerMethod: "auction" },
      { offerDeadline: "2026-12-01T09:00:00Z" },
      { announcementRef: "X-1" },
      { offerMethod: "tender", offerDeadline: "2027-03-01T09:00:00Z" },
      { dealType: "sale", price: { amount: 1000, currency: "USD" } },
      { investmentYears: 100 },
    ])
      expect((await put(changes)).status, JSON.stringify(changes)).toBe(400);
    const unknownForm = await put({ investmentForm: "not_a_form" });
    expect([unknownForm.status, unknownForm.body]).toEqual([422, { error: "unknown_code" }]);
    const tender = await put({
      offerMethod: "tender",
      offerDeadline: "2026-12-20T09:00:00Z",
      announcementRef: "T-9",
    });
    expect(tender.status).toBe(200);
    expect(listingSchema.parse(tender.body)).toMatchObject({
      offerMethod: "tender",
      offerDeadline: "2026-12-20T09:00:00.000Z",
      announcementRef: "T-9",
      investmentForm: "ppp_contract",
    });
  });
});

describe("GET /manage/listings", () => {
  const page = pageOf(listingRowSchema);

  it("shows agents their own listings and staff all, newest first", async () => {
    const own = page.parse((await call(AGENT, "GET", "/manage/listings")).body);
    expect(own.total).toBe(7);
    expect(own.items.every((l) => l.authorId === AGENT)).toBe(true);
    const all = page.parse((await call(EDITOR, "GET", "/manage/listings")).body);
    expect(all).toMatchObject({ total: 9, page: 1, pageSize: 50 });
    const times = all.items.map((l) => l.updatedAt);
    expect(times).toEqual([...times].sort().reverse());
    const active = page.parse((await call(AGENT, "GET", "/manage/listings?status=active")).body);
    expect(active.items.map((l) => l.id).sort()).toEqual(
      [501, 502, 503, 506, 507].map((n) => id(n)),
    );
    const beyond = page.parse((await call(AGENT, "GET", "/manage/listings?page=2")).body);
    expect(beyond).toMatchObject({ total: 7, page: 2, items: [] });
    expect((await call(OTHER_AGENT, "GET", "/manage/listings")).body).toMatchObject({ total: 0 });
  });

  it("searches titles, filters a category and carries the first public photo as the cover", async () => {
    const insert = (n: number, position: number, visibility: string, key: string) =>
      pool.query(
        `INSERT INTO realestate.media (id, owner_type, owner_id, kind, position, visibility, key,
           content_type, bytes, created_by, updated_by)
         VALUES ($1, 'listing', $2, 'photo', $3, $4, $5, 'image/webp', 2048, $6, $6)`,
        [uuid(n), id(501), position, visibility, key, AGENT],
      );
    await insert(60, 1, "public", "listing/second.webp");
    await insert(61, 0, "staff", "staff/listing/inside.webp");
    await insert(62, 2, "public", "listing/third.webp");
    const all = page.parse((await call(EDITOR, "GET", "/manage/listings")).body);
    const first = all.items.find((l) => l.id === id(501))!;
    expect(first.cover).toMatchObject({ id: uuid(60), key: "listing/second.webp" });
    expect(all.items.filter((l) => l.id !== id(501)).every((l) => l.cover === null)).toBe(true);

    const word = first.title.ar.split(" ")[0]!;
    const found = page.parse(
      (await call(EDITOR, "GET", `/manage/listings?q=${encodeURIComponent(` ${word} `)}`)).body,
    );
    expect(found.items.map((l) => l.id)).toContain(id(501));
    expect(found.total).toBeLessThanOrEqual(all.total);
    const none = page.parse((await call(EDITOR, "GET", "/manage/listings?q=zzqqxx")).body);
    expect(none.total).toBe(0);

    const kind = page.parse(
      (await call(EDITOR, "GET", `/manage/listings?category=${first.category}`)).body,
    );
    expect(kind.items.length).toBeGreaterThan(0);
    expect(kind.items.every((l) => l.category === first.category)).toBe(true);
    expect((await call(EDITOR, "GET", "/manage/listings?colour=red")).status).toBe(400);
  });

  it("reads one listing with all its media, staff-only included", async () => {
    await pool.query(
      `INSERT INTO realestate.media (id, owner_type, owner_id, kind, position, visibility, key,
         content_type, bytes, created_by, updated_by)
       VALUES ($1, 'listing', $2, 'document', 0, 'staff', 'staff/deed.pdf', 'application/pdf',
         2048, $3, $3)`,
      [uuid(50), id(501), AGENT],
    );
    const { status, body } = await call(AGENT, "GET", `/manage/listings/${id(501)}`);
    expect(status).toBe(200);
    const { media, ...listing } = body as { media: unknown[] };
    expect(listingSchema.parse(listing)).toMatchObject({
      id: id(501),
      contact: { whatsapp: true },
    });
    expect(media.map((m) => mediaSchema.parse(m))).toMatchObject([
      { id: uuid(50), visibility: "staff", key: "staff/deed.pdf" },
    ]);
    expect((await call(AGENT, "GET", `/manage/listings/${id(505)}`)).status).toBe(404);
    expect((await call(EDITOR, "GET", `/manage/listings/${id(505)}`)).status).toBe(200);
  });
});

describe("POST /manage/listings/:id/status", () => {
  const change = (user: string, n: number, to: string, version: number, note?: string) =>
    call(user, "POST", `/manage/listings/${id(n)}/status`, { to, version, note });
  // The agent's authority to offer listing 508 (V4-6): a staff-only document.
  const AUTHORITY = "a0000000-0000-4000-8000-000000000508";
  beforeEach(async () => {
    await pool.query(
      `INSERT INTO realestate.media (id, owner_type, owner_id, kind, position, visibility, key,
         content_type, bytes, created_by, updated_by)
       VALUES ($1, 'listing', $2, 'document', 0, 'staff', $3, 'application/pdf', 1000, $4, $4)`,
      [AUTHORITY, id(508), "staff/listing/authority-508.pdf", AGENT],
    );
  });

  it("sends an agent's listing to review only with the authority document", async () => {
    await pool.query("DELETE FROM realestate.media WHERE id = $1", [AUTHORITY]);
    expect(await change(AGENT, 508, "in_review", 1)).toEqual({
      status: 400,
      body: { error: "authority_missing" },
    });
    // Staff send their own listings without one.
    await pool.query("UPDATE realestate.listings SET author_id = $1 WHERE id = $2", [
      EDITOR,
      id(508),
    ]);
    expect((await change(EDITOR, 508, "in_review", 1)).status).toBe(200);
  });

  const notifications = async (user: string) =>
    (
      await pool.query<{ json: unknown }>(
        `SELECT json_build_object('id', id, 'userId', user_id, 'kind', kind,
           'listingId', listing_id, 'inquiryId', inquiry_id, 'savedSearchId', saved_search_id,
           'data', data, 'readAt', NULL, 'createdAt', '2026-10-28T00:00:00.000Z') AS json
         FROM realestate.notifications WHERE user_id = $1 ORDER BY created_at`,
        [user],
      )
    ).rows.map((r) => notificationSchema.parse(r.json));

  it("follows the workflow: submit, approve, notify the author", async () => {
    const submitted = await change(AGENT, 508, "in_review", 1);
    expect(listingSchema.parse(submitted.body)).toMatchObject({ status: "in_review", version: 2 });
    expect(await change(AGENT, 508, "active", 2)).toEqual({
      status: 409,
      body: { error: "invalid_transition" },
    });
    const approved = await change(SUPERVISOR, 508, "active", 2);
    const listing = listingSchema.parse(approved.body);
    expect(listing).toMatchObject({ status: "active", version: 3, updatedBy: SUPERVISOR });
    expect(listing.publishedAt).not.toBeNull();
    expect(await notifications(AGENT)).toMatchObject([
      { kind: "listing_approved", listingId: id(508), data: {} },
    ]);
    const events = await pool.query(
      `SELECT from_status, to_status, actor_id FROM realestate.status_events
       WHERE entity_id = $1 ORDER BY id`,
      [id(508)],
    );
    expect(events.rows).toEqual([
      { from_status: "draft", to_status: "in_review", actor_id: AGENT },
      { from_status: "in_review", to_status: "active", actor_id: SUPERVISOR },
    ]);
    expect((await history(id(508))).rows.map((r) => r.version)).toEqual([2, 3]);
  });

  it("refuses self-approval by an author supervisor with self_review", async () => {
    await change(AGENT, 508, "in_review", 1);
    await pool.query("UPDATE realestate.listings SET author_id = $1 WHERE id = $2", [
      SUPERVISOR,
      id(508),
    ]);
    const res = await change(SUPERVISOR, 508, "active", 2);
    expect(res).toEqual({ status: 403, body: { error: "self_review" } });
  });

  it("keeps the first publication date when an edited listing is approved again", async () => {
    await call(AGENT, "PUT", `/manage/listings/${id(501)}`, inputOf(501));
    const approved = await change(SUPERVISOR, 501, "active", 2);
    expect(listingSchema.parse(approved.body).publishedAt).toBe("2026-10-21T10:00:00.000Z");
  });

  it("asks a reason to send back someone else's listing and passes it on", async () => {
    expect(await change(SUPERVISOR, 505, "draft", 1)).toEqual({
      status: 400,
      body: { error: "invalid_input" },
    });
    const returned = await change(SUPERVISOR, 505, "draft", 1, "أضف رقم العقار");
    expect(listingSchema.parse(returned.body)).toMatchObject({ status: "draft", version: 2 });
    expect(await notifications(EDITOR)).toMatchObject([
      { kind: "listing_returned", listingId: id(505), data: { note: "أضف رقم العقار" } },
    ]);
    // Authors withdraw their own drafts without a note, and hear nothing.
    expect((await change(AGENT, 508, "withdrawn", 1)).status).toBe(200);
    expect(await notifications(AGENT)).toEqual([]);
  });

  it("refuses stale versions and other agents' listings", async () => {
    expect(await change(AGENT, 508, "in_review", 2)).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
    expect(await change(OTHER_AGENT, 508, "in_review", 1)).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    expect(await count("realestate.status_events")).toBe(0);
  });
});

describe("listing inquiries", () => {
  async function inquire() {
    const sent = await call(CLIENT, "POST", "/inquiries", {
      listingId: id(501),
      message: "هل السعر قابل للتفاوض؟",
      preferredContact: "whatsapp",
    });
    return inquirySchema.parse(sent.body);
  }

  it("lists a listing's inquiries for its author only", async () => {
    const inquiry = await inquire();
    const { status, body } = await call(AGENT, "GET", `/manage/listings/${id(501)}/inquiries`);
    expect(status).toBe(200);
    expect((body as { inquiries: unknown[] }).inquiries.map((i) => inquirySchema.parse(i))).toEqual(
      [inquiry],
    );
    expect((await call(OTHER_AGENT, "GET", `/manage/listings/${id(501)}/inquiries`)).status).toBe(
      404,
    );
  });

  it("marks an inquiry answered and tells the client once", async () => {
    const inquiry = await inquire();
    const path = `/manage/inquiries/${inquiry.id}`;
    const answered = await call(AGENT, "PUT", path, { status: "answered" });
    expect(inquirySchema.parse(answered.body)).toMatchObject({ status: "answered" });
    await call(AGENT, "PUT", path, { status: "answered" });
    const sent = await pool.query(
      `SELECT kind, listing_id, inquiry_id FROM realestate.notifications WHERE user_id = $1`,
      [CLIENT],
    );
    expect(sent.rows).toEqual([
      { kind: "inquiry_answered", listing_id: id(501), inquiry_id: inquiry.id },
    ]);
    expect((await call(OTHER_AGENT, "PUT", path, { status: "closed" })).status).toBe(404);
  });
});

describe("GET /manage/history (shape)", () => {
  it("stores snapshots that read back as the contract's history entries", async () => {
    await call(AGENT, "PUT", `/manage/listings/${id(501)}`, inputOf(501));
    const { rows } = await pool.query<{ json: unknown }>(
      `SELECT json_build_object('version', version, 'snapshot', snapshot, 'actorId', actor_id,
         'createdAt', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
         AS json FROM realestate.history`,
    );
    const parsed = historySchema.parse({ history: rows.map((r) => r.json), events: [] });
    expect(listingSchema.parse(parsed.history[0]!.snapshot)).toMatchObject({ version: 2 });
  });
});
