-- One shape shown on the members' map on its own, even when its layer is not (record 71).
-- Apply to a live database only with the owner's approval. Schema only; no data changes.
BEGIN;
ALTER TABLE gis.features ADD COLUMN published boolean NOT NULL DEFAULT false;
CREATE INDEX features_published_idx ON gis.features (layer_id)
  WHERE published AND deleted_at IS NULL;
COMMIT;
