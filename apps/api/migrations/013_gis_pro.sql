-- GIS Pro core schema and Admin Dashboard layer/feature governance (GP-01 + approved benchmark decisions).
-- Apply to a live database only with the owner's approval.
BEGIN;

CREATE TABLE gis.layer_groups (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  project_id uuid REFERENCES realestate.projects(id) ON DELETE SET NULL,
  z_index integer NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL,
  deleted_at timestamptz
);
CREATE INDEX layer_groups_live_idx ON gis.layer_groups (z_index, id) WHERE deleted_at IS NULL;
CREATE INDEX layer_groups_project_idx ON gis.layer_groups (project_id)
  WHERE project_id IS NOT NULL AND deleted_at IS NULL;

-- Expand gis.layers.kind and add folder grouping, stacking order, symbology, CRS provenance,
-- typed attribute schemas, metadata, lock/zoom governance, and review lifecycle fields.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'gis.layers'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ~* '\ykind\y'
  LOOP
    EXECUTE format('ALTER TABLE gis.layers DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE gis.layers
  ADD CONSTRAINT layers_kind_check
    CHECK (kind IN ('general', 'buildings', 'areas', 'routes', 'zoning')),
  ADD COLUMN group_id uuid REFERENCES gis.layer_groups(id) ON DELETE SET NULL,
  ADD COLUMN z_index integer NOT NULL DEFAULT 0,
  ADD COLUMN style jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(style) = 'object' AND pg_column_size(style) <= 16384),
  ADD COLUMN crs_source text
    CHECK (crs_source IS NULL OR crs_source IN ('EPSG:4326', 'EPSG:32637', 'EPSG:22770', 'EPSG:22780', 'local')),
  ADD COLUMN description text
    CHECK (description IS NULL OR length(description) <= 1000),
  ADD COLUMN field_schema jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(field_schema) = 'array' AND pg_column_size(field_schema) <= 16384),
  ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object' AND pg_column_size(metadata) <= 8192),
  ADD COLUMN locked boolean NOT NULL DEFAULT false,
  ADD COLUMN strict_schema boolean NOT NULL DEFAULT false,
  ADD COLUMN min_zoom smallint
    CHECK (min_zoom IS NULL OR min_zoom BETWEEN 0 AND 22),
  ADD COLUMN max_zoom smallint
    CHECK (max_zoom IS NULL OR max_zoom BETWEEN 0 AND 22),
  ADD CONSTRAINT layers_zoom_range_check
    CHECK (min_zoom IS NULL OR max_zoom IS NULL OR min_zoom <= max_zoom),
  ADD COLUMN review_status text NOT NULL DEFAULT 'draft'
    CHECK (review_status IN ('draft', 'in_review', 'approved', 'changes_requested')),
  ADD COLUMN review_note text
    CHECK (review_note IS NULL OR length(review_note) <= 500);

CREATE INDEX layers_group_idx ON gis.layers (group_id, z_index) WHERE deleted_at IS NULL;

-- Expand gis.features geometry types and vertex cap, and add per-feature style and links.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'gis.features'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%geometrytype%'
        OR pg_get_constraintdef(oid) ILIKE '%st_npoints%'
      )
  LOOP
    EXECUTE format('ALTER TABLE gis.features DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE gis.features
  ADD CONSTRAINT features_geometry_type_check
    CHECK (GeometryType(geometry) IN ('POINT', 'LINESTRING', 'POLYGON', 'MULTILINESTRING', 'MULTIPOLYGON')),
  ADD CONSTRAINT features_geometry_npoints_check
    CHECK (ST_NPoints(geometry) <= 10000),
  ADD COLUMN style jsonb
    CHECK (style IS NULL OR (jsonb_typeof(style) = 'object' AND pg_column_size(style) <= 4096)),
  ADD COLUMN basemap_source_id text
    CHECK (basemap_source_id IS NULL OR length(basemap_source_id) BETWEEN 1 AND 128),
  ADD COLUMN linked_parcel_id uuid REFERENCES realestate.parcels(id) ON DELETE SET NULL;

CREATE INDEX features_basemap_source_idx ON gis.features (basemap_source_id)
  WHERE basemap_source_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX features_linked_parcel_idx ON gis.features (linked_parcel_id)
  WHERE linked_parcel_id IS NOT NULL AND deleted_at IS NULL;

-- Non-destructive basemap overrides (hide basemap buildings/roads or clear redevelopment zones).
CREATE TABLE gis.basemap_overrides (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('hide_building', 'hide_road', 'clear_zone')),
  source_id text CHECK (source_id IS NULL OR length(source_id) BETWEEN 1 AND 128),
  target_layer text NOT NULL DEFAULT 'building'
    CHECK (target_layer IN ('building', 'transportation', 'all')),
  geometry geometry(Geometry,4326) NOT NULL
    CHECK (ST_IsValid(geometry) AND NOT ST_IsEmpty(geometry) AND ST_NPoints(geometry) <= 5000),
  replaced_by_feature_id uuid REFERENCES gis.features(id) ON DELETE SET NULL,
  published boolean NOT NULL DEFAULT false,
  reason text CHECK (reason IS NULL OR length(reason) <= 300),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL,
  deleted_at timestamptz,
  CHECK (kind <> 'hide_building' OR source_id IS NOT NULL),
  CHECK (kind <> 'clear_zone' OR GeometryType(geometry) IN ('POLYGON', 'MULTIPOLYGON'))
);
CREATE INDEX basemap_overrides_geometry_idx ON gis.basemap_overrides USING gist (geometry);
CREATE INDEX basemap_overrides_live_idx ON gis.basemap_overrides (published, kind)
  WHERE deleted_at IS NULL;
CREATE INDEX basemap_overrides_source_idx ON gis.basemap_overrides (source_id)
  WHERE source_id IS NOT NULL AND deleted_at IS NULL;

-- Allow layer_group and basemap_override snapshots in gis.history and index history reads.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'gis.history'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ~* '\yentity_type\y'
  LOOP
    EXECUTE format('ALTER TABLE gis.history DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE gis.history
  ADD CONSTRAINT history_entity_type_check
    CHECK (entity_type IN ('layer', 'feature', 'layer_group', 'basemap_override'));

CREATE INDEX history_created_idx ON gis.history (created_at DESC);
CREATE INDEX history_entity_version_idx ON gis.history (entity_type, entity_id, version DESC);

REVOKE ALL ON TABLE gis.layer_groups, gis.basemap_overrides FROM PUBLIC;

COMMIT;
