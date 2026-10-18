-- Apply only with owner approval, first on an isolated Neon test branch.
-- Uses client UUIDs so future offline edits can retain their identities.
BEGIN;
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA gis;
REVOKE ALL ON SCHEMA gis FROM PUBLIC;

CREATE TABLE gis.layers (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  color text NOT NULL CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL
);
CREATE TABLE gis.features (
  id uuid PRIMARY KEY,
  layer_id uuid NOT NULL REFERENCES gis.layers(id),
  geometry geometry(Geometry,4326) NOT NULL,
  properties jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(properties) = 'object'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL,
  CHECK (ST_IsValid(geometry) AND NOT ST_IsEmpty(geometry)),
  CHECK (GeometryType(geometry) IN ('POINT','LINESTRING','POLYGON')),
  CHECK (ST_NPoints(geometry) <= 500),
  CHECK (ST_XMin(Box3D(geometry)) >= -180 AND ST_XMax(Box3D(geometry)) <= 180),
  CHECK (ST_YMin(Box3D(geometry)) >= -85 AND ST_YMax(Box3D(geometry)) <= 85)
);
CREATE INDEX features_layer_id_idx ON gis.features(layer_id);
CREATE INDEX features_geometry_idx ON gis.features USING gist(geometry);
CREATE TABLE gis.history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type text NOT NULL CHECK (entity_type IN ('layer','feature')),
  entity_id uuid NOT NULL,
  version integer NOT NULL,
  snapshot jsonb NOT NULL,
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(entity_type,entity_id,version)
);
-- All writes go through the Worker. No anonymous/Data API access is granted.
REVOKE ALL ON ALL TABLES IN SCHEMA gis FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA gis FROM PUBLIC;
COMMIT;
