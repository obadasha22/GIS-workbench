import type { Hono } from "hono";
import { idSchema, partyInputSchema, rightInputSchema } from "@damascus/shared";
import type { Access, V1Env } from "./app";
import { checkCodes } from "./catalog";
import { fail } from "./errors";
import { caller, readBody, readQuery } from "./input";
import {
  deleted,
  partyRecord,
  rightRecord,
  upsert,
  valuesCte,
  withHistory,
  written,
} from "./records";
import { textWords } from "./search";
import { Params } from "./sql";

// Back-office parties and their rights in parcels (editor and up). Parties are private: the
// observer and agents never read them; verified members see names through the logged owners
// route.

export const PARTIES_LIMIT = 50;

// foldName's steps in SQL, for text with no stored folded column: drop the marks, then swap
// ٱ→ا, ى and ی→ي, ک→ك, ة→ه and Arabic-Indic and Persian digits for ASCII; translate drops ء,
// which has no counterpart. The database tests compare it with foldName.
const FOLD_MARKS = String.raw`[̀-ͯؐ-ًؚ-ٰٟۖ-ۭـ]`;
const digits = (first: number) =>
  Array.from({ length: 10 }, (_, i) => String.fromCharCode(first + i)).join("");
const FOLD_FROM = `ٱىیکة${digits(0x660)}${digits(0x6f0)}ء`;
const FOLD_TO = `اييكه${"0123456789".repeat(2)}`;
export function foldSql(text: string): string {
  return `lower(translate(regexp_replace(normalize(${text}, NFKD), '${FOLD_MARKS}', '', 'g'),
    '${FOLD_FROM}', '${FOLD_TO}'))`;
}
const PARTY_TEXT = `pa.name_ar || ' ' || COALESCE(pa.name_en, '') || ' '
  || COALESCE(pa.registration_no, '')`;

// Current and ended rights; deleted ones live on in history.
const PARCEL_RIGHTS = `WITH r AS (
    SELECT * FROM realestate.rights WHERE parcel_id = $1 AND deleted_at IS NULL
  ) SELECT COALESCE((SELECT json_agg(${rightRecord("r")} ORDER BY r.created_at, r.id) FROM r),
      '[]'::json) AS rights,
    COALESCE((SELECT json_agg(${partyRecord("pa")} ORDER BY pa.id) FROM realestate.parties pa
      WHERE pa.id IN (SELECT r.party_id FROM r)), '[]'::json) AS parties
  FROM realestate.parcels p WHERE p.id = $1`;

export function manageRightRoutes(app: Hono<V1Env>, access: Access) {
  app.get("/manage/parcels/:id/rights", access("editor"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const [row] = await c
      .get("db")
      .query<{ rights: unknown[]; parties: unknown[] }>(PARCEL_RIGHTS, [id.data]);
    return row ? c.json({ rights: row.rights, parties: row.parties }) : fail(c, "not_found", 404);
  });

  app.put("/manage/rights/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, rightInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const values = {
      parcel_id: `${p.add(input.parcelId)}::uuid`,
      unit_id: `${p.add(input.unitId)}::uuid`,
      party_id: `${p.add(input.partyId)}::uuid`,
      type: `${p.add(input.type)}::text`,
      shares: `${p.add(input.shares)}::smallint`,
      start_date: `${p.add(input.startDate)}::date`,
      end_date: `${p.add(input.endDate)}::date`,
      document_ref: `${p.add(input.documentRef)}::text`,
      note: `${p.add(input.note)}::text`,
      verified: `${p.add(input.verified)}::boolean`,
    };
    const ctes = [
      valuesCte({ id: `${p.add(id.data)}::uuid`, ...values }),
      // The party is not deleted, and a unit lies on the right's parcel.
      `ok AS (SELECT 1 AS checked FROM v
        WHERE EXISTS (SELECT 1 FROM realestate.parties pa
            WHERE pa.id = v.party_id AND pa.deleted_at IS NULL)
          AND (v.unit_id IS NULL OR EXISTS (SELECT 1 FROM realestate.building_units u
            WHERE u.id = v.unit_id AND u.parcel_id = v.parcel_id AND u.deleted_at IS NULL)))`,
    ];
    if (input.version > 0)
      ctes.push(`cur AS (SELECT r.id FROM realestate.rights r, v
        WHERE r.id = v.id AND r.deleted_at IS NULL)`);
    const version = input.version > 0 ? `${p.add(input.version)}::int` : null;
    ctes.push(upsert("rights", values, version, actor, ["ok"]));
    const sql = `${withHistory("right", ctes, rightRecord, actor)}
      SELECT (SELECT record FROM j) AS record, EXISTS (SELECT 1 FROM ok) AS valid
        ${version ? ", EXISTS (SELECT 1 FROM cur) AS found" : ""}`;
    const [row] = await c
      .get("db")
      .query<{ record: unknown; valid: boolean; found?: boolean }>(sql, p.values);
    if (row?.found !== false && row?.valid === false) return fail(c, "invalid_input", 400);
    return written(c, row);
  });

  app.delete("/manage/rights/:id", access("editor"), async (c) => {
    const id = idSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail(c, "invalid_input", 400);
    const sql = `${withHistory(
      "right",
      [
        `cur AS (SELECT r.id FROM realestate.rights r WHERE r.id = $1)`,
        `w AS (UPDATE realestate.rights r SET deleted_at = now(),
            version = r.version + 1, updated_at = now(), updated_by = $2::text
          FROM cur WHERE r.id = cur.id AND r.deleted_at IS NULL RETURNING r.*)`,
      ],
      deleted(rightRecord),
      "$2::text",
    )} SELECT EXISTS (SELECT 1 FROM cur) AS found`;
    const [row] = await c.get("db").query<{ found: boolean }>(sql, [id.data, caller(c).id]);
    // Deleting again answers 204 too.
    return row?.found ? c.body(null, 204) : fail(c, "not_found", 404);
  });

  app.get("/manage/parties", access("editor"), async (c) => {
    const query = readQuery(c, ["q"]);
    const q = query?.q?.trim();
    if (!query || q === "" || (q?.length ?? 0) > 200) return fail(c, "invalid_input", 400);
    // Every word of the query appears in the name (either language) or the register number.
    const p = new Params();
    const where = textWords(q).map((word) => `f.folded LIKE ${p.add(`%${word}%`)}`);
    const [row] = await c.get("db").query<{ parties: unknown[] }>(
      `SELECT COALESCE(json_agg(x.record ORDER BY x.updated_at DESC, x.id), '[]'::json)
         AS parties FROM (
        SELECT pa.id, pa.updated_at, ${partyRecord("pa")} AS record
        FROM realestate.parties pa, LATERAL (SELECT ${foldSql(PARTY_TEXT)} AS folded) f
        WHERE ${["pa.deleted_at IS NULL", ...where].join(" AND ")}
        ORDER BY pa.updated_at DESC, pa.id LIMIT ${PARTIES_LIMIT}
      ) x`,
      p.values,
    );
    return c.json({ parties: row?.parties ?? [] });
  });

  app.put("/manage/parties/:id", access("editor"), async (c) => {
    const user = caller(c);
    const id = idSchema.safeParse(c.req.param("id"));
    const input = await readBody(c, partyInputSchema);
    if (!id.success || !input) return fail(c, "invalid_input", 400);
    const codes = await checkCodes(c, [["state_body", input.stateBody]], {
      table: "parties",
      id: id.data,
      columns: { state_body: "state_body" },
    });
    if (codes) return fail(c, codes, 422);
    const p = new Params();
    const actor = `${p.add(user.id)}::text`;
    const values = {
      kind: `${p.add(input.kind)}::text`,
      name_ar: `${p.add(input.name.ar)}::text`,
      name_en: `${p.add(input.name.en ?? null)}::text`,
      state_body: `${p.add(input.stateBody)}::text`,
      registration_no: `${p.add(input.registrationNo)}::text`,
      notes: `${p.add(input.notes)}::text`,
    };
    const ctes = [valuesCte({ id: `${p.add(id.data)}::uuid`, ...values })];
    if (input.version > 0)
      ctes.push(`cur AS (SELECT pa.id FROM realestate.parties pa, v
        WHERE pa.id = v.id AND pa.deleted_at IS NULL)`);
    const version = input.version > 0 ? `${p.add(input.version)}::int` : null;
    ctes.push(upsert("parties", values, version, actor));
    const sql = `${withHistory("party", ctes, partyRecord, actor)}
      SELECT (SELECT record FROM j) AS record
        ${version ? ", EXISTS (SELECT 1 FROM cur) AS found" : ""}`;
    const [row] = await c.get("db").query<{ record: unknown; found?: boolean }>(sql, p.values);
    return written(c, row);
  });
}
