import type { Pool } from "pg";
import peopleFile from "@damascus/shared/fixtures/people.json";
import parcelsFile from "@damascus/shared/fixtures/parcels.json";
import unitsFile from "@damascus/shared/fixtures/building-units.json";
import partiesFile from "@damascus/shared/fixtures/parties.json";
import rightsFile from "@damascus/shared/fixtures/rights.json";
import projectsFile from "@damascus/shared/fixtures/projects.json";
import listingsFile from "@damascus/shared/fixtures/listings.json";
import type { Money } from "@damascus/shared";
import { priceUsd, searchFolded } from "../v1/derived";

// Loads the shared sample data (packages/shared/fixtures) into the local test database, as the
// back office would have stored it. Never used against Neon.
export const SAMPLE_SYP_PER_USD = 13_000;
const POINT = (i: number) => `ST_SetSRID(ST_GeomFromGeoJSON($${i}), 4326)`;
const json = (value: unknown) => (value === null ? null : JSON.stringify(value));

export async function seedFixtures(pool: Pool) {
  // The audit logs name users without a foreign key, so the cascade misses them.
  await pool.query(
    "TRUNCATE realestate.users, realestate.history, realestate.status_events CASCADE",
  );
  for (const u of peopleFile.users)
    await pool.query(
      `INSERT INTO realestate.users (id, role, status, email, display_name, phone,
         agent_verified) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [u.id, u.role, u.status, u.email, u.displayName, u.phone, u.agentVerified],
    );
  for (const a of peopleFile.agencies)
    await pool.query(
      `INSERT INTO realestate.agencies
         (id, name_ar, name_en, license_no, phone, verified, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [a.id, a.name.ar, a.name.en, a.licenseNo, a.phone, a.verified, a.createdBy, a.updatedBy],
    );
  for (const u of peopleFile.users)
    if (u.agencyId)
      await pool.query("UPDATE realestate.users SET agency_id = $2 WHERE id = $1", [
        u.id,
        u.agencyId,
      ]);
  // The sample token is never used; only its hash shape matters.
  for (const i of peopleFile.invitations)
    await pool.query(
      `INSERT INTO realestate.invitations (id, token_hash, email, role, agency_id, note, status,
         invited_by, expires_at, accepted_by, accepted_at, revoked_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        i.id,
        `sample-${i.id}`,
        i.email,
        i.role,
        i.agencyId,
        i.note,
        i.status,
        i.invitedBy,
        i.expiresAt,
        i.acceptedBy,
        i.acceptedAt,
        i.revokedAt,
        i.createdAt,
      ],
    );
  for (const r of peopleFile.accessRequests)
    await pool.query(
      `INSERT INTO realestate.access_requests (id, user_id, email, kind, display_name, phone,
         reason, agency_name, license_no, status, decided_by, decided_at, rejection_reason,
         version, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [
        r.id,
        r.userId,
        r.email,
        r.kind,
        r.displayName,
        r.phone,
        r.reason,
        r.agencyName,
        r.licenseNo,
        r.status,
        r.decidedBy,
        r.decidedAt,
        r.rejectionReason,
        r.version,
        r.createdAt,
        r.updatedAt,
      ],
    );
  for (const p of parcelsFile.parcels)
    await pool.query(
      `INSERT INTO realestate.parcels (id, status, geometry, cadastral_zone, parcel_number,
         area_declared_m2, approximate, source, confidence, source_note, legal_class, land_use,
         zoning, inside_master_plan, max_floors, notes, created_by, updated_by)
       VALUES ($1, $2, ${POINT(3)}, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
         $17, $18)`,
      [
        p.id,
        p.status,
        json(p.geometry),
        p.cadastralZone,
        p.parcelNumber,
        p.areaDeclaredM2,
        p.approximate,
        p.source,
        p.confidence,
        p.sourceNote,
        p.legalClass,
        p.landUse,
        p.zoning,
        p.insideMasterPlan,
        p.maxFloors,
        p.notes,
        p.createdBy,
        p.updatedBy,
      ],
    );
  for (const u of unitsFile.units)
    await pool.query(
      `INSERT INTO realestate.building_units (id, parcel_id, building_source_id, location,
         subtype, floor, unit_number, area_m2, rooms, bathrooms, created_by, updated_by)
       VALUES ($1, $2, $3, ${POINT(4)}, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        u.id,
        u.parcelId,
        u.buildingSourceId,
        json(u.location),
        u.subtype,
        u.floor,
        u.unitNumber,
        u.areaM2,
        u.rooms,
        u.bathrooms,
        u.createdBy,
        u.updatedBy,
      ],
    );
  for (const p of partiesFile.parties)
    await pool.query(
      `INSERT INTO realestate.parties (id, kind, name_ar, name_en, state_body, registration_no,
         notes, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        p.id,
        p.kind,
        p.name.ar,
        p.name.en,
        p.stateBody,
        p.registrationNo,
        p.notes,
        p.createdBy,
        p.updatedBy,
      ],
    );
  for (const r of rightsFile.rights)
    await pool.query(
      `INSERT INTO realestate.rights (id, parcel_id, unit_id, party_id, type, shares, start_date,
         end_date, document_ref, note, verified, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        r.id,
        r.parcelId,
        r.unitId,
        r.partyId,
        r.type,
        r.shares,
        r.startDate,
        r.endDate,
        r.documentRef,
        r.note,
        r.verified,
        r.createdBy,
        r.updatedBy,
      ],
    );
  for (const p of projectsFile.projects) {
    await pool.query(
      `INSERT INTO realestate.projects (id, name_ar, name_en, description_ar, description_en,
         developer_name_ar, developer_name_en, stage, location, footprint, delivery_date,
         units_total, payment_plan_ar, payment_plan_en, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, ${POINT(9)},
         ST_SetSRID(ST_GeomFromGeoJSON($10), 4326), $11, $12, $13, $14, $15, $16)`,
      [
        p.id,
        p.name.ar,
        p.name.en,
        p.description.ar,
        p.description.en,
        p.developerName?.ar ?? null,
        p.developerName?.en ?? null,
        p.stage,
        json(p.location),
        json(p.footprint),
        p.deliveryDate,
        p.unitsTotal,
        p.paymentPlan?.ar ?? null,
        p.paymentPlan?.en ?? null,
        p.createdBy,
        p.updatedBy,
      ],
    );
    for (const parcelId of p.parcelIds)
      await pool.query("INSERT INTO realestate.project_parcels VALUES ($1, $2)", [p.id, parcelId]);
  }
  for (const u of projectsFile.projectUnits)
    await pool.query(
      `INSERT INTO realestate.project_units (id, project_id, label, subtype, floor, area_m2,
         rooms, price_amount, price_currency, availability, building_source_id, created_by,
         updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        u.id,
        u.projectId,
        u.label,
        u.subtype,
        u.floor,
        u.areaM2,
        u.rooms,
        u.price?.amount ?? null,
        u.price?.currency ?? null,
        u.availability,
        u.buildingSourceId,
        u.createdBy,
        u.updatedBy,
      ],
    );
  await pool.query(
    `INSERT INTO realestate.fx_rates (day, syp_per_usd, set_by)
     VALUES ('2026-10-20', $1, 'sample-admin-1')`,
    [SAMPLE_SYP_PER_USD],
  );
  for (const l of listingsFile.listings) {
    const price = l.price as Money | null;
    const rentPeriod = l.rentPeriod as "month" | "year" | null;
    await pool.query(
      `INSERT INTO realestate.listings (id, status, author_id, category, subtype, deal_type,
         title_ar, title_en, description_ar, description_en, price_amount, price_currency,
         price_usd, rent_period, negotiable, area_m2, rooms, bathrooms, floor, build_year,
         title_document, amenities, parcel_id, unit_id, project_id, location,
         location_precision, contact_name, contact_phone, contact_whatsapp, agency_id,
         valid_from, valid_until, published_at, search_folded, created_by, updated_by,
         created_at, updated_at, offer_method, offer_deadline, announcement_ref, terms_ar,
         terms_en, investment_form, investment_years, availability, owner_kind, owner_party_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
         $19, $20, $21, $22, $23, $24, $25, ${POINT(26)}, $27, $28, $29, $30, $31, $32, $33,
         $34, $35, $36, $37, $38, $39, $40, $41, $42, $43, $44, $45, $46, $47, $48, $49)`,
      [
        l.id,
        l.status,
        l.authorId,
        l.category,
        l.subtype,
        l.dealType,
        l.title.ar,
        l.title.en,
        l.description.ar,
        l.description.en,
        price?.amount ?? null,
        price?.currency ?? null,
        priceUsd(price, rentPeriod, SAMPLE_SYP_PER_USD),
        rentPeriod,
        l.negotiable,
        l.areaM2,
        l.rooms,
        l.bathrooms,
        l.floor,
        l.buildYear,
        l.titleDocument,
        l.amenities,
        l.parcelId,
        l.unitId,
        l.projectId,
        json(l.location),
        l.locationPrecision,
        l.contact.name,
        l.contact.phone,
        l.contact.whatsapp,
        l.agencyId,
        l.validFrom,
        l.validUntil,
        l.publishedAt,
        searchFolded(l),
        l.createdBy,
        l.updatedBy,
        l.createdAt,
        l.updatedAt,
        l.offerMethod,
        l.offerDeadline,
        l.announcementRef,
        l.terms?.ar ?? null,
        l.terms?.en ?? null,
        l.investmentForm,
        l.investmentYears,
        l.availability,
        l.ownerKind,
        l.ownerPartyId,
      ],
    );
  }
}
