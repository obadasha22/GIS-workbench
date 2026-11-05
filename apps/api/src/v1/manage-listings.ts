import type { Hono } from "hono";
import {
  canTransition,
  foldName,
  hasAccess,
  idSchema,
  inquiryUpdateSchema,
  LISTING_TRANSITIONS,
  listingInputSchema,
  listingStatusChangeSchema,
  listingStatusSchema,
  OWNER_PARTY_KINDS,
  transitionError,
  type ListingStatus,
  type OwnerKind,
} from "@damascus/shared";
import type { Db } from "../db";
import type { Access, V1Env } from "./app";
import { inquiryJson } from "./contact";
import { priceUsdSql, searchFolded } from "./derived";
import { checkCodes, LISTING_CODE_COLUMNS, listingCodeRefs, subtypeUnder } from "./catalog";
import { fail } from "./errors";
import { caller, ownOnly, PAGE_SIZE, pageNumber, readBody, readQuery } from "./input";
import {
  geometry,
  insertFromValues,
  listingRecord,
  mediaRecord,
  mediaRecords,
  setFromValues,
  valuesCte,
  withHistory,
  written,
} from "./records";
import { Params } from "./sql";

// Back-office listing routes (agent and up). Agents reach only the listings they authored.

const PRICE_USD = priceUsdSql("v.price_amount", "v.price_currency", "v.rent_period");

// $4 is the folded search text ('' = all) and $5 a category. Each item carries its cover: the
// first public photo, for the list's thumbnail.
const LIST_LISTINGS = `WITH f AS (
    SELECT * FROM realestate.listings l
    WHERE ($1::text IS NULL OR l.status = $1::text) AND ($2::text IS NULL OR l.author_id = $2::text)
      AND strpos(l.search_folded, $4::text) > 0 AND ($5::text IS NULL OR l.category = $5::text)
  ) SELECT (SELECT count(*)::int FROM f) AS total,
    COALESCE((SELECT json_agg(x.record ORDER BY x.updated_at DESC, x.id) FROM (
      SELECT f.id, f.updated_at, (${listingRecord("f")})::jsonb || jsonb_build_object('cover',
        (SELECT ${mediaRecord("m")} FROM realestate.media m
          WHERE m.owner_type = 'listing' AND m.owner_id = f.id AND m.deleted_at IS NULL
            AND m.kind = 'photo' AND m.visibility = 'public'
          ORDER BY m.position, m.created_at LIMIT 1)) AS record FROM f
      ORDER BY f.updated_at DESC, f.id LIMIT ${PAGE_SIZE} OFFSET $3::int
    ) x), '[]'::json) AS items`;

const GET_LISTING = `SELECT ${listingRecord("l")}::jsonb
    || jsonb_build_object('media', ${mediaRecords("listing", "l.id")}) AS listing
  FROM realestate.listings l WHERE l.id = $1 AND ($2::text IS NULL OR l.author_id = $2::text)`;

// $1 id, $2 version read, $3 status read, $4 new status, $5 actor, $6 note, $7 notification.
// The author hears of an approval or a return, with the first 200 characters of the note.
const CHANGE_STATUS = `${withHistory(
  "listing",
  [
    `w AS (UPDATE realestate.listings SET status = $4::text,
      published_at = CASE WHEN $4::text = 'active' THEN COALESCE(published_at, now())
        ELSE published_at END,
      version = version + 1, updated_at = now(), updated_by = $5::text
    WHERE id = $1::uuid AND version = $2::int AND status = $3::text RETURNING *)`,
  ],
  listingRecord,
  "$5::text",
)},
  ev AS (INSERT INTO realestate.status_events
      (entity_type, entity_id, from_status, to_status, actor_id, note)
    SELECT 'listing', w.id, $3::text, w.status, $5::text, $6::text FROM w),
  n AS (INSERT INTO realestate.notifications (id, user_id, kind, listing_id, data)
    SELECT gen_random_uuid(), w.author_id, $7::text, w.id,
      CASE WHEN $6::text IS NULL THEN '{}'::jsonb
        ELSE jsonb_build_object('note', left($6::text, 200)) END
    FROM w WHERE $7::text IS NOT NULL AND w.author_id <> $5::text)
  SELECT (SELECT record FROM j) AS record`;

const LISTING_INQUIRIES = `SELECT COALESCE((SELECT json_agg(${inquiryJson("i")}
      ORDER BY i.created_at DESC, i.id)
    FROM realestate.inquiries i WHERE i.listing_id = l.id), '[]'::json) AS inquiries
  FROM realestate.listings l WHERE l.id = $1 AND ($2::text IS NULL OR l.author_id = $2::text)`;

// The client hears when their inquiry is first marked answered.
const UPDATE_INQUIRY = `WITH cur AS (
    SELECT i.id, i.status FROM realestate.inquiries i
    JOIN realestate.listings l ON l.id = i.listing_id
    WHERE i.id = $1 AND ($2::text IS NULL OR l.author_id = $2::text)
  ), w AS (
    UPDATE realestate.inquiries i SET status = $3::text,
      updated_at = CASE WHEN i.status = $3::text THEN i.updated_at ELSE now() END
    FROM cur WHERE i.id = cur.id RETURNING i.*
  ), n AS (
    INSERT INTO realestate.notifications (id, user_id, kind, listing_id, inquiry_id)
    SELECT gen_random_uuid(), w.client_id, 'inquiry_answered', w.listing_id, w.id FROM w, cur
    WHERE w.status = 'answered' AND cur.status <> 'answered'
  ) SELECT ${inquiryJson("w")} AS inquiry FROM w`;

/** A public owner's party must be of the matching kind (and not deleted). */
async function ownerMatches(
  db: Db,
  input: { ownerKind: OwnerKind; ownerPartyId: string | null },
): Promise<boolean> {
  if (input.ownerPartyId === null) return true;
  if (input.ownerKind === "private") return false;
  const [party] = await db.query<{ kind: string }>(
    `SELECT kind FROM realestate.parties WHERE id = $1 AND deleted_at IS NULL`,
    [input.ownerPartyId],
  );
  return party?.kind === OWNER_PARTY_KINDS[input.ownerKind];
}

export function manageListingRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/manage/listings", access("back_office_read"), async (c) => {
    const query = readQuery(c, ["status", "page", "q", "category"]);
    const status = query?.status === undefined ? null : listingStatusSchema.safeParse(query.status);
    const page = pageNumber(query?.page);
    const q = query?.q ?? "";
    const category = query?.category ?? null;
    if (
      !query ||
      status?.success === false ||
      !page ||
      q.length > 100 ||
      (category?.length ?? 0) > 64
    )
      return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ total: number; items: unknown[] }>(LIST_LISTINGS, [
        status?.data ?? null,
        ownOnly(caller(c)),
        (page - 1) * PAGE_SIZE,
        foldName(q.trim()),
        category,
      ]);
    return c.json({ items: row?.items ?? [], total: row?.total ?? 0, page, pageSize: PAGE_SIZE });
  });

  app.get("/manage/listings/:id", access("back_office_read"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ listing: unknown }>(GET_LISTING, [id.data, ownOnly(caller(c))]);
    return row ? c.json(row.listing) : fail(c, "not_found", 404);
  });

  app.put("/manage/listings/:id", access("agent"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, listingInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    if (!subtypeUnder(await c.get("catalog")(), input.category, input.subtype))
      return fail(c, "unknown_code", 422);
    const codes = await checkCodes(c, listingCodeRefs(input), {
      table: "listings",
      id: id.data,
      columns: LISTING_CODE_COLUMNS,
    });
    if (codes) return fail(c, codes, 422);
    // The portal shows the agency and its badge, so agents may name only their own.
    if (!hasAccess(user, "editor") && input.agencyId !== null && input.agencyId !== user.agencyId)
      return fail(c, "invalid_input", 400);
    if (!(await ownerMatches(c.get("db"), input))) return fail(c, "owner_mismatch", 422);
    // An agent puts a listing on a published parcel or on an outline they drew; a parcel the
    // listing already holds stays allowed.
    if (!hasAccess(user, "editor") && input.parcelId !== null) {
      const [ok] = await c.get("db").query(
        `SELECT 1 FROM realestate.parcels p WHERE p.id = $1::uuid AND (p.status = 'published'
           OR (p.created_by = $2::text AND p.source = 'agent_trace' AND p.status <> 'retired')
           OR EXISTS (SELECT 1 FROM realestate.listings l WHERE l.id = $3::uuid
             AND l.parcel_id = p.id))`,
        [input.parcelId, user.id, id.data],
      );
      if (!ok) return fail(c, "parcel_unavailable", 422);
    }
    // A supervisor's edit keeps a published listing published, so it keeps its owner linked.
    if (
      input.version > 0 &&
      input.ownerKind !== "private" &&
      input.ownerPartyId === null &&
      hasAccess(user, "supervisor")
    ) {
      const [shown] = await c
        .get("db")
        .query(
          `SELECT 1 FROM realestate.listings WHERE id = $1 AND status IN ('active','under_offer')`,
          [id.data],
        );
      if (shown) return fail(c, "owner_required", 422);
    }
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const values = {
      category: `${p.add(input.category)}::text`,
      subtype: `${p.add(input.subtype)}::text`,
      deal_type: `${p.add(input.dealType)}::text`,
      title_ar: `${p.add(input.title.ar)}::text`,
      title_en: `${p.add(input.title.en ?? null)}::text`,
      description_ar: `${p.add(input.description.ar)}::text`,
      description_en: `${p.add(input.description.en ?? null)}::text`,
      price_amount: `${p.add(input.price?.amount ?? null)}::bigint`,
      price_currency: `${p.add(input.price?.currency ?? null)}::text`,
      rent_period: `${p.add(input.rentPeriod)}::text`,
      negotiable: `${p.add(input.negotiable)}::boolean`,
      area_m2: `${p.add(input.areaM2)}::float8`,
      shares_offered: `${p.add(input.sharesOffered)}::smallint`,
      rooms: `${p.add(input.rooms)}::smallint`,
      bathrooms: `${p.add(input.bathrooms)}::smallint`,
      floor: `${p.add(input.floor)}::smallint`,
      build_year: `${p.add(input.buildYear)}::smallint`,
      title_document: `${p.add(input.titleDocument)}::text`,
      amenities: `${p.add(input.amenities)}::text[]`,
      parcel_id: `${p.add(input.parcelId)}::uuid`,
      unit_id: `${p.add(input.unitId)}::uuid`,
      project_id: `${p.add(input.projectId)}::uuid`,
      location: geometry(p, input.location),
      location_precision: `${p.add(input.locationPrecision)}::text`,
      contact_name: `${p.add(input.contact.name)}::text`,
      contact_phone: `${p.add(input.contact.phone)}::text`,
      contact_whatsapp: `${p.add(input.contact.whatsapp)}::boolean`,
      agency_id: `${p.add(input.agencyId)}::uuid`,
      valid_from: `${p.add(input.validFrom)}::date`,
      valid_until: `${p.add(input.validUntil)}::date`,
      search_folded: `${p.add(searchFolded(input))}::text`,
      offer_method: `${p.add(input.offerMethod)}::text`,
      offer_deadline: `${p.add(input.offerDeadline)}::timestamptz`,
      announcement_ref: `${p.add(input.announcementRef)}::text`,
      terms_ar: `${p.add(input.terms?.ar ?? null)}::text`,
      terms_en: `${p.add(input.terms?.en ?? null)}::text`,
      investment_form: `${p.add(input.investmentForm)}::text`,
      investment_years: `${p.add(input.investmentYears)}::smallint`,
      availability: `${p.add(input.availability)}::text`,
      owner_kind: `${p.add(input.ownerKind)}::text`,
      owner_party_id: `${p.add(input.ownerPartyId)}::uuid`,
    };
    const v = valuesCte({ id: `${p.add(id.data)}::uuid`, ...values });

    if (input.version === 0) {
      const sql = `${withHistory(
        "listing",
        [
          v,
          `w AS (INSERT INTO realestate.listings ${insertFromValues(values, {
            id: "v.id",
            author_id: actor,
            created_by: actor,
            updated_by: actor,
            price_usd: PRICE_USD,
          })}
          ON CONFLICT (id) DO NOTHING RETURNING *)`,
        ],
        listingRecord,
        actor,
      )} SELECT (SELECT record FROM j) AS record`;
      const [row] = await c.get("db").query<{ record: unknown }>(sql, p.values);
      return written(c, row);
    }

    // An edit by a role below supervisor sends a published listing back to review.
    const back = `${p.add(!hasAccess(user, "supervisor"))}::boolean`;
    const own = `${p.add(ownOnly(user))}::text`;
    const sql = `${withHistory(
      "listing",
      [
        v,
        `cur AS (SELECT l.id, l.status FROM realestate.listings l, v
          WHERE l.id = v.id AND (${own} IS NULL OR l.author_id = ${own}))`,
        `w AS (UPDATE realestate.listings l SET ${setFromValues(values)},
          price_usd = ${PRICE_USD},
          status = CASE WHEN ${back} AND l.status IN ('active','under_offer') THEN 'in_review'
            ELSE l.status END,
          version = l.version + 1, updated_at = now(), updated_by = ${actor}
          FROM v, cur
          WHERE l.id = cur.id AND l.version = ${p.add(input.version)}::int AND l.status <> 'closed'
          RETURNING l.*)`,
      ],
      listingRecord,
      actor,
    )},
      ev AS (INSERT INTO realestate.status_events
          (entity_type, entity_id, from_status, to_status, actor_id)
        SELECT 'listing', w.id, cur.status, w.status, ${actor} FROM w, cur
        WHERE w.status <> cur.status)
      SELECT (SELECT record FROM j) AS record, cur.id IS NOT NULL AS found, cur.status
      FROM (SELECT 1) one LEFT JOIN cur ON true`;
    const [row] = await c
      .get("db")
      .query<{ record: unknown; found: boolean; status: ListingStatus | null }>(sql, p.values);
    if (!row?.record && row?.status === "closed") return fail(c, "invalid_transition", 409);
    return written(c, row);
  });

  app.post("/manage/listings/:id/status", access("agent"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, listingStatusChangeSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const db = c.get("db");
    const [cur] = await db.query<{
      status: ListingStatus;
      author_id: string;
      version: number;
      owner_unlinked: boolean;
      has_authority: boolean;
    }>(
      `SELECT status, author_id, version,
         owner_kind <> 'private' AND owner_party_id IS NULL AS owner_unlinked,
         EXISTS (SELECT 1 FROM realestate.media m WHERE m.owner_type = 'listing'
           AND m.owner_id = listings.id AND m.kind = 'document'
           AND m.deleted_at IS NULL) AS has_authority
       FROM realestate.listings
       WHERE id = $1 AND ($2::text IS NULL OR author_id = $2::text)`,
      [id.data, ownOnly(user)],
    );
    if (!cur) return fail(c, "not_found", 404);
    if (cur.version !== input.version) return fail(c, "conflict", 409);
    // Clients see a public owner's name, so the reviewer links the party before publishing.
    if (input.to === "active" && cur.owner_unlinked) return fail(c, "owner_required", 422);
    // A licensed agent sends a listing to review with the document that lets them offer it.
    if (input.to === "in_review" && user.role === "agent" && !cur.has_authority)
      return fail(c, "authority_missing", 400);
    const isAuthor = cur.author_id === user.id;
    const actor = { role: user.role, isAuthor };
    if (!canTransition(LISTING_TRANSITIONS, cur.status, input.to, actor)) {
      const error = transitionError(LISTING_TRANSITIONS, cur.status, input.to, actor);
      return fail(c, error, error === "self_review" ? 403 : 409);
    }
    const returned = cur.status === "in_review" && input.to === "draft";
    // Whoever sends back someone else's listing says why.
    if (returned && !isAuthor && !input.note) return fail(c, "invalid_input", 400);
    const kind =
      cur.status === "in_review" && input.to === "active"
        ? "listing_approved"
        : returned
          ? "listing_returned"
          : null;
    const [row] = await db.query<{ record: unknown }>(CHANGE_STATUS, [
      id.data,
      input.version,
      cur.status,
      input.to,
      user.id,
      input.note,
      kind,
    ]);
    return written(c, row);
  });

  app.get("/manage/listings/:id/inquiries", access("agent"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ inquiries: unknown[] }>(LISTING_INQUIRIES, [id.data, ownOnly(caller(c))]);
    return row ? c.json({ inquiries: row.inquiries }) : fail(c, "not_found", 404);
  });

  app.put("/manage/inquiries/:id", access("agent"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, inquiryUpdateSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ inquiry: unknown }>(UPDATE_INQUIRY, [id.data, ownOnly(caller(c)), input.status]);
    return row ? c.json(row.inquiry) : fail(c, "not_found", 404);
  });
}
