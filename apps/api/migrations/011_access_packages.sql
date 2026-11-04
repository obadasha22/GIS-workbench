-- Client access packages (docs/plans/client-access-plan.md). Apply to a live database only with
-- the owner's approval. Adds one seeded package, "Everything", marked default, so every client
-- keeps seeing what they see today; no other data changes.
BEGIN;

CREATE TABLE realestate.access_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name_ar text NOT NULL CHECK (length(btrim(name_ar)) BETWEEN 1 AND 120),
  name_en text CHECK (length(btrim(name_en)) BETWEEN 1 AND 120),
  -- The shared contract's accessRulesSchema; the API validates it before every write.
  rules jsonb NOT NULL CHECK (jsonb_typeof(rules) = 'object'),
  is_default boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL
);
-- At most one default; the API never leaves none.
CREATE UNIQUE INDEX access_packages_one_default ON realestate.access_packages (is_default)
  WHERE is_default;

-- A client without a package follows the default. Overrides replace the package's fields one by
-- one; after access_until the default applies, without overrides.
ALTER TABLE realestate.users
  ADD COLUMN package_id uuid REFERENCES realestate.access_packages(id),
  ADD COLUMN access_overrides jsonb CHECK (jsonb_typeof(access_overrides) = 'object'),
  ADD COLUMN access_until date;
CREATE INDEX users_package_idx ON realestate.users (package_id) WHERE package_id IS NOT NULL;

-- What changed in a client's access is kept with the event.
ALTER TABLE realestate.user_events ADD COLUMN access jsonb;

-- Every package version is kept in the shared history, as for catalog items.
ALTER TABLE realestate.history DROP CONSTRAINT history_entity_type_check;
ALTER TABLE realestate.history ADD CONSTRAINT history_entity_type_check
  CHECK (entity_type IN ('parcel','party','right','building_unit','listing','project',
    'project_unit','media','agency','setting','catalog_item','named_area','access_package'));

INSERT INTO realestate.access_packages (name_ar, name_en, rules, is_default, created_by, updated_by)
VALUES ('كل شيء', 'Everything',
  '{"categories":"all","subtypes":[],"blockedSubtypes":[],"dealTypes":"all","teamLayers":"all","contact":true,"prices":true}',
  true, 'system', 'system');

REVOKE ALL ON realestate.access_packages FROM PUBLIC;
COMMIT;
