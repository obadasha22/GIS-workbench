import type { Hono } from "hono";
import {
  idSchema,
  inquiryInputSchema,
  PUBLIC_LISTING_STATUSES,
  RATE_LIMITS,
} from "@damascus/shared";
import { iso } from "../db";
import type { Access, V1Env } from "./app";
import { accessWhere, contactShown } from "./client-access";
import { fail } from "./errors";
import { caller, RATE_WINDOW, readBody } from "./input";
import { Params } from "./sql";

const PUBLIC_STATUSES = PUBLIC_LISTING_STATUSES.map((s) => `'${s}'`).join(",");

export const inquiryJson = (i: string) => `json_build_object('id', ${i}.id,
    'listingId', ${i}.listing_id, 'clientId', ${i}.client_id, 'message', ${i}.message,
    'phone', ${i}.phone, 'preferredContact', ${i}.preferred_contact, 'status', ${i}.status,
    'createdAt', ${iso(`${i}.created_at`)}, 'updatedAt', ${iso(`${i}.updated_at`)})`;

// Logs the inquiry and notifies the listing's author in one statement. The limit counts the
// caller's inquiries over the last day.
const SEND_INQUIRY = `WITH l AS (
    SELECT id, author_id FROM realestate.listings
    WHERE id = $2 AND status IN (${PUBLIC_STATUSES})
  ), recent AS (
    SELECT count(*)::int AS n FROM realestate.inquiries
    WHERE client_id = $1 AND created_at > now() - ${RATE_WINDOW}
  ), i AS (
    INSERT INTO realestate.inquiries (id, listing_id, client_id, message, phone, preferred_contact)
    SELECT gen_random_uuid(), l.id, $1, $3, $4, $5 FROM l, recent
    WHERE recent.n < ${RATE_LIMITS.inquiries} RETURNING *
  ), notified AS (
    INSERT INTO realestate.notifications (id, user_id, kind, listing_id, inquiry_id)
    SELECT gen_random_uuid(), l.author_id, 'inquiry_received', i.listing_id, i.id FROM i, l
    WHERE l.author_id <> $1 RETURNING id
  ) SELECT (SELECT ${inquiryJson("i")} FROM i) AS inquiry FROM l`;

// Every reveal is logged. The limit counts different listings over the last day, so showing
// the same phone again is logged but not counted twice. Only for a listing the client may see.
const revealContact = (allowed: string) => `WITH l AS (
    SELECT id, contact_name, contact_phone, contact_whatsapp FROM realestate.listings l
    WHERE id = $1 AND status IN (${PUBLIC_STATUSES}) AND ${allowed}
  ), seen AS (
    SELECT count(DISTINCT listing_id)::int AS n, COALESCE(bool_or(listing_id = $1), false) AS again
    FROM realestate.contact_reveals
    WHERE viewer_id = $2 AND revealed_at > now() - ${RATE_WINDOW}
  ), ok AS (
    SELECT seen.again OR seen.n < ${RATE_LIMITS.contactReveals} AS allowed FROM seen
  ), logged AS (
    INSERT INTO realestate.contact_reveals (listing_id, viewer_id)
    SELECT l.id, $2 FROM l, ok WHERE ok.allowed RETURNING id
  ) SELECT ok.allowed, l.contact_name AS name, l.contact_phone AS phone,
    l.contact_whatsapp AS whatsapp FROM l, ok`;

export function contactRoutes(app: Hono<V1Env>, access: Access) {
  app.post("/inquiries", access("member"), async (c) => {
    const input = await readBody(c, inquiryInputSchema);
    if (!input) return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ inquiry: unknown }>(SEND_INQUIRY, [
        caller(c).id,
        input.listingId,
        input.message,
        input.phone,
        input.preferredContact,
      ]);
    if (!row) return fail(c, "not_found", 404);
    return row.inquiry ? c.json(row.inquiry) : fail(c, "rate_limited", 429);
  });

  app.get("/me/inquiries", access("member"), async (c) => {
    const [row] = await c.get("db").query<{ inquiries: unknown[] }>(
      `SELECT COALESCE(json_agg(${inquiryJson("i")} ORDER BY i.created_at DESC, i.id), '[]'::json)
         AS inquiries
       FROM realestate.inquiries i WHERE i.client_id = $1`,
      [caller(c).id],
    );
    return c.json({ inquiries: row?.inquiries ?? [] });
  });

  app.post("/listings/:id/contact", access("member"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const rules = c.get("clientAccess");
    if (!contactShown(rules)) return fail(c, "access_denied", 403);
    const p = new Params();
    p.add(id.data);
    p.add(caller(c).id);
    const [row] = await c.get("db").query<{
      allowed: boolean;
      name: string;
      phone: string;
      whatsapp: boolean;
    }>(revealContact(accessWhere(rules, p)), p.values);
    if (!row) return fail(c, "not_found", 404);
    if (!row.allowed) return fail(c, "rate_limited", 429);
    return c.json({ name: row.name, phone: row.phone, whatsapp: row.whatsapp });
  });
}
