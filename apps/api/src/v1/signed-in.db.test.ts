import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  contactRevealSchema,
  favouriteSchema,
  idVerificationSchema,
  inquirySchema,
  listingSearchQuerySchema,
  notificationSchema,
  RATE_LIMITS,
  savedSearchSchema,
  userSchema,
} from "@damascus/shared";
import { pgDb } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";
import { SAVED_SEARCHES_MAX } from "./me";

// The signed-in routes against the shared sample data in the local PostGIS (`pnpm db:up`).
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

beforeEach(async () => {
  await seedFixtures(pool);
});
afterAll(async () => {
  await pool.end();
});

describe("PUT /me", () => {
  it("saves the name and phone against the version read", async () => {
    const saved = await call(CLIENT, "PUT", "/me", {
      displayName: "سلمى",
      phone: "+963944000111",
      version: 1,
    });
    expect(saved.status).toBe(200);
    expect(userSchema.parse(saved.body)).toMatchObject({
      id: CLIENT,
      role: "member",
      displayName: "سلمى",
      phone: "+963944000111",
      version: 2,
    });
    const stale = await call(CLIENT, "PUT", "/me", { displayName: "x", phone: null, version: 1 });
    expect(stale).toEqual({ status: 409, body: { error: "conflict" } });
  });
});

describe("favourites", () => {
  it("adds public listings once, lists them newest first and removes them", async () => {
    const first = await call(CLIENT, "PUT", `/me/favourites/${id(501)}`);
    expect(first.status).toBe(200);
    expect(favouriteSchema.parse(first.body).listingId).toBe(id(501));
    expect((await call(CLIENT, "PUT", `/me/favourites/${id(501)}`)).body).toEqual(first.body);
    await pool.query(
      "UPDATE realestate.favourites SET created_at = created_at - interval '1 hour'",
    );
    await call(CLIENT, "PUT", `/me/favourites/${id(504)}`);

    const list = await call(CLIENT, "GET", "/me/favourites");
    const favourites = (list.body as { favourites: unknown[] }).favourites.map((f) =>
      favouriteSchema.parse(f),
    );
    expect(favourites.map((f) => f.listingId)).toEqual([id(504), id(501)]);
    expect((await call(AGENT, "GET", "/me/favourites")).body).toEqual({ favourites: [] });

    expect((await call(CLIENT, "DELETE", `/me/favourites/${id(501)}`)).status).toBe(204);
    expect((await call(CLIENT, "DELETE", `/me/favourites/${id(501)}`)).status).toBe(204);
    expect(await count("realestate.favourites")).toBe(1);
  });

  it("refuses drafts, listings in review and unknown ids", async () => {
    for (const listing of [id(505), id(508), uuid(1)])
      expect(await call(CLIENT, "PUT", `/me/favourites/${listing}`)).toEqual({
        status: 404,
        body: { error: "not_found" },
      });
  });
});

describe("saved searches", () => {
  const input = (version: number, name = "شقق المزة") => ({
    name,
    query: { category: ["residential"], dealType: ["rent"], q: "مزة" },
    alerts: "daily",
    version,
  });

  it("creates, updates against the version and keeps the parsed query", async () => {
    const created = await call(CLIENT, "PUT", `/me/saved-searches/${uuid(1)}`, input(0));
    expect(created.status).toBe(200);
    const search = savedSearchSchema.parse(created.body);
    expect(search).toMatchObject({ id: uuid(1), userId: CLIENT, version: 1, lastNotifiedAt: null });
    expect(search.query).toEqual(listingSearchQuerySchema.parse(input(0).query));

    const updated = await call(CLIENT, "PUT", `/me/saved-searches/${uuid(1)}`, input(1, "جديد"));
    expect(savedSearchSchema.parse(updated.body)).toMatchObject({ name: "جديد", version: 2 });
    expect(await call(CLIENT, "PUT", `/me/saved-searches/${uuid(1)}`, input(1))).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
    expect(await call(CLIENT, "PUT", `/me/saved-searches/${uuid(1)}`, input(0))).toEqual({
      status: 409,
      body: { error: "conflict" },
    });
  });

  it("keeps each user's searches private", async () => {
    await call(CLIENT, "PUT", `/me/saved-searches/${uuid(1)}`, input(0));
    expect(await call(AGENT, "PUT", `/me/saved-searches/${uuid(1)}`, input(1))).toEqual({
      status: 404,
      body: { error: "not_found" },
    });
    expect((await call(AGENT, "PUT", `/me/saved-searches/${uuid(1)}`, input(0))).status).toBe(409);
    expect((await call(AGENT, "DELETE", `/me/saved-searches/${uuid(1)}`)).status).toBe(204);
    expect((await call(AGENT, "GET", "/me/saved-searches")).body).toEqual({ savedSearches: [] });
    const mine = (await call(CLIENT, "GET", "/me/saved-searches")).body as {
      savedSearches: unknown[];
    };
    expect(mine.savedSearches.map((s) => savedSearchSchema.parse(s).id)).toEqual([uuid(1)]);
  });

  it(`stops at ${SAVED_SEARCHES_MAX} searches`, async () => {
    for (let n = 1; n <= SAVED_SEARCHES_MAX; n++)
      expect((await call(CLIENT, "PUT", `/me/saved-searches/${uuid(n)}`, input(0))).status).toBe(
        200,
      );
    expect(await call(CLIENT, "PUT", `/me/saved-searches/${uuid(99)}`, input(0))).toEqual({
      status: 400,
      body: { error: "invalid_input" },
    });
  });

  it("deletes a search and keeps its alerts without the link", async () => {
    await call(CLIENT, "PUT", `/me/saved-searches/${uuid(1)}`, input(0));
    await pool.query(
      `INSERT INTO realestate.notifications (id, user_id, kind, listing_id, saved_search_id)
       VALUES ($1, $2, 'saved_search_match', $3, $4)`,
      [uuid(50), CLIENT, id(501), uuid(1)],
    );
    expect((await call(CLIENT, "DELETE", `/me/saved-searches/${uuid(1)}`)).status).toBe(204);
    expect(await count("realestate.saved_searches")).toBe(0);
    const inbox = (await call(CLIENT, "GET", "/me/notifications")).body as {
      notifications: unknown[];
    };
    expect(notificationSchema.parse(inbox.notifications[0])).toMatchObject({
      id: uuid(50),
      savedSearchId: null,
    });
  });
});

describe("notifications", () => {
  it("lists the caller's newest first and marks only theirs read", async () => {
    await pool.query(
      `INSERT INTO realestate.notifications (id, user_id, kind, listing_id, data, created_at)
       SELECT ('10000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
         CASE WHEN n = 60 THEN $1 ELSE $2 END, 'listing_approved', $3,
         jsonb_build_object('n', n), now() - n * interval '1 minute'
       FROM generate_series(1, 60) n`,
      [AGENT, CLIENT, id(501)],
    );
    const inbox = (await call(CLIENT, "GET", "/me/notifications")).body as {
      notifications: unknown[];
    };
    const notifications = inbox.notifications.map((n) => notificationSchema.parse(n));
    expect(notifications).toHaveLength(50);
    expect(notifications[0]).toMatchObject({ id: uuid(1), data: { n: 1 }, readAt: null });
    expect(notifications.every((n) => n.userId === CLIENT)).toBe(true);

    const read = await call(CLIENT, "POST", "/me/notifications/read", { ids: [uuid(1), uuid(60)] });
    expect(read.status).toBe(204);
    const { rows } = await pool.query<{ id: string }>(
      "SELECT id FROM realestate.notifications WHERE read_at IS NOT NULL",
    );
    expect(rows.map((r) => r.id)).toEqual([uuid(1)]);
  });
});

describe("inquiries", () => {
  const inquiry = (listingId: string) => ({
    listingId,
    message: "هل السعر قابل للتفاوض؟",
    phone: "+963944000111",
    preferredContact: "whatsapp",
  });

  it("logs the inquiry and notifies the listing's author", async () => {
    const sent = await call(CLIENT, "POST", "/inquiries", inquiry(id(501)));
    expect(sent.status).toBe(200);
    const stored = inquirySchema.parse(sent.body);
    expect(stored).toMatchObject({ listingId: id(501), clientId: CLIENT, status: "new" });

    const inbox = (await call(AGENT, "GET", "/me/notifications")).body as {
      notifications: unknown[];
    };
    expect(notificationSchema.parse(inbox.notifications[0])).toMatchObject({
      kind: "inquiry_received",
      listingId: id(501),
      inquiryId: stored.id,
    });
    const mine = (await call(CLIENT, "GET", "/me/inquiries")).body as { inquiries: unknown[] };
    expect(mine.inquiries.map((i) => inquirySchema.parse(i))).toEqual([stored]);
    expect((await call(AGENT, "GET", "/me/inquiries")).body).toEqual({ inquiries: [] });
  });

  it("refuses listings that are not public", async () => {
    for (const listing of [id(505), id(508), uuid(1)])
      expect(await call(CLIENT, "POST", "/inquiries", inquiry(listing))).toEqual({
        status: 404,
        body: { error: "not_found" },
      });
    expect(await count("realestate.inquiries")).toBe(0);
  });

  it(`allows ${RATE_LIMITS.inquiries} a day`, async () => {
    for (let n = 0; n < RATE_LIMITS.inquiries; n++)
      expect((await call(CLIENT, "POST", "/inquiries", inquiry(id(501)))).status).toBe(200);
    expect(await call(CLIENT, "POST", "/inquiries", inquiry(id(502)))).toEqual({
      status: 429,
      body: { error: "rate_limited" },
    });
    await pool.query("UPDATE realestate.inquiries SET created_at = now() - interval '25 hours'");
    expect((await call(CLIENT, "POST", "/inquiries", inquiry(id(502)))).status).toBe(200);
    expect(await count("realestate.notifications WHERE user_id = $1", [AGENT])).toBe(
      RATE_LIMITS.inquiries + 1,
    );
  });
});

describe("POST /listings/:id/contact", () => {
  it("reveals the contact of a public listing and logs every reveal", async () => {
    const shown = await call(CLIENT, "POST", `/listings/${id(502)}/contact`);
    expect(shown.status).toBe(200);
    expect(contactRevealSchema.parse(shown.body)).toMatchObject({
      phone: "+963110000002",
      whatsapp: false,
    });
    await call(CLIENT, "POST", `/listings/${id(502)}/contact`);
    expect(await count("realestate.contact_reveals WHERE viewer_id = $1", [CLIENT])).toBe(2);
    for (const listing of [id(505), id(508), uuid(1)])
      expect((await call(CLIENT, "POST", `/listings/${listing}/contact`)).status).toBe(404);
  });

  it(`counts ${RATE_LIMITS.contactReveals} different listings a day`, async () => {
    // Copies of an active listing to reveal.
    await pool.query(
      `INSERT INTO realestate.listings SELECT (jsonb_populate_record(l,
         jsonb_build_object('id', ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))))).*
       FROM realestate.listings l, generate_series(1, $2::int) n WHERE l.id = $1`,
      [id(502), RATE_LIMITS.contactReveals],
    );
    await pool.query(
      `INSERT INTO realestate.contact_reveals (listing_id, viewer_id)
       SELECT id, $1 FROM realestate.listings WHERE id::text LIKE '20000000-%'`,
      [CLIENT],
    );
    expect(await call(CLIENT, "POST", `/listings/${id(501)}/contact`)).toEqual({
      status: 429,
      body: { error: "rate_limited" },
    });
    // Showing a phone already revealed today is still allowed and logged.
    expect(
      (await call(CLIENT, "POST", `/listings/20000000-0000-4000-8000-000000000001/contact`)).status,
    ).toBe(200);
    expect(await count("realestate.contact_reveals")).toBe(RATE_LIMITS.contactReveals + 1);
  });
});

describe("ID verification", () => {
  const submit = (user: string, key = `id/${user}/front.webp`) =>
    call(user, "POST", "/me/id-verification", { documentType: "national_id", documentKeys: [key] });
  const review = (status: string) =>
    pool.query(
      `UPDATE realestate.id_verifications SET status = $1, reviewed_by = $2, reviewed_at = now(),
         rejection_reason = CASE WHEN $1 = 'rejected' THEN 'unreadable' END,
         expires_at = CASE WHEN $1 = 'approved' THEN now() + interval '1 year' END
       WHERE status = 'pending'`,
      [status, SUPERVISOR],
    );

  it("keeps one pending check and shows the latest", async () => {
    expect((await call(CLIENT, "GET", "/me/id-verification")).body).toBeNull();
    const sent = await submit(CLIENT);
    expect(sent.status).toBe(200);
    const check = idVerificationSchema.parse(sent.body);
    expect(check).toMatchObject({ userId: CLIENT, status: "pending", reviewedBy: null });
    expect(await submit(CLIENT)).toEqual({ status: 409, body: { error: "conflict" } });
    expect((await call(CLIENT, "GET", "/me/id-verification")).body).toEqual(sent.body);

    await review("approved");
    expect(await submit(CLIENT)).toEqual({ status: 409, body: { error: "conflict" } });
    await pool.query("UPDATE realestate.id_verifications SET expires_at = now() - interval '1 s'");
    const expired = idVerificationSchema.parse(
      (await call(CLIENT, "GET", "/me/id-verification")).body,
    );
    expect(expired).toMatchObject({ id: check.id, status: "expired" });
    expect((await submit(CLIENT)).status).toBe(200);
  });

  it(`allows ${RATE_LIMITS.idVerificationSubmissions} submissions a day`, async () => {
    for (let n = 0; n < RATE_LIMITS.idVerificationSubmissions; n++) {
      expect((await submit(CLIENT)).status).toBe(200);
      await review("rejected");
    }
    expect(await submit(CLIENT)).toEqual({ status: 429, body: { error: "rate_limited" } });
  });

  it("refuses another user's images", async () => {
    expect(await submit(CLIENT, `id/${AGENT}/front.webp`)).toEqual({
      status: 400,
      body: { error: "invalid_input" },
    });
    expect(await count("realestate.id_verifications")).toBe(0);
  });
});
