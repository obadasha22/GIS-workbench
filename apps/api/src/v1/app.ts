import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import {
  hasAccess,
  type AccessLevel,
  type AccessRules,
  type Catalog,
  type User,
} from "@damascus/shared";
import { verifyToken, type TokenClaims } from "../auth";
import { neonDb, type Db } from "../db";
import { fail, stateError, triggerError } from "./errors";
import { accessRoutes } from "./access";
import { catalogCache, catalogRoutes, loadCatalog } from "./catalog";
import { contactRoutes } from "./contact";
import { insightRoutes } from "./insights";
import { listingRoutes } from "./listings";
import { manageAdminRoutes } from "./manage-admin";
import { manageHistoryRoutes } from "./manage-history";
import { manageListingRoutes } from "./manage-listings";
import { manageParcelRoutes } from "./manage-parcels";
import { manageProjectRoutes } from "./manage-projects";
import { manageReviewRoutes } from "./manage-review";
import { manageRightRoutes } from "./manage-rights";
import { mediaRoutes, UPLOAD_LIMITS, type Bucket } from "./media";
import { meRoutes } from "./me";
import { namedAreaRoutes } from "./named-areas";
import { zoningRoutes } from "./zoning";
import { teamMapRoutes } from "./team-map";
import type { SmartAi } from "./smart";
import { parcelRoutes } from "./parcels";
import { settingRoutes } from "./settings";
import { signedInCaller } from "./users";
import { accessKey } from "./client-access";
import { accessPackageRoutes } from "./access-packages";

// The real-estate API (docs/api/realestate.md), mounted at /api/v1 ahead of the map routes so
// their editor-only middleware never runs here.
export type V1Bindings = {
  DATABASE_URL: string;
  NEON_AUTH_URL: string;
  WEB_ORIGINS: string;
  /** Public media, served from MEDIA_BASE_URL: R2, or Neon Object Storage (s3-bucket.ts). */
  MEDIA?: Bucket;
  /** ID images and staff-only media, read only through the Worker; R2 or Neon storage. */
  PRIVATE_MEDIA?: Bucket;
  /** Workers AI for the smart search; without it `q` is matched as text. */
  AI?: SmartAi;
};
export type V1Env = {
  Bindings: V1Bindings;
  Variables: {
    db: Db;
    user: User | null;
    claims: TokenClaims | null;
    /** A client's access rules (client-access.ts); null: sees everything. */
    clientAccess: AccessRules | null;
    /** A hash of clientAccess for the edge-cache key; null when unrestricted. */
    accessKey: string | null;
    /** The catalog from realestate.catalog_items, cached per app (catalog.ts). */
    catalog: () => Promise<Catalog>;
  };
};
/** Swappable for the tests: the database and the token check. */
export type V1Deps = {
  db: (env: V1Bindings) => Db;
  verify: (header: string | undefined, env: V1Bindings) => Promise<TokenClaims | null>;
  /** Reads the catalog; the tests without a database pass the compiled seed. */
  catalog: (db: Db) => Promise<Catalog>;
  /** Serve the routes plan v4 removes (kept for their tests until V4-9 deletes them). */
  legacyRoutes: boolean;
};
const defaults: V1Deps = {
  db: (env) => neonDb(env.DATABASE_URL),
  verify: (header, env) => verifyToken(header, env.NEON_AUTH_URL),
  catalog: loadCatalog,
  legacyRoutes: false,
};

/**
 * Routes plan v4 removes (docs/plans/v4-plan.md, V4-1): inquiries, owner views, ID checks,
 * favourites, saved searches, notifications and parcel owners. They answer 404 until V4-9
 * deletes their code.
 */
export const REMOVED_ROUTES = [
  /^\/(me\/)?inquiries(\/|$)/,
  /^\/manage\/owner-views(\/|$)/,
  /^\/manage\/listings\/[^/]+\/inquiries(\/|$)/,
  /^\/manage\/inquiries(\/|$)/,
  /^\/manage\/id-verifications(\/|$)/,
  /^\/me\/(favourites|saved-searches|notifications|id-verification)(\/|$)/,
  /^\/parcels\/[^/]+\/owners(\/|$)/,
  /^\/uploads\/id(\/|$)/,
];

/**
 * Route guard for an access level. Public routes skip sign-in entirely (no token is read, so
 * equal URLs give equal, cacheable answers); every other level loads the caller's user row.
 */
export function createAccess(deps: Pick<V1Deps, "db" | "verify">) {
  return (level: AccessLevel) =>
    createMiddleware<V1Env>(async (c, next) => {
      if (!c.env?.DATABASE_URL || (level !== "public" && !c.env.NEON_AUTH_URL))
        return fail(c, "setup_required", 503);
      c.set("db", deps.db(c.env));
      c.set("user", null);
      c.set("claims", null);
      c.set("clientAccess", null);
      c.set("accessKey", null);
      if (level !== "public") {
        const claims = await deps.verify(c.req.header("Authorization"), c.env);
        if (!claims) return fail(c, "access_denied", 403);
        const { user, access } = await signedInCaller(c.get("db"), claims);
        if (level !== "account" && user.status !== "active") {
          return fail(c, "not_approved", 403);
        }
        if (!hasAccess(user, level))
          return fail(c, level === "verified" ? "verification_required" : "access_denied", 403);
        c.set("claims", claims);
        c.set("user", user);
        if (access) {
          c.set("clientAccess", access);
          c.set("accessKey", await accessKey(access));
        }
      }
      await next();
    });
}

export type Access = ReturnType<typeof createAccess>;

export function v1Routes(overrides: Partial<V1Deps> = {}) {
  const deps = { ...defaults, ...overrides };
  const access = createAccess(deps);
  const catalog = catalogCache(deps.catalog);
  const app = new Hono<V1Env>();
  app.use("*", async (c, next) => {
    c.set("catalog", () => catalog.get(c.get("db")));
    await next();
  });
  app.use("*", async (c, next) => {
    // Member and back-office routes keep private, no-store to prevent cross-member cache leakage.
    c.header("Cache-Control", "private, no-store");
    return cors({
      origin: (origin) =>
        (c.env?.WEB_ORIGINS ?? "")
          .split(",")
          .map((s) => s.trim())
          .includes(origin)
          ? origin
          : undefined,
      allowMethods: ["GET", "PUT", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Authorization", "Content-Type"],
      maxAge: 600,
    })(c, next);
  });
  app.use("*", (c, next) => {
    const upload = UPLOAD_LIMITS.find(([path]) => c.req.path.endsWith(path));
    const maxSize =
      upload?.[1] ?? (c.req.path.endsWith("/manage/map/import") ? 2 * 1024 * 1024 : 128 * 1024);
    return bodyLimit({
      maxSize,
      onError: (c) => fail(c, "payload_too_large", 413),
    })(c, next);
  });
  app.onError((error, c) => {
    const code = triggerError(error);
    if (code) return fail(c, code, 422);
    const refused = stateError(error);
    if (refused) return fail(c, ...refused);
    // Never log database errors: they can contain queries, credentials, or private attributes.
    console.error(JSON.stringify({ event: "realestate_request_failed" }));
    return fail(c, "storage_unavailable", 503);
  });

  if (!deps.legacyRoutes)
    app.use("*", async (c, next) => {
      const path = c.req.path.replace(/^\/api\/v1/, "");
      if (REMOVED_ROUTES.some((route) => route.test(path))) return fail(c, "not_found", 404);
      await next();
    });

  listingRoutes(app, access);
  parcelRoutes(app, access);
  meRoutes(app, access);
  accessRoutes(app, access);
  accessPackageRoutes(app, access);
  contactRoutes(app, access);
  insightRoutes(app, access);
  manageListingRoutes(app, access);
  manageProjectRoutes(app, access);
  manageParcelRoutes(app, access);
  manageRightRoutes(app, access);
  manageHistoryRoutes(app, access);
  namedAreaRoutes(app, access);
  zoningRoutes(app, access);
  teamMapRoutes(app, access);
  manageReviewRoutes(app, access);
  manageAdminRoutes(app, access);
  mediaRoutes(app, access);
  settingRoutes(app, access);
  catalogRoutes(app, access, catalog);

  app.all("*", (c) => fail(c, "not_found", 404));
  return app;
}
