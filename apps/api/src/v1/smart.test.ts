import { beforeEach, describe, expect, it, vi } from "vitest";
import { listingSearchQuerySchema, listingSearchResultSchema } from "@damascus/shared";
import type { Db } from "../db";
import { v1Routes } from "./app";
import {
  interpret,
  parcelReference,
  resetSmartSearch,
  sanitize,
  smartQuery,
  SMART_SEARCH_MODEL,
} from "./smart";

// The smart search with a fake Workers AI; place names are matched in smart.db.test.ts.
const noDb = { query: vi.fn(async () => []), transaction: vi.fn() } as unknown as Db;
const answering = (response: unknown) => ({ run: vi.fn(async () => ({ response })) });
const failing = (message: string) => ({
  run: vi.fn(async () => {
    throw new Error(message);
  }),
});

beforeEach(() => {
  resetSmartSearch();
});

describe("sanitize", () => {
  it("keeps catalog codes, whole numbers and ordered ranges", () => {
    expect(
      sanitize({
        category: ["residential", "castle"],
        subtype: ["apartment", "farm"],
        dealType: ["sale", "sale"],
        amenities: ["not_a_code"],
        priceMax: 100000.4,
        roomsMin: 3,
        areaMin: -5,
        place: "المزة",
      }),
    ).toEqual({
      category: ["residential"],
      // A farm is no residential subtype.
      subtype: ["apartment"],
      dealType: ["sale"],
      priceMax: 100000,
      currency: "USD",
      roomsMin: 3,
    });
  });

  it("drops a range upside down and keeps the rest", () => {
    expect(sanitize({ priceMin: 500, priceMax: 100, currency: "SYP", roomsMax: 2 })).toEqual({
      roomsMax: 2,
    });
    expect(sanitize({ category: "residential", rooms: 3 })).toEqual({});
  });
});

describe("parcelReference", () => {
  it("reads the zone words and the parcel number at the end of the text", () => {
    expect(parcelReference("المزة 9101")).toEqual({ zone: "المزة", number: "9101" });
    expect(parcelReference("  الزبداني 9105/2 ")).toEqual({ zone: "الزبداني", number: "9105/2" });
    // Arabic-Indic digits are read as ASCII, like the contract's numbers.
    expect(parcelReference("المزة ١٢٣٤")).toEqual({ zone: "المزة", number: "1234" });
    expect(parcelReference("9101")).toBeNull();
    expect(parcelReference("شقة في المزة")).toBeNull();
  });
});

describe("interpret", () => {
  it("asks the model once per text and reads JSON given as text or parsed", async () => {
    const ai = answering('{"dealType": ["rent"]}');
    expect(await interpret(ai, noDb, "شقة للإيجار")).toEqual({ dealType: ["rent"] });
    expect(await interpret(ai, noDb, "شقة للإيجار")).toEqual({ dealType: ["rent"] });
    expect(ai.run).toHaveBeenCalledTimes(1);
    const [model, input] = ai.run.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(model).toBe(SMART_SEARCH_MODEL);
    expect(input).toMatchObject({ temperature: 0 });
    const parsed = answering({ category: ["commercial"] });
    expect(await interpret(parsed, noDb, "محل")).toEqual({ category: ["commercial"] });
  });

  it("gives null for nothing usable, an error or no binding", async () => {
    expect(await interpret(answering("not json"), noDb, "a")).toBeNull();
    expect(await interpret(answering({}), noDb, "b")).toBeNull();
    expect(await interpret(answering([1]), noDb, "c")).toBeNull();
    const broken = failing("network");
    expect(await interpret(broken, noDb, "d")).toBeNull();
    // A passing error is tried again next time.
    expect(await interpret(broken, noDb, "d")).toBeNull();
    expect(broken.run).toHaveBeenCalledTimes(2);
    expect(await interpret(undefined, noDb, "e")).toBeNull();
  });

  it("stops asking until midnight UTC once the daily allowance is spent", async () => {
    const spent = failing("4006: you have used up your daily free allocation of 10,000 neurons");
    const now = Date.parse("2026-10-29T10:00:00Z");
    expect(await interpret(spent, noDb, "شقة", now)).toBeNull();
    const ai = answering({ dealType: ["sale"] });
    expect(await interpret(ai, noDb, "بيت", now + 3_600_000)).toBeNull();
    expect(ai.run).not.toHaveBeenCalled();
    expect(await interpret(ai, noDb, "بيت", Date.parse("2026-10-30T00:00:01Z"))).toEqual({
      dealType: ["sale"],
    });
  });
});

describe("smartQuery", () => {
  const query = (fields: Record<string, unknown>) => listingSearchQuerySchema.parse(fields);

  it("fills the fields the URL leaves out and drops the text match", async () => {
    const ai = answering({ dealType: ["sale"], category: ["residential"], priceMax: 90000 });
    const result = await smartQuery(ai, noDb, query({ q: "شقة للبيع", dealType: ["rent"] }));
    expect(result.interpreted).toEqual({
      category: ["residential"],
      priceMax: 90000,
      currency: "USD",
    });
    expect(result.query).toMatchObject({ dealType: ["rent"], category: ["residential"] });
    expect(result.query.q).toBeUndefined();
  });

  it("keeps the text match when nothing new is read", async () => {
    const ai = answering({ dealType: ["rent"] });
    const asked = query({ q: "إيجار", dealType: ["rent"] });
    expect(await smartQuery(ai, noDb, asked)).toEqual({ query: asked, interpreted: null });
    expect(await smartQuery(ai, noDb, query({}))).toEqual({ query: query({}), interpreted: null });
  });
});

describe("GET /listings/search with q", () => {
  const env = {
    DATABASE_URL: "postgres://not-used",
    NEON_AUTH_URL: "https://auth.example.test/auth",
    WEB_ORIGINS: "",
  };
  const ROW = {
    total: 0,
    items: [],
    category: {},
    subtype: {},
    dealType: {},
    offerMethod: {},
    ownerKind: {},
    availability: {},
    legalClass: {},
    adminArea: {},
    amenities: {},
    rooms: {},
    priceEdges: null,
    priceCounts: {},
  };

  const alice = {
    id: "alice",
    role: "member",
    status: "active",
    email: "alice@example.test",
    displayName: "Alice",
    phone: null,
    agencyId: null,
    agentVerified: false,
    idVerified: false,
    version: 1,
    createdAt: "2026-10-28T08:00:00.000Z",
    updatedAt: "2026-10-28T08:00:00.000Z",
  };

  it("returns the filters it read and searches with them", async () => {
    const query = vi.fn(async (sql: string) => {
      if (typeof sql === "string" && sql.includes("WITH created AS")) return [alice];
      return [ROW];
    });
    const routes = v1Routes({
      db: () => ({ query, transaction: vi.fn() }) as unknown as Db,
      verify: async (header) =>
        header === "Bearer alice"
          ? { sub: "alice", name: "Alice", email: "alice@example.test", emailVerified: true }
          : null,
    });
    const AI = answering({ subtype: ["apartment"], roomsMin: 3 });
    const res = await routes.request(
      "/listings/search?q=شقة%203%20غرف",
      { headers: { Authorization: "Bearer alice" } },
      { ...env, AI },
    );
    const body = (await res.json()) as { interpreted: unknown };
    listingSearchResultSchema.parse(body);
    // As sent; parsing with the shared schema would add the query defaults (sort, page…).
    expect(body.interpreted).toEqual({ subtype: ["apartment"], roomsMin: 3 });
    const searchCall = query.mock.calls.find(
      (c) => typeof c[0] === "string" && !c[0].includes("WITH created AS"),
    );
    const params = (searchCall as unknown as [string, unknown[]])[1];
    expect(params).toContainEqual(["apartment"]);
    expect(params.some((p) => typeof p === "string" && p.includes("%"))).toBe(false);
    // The pins read the same filters from the memo.
    await routes.request(
      "/listings/pins?q=شقة%203%20غرف",
      { headers: { Authorization: "Bearer alice" } },
      { ...env, AI },
    );
    expect(AI.run).toHaveBeenCalledTimes(1);
  });
});
