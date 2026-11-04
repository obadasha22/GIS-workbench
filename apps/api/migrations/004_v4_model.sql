-- Apply only with owner approval, first on an isolated Neon test branch.
-- Plan v4, packet V4-1 (docs/plans/v4-plan.md): how a property is offered, who owns it as
-- clients see it, its availability, agent-drawn parcels and the team's contact settings.
BEGIN;

-- 1. Deal types: "partnership" joins; the category no longer decides the deal type.
ALTER TABLE realestate.listings DROP CONSTRAINT listings_deal_type_check;
ALTER TABLE realestate.listings ADD CONSTRAINT listings_deal_type_check
  CHECK (deal_type IN ('sale','rent','investment','partnership','project'));
DO $$
DECLARE c record;
BEGIN
  -- The unnamed check tying investment and project to the projects_investment category.
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'realestate.listings'::regclass AND contype = 'c'
      AND conname <> 'listings_category_check'
      AND pg_get_constraintdef(oid) LIKE '%projects_investment%'
  LOOP
    EXECUTE format('ALTER TABLE realestate.listings DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

-- 2. The offer: method, deadline, announcement and terms; investment form and term;
-- availability; the owner as clients see it.
ALTER TABLE realestate.listings
  ADD COLUMN offer_method text NOT NULL DEFAULT 'direct'
    CHECK (offer_method IN ('direct','auction','tender')),
  ADD COLUMN offer_deadline timestamptz,
  ADD COLUMN announcement_ref text CHECK (length(announcement_ref) BETWEEN 1 AND 60),
  ADD COLUMN terms_ar text CHECK (length(terms_ar) BETWEEN 1 AND 5000),
  ADD COLUMN terms_en text CHECK (length(terms_en) BETWEEN 1 AND 5000),
  ADD COLUMN investment_form text CHECK (investment_form ~ '^[a-z][a-z0-9_]{0,47}$'),
  ADD COLUMN investment_years smallint CHECK (investment_years BETWEEN 1 AND 99),
  ADD COLUMN availability text NOT NULL DEFAULT 'available'
    CHECK (availability IN ('available','under_contract','legal_review')),
  -- Existing rows (sample data only) become private: the safe default, since a private owner
  -- is never named. New rows must say.
  ADD COLUMN owner_kind text NOT NULL DEFAULT 'private'
    CHECK (owner_kind IN ('state','municipality','waqf','cooperative','private')),
  ADD COLUMN owner_party_id uuid REFERENCES realestate.parties(id),
  ADD CONSTRAINT listings_offer_deadline_check
    CHECK ((offer_method = 'direct') = (offer_deadline IS NULL)),
  ADD CONSTRAINT listings_offer_deadline_range_check
    CHECK (offer_deadline IS NULL OR (offer_deadline AT TIME ZONE 'UTC')::date
      BETWEEN valid_from AND valid_until),
  ADD CONSTRAINT listings_announcement_check
    CHECK (announcement_ref IS NULL OR offer_method <> 'direct'),
  ADD CONSTRAINT listings_terms_check CHECK (terms_en IS NULL OR terms_ar IS NOT NULL),
  ADD CONSTRAINT listings_investment_check
    CHECK (deal_type IN ('investment','partnership')
      OR (investment_form IS NULL AND investment_years IS NULL)),
  ADD CONSTRAINT listings_owner_party_check
    CHECK (owner_kind <> 'private' OR owner_party_id IS NULL);
ALTER TABLE realestate.listings ALTER COLUMN owner_kind DROP DEFAULT;
CREATE INDEX listings_owner_idx ON realestate.listings(owner_kind, offer_method, availability)
  WHERE status IN ('active','under_offer');
CREATE INDEX listings_deadline_idx ON realestate.listings(offer_deadline)
  WHERE offer_deadline IS NOT NULL AND status IN ('active','under_offer');

-- 3. Parcels drawn by licensed agents.
ALTER TABLE realestate.parcels DROP CONSTRAINT parcels_source_check;
ALTER TABLE realestate.parcels ADD CONSTRAINT parcels_source_check
  CHECK (source IN ('team_trace','gps_survey','owner_plan','registry','import','agent_trace'));

-- 4. Platform settings (the team's contact numbers), with their history.
CREATE TABLE realestate.settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE CHECK (key IN ('team_phone','team_whatsapp')),
  value text CHECK (value ~ '^\+[1-9][0-9]{6,14}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL REFERENCES realestate.users(id)
);
ALTER TABLE realestate.history DROP CONSTRAINT history_entity_type_check;
ALTER TABLE realestate.history ADD CONSTRAINT history_entity_type_check
  CHECK (entity_type IN ('parcel','party','right','building_unit','listing','project',
    'project_unit','media','agency','setting'));

-- Permissions
REVOKE ALL ON ALL TABLES IN SCHEMA realestate FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA realestate FROM PUBLIC;
COMMIT;
