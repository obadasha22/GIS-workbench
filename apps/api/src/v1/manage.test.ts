import { describe, expect, it, vi } from "vitest";
import { catalogSeed } from "@damascus/shared";
import type { Db } from "../db";
import { v1Routes } from "./app";
import { stateError } from "./errors";

// Access and input checks of the back-office routes, before any write reaches the database.
// The database behaviour is in manage-*.db.test.ts.
const env = {
  DATABASE_URL: "postgres://not-used",
  NEON_AUTH_URL: "https://auth.example.test/auth",
  WEB_ORIGINS: "",
};
const AGENCY = "00000000-0000-4000-8000-000000000801";
const user = (role: string) => ({
  id: "bob",
  role,
  status: "active",
  email: "bob@example.test",
  displayName: "Bob",
  phone: null,
  agencyId: role === "agent" ? AGENCY : null,
  agentVerified: false,
  idVerified: false,
  version: 1,
  createdAt: "2026-10-28T08:00:00.000Z",
  updatedAt: "2026-10-28T08:00:00.000Z",
});
function setup(role = "agent") {
  // The first query loads the caller; anything after it is the route's own.
  const query = vi.fn(async () => [user(role)]);
  const db = { query, transaction: vi.fn() } as unknown as Db;
  const verify = async (header: string | undefined) =>
    header === "Bearer bob" ? { sub: "bob", name: "Bob", email: null, emailVerified: true } : null;
  const routes = v1Routes({
    db: () => db,
    verify,
    legacyRoutes: true,
    catalog: async () => catalogSeed,
  });
  const send = (method: string, path: string, body?: unknown, signedIn = true) =>
    routes.request(
      path,
      {
        method,
        headers: {
          ...(signedIn ? { Authorization: "Bearer bob" } : {}),
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    );
  return { query, send };
}
const ID = "10000000-0000-4000-8000-000000000001";
const PROJECT = "00000000-0000-4000-8000-000000000601";
const POINT = { type: "Point", coordinates: [36.29, 33.51] };
const LISTING = {
  category: "residential",
  subtype: "apartment",
  dealType: "sale",
  ownerKind: "private",
  title: { ar: "شقة" },
  description: { ar: "وصف" },
  price: { amount: 90000, currency: "USD" },
  areaM2: 100,
  location: POINT,
  contact: { name: "Bob", phone: "+963110000001", whatsapp: false },
  validFrom: "2026-10-28",
  validUntil: "2027-01-28",
  version: 0,
};
const UNIT = { buildingSourceId: "osm:1", location: POINT, subtype: "apartment", version: 0 };
const PROJECT_UNIT = {
  projectId: PROJECT,
  label: "C-1",
  subtype: "apartment",
  areaM2: 90,
  price: null,
  availability: "available",
  version: 0,
};
const SQUARE = {
  type: "Polygon",
  coordinates: [
    [
      [36.29, 33.51],
      [36.2903, 33.51],
      [36.2903, 33.5103],
      [36.29, 33.5103],
      [36.29, 33.51],
    ],
  ],
};
const PARCEL = {
  geometry: SQUARE,
  approximate: true,
  source: "team_trace",
  confidence: "medium",
  landUse: "residential",
  zoning: "residential_zone",
  version: 0,
};
const RIGHT = { parcelId: ID, partyId: ID, type: "ownership", shares: 1200, version: 0 };
const PARTY = { kind: "person", name: { ar: "مالك" }, version: 0 };

const ROUTES: [string, string][] = [
  ["GET", "/manage/listings"],
  ["GET", `/manage/listings/${ID}`],
  ["PUT", `/manage/listings/${ID}`],
  ["POST", `/manage/listings/${ID}/status`],
  ["GET", `/manage/listings/${ID}/inquiries`],
  ["PUT", `/manage/inquiries/${ID}`],
  ["GET", "/manage/units?buildingSourceId=osm:1"],
  ["PUT", `/manage/units/${ID}`],
  ["PUT", `/manage/projects/${ID}`],
  ["PUT", `/manage/projects/${PROJECT}/units/${ID}`],
  ["DELETE", `/manage/projects/${PROJECT}/units/${ID}`],
];
// Staff routes (reads from the observer up, writes from the editor up): agents are refused.
const EDITOR_ROUTES: [string, string][] = [
  ["GET", "/manage/parcels"],
  ["GET", `/manage/parcels/${ID}`],
  ["PUT", `/manage/parcels/${ID}`],
  ["POST", `/manage/parcels/${ID}/status`],
  ["GET", `/manage/parcels/${ID}/rights`],
  ["PUT", `/manage/rights/${ID}`],
  ["DELETE", `/manage/rights/${ID}`],
  ["GET", "/manage/parties?q=x"],
  ["PUT", `/manage/parties/${ID}`],
  ["GET", `/manage/history/parcel/${ID}`],
];
const SUPERVISOR_ROUTES: [string, string][] = [
  ["GET", "/manage/review"],
  ["GET", "/manage/id-verifications"],
  ["POST", `/manage/id-verifications/${ID}/decision`],
];
const ADMIN_ROUTES: [string, string][] = [
  ["GET", "/manage/users"],
  ["PUT", "/manage/users/alice/access"],
  ["PUT", `/manage/agencies/${ID}`],
  ["GET", "/manage/owner-views"],
  ["PUT", "/manage/fx-rates/2026-10-28"],
];
const APPROVE = { decision: "approve", rejectionReason: null, version: 1 };
const ACCESS = {
  role: "agent",
  status: "active",
  agencyId: AGENCY,
  agentVerified: true,
  version: 1,
};
const AGENCY_INPUT = {
  name: { ar: "مكتب" },
  licenseNo: null,
  phone: null,
  verified: false,
  version: 0,
};

describe("back-office routes", () => {
  it("refuse callers without a token and members", async () => {
    for (const [method, path] of [
      ...ROUTES,
      ...EDITOR_ROUTES,
      ...SUPERVISOR_ROUTES,
      ...ADMIN_ROUTES,
    ]) {
      const body = method === "GET" ? undefined : {};
      const anonymous = setup();
      const res = await anonymous.send(method, path, body, false);
      expect(res.status, path).toBe(403);
      expect(anonymous.query).not.toHaveBeenCalled();
      const member = setup("member");
      const refused = await member.send(method, path, body);
      expect([refused.status, await refused.json()], path).toEqual([
        403,
        { error: "access_denied" },
      ]);
      // Only the caller was loaded.
      expect(member.query).toHaveBeenCalledTimes(1);
    }
  });

  it("refuse bad ids, bodies and queries before any route query", async () => {
    const cases: [string, string, unknown?][] = [
      ["GET", "/manage/listings?status=sold"],
      ["GET", "/manage/listings?page=0"],
      ["GET", "/manage/listings?page=1&page=2"],
      ["GET", "/manage/listings?author=bob"],
      ["GET", "/manage/listings/not-a-uuid"],
      ["PUT", `/manage/listings/${ID}`, { ...LISTING, rentPeriod: "month" }],
      ["PUT", `/manage/listings/${ID}`, { ...LISTING, secret: 1 }],
      ["POST", `/manage/listings/${ID}/status`, { to: "active", version: 0 }],
      ["PUT", `/manage/inquiries/${ID}`, { status: "spam" }],
      ["GET", "/manage/units"],
      ["GET", "/manage/units?buildingSourceId=a%20b"],
      ["PUT", `/manage/units/${ID}`, { ...UNIT, location: { type: "Point", coordinates: [0, 0] } }],
      ["PUT", `/manage/projects/${ID}`, { name: { ar: "x" }, version: 0 }],
      ["PUT", `/manage/projects/${ID}/units/${ID}`, PROJECT_UNIT],
      ["DELETE", `/manage/projects/${PROJECT}/units/x`],
    ];
    for (const [method, path, body] of cases) {
      const { query, send } = setup();
      const res = await send(method, path, body);
      expect([res.status, await res.json()], `${method} ${path}`).toEqual([
        400,
        { error: "invalid_input" },
      ]);
      expect(query).toHaveBeenCalledTimes(1);
    }
  });

  it("refuse agents on the editor routes", async () => {
    for (const [method, path] of EDITOR_ROUTES) {
      const { query, send } = setup();
      const res = await send(method, path, method === "GET" ? undefined : {});
      expect([res.status, await res.json()], path).toEqual([403, { error: "access_denied" }]);
      expect(query).toHaveBeenCalledTimes(1);
    }
  });

  it("refuse the observer every write, owner names and inquiries", async () => {
    const writes = [...ROUTES, ...EDITOR_ROUTES].filter(([method]) => method !== "GET");
    const personal: [string, string][] = [
      ["GET", `/manage/parcels/${ID}/rights`],
      ["GET", "/manage/parties?q=x"],
      ["GET", `/manage/history/party/${ID}`],
      ["GET", `/manage/history/right/${ID}`],
      ["GET", `/manage/listings/${ID}/inquiries`],
    ];
    for (const [method, path] of [...writes, ...personal, ...SUPERVISOR_ROUTES, ...ADMIN_ROUTES]) {
      const { query, send } = setup("observer");
      const res = await send(method, path, method === "GET" ? undefined : {});
      expect([res.status, await res.json()], path).toEqual([403, { error: "access_denied" }]);
      expect(query).toHaveBeenCalledTimes(1);
    }
  });

  it("refuse bad editor ids, bodies and queries before any route query", async () => {
    const cases: [string, string, unknown?][] = [
      ["GET", "/manage/parcels?bbox=36.2,33.5,36.3"],
      ["GET", "/manage/parcels?bbox=36.3,33.5,36.2,33.6"],
      ["GET", "/manage/parcels?status=gone"],
      ["GET", "/manage/parcels?zoom=15"],
      ["GET", "/manage/parcels/not-a-uuid"],
      // Only registry data may clear the approximate flag.
      ["PUT", `/manage/parcels/${ID}`, { ...PARCEL, approximate: false }],
      ["PUT", `/manage/parcels/${ID}`, { ...PARCEL, parcelNumber: "12" }],
      ["PUT", `/manage/parcels/${ID}`, { ...PARCEL, status: "published" }],
      ["POST", `/manage/parcels/${ID}/status`, { to: "published", version: 0 }],
      ["GET", "/manage/parcels/x/rights"],
      ["PUT", `/manage/rights/${ID}`, { ...RIGHT, shares: null }],
      ["PUT", `/manage/rights/${ID}`, { ...RIGHT, type: "mortgage" }],
      ["PUT", `/manage/rights/${ID}`, { ...RIGHT, shares: 2401 }],
      ["DELETE", "/manage/rights/x"],
      ["GET", "/manage/parties?q=%20"],
      ["GET", `/manage/parties?q=${"a".repeat(201)}`],
      ["GET", "/manage/parties?q=a&q=b"],
      ["PUT", `/manage/parties/${ID}`, { ...PARTY, stateBody: "ministry_finance" }],
      ["PUT", `/manage/parties/${ID}`, { ...PARTY, kind: "state_body" }],
      ["GET", `/manage/history/user/${ID}`],
      ["GET", "/manage/history/parcel/x"],
    ];
    for (const [method, path, body] of cases) {
      const { query, send } = setup("editor");
      const res = await send(method, path, body);
      expect([res.status, await res.json()], `${method} ${path}`).toEqual([
        400,
        { error: "invalid_input" },
      ]);
      expect(query).toHaveBeenCalledTimes(1);
    }
  });

  it("refuse editors on the supervisor routes and supervisors on the admin routes", async () => {
    const cases: [string, [string, string][]][] = [
      ["editor", SUPERVISOR_ROUTES],
      ["editor", ADMIN_ROUTES],
      ["supervisor", ADMIN_ROUTES],
    ];
    for (const [role, routes] of cases)
      for (const [method, path] of routes) {
        const { query, send } = setup(role);
        const res = await send(method, path, method === "GET" ? undefined : {});
        expect([res.status, await res.json()], `${role} ${path}`).toEqual([
          403,
          { error: "access_denied" },
        ]);
        expect(query).toHaveBeenCalledTimes(1);
      }
  });

  it("refuse bad supervisor and admin ids, bodies and queries before any route query", async () => {
    const cases: [string, string, string, unknown?][] = [
      ["supervisor", "GET", "/manage/id-verifications?status=waiting"],
      ["supervisor", "GET", "/manage/id-verifications?page=0"],
      ["supervisor", "GET", "/manage/id-verifications?userId=bob"],
      ["supervisor", "POST", "/manage/id-verifications/x/decision", APPROVE],
      // A rejection names its reason, an approval none.
      [
        "supervisor",
        "POST",
        `/manage/id-verifications/${ID}/decision`,
        { ...APPROVE, decision: "reject" },
      ],
      [
        "supervisor",
        "POST",
        `/manage/id-verifications/${ID}/decision`,
        { ...APPROVE, rejectionReason: "other" },
      ],
      ["admin", "GET", "/manage/users?role=owner"],
      ["admin", "GET", "/manage/users?q=%20"],
      ["admin", "GET", `/manage/users?q=${"a".repeat(201)}`],
      ["admin", "GET", "/manage/users?page=1001"],
      ["admin", "PUT", "/manage/users/alice/access", { ...ACCESS, role: "owner" }],
      // Only agents belong to an agency or carry the agent check.
      ["admin", "PUT", "/manage/users/alice/access", { ...ACCESS, role: "member" }],
      [
        "admin",
        "PUT",
        "/manage/users/alice/access",
        { ...ACCESS, role: "supervisor", agencyId: null },
      ],
      ["admin", "PUT", `/manage/users/${"a".repeat(129)}/access`, ACCESS],
      ["admin", "PUT", "/manage/agencies/x", AGENCY_INPUT],
      ["admin", "PUT", `/manage/agencies/${ID}`, { ...AGENCY_INPUT, phone: "0933" }],
      ["admin", "GET", "/manage/owner-views?parcelId=x"],
      ["admin", "GET", "/manage/owner-views?viewer=bob"],
      ["admin", "PUT", "/manage/fx-rates/2026-13-01", { sypPerUsd: 13000 }],
      ["admin", "PUT", "/manage/fx-rates/28-10-2026", { sypPerUsd: 13000 }],
      ["admin", "PUT", "/manage/fx-rates/2026-10-28", { sypPerUsd: 0 }],
      ["admin", "PUT", "/manage/fx-rates/2026-10-28", { sypPerUsd: 13000, day: "2026-10-28" }],
      // A future day would price every listing before its time.
      ["admin", "PUT", "/manage/fx-rates/2999-01-01", { sypPerUsd: 13000 }],
    ];
    for (const [role, method, path, body] of cases) {
      const { query, send } = setup(role);
      const res = await send(method, path, body);
      expect([res.status, await res.json()], `${method} ${path} ${JSON.stringify(body)}`).toEqual([
        400,
        { error: "invalid_input" },
      ]);
      expect(query).toHaveBeenCalledTimes(1);
    }
  });

  it("never let an admin change their own access", async () => {
    const { query, send } = setup("admin");
    const res = await send("PUT", "/manage/users/bob/access", {
      ...ACCESS,
      role: "member",
      agencyId: null,
      agentVerified: false,
    });
    expect([res.status, await res.json()]).toEqual([403, { error: "self_review" }]);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("refuse a hidden code the record did not already hold", async () => {
    // projects_investment is hidden in the seed; the stored row (second query) holds none.
    const { query, send } = setup("editor");
    const res = await send("PUT", `/manage/listings/${ID}`, {
      ...LISTING,
      category: "projects_investment",
      subtype: "investment_opportunity",
      dealType: "investment",
    });
    expect([res.status, await res.json()]).toEqual([422, { error: "hidden_code" }]);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("check catalog codes against the catalog", async () => {
    const cases: [string, unknown][] = [
      [`/manage/listings/${ID}`, { ...LISTING, subtype: "villa_x" }],
      // A subtype of another category.
      [`/manage/listings/${ID}`, { ...LISTING, subtype: "shop" }],
      [`/manage/listings/${ID}`, { ...LISTING, amenities: ["moat"] }],
      [`/manage/listings/${ID}`, { ...LISTING, titleDocument: "handshake" }],
      [`/manage/units/${ID}`, { ...UNIT, subtype: "castle" }],
      [`/manage/projects/${PROJECT}/units/${ID}`, { ...PROJECT_UNIT, subtype: "castle" }],
      [`/manage/parcels/${ID}`, { ...PARCEL, landUse: "castle" }],
      // A land use is not a zoning code.
      [`/manage/parcels/${ID}`, { ...PARCEL, zoning: "residential" }],
      [`/manage/parties/${ID}`, { ...PARTY, kind: "state_body", stateBody: "ministry_of_magic" }],
    ];
    for (const [path, body] of cases) {
      const { query, send } = setup("editor");
      const res = await send("PUT", path, body);
      expect([res.status, await res.json()], path).toEqual([422, { error: "unknown_code" }]);
      expect(query).toHaveBeenCalledTimes(1);
    }
  });

  it("let agents name only their own agency", async () => {
    const other = "10000000-0000-4000-8000-000000000999";
    const agent = setup();
    const res = await agent.send("PUT", `/manage/listings/${ID}`, { ...LISTING, agencyId: other });
    expect([res.status, await res.json()]).toEqual([400, { error: "invalid_input" }]);
    expect(agent.query).toHaveBeenCalledTimes(1);
    const staff = setup("editor");
    await staff.send("PUT", `/manage/listings/${ID}`, { ...LISTING, agencyId: other });
    expect(staff.query).toHaveBeenCalledTimes(2);
  });

  it("answer database refusals with contract codes, never the message", async () => {
    const { query, send } = setup();
    query.mockImplementationOnce(async () => [user("agent")]);
    query.mockImplementationOnce(async () => {
      throw Object.assign(new Error("duplicate key value violates project_units_label_idx"), {
        code: "23505",
      });
    });
    const res = await send("PUT", `/manage/units/${ID}`, UNIT);
    expect([res.status, await res.json()]).toEqual([409, { error: "conflict" }]);
  });
});

describe("stateError", () => {
  it("maps only the expected SQLSTATEs", () => {
    expect(stateError({ code: "23503" })).toEqual(["invalid_input", 400]);
    expect(stateError({ code: "23505" })).toEqual(["conflict", 409]);
    expect(stateError({ code: "23514" })).toEqual(["invalid_input", 400]);
    expect(stateError({ code: "57014" })).toBeNull();
    expect(stateError(new Error("23503"))).toBeNull();
    expect(stateError(null)).toBeNull();
  });
});
