-- Apply only with owner approval, first on an isolated Neon test branch.
-- Map plan UX-20 (docs/plans/ux-map-plan.md): named areas the team draws in the back office
-- (developments such as Marota City, zones, landmarks). The members map shows them as labelled
-- outlines and lists them first in its place search. None are seeded.
BEGIN;

CREATE TABLE realestate.named_areas (
  -- Made by the client, as for parcels, so a retried save cannot create a second area.
  id uuid PRIMARY KEY,
  name_ar text NOT NULL CHECK (length(btrim(name_ar)) BETWEEN 1 AND 120),
  name_en text NOT NULL CHECK (length(btrim(name_en)) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('development','zone','landmark')),
  geometry geometry(MultiPolygon,4326) NOT NULL
    CHECK (ST_IsValid(geometry) AND NOT ST_IsEmpty(geometry)),
  -- A point inside the outline for its label, kept by the trigger.
  label_point geometry(Point,4326) NOT NULL,
  hidden_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- User ids as text, as in the history.
  created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL
);
CREATE INDEX named_areas_geometry_idx ON realestate.named_areas USING gist (geometry);

-- Inside the Damascus + Rif Dimashq union, as parcels are; the label point follows the shape.
CREATE FUNCTION realestate.named_areas_before_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT realestate.in_region(NEW.geometry) THEN
    RAISE EXCEPTION 'outside_region' USING ERRCODE = 'check_violation';
  END IF;
  NEW.label_point := ST_PointOnSurface(NEW.geometry);
  RETURN NEW;
END $$;
CREATE TRIGGER named_areas_before_write BEFORE INSERT OR UPDATE OF geometry
  ON realestate.named_areas FOR EACH ROW EXECUTE FUNCTION realestate.named_areas_before_write();

-- Every version is kept in the shared history, as for catalog items.
ALTER TABLE realestate.history DROP CONSTRAINT history_entity_type_check;
ALTER TABLE realestate.history ADD CONSTRAINT history_entity_type_check
  CHECK (entity_type IN ('parcel','party','right','building_unit','listing','project',
    'project_unit','media','agency','setting','catalog_item','named_area'));

COMMIT;
