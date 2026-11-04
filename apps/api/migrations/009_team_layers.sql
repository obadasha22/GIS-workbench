-- Team map layers (shared layers plan, record 67). Apply only with the owner's approval.
-- A layer says what it holds (buildings draw as 3D blocks by floors) and whether members see
-- it on their map. Deleting a layer or a shape marks it instead of removing the row, so undo
-- can bring it back and gis.history stays whole. No data changes: earlier layers are general,
-- unpublished and live.
BEGIN;
ALTER TABLE gis.layers
  ADD COLUMN kind text NOT NULL DEFAULT 'general'
    CHECK (kind IN ('general', 'buildings', 'areas')),
  ADD COLUMN published boolean NOT NULL DEFAULT false,
  ADD COLUMN deleted_at timestamptz;
ALTER TABLE gis.features ADD COLUMN deleted_at timestamptz;
CREATE INDEX features_live_layer_idx ON gis.features (layer_id) WHERE deleted_at IS NULL;
COMMIT;
