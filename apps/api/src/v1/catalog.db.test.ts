import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  catalogItemSchema,
  catalogListPageSchema,
  catalogSchema,
  catalogSeed,
} from "@damascus/shared";
import listingsFile from "@damascus/shared/fixtures/listings.json";
import { pgDb, testDbPool } from "../testing/pg-db";
import { seedFixtures } from "../testing/seed";
import { v1Routes } from "./app";
import { catalogSeedSql } from "./catalog-sql";

// The catalog routes and the code checks against realestate.catalog_items (`pnpm db:up`).
const url =
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:54329/gis_test";
const pool = testDbPool(url);
const env = { DATABASE_URL: url, NEON_AUTH_URL: "https://auth.example.test/auth", WEB_ORIGINS: "" };
const verify = async (header: string | undefined) =>
  header?.startsWith("Bearer ")
    ? { sub: header.slice(7), name: null, email: null, emailVerified: true }
    : null;
// A new app per test: each keeps its own catalog copy, and beforeEach resets the table.
let routes = v1Routes({ db: () => pgDb(pool), verify });

const CLIENT = "sample-member-1";
const AGENT = "sample-agent-1";
const EDITOR = "sample-editor-1";
const SUPERVISOR = "sample-supervisor-1";
const ADMIN = "sample-admin-1";
async function call(user: string, method: string, path: string, body?: unknown, headers = {}) {
  const res = await routes.request(
    path,
    {
      method,
      headers: {
        Authorization: `Bearer ${user}`,
        "Content-Type": "application/json",
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    body: text ? (JSON.parse(text) as unknown) : null,
  };
}
const id = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const NEW_ID = "10000000-0000-4000-8000-000000000001";

function inputOf(n: number, version: number, changes: Record<string, unknown> = {}) {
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
    priceUsd,
    adminArea,
    ...fields
  } = listing;
  return { ...fields, ...changes, version };
}
const item = (changes: Record<string, unknown> = {}) => ({
  label: { ar: "مستودع تبريد", en: "Cold store" },
  parent: "industrial",
  position: 40,
  ...changes,
});

beforeEach(async () => {
  await seedFixtures(pool);
  await pool.query("DELETE FROM realestate.catalog_items");
  await pool.query(catalogSeedSql(catalogSeed));
  routes = v1Routes({ db: () => pgDb(pool), verify });
});
afterAll(async () => {
  await pool.end();
});

describe("GET /catalog", () => {
  it("answers the seed from the database, with an ETag", async () => {
    const res = await call(CLIENT, "GET", "/catalog");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("X-Client-Cache-Control")).toBeNull();
    const catalog = catalogSchema.parse(res.body);
    expect(catalog.lists).toEqual(catalogSeed.lists);
    const etag = res.headers.get("ETag")!;
    expect(etag).toMatch(/^"catalog-\d+"$/);
    const again = await call(CLIENT, "GET", "/catalog", undefined, { "If-None-Match": etag });
    expect(again.status).toBe(304);
  });
});

describe("POST /manage/catalog/:list/order", () => {
  async function page() {
    return catalogListPageSchema.parse(
      (await call(ADMIN, "GET", "/manage/catalog/listing_category")).body,
    );
  }
  async function waitForCatalogLocks(expected: number) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const { rows } = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'
           AND query LIKE '%realestate.catalog_items%' AND pid <> pg_backend_pid()`,
      );
      if ((rows[0]?.n ?? 0) >= expected) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Catalog requests did not reach ${expected} lock waits`);
  }
  it("reorders a complete list and records every version in one statement", async () => {
    const before = await page();
    const items = before.items
      .slice()
      .reverse()
      .map(({ code, version }) => ({ code, version }));
    expect(
      (await call(SUPERVISOR, "POST", "/manage/catalog/listing_category/order", { items })).status,
    ).toBe(204);
    const after = await page();
    expect(after.items.map((x) => x.code)).toEqual(items.map((x) => x.code));
    expect(after.items.every((x) => x.version === 2)).toBe(true);
    const history = await pool.query(
      "SELECT count(*)::int AS n FROM realestate.history WHERE entity_type = 'catalog_item'",
    );
    expect(history.rows[0].n).toBe(items.length);
  });
  it("rejects stale and incomplete orders without partial writes", async () => {
    const before = await page();
    const items = before.items
      .slice()
      .reverse()
      .map(({ code, version }) => ({ code, version }));
    const stale = items.map((x, i) => (i === 0 ? { ...x, version: 99 } : x));
    const unknown = items.map((x, i) => (i === 0 ? { ...x, code: "unknown_test_code" } : x));
    for (const order of [stale, items.slice(1), unknown]) {
      expect(
        (await call(ADMIN, "POST", "/manage/catalog/listing_category/order", { items: order }))
          .status,
      ).toBe(409);
      expect((await page()).items).toEqual(before.items);
    }
    expect(
      (
        await call(ADMIN, "POST", "/manage/catalog/listing_category/order", {
          items: [items[0], items[0]],
        })
      ).status,
    ).toBe(400);
    for (const user of [EDITOR, AGENT, CLIENT])
      expect(
        (await call(user, "POST", "/manage/catalog/listing_category/order", { items })).status,
      ).toBe(403);
  });
  it("allows only one of two simultaneous orders from the same version", async () => {
    const before = await page();
    const items = before.items.map(({ code, version }) => ({ code, version }));
    const results = await Promise.all([
      call(ADMIN, "POST", "/manage/catalog/listing_category/order", { items }),
      call(SUPERVISOR, "POST", "/manage/catalog/listing_category/order", {
        items: items.slice().reverse(),
      }),
    ]);
    expect(results.map((x) => x.status).sort()).toEqual([204, 409]);
    expect((await page()).items.every((x) => x.version === 2)).toBe(true);
  });

  for (const first of ["edit", "order"] as const)
    it(`preserves data and history when ${first} queues first in an edit/reorder race`, async () => {
      const before = await page();
      const target = before.items.find((x) => x.code === "residential");
      if (!target) throw new Error("Missing residential fixture");
      const items = before.items
        .slice()
        .reverse()
        .map(({ code, version }) => ({ code, version }));
      const editBody = {
        label: { ...target.label, en: `${target.label.en} edited` },
        parent: target.parent,
        standards: target.standards,
        color: target.color,
        icon: target.icon,
        inFilters: target.inFilters,
        position: target.position,
        hidden: target.hidden,
        version: target.version,
      };
      const edit = () =>
        call(SUPERVISOR, "PUT", "/manage/catalog/listing_category/residential", editBody);
      const order = () => call(ADMIN, "POST", "/manage/catalog/listing_category/order", { items });
      const lock = await pool.connect();
      const pending: ReturnType<typeof call>[] = [];
      try {
        await lock.query("BEGIN");
        await lock.query("SELECT 1 FROM realestate.catalog_items WHERE id = $1 FOR UPDATE", [
          target.id,
        ]);
        pending.push(first === "edit" ? edit() : order());
        await waitForCatalogLocks(1);
        pending.push(first === "edit" ? order() : edit());
        await waitForCatalogLocks(2);
        await lock.query("COMMIT");
        const results = await Promise.all(pending);
        expect(results.map((x) => x.status)).toEqual([first === "edit" ? 200 : 204, 409]);
      } finally {
        await lock.query("ROLLBACK").catch(() => undefined);
        lock.release();
        await Promise.allSettled(pending);
      }
      const after = await page();
      const current = after.items.find((x) => x.id === target.id);
      expect(current).toMatchObject({
        label: first === "edit" ? editBody.label : target.label,
        version: target.version + 1,
      });
      const changed = after.items.filter((x) => x.version > 1);
      expect(changed).toHaveLength(first === "edit" ? 1 : before.items.length);
      expect(after.items.map((x) => x.code)).toEqual(
        first === "edit" ? before.items.map((x) => x.code) : items.map((x) => x.code),
      );
      const history = await pool.query<{ entity_id: string; version: number }>(
        `SELECT entity_id, version FROM realestate.history WHERE entity_type = 'catalog_item'
         AND entity_id = ANY($1::uuid[])`,
        [before.items.map((x) => x.id)],
      );
      expect(history.rows).toHaveLength(changed.length);
      for (const row of changed)
        expect(history.rows).toContainEqual({ entity_id: row.id, version: row.version });
      const retry = await call(ADMIN, "POST", "/manage/catalog/listing_category/order", {
        items: after.items.map(({ code, version }) => ({ code, version })),
      });
      expect(retry.status).toBe(204);
    }, 15_000);

  it("does not block another list while a category order waits for a lock", async () => {
    const before = await page();
    const target = before.items[0];
    if (!target) throw new Error("Missing catalog fixtures");
    const other = catalogListPageSchema.parse(
      (await call(ADMIN, "GET", "/manage/catalog/amenity")).body,
    );
    const lock = await pool.connect();
    let pending: ReturnType<typeof call> | undefined;
    try {
      await lock.query("BEGIN");
      await lock.query("SELECT 1 FROM realestate.catalog_items WHERE id = $1 FOR UPDATE", [
        target.id,
      ]);
      pending = call(ADMIN, "POST", "/manage/catalog/listing_category/order", {
        items: before.items.map(({ code, version }) => ({ code, version })),
      });
      await waitForCatalogLocks(1);
      expect(
        (
          await call(SUPERVISOR, "POST", "/manage/catalog/amenity/order", {
            items: other.items
              .slice()
              .reverse()
              .map(({ code, version }) => ({ code, version })),
          })
        ).status,
      ).toBe(204);
      expect((await page()).items).toEqual(before.items);
      await lock.query("COMMIT");
      expect((await pending).status).toBe(204);
    } finally {
      await lock.query("ROLLBACK").catch(() => undefined);
      lock.release();
      if (pending) await Promise.allSettled([pending]);
    }
  }, 15_000);
});

describe("GET /manage/catalog/:list", () => {
  it("lists the entries with how many records use them", async () => {
    const res = await call(EDITOR, "GET", "/manage/catalog/listing_category");
    expect(res.status).toBe(200);
    const page = catalogListPageSchema.parse(res.body);
    expect(page.fixed).toBe(false);
    const usage = Object.fromEntries(page.items.map((i) => [i.code, i.usage]));
    const expected: Record<string, number> = {};
    for (const l of listingsFile.listings) expected[l.category] = (expected[l.category] ?? 0) + 1;
    for (const [code, n] of Object.entries(expected)) expect(usage[code]).toBe(n);
    expect(usage.mixed_use).toBe(0);
    expect(page.items.find((i) => i.code === "projects_investment")?.hidden).toBe(true);

    const deals = catalogListPageSchema.parse(
      (await call(EDITOR, "GET", "/manage/catalog/deal_type")).body,
    );
    expect(deals.fixed).toBe(true);
    expect((await call(AGENT, "GET", "/manage/catalog/deal_type")).status).toBe(403);
    expect((await call(EDITOR, "GET", "/manage/catalog/nope")).status).toBe(400);
  });
});

describe("POST /manage/catalog/:list", () => {
  it("adds a subtype the next listing can use, with a history row", async () => {
    const res = await call(SUPERVISOR, "POST", "/manage/catalog/listing_subtype", {
      code: "cold_store",
      ...item(),
    });
    expect(res.status).toBe(201);
    const created = catalogItemSchema.parse(res.body);
    expect(created).toMatchObject({ code: "cold_store", version: 1, usage: 0, hidden: false });
    const { rows } = await pool.query(
      `SELECT actor_id FROM realestate.history WHERE entity_type = 'catalog_item'
         AND entity_id = $1`,
      [created.id],
    );
    expect(rows).toEqual([{ actor_id: SUPERVISOR }]);

    const listing = await call(
      EDITOR,
      "PUT",
      `/manage/listings/${NEW_ID}`,
      inputOf(509, 0, { category: "industrial", subtype: "cold_store" }),
    );
    expect(listing.status).toBe(200);
    const catalog = catalogSchema.parse((await call(CLIENT, "GET", "/catalog")).body);
    expect(catalog.lists.listing_subtype.some((e) => e.code === "cold_store")).toBe(true);
  });

  it("refuses taken codes, fixed lists, bad parents and roles below supervisor", async () => {
    const post = (user: string, list: string, body: unknown) =>
      call(user, "POST", `/manage/catalog/${list}`, body);
    const taken = await post(ADMIN, "listing_subtype", { code: "farm", ...item() });
    expect([taken.status, taken.body]).toEqual([409, { error: "code_taken" }]);
    const fixed = await post(ADMIN, "deal_type", { code: "swap", ...item({ parent: null }) });
    expect([fixed.status, fixed.body]).toEqual([403, { error: "fixed_list" }]);
    for (const parent of ["nowhere", null]) {
      const bad = await post(ADMIN, "listing_subtype", { code: "x_store", ...item({ parent }) });
      expect([bad.status, bad.body]).toEqual([422, { error: "bad_parent" }]);
    }
    const noParent = await post(ADMIN, "amenity", { code: "pool", ...item() });
    expect([noParent.status, noParent.body]).toEqual([422, { error: "bad_parent" }]);
    for (const user of [EDITOR, AGENT, CLIENT])
      expect(
        (await post(user, "amenity", { code: "pool", ...item({ parent: null }) })).status,
      ).toBe(403);
  });
});

describe("PUT /manage/catalog/:list/:code", () => {
  const residential = (version: number, changes: Record<string, unknown> = {}) => ({
    label: { ar: "سكني", en: "Housing" },
    parent: null,
    position: 1,
    hidden: false,
    version,
    ...changes,
  });

  it("renames, and hides a used code only after confirmation", async () => {
    const renamed = await call(
      SUPERVISOR,
      "PUT",
      "/manage/catalog/listing_category/residential",
      residential(1),
    );
    expect(renamed.status).toBe(200);
    expect(catalogItemSchema.parse(renamed.body)).toMatchObject({
      label: { en: "Housing" },
      version: 2,
      usage: listingsFile.listings.filter((l) => l.category === "residential").length,
    });

    const unconfirmed = await call(
      ADMIN,
      "PUT",
      "/manage/catalog/listing_category/residential",
      residential(2, { hidden: true }),
    );
    expect([unconfirmed.status, unconfirmed.body]).toEqual([409, { error: "code_in_use" }]);
    const hidden = await call(
      ADMIN,
      "PUT",
      "/manage/catalog/listing_category/residential",
      residential(2, { hidden: true, confirmHidden: true }),
    );
    expect(hidden.body).toMatchObject({ hidden: true, version: 3 });

    // A new listing cannot take the hidden code; one that holds it may keep it.
    const fresh = await call(EDITOR, "PUT", `/manage/listings/${NEW_ID}`, inputOf(501, 0));
    expect([fresh.status, fresh.body]).toEqual([422, { error: "hidden_code" }]);
    const kept = await call(EDITOR, "PUT", `/manage/listings/${id(501)}`, inputOf(501, 1));
    expect(kept.status).toBe(200);
    // Clients still get its label.
    const catalog = catalogSchema.parse((await call(CLIENT, "GET", "/catalog")).body);
    expect(catalog.lists.listing_category.find((e) => e.code === "residential")).toMatchObject({
      deprecated: true,
      label: { en: "Housing" },
    });
  });

  it("refuses stale versions, hiding fixed codes, missing codes and editors", async () => {
    const stale = await call(
      ADMIN,
      "PUT",
      "/manage/catalog/listing_category/residential",
      residential(5),
    );
    expect([stale.status, stale.body]).toEqual([409, { error: "conflict" }]);
    const fixed = await call(ADMIN, "PUT", "/manage/catalog/deal_type/rent", {
      ...residential(1, { hidden: true, confirmHidden: true }),
      position: 1,
    });
    expect([fixed.status, fixed.body]).toEqual([403, { error: "fixed_list" }]);
    const renameFixed = await call(ADMIN, "PUT", "/manage/catalog/deal_type/rent", {
      label: { ar: "إيجار", en: "Lease" },
      position: 1,
      hidden: false,
      version: 1,
    });
    expect(renameFixed.status).toBe(200);
    const missing = await call(ADMIN, "PUT", "/manage/catalog/amenity/moat", residential(1));
    expect(missing.status).toBe(404);
    const editor = await call(
      EDITOR,
      "PUT",
      "/manage/catalog/listing_category/residential",
      residential(1),
    );
    expect(editor.status).toBe(403);
  });
});
