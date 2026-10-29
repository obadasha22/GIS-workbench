-- Apply only with owner approval, first on an isolated Neon test branch.
-- Real-estate contract: tables for packages/shared/src/realestate (routes in
-- docs/api/realestate.md). Codes are text with CHECK lists so the contract can grow without
-- enum migrations; catalog codes (subtype, land use, zoning, amenities...) are checked against
-- the catalog by the API. Ids are client UUIDs, editable rows carry a version, and {ar, en}
-- texts are stored as _ar/_en columns. bigint and numeric values arrive from the driver as
-- strings; the API converts them (amounts stay below 2^53).
BEGIN;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA realestate;
REVOKE ALL ON SCHEMA realestate FROM PUBLIC;

-- Reference geography, loaded by the API track from the committed COD-AB files
-- (apps/web/public/data). Until the region row exists, every located write is refused.
CREATE TABLE realestate.region (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  geometry geometry(MultiPolygon,4326) NOT NULL CHECK (ST_IsValid(geometry))
);
CREATE TABLE realestate.admin_areas (
  pcode text PRIMARY KEY CHECK (pcode ~ '^(SY[0-9]{2}|SY[0-9]{4}|SY[0-9]{6}|N[0-9]{4})$'),
  level text NOT NULL CHECK (level IN ('governorate','district','sub_district','neighbourhood')),
  parent_pcode text REFERENCES realestate.admin_areas(pcode),
  name_ar text NOT NULL,
  name_en text NOT NULL,
  geometry geometry(MultiPolygon,4326) NOT NULL CHECK (ST_IsValid(geometry))
);
CREATE INDEX admin_areas_geometry_idx ON realestate.admin_areas USING gist(geometry);

-- One row per Neon Auth user, created by the API on first sign-in.
CREATE TABLE realestate.users (
  id text PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 128),
  role text NOT NULL DEFAULT 'client'
    CHECK (role IN ('admin','reviewer','data_entry','agent','client')),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 100),
  phone text CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  agency_id uuid,
  agent_verified boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE realestate.agencies (
  id uuid PRIMARY KEY,
  name_ar text NOT NULL CHECK (length(name_ar) BETWEEN 1 AND 200),
  name_en text CHECK (length(name_en) BETWEEN 1 AND 200),
  license_no text CHECK (length(license_no) BETWEEN 1 AND 50),
  phone text CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  verified boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL REFERENCES realestate.users(id),
  updated_by text NOT NULL REFERENCES realestate.users(id)
);
ALTER TABLE realestate.users
  ADD FOREIGN KEY (agency_id) REFERENCES realestate.agencies(id);

-- Exchange rate set by an admin; the API writes listings.price_usd from the latest day.
CREATE TABLE realestate.fx_rates (
  day date PRIMARY KEY,
  syp_per_usd numeric(14,4) NOT NULL CHECK (syp_per_usd > 0),
  set_by text NOT NULL REFERENCES realestate.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE realestate.parcels (
  id uuid PRIMARY KEY,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','in_review','published','retired')),
  geometry geometry(Geometry,4326) NOT NULL,
  cadastral_zone text CHECK (length(cadastral_zone) BETWEEN 1 AND 100),
  parcel_number text CHECK (parcel_number ~ '^[0-9]{1,7}([/-][0-9]{1,5}){0,2}$'),
  area_declared_m2 double precision CHECK (area_declared_m2 > 0 AND area_declared_m2 <= 1e9),
  -- Set by the trigger below.
  area_measured_m2 double precision NOT NULL,
  centroid geometry(Point,4326) NOT NULL,
  admin_area text REFERENCES realestate.admin_areas(pcode),
  approximate boolean NOT NULL DEFAULT true,
  source text NOT NULL
    CHECK (source IN ('team_trace','gps_survey','owner_plan','registry','import')),
  confidence text NOT NULL CHECK (confidence IN ('low','medium','high')),
  source_note text CHECK (length(source_note) <= 500),
  legal_class text CHECK (legal_class IN
    ('mulk','amiri','matruka_murfaqa','matruka_mahmiya','khaliya_mubaha','waqf')),
  land_use text CHECK (land_use ~ '^[a-z][a-z0-9_]{0,47}$'),
  zoning text CHECK (zoning ~ '^[a-z][a-z0-9_]{0,47}$'),
  inside_master_plan boolean,
  max_floors smallint CHECK (max_floors BETWEEN 0 AND 100),
  notes text CHECK (length(notes) <= 2000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL REFERENCES realestate.users(id),
  updated_by text NOT NULL REFERENCES realestate.users(id),
  CHECK (parcel_number IS NULL OR cadastral_zone IS NOT NULL),
  CHECK (approximate OR source = 'registry'),
  CHECK (ST_IsValid(geometry) AND NOT ST_IsEmpty(geometry)),
  CHECK (GeometryType(geometry) IN ('POLYGON','MULTIPOLYGON')),
  CHECK (ST_NPoints(geometry) <= 2000)
);
CREATE INDEX parcels_geometry_idx ON realestate.parcels USING gist(geometry);
CREATE INDEX parcels_status_idx ON realestate.parcels(status);
CREATE UNIQUE INDEX parcels_number_idx ON realestate.parcels(cadastral_zone, parcel_number)
  WHERE parcel_number IS NOT NULL AND status <> 'retired';

CREATE TABLE realestate.parties (
  id uuid PRIMARY KEY,
  kind text NOT NULL
    CHECK (kind IN ('person','company','state_body','municipality','waqf','cooperative')),
  name_ar text NOT NULL CHECK (length(name_ar) BETWEEN 1 AND 200),
  name_en text CHECK (length(name_en) BETWEEN 1 AND 200),
  state_body text CHECK (state_body ~ '^[a-z][a-z0-9_]{0,47}$'),
  registration_no text CHECK (length(registration_no) BETWEEN 1 AND 50),
  notes text CHECK (length(notes) <= 2000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL REFERENCES realestate.users(id),
  updated_by text NOT NULL REFERENCES realestate.users(id),
  deleted_at timestamptz,
  CHECK ((kind = 'state_body') = (state_body IS NOT NULL))
);

CREATE TABLE realestate.building_units (
  id uuid PRIMARY KEY,
  parcel_id uuid REFERENCES realestate.parcels(id),
  building_source_id text NOT NULL CHECK (building_source_id ~ '^[A-Za-z0-9:_-]{1,64}$'),
  location geometry(Point,4326) NOT NULL,
  subtype text NOT NULL CHECK (subtype ~ '^[a-z][a-z0-9_]{0,47}$'),
  floor smallint CHECK (floor BETWEEN -5 AND 200),
  unit_number text CHECK (length(unit_number) BETWEEN 1 AND 20),
  area_m2 double precision CHECK (area_m2 > 0 AND area_m2 <= 1e9),
  rooms smallint CHECK (rooms BETWEEN 0 AND 50),
  bathrooms smallint CHECK (bathrooms BETWEEN 0 AND 20),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL REFERENCES realestate.users(id),
  updated_by text NOT NULL REFERENCES realestate.users(id),
  deleted_at timestamptz
);
CREATE INDEX building_units_source_idx ON realestate.building_units(building_source_id);
CREATE INDEX building_units_location_idx ON realestate.building_units USING gist(location);

-- Rights link a party to a parcel or one unit of it. Ownership shares are out of 2400.
CREATE TABLE realestate.rights (
  id uuid PRIMARY KEY,
  parcel_id uuid NOT NULL REFERENCES realestate.parcels(id),
  unit_id uuid REFERENCES realestate.building_units(id),
  party_id uuid NOT NULL REFERENCES realestate.parties(id),
  type text NOT NULL CHECK (type IN ('ownership','usufruct','mortgage','easement','dispute')),
  shares smallint CHECK (shares BETWEEN 1 AND 2400),
  start_date date,
  end_date date,
  document_ref text CHECK (length(document_ref) BETWEEN 1 AND 100),
  note text CHECK (length(note) <= 1000),
  verified boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL REFERENCES realestate.users(id),
  updated_by text NOT NULL REFERENCES realestate.users(id),
  deleted_at timestamptz,
  CHECK (type <> 'ownership' OR shares IS NOT NULL),
  CHECK (type IN ('ownership','usufruct') OR shares IS NULL),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE INDEX rights_parcel_idx ON realestate.rights(parcel_id) WHERE deleted_at IS NULL;
CREATE INDEX rights_party_idx ON realestate.rights(party_id) WHERE deleted_at IS NULL;

CREATE TABLE realestate.projects (
  id uuid PRIMARY KEY,
  name_ar text NOT NULL CHECK (length(name_ar) BETWEEN 1 AND 160),
  name_en text CHECK (length(name_en) BETWEEN 1 AND 160),
  description_ar text NOT NULL CHECK (length(description_ar) BETWEEN 1 AND 5000),
  description_en text CHECK (length(description_en) BETWEEN 1 AND 5000),
  developer_name_ar text CHECK (length(developer_name_ar) BETWEEN 1 AND 200),
  developer_name_en text CHECK (length(developer_name_en) BETWEEN 1 AND 200),
  stage text NOT NULL CHECK (stage IN ('planned','under_construction','completed','on_hold')),
  location geometry(Point,4326) NOT NULL,
  footprint geometry(Geometry,4326) CHECK (footprint IS NULL OR (ST_IsValid(footprint)
    AND GeometryType(footprint) IN ('POLYGON','MULTIPOLYGON'))),
  delivery_date date,
  units_total integer CHECK (units_total BETWEEN 1 AND 100000),
  payment_plan_ar text CHECK (length(payment_plan_ar) BETWEEN 1 AND 2000),
  payment_plan_en text CHECK (length(payment_plan_en) BETWEEN 1 AND 2000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL REFERENCES realestate.users(id),
  updated_by text NOT NULL REFERENCES realestate.users(id)
);
CREATE TABLE realestate.project_parcels (
  project_id uuid NOT NULL REFERENCES realestate.projects(id),
  parcel_id uuid NOT NULL REFERENCES realestate.parcels(id),
  PRIMARY KEY (project_id, parcel_id)
);
CREATE TABLE realestate.project_units (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES realestate.projects(id),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 40),
  subtype text NOT NULL CHECK (subtype ~ '^[a-z][a-z0-9_]{0,47}$'),
  floor smallint CHECK (floor BETWEEN -5 AND 200),
  area_m2 double precision NOT NULL CHECK (area_m2 > 0 AND area_m2 <= 1e9),
  rooms smallint CHECK (rooms BETWEEN 0 AND 50),
  price_amount bigint CHECK (price_amount > 0),
  price_currency text CHECK (price_currency IN ('SYP','USD')),
  availability text NOT NULL CHECK (availability IN ('available','reserved','sold')),
  building_source_id text CHECK (building_source_id ~ '^[A-Za-z0-9:_-]{1,64}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL REFERENCES realestate.users(id),
  updated_by text NOT NULL REFERENCES realestate.users(id),
  deleted_at timestamptz,
  CHECK ((price_amount IS NULL) = (price_currency IS NULL))
);
CREATE UNIQUE INDEX project_units_label_idx ON realestate.project_units(project_id, label)
  WHERE deleted_at IS NULL;

CREATE TABLE realestate.listings (
  id uuid PRIMARY KEY,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN
    ('draft','in_review','active','under_offer','closed','withdrawn','expired')),
  author_id text NOT NULL REFERENCES realestate.users(id),
  category text NOT NULL
    CHECK (category IN ('land_agricultural','residential','commercial','projects_investment')),
  subtype text NOT NULL CHECK (subtype ~ '^[a-z][a-z0-9_]{0,47}$'),
  deal_type text NOT NULL CHECK (deal_type IN ('sale','rent','investment','project')),
  title_ar text NOT NULL CHECK (length(title_ar) BETWEEN 1 AND 160),
  title_en text CHECK (length(title_en) BETWEEN 1 AND 160),
  description_ar text NOT NULL CHECK (length(description_ar) BETWEEN 1 AND 5000),
  description_en text CHECK (length(description_en) BETWEEN 1 AND 5000),
  -- Both null = price on request.
  price_amount bigint CHECK (price_amount > 0),
  price_currency text CHECK (price_currency IN ('SYP','USD')),
  -- USD per sale, or per month for rent; written by the API from fx_rates for sort and filters.
  price_usd bigint CHECK (price_usd >= 0),
  rent_period text CHECK (rent_period IN ('month','year')),
  negotiable boolean NOT NULL DEFAULT false,
  area_m2 double precision NOT NULL CHECK (area_m2 > 0 AND area_m2 <= 1e9),
  -- Shares of 2400 offered; null = the whole property. area_m2 stays the whole property.
  shares_offered smallint CHECK (shares_offered BETWEEN 1 AND 2399),
  rooms smallint CHECK (rooms BETWEEN 0 AND 50),
  bathrooms smallint CHECK (bathrooms BETWEEN 0 AND 20),
  floor smallint CHECK (floor BETWEEN -5 AND 200),
  build_year smallint CHECK (build_year BETWEEN 1800 AND 2100),
  title_document text CHECK (title_document ~ '^[a-z][a-z0-9_]{0,47}$'),
  amenities text[] NOT NULL DEFAULT '{}' CHECK (cardinality(amenities) <= 40),
  parcel_id uuid REFERENCES realestate.parcels(id),
  unit_id uuid REFERENCES realestate.building_units(id),
  project_id uuid REFERENCES realestate.projects(id),
  location geometry(Point,4326) NOT NULL,
  location_precision text NOT NULL DEFAULT 'exact'
    CHECK (location_precision IN ('exact','approximate')),
  -- Set by the trigger below.
  admin_area text REFERENCES realestate.admin_areas(pcode),
  contact_name text NOT NULL CHECK (length(contact_name) BETWEEN 1 AND 100),
  contact_phone text NOT NULL CHECK (contact_phone ~ '^\+[1-9][0-9]{6,14}$'),
  contact_whatsapp boolean NOT NULL,
  agency_id uuid REFERENCES realestate.agencies(id),
  valid_from date NOT NULL,
  valid_until date NOT NULL,
  published_at timestamptz,
  -- Title and description folded with foldName() from @damascus/shared by the API, so text
  -- search ignores Arabic spelling variants the way the place search does.
  search_folded text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL REFERENCES realestate.users(id),
  updated_by text NOT NULL REFERENCES realestate.users(id),
  CHECK ((price_amount IS NULL) = (price_currency IS NULL)),
  CHECK ((deal_type = 'rent') = (rent_period IS NOT NULL)),
  CHECK (deal_type <> 'project' OR project_id IS NOT NULL),
  CHECK (shares_offered IS NULL OR deal_type IN ('sale','investment')),
  CHECK ((deal_type IN ('project','investment')) = (category = 'projects_investment')),
  CHECK (valid_until > valid_from AND valid_until <= valid_from + 365),
  CHECK (status IN ('draft','in_review','withdrawn') OR published_at IS NOT NULL)
);
CREATE INDEX listings_location_idx ON realestate.listings USING gist(location)
  WHERE status IN ('active','under_offer');
CREATE INDEX listings_filter_idx ON realestate.listings(category, deal_type, price_usd)
  WHERE status IN ('active','under_offer');
CREATE INDEX listings_admin_area_idx ON realestate.listings(admin_area);
CREATE INDEX listings_author_idx ON realestate.listings(author_id, status);
CREATE INDEX listings_amenities_idx ON realestate.listings USING gin(amenities);
CREATE INDEX listings_text_idx ON realestate.listings
  USING gin(to_tsvector('simple'::regconfig, search_folded));

-- Photos, plans and documents in R2. Documents are staff-only.
CREATE TABLE realestate.media (
  id uuid PRIMARY KEY,
  owner_type text NOT NULL CHECK (owner_type IN ('listing','project','parcel')),
  owner_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('photo','floor_plan','video','drone','document')),
  caption_ar text CHECK (length(caption_ar) BETWEEN 1 AND 200),
  caption_en text CHECK (length(caption_en) BETWEEN 1 AND 200),
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 99),
  visibility text NOT NULL CHECK (visibility IN ('public','staff')),
  key text NOT NULL UNIQUE CHECK (key ~ '^[a-z0-9][a-z0-9/_.-]{0,199}$'),
  content_type text NOT NULL CHECK (content_type IN
    ('image/webp','image/jpeg','image/png','application/pdf','video/mp4')),
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 50000000),
  width integer CHECK (width BETWEEN 1 AND 20000),
  height integer CHECK (height BETWEEN 1 AND 20000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL REFERENCES realestate.users(id),
  updated_by text NOT NULL REFERENCES realestate.users(id),
  deleted_at timestamptz,
  CHECK (kind <> 'document' OR visibility = 'staff')
);
CREATE INDEX media_owner_idx ON realestate.media(owner_type, owner_id, position)
  WHERE deleted_at IS NULL;

CREATE TABLE realestate.inquiries (
  id uuid PRIMARY KEY,
  listing_id uuid NOT NULL REFERENCES realestate.listings(id),
  client_id text NOT NULL REFERENCES realestate.users(id),
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 2000),
  phone text CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  preferred_contact text NOT NULL CHECK (preferred_contact IN ('phone','whatsapp')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','answered','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inquiries_listing_idx ON realestate.inquiries(listing_id, created_at);
CREATE INDEX inquiries_client_idx ON realestate.inquiries(client_id, created_at);

CREATE TABLE realestate.favourites (
  user_id text NOT NULL REFERENCES realestate.users(id),
  listing_id uuid NOT NULL REFERENCES realestate.listings(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, listing_id)
);
CREATE TABLE realestate.saved_searches (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES realestate.users(id),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  -- listingSearchQuerySchema, validated by the API.
  query jsonb NOT NULL CHECK (jsonb_typeof(query) = 'object'),
  alerts text NOT NULL CHECK (alerts IN ('off','daily','instant')),
  last_notified_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX saved_searches_user_idx ON realestate.saved_searches(user_id);
-- Text comes from the interface translations by kind; only ids and small values are stored.
CREATE TABLE realestate.notifications (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES realestate.users(id),
  kind text NOT NULL CHECK (kind IN ('listing_approved','listing_returned','listing_expiring',
    'inquiry_received','inquiry_answered','saved_search_match','id_verification_result')),
  listing_id uuid REFERENCES realestate.listings(id),
  inquiry_id uuid REFERENCES realestate.inquiries(id),
  saved_search_id uuid REFERENCES realestate.saved_searches(id),
  data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object'),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON realestate.notifications(user_id, created_at);

-- ID images stay in a private bucket; no ID number is stored. Nobody reviews their own.
CREATE TABLE realestate.id_verifications (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES realestate.users(id),
  document_type text NOT NULL CHECK (document_type IN ('national_id','passport')),
  document_keys text[] NOT NULL CHECK (cardinality(document_keys) BETWEEN 1 AND 3),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected','expired')),
  rejection_reason text
    CHECK (rejection_reason IN ('unreadable','mismatch','expired_document','other')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by text REFERENCES realestate.users(id),
  reviewed_at timestamptz,
  expires_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK ((status = 'rejected') = (rejection_reason IS NOT NULL)),
  CHECK (status = 'pending' OR reviewed_by IS NOT NULL),
  CHECK (reviewed_by IS NULL OR reviewed_by <> user_id)
);
CREATE UNIQUE INDEX id_verifications_pending_idx ON realestate.id_verifications(user_id)
  WHERE status = 'pending';

-- Audit logs: append-only (trigger below).
CREATE TABLE realestate.owner_name_views (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  viewer_id text NOT NULL REFERENCES realestate.users(id),
  parcel_id uuid NOT NULL REFERENCES realestate.parcels(id),
  party_ids uuid[] NOT NULL,
  reason text NOT NULL CHECK (length(reason) BETWEEN 3 AND 200),
  viewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX owner_name_views_viewer_idx ON realestate.owner_name_views(viewer_id, viewed_at);
CREATE INDEX owner_name_views_parcel_idx ON realestate.owner_name_views(parcel_id);
CREATE TABLE realestate.contact_reveals (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id uuid NOT NULL REFERENCES realestate.listings(id),
  viewer_id text NOT NULL REFERENCES realestate.users(id),
  revealed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_reveals_viewer_idx ON realestate.contact_reveals(viewer_id, revealed_at);
CREATE INDEX contact_reveals_listing_idx ON realestate.contact_reveals(listing_id);
CREATE TABLE realestate.status_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type text NOT NULL CHECK (entity_type IN ('listing','parcel')),
  entity_id uuid NOT NULL,
  from_status text NOT NULL,
  to_status text NOT NULL,
  -- A user id, or 'system' for the daily expiry job.
  actor_id text NOT NULL,
  note text CHECK (length(note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX status_events_entity_idx ON realestate.status_events(entity_type, entity_id);
CREATE TABLE realestate.history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type text NOT NULL CHECK (entity_type IN ('parcel','party','right','building_unit',
    'listing','project','project_unit','media','agency')),
  entity_id uuid NOT NULL,
  version integer NOT NULL,
  snapshot jsonb NOT NULL,
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, entity_id, version)
);

CREATE FUNCTION realestate.in_region(g geometry) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM realestate.region r WHERE ST_Covers(r.geometry, g))
$$;
-- Smallest OCHA area at a point: the neighbourhood, else the sub-district.
CREATE FUNCTION realestate.admin_area_at(p geometry) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT a.pcode FROM realestate.admin_areas a
  WHERE a.level IN ('neighbourhood','sub_district') AND ST_Covers(a.geometry, p)
  ORDER BY a.level = 'neighbourhood' DESC
  LIMIT 1
$$;

-- Parcels: inside the region, no overlap with a parcel that is not retired (shared edges
-- are fine; under 1 m² of overlap is tolerated), and derived area, centroid and area code.
-- Parcel writes are serialised so two overlapping parcels cannot pass at the same time.
CREATE FUNCTION realestate.parcels_before_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT realestate.in_region(NEW.geometry) THEN
    RAISE EXCEPTION 'outside_region' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('realestate.parcels'));
  IF NEW.status <> 'retired' AND EXISTS (
    SELECT 1 FROM realestate.parcels p
    WHERE p.id <> NEW.id AND p.status <> 'retired'
      AND p.geometry && NEW.geometry
      AND ST_Area(ST_Intersection(p.geometry, NEW.geometry)::geography) > 1
  ) THEN
    RAISE EXCEPTION 'parcel_overlap' USING ERRCODE = 'exclusion_violation';
  END IF;
  NEW.area_measured_m2 := ST_Area(NEW.geometry::geography);
  -- A point inside the shape, even for an L-shaped or split parcel.
  NEW.centroid := ST_PointOnSurface(NEW.geometry);
  NEW.admin_area := realestate.admin_area_at(NEW.centroid);
  RETURN NEW;
END $$;
CREATE TRIGGER parcels_before_write BEFORE INSERT OR UPDATE OF geometry, status
  ON realestate.parcels FOR EACH ROW EXECUTE FUNCTION realestate.parcels_before_write();

-- Rows with a location point must lie inside the region; listings also get their area code.
CREATE FUNCTION realestate.location_before_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT realestate.in_region(NEW.location) THEN
    RAISE EXCEPTION 'outside_region' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_TABLE_NAME = 'listings' THEN
    NEW.admin_area := realestate.admin_area_at(NEW.location);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER listings_location BEFORE INSERT OR UPDATE OF location
  ON realestate.listings FOR EACH ROW EXECUTE FUNCTION realestate.location_before_write();
CREATE TRIGGER building_units_location BEFORE INSERT OR UPDATE OF location
  ON realestate.building_units FOR EACH ROW EXECUTE FUNCTION realestate.location_before_write();
CREATE TRIGGER projects_location BEFORE INSERT OR UPDATE OF location
  ON realestate.projects FOR EACH ROW EXECUTE FUNCTION realestate.location_before_write();

-- Current ownership shares per parcel (or unit) never pass 2400.
CREATE FUNCTION realestate.rights_check_shares() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW.parcel_id::text));
  IF NEW.type = 'ownership' AND NEW.deleted_at IS NULL AND NEW.shares + COALESCE((
    SELECT sum(r.shares) FROM realestate.rights r
    WHERE r.parcel_id = NEW.parcel_id AND r.unit_id IS NOT DISTINCT FROM NEW.unit_id
      AND r.id <> NEW.id AND r.type = 'ownership' AND r.deleted_at IS NULL
      AND (r.end_date IS NULL OR r.end_date >= current_date)
  ), 0) > 2400 THEN
    RAISE EXCEPTION 'shares_exceeded' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rights_check_shares BEFORE INSERT OR UPDATE ON realestate.rights
  FOR EACH ROW EXECUTE FUNCTION realestate.rights_check_shares();

CREATE FUNCTION realestate.append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'append_only' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER owner_name_views_append_only BEFORE UPDATE OR DELETE
  ON realestate.owner_name_views FOR EACH ROW EXECUTE FUNCTION realestate.append_only();
CREATE TRIGGER contact_reveals_append_only BEFORE UPDATE OR DELETE
  ON realestate.contact_reveals FOR EACH ROW EXECUTE FUNCTION realestate.append_only();
CREATE TRIGGER status_events_append_only BEFORE UPDATE OR DELETE
  ON realestate.status_events FOR EACH ROW EXECUTE FUNCTION realestate.append_only();
CREATE TRIGGER history_append_only BEFORE UPDATE OR DELETE
  ON realestate.history FOR EACH ROW EXECUTE FUNCTION realestate.append_only();

-- All access goes through the Worker. No anonymous/Data API access is granted.
REVOKE ALL ON ALL TABLES IN SCHEMA realestate FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA realestate FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA realestate FROM PUBLIC;
COMMIT;
