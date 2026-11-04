-- Apply only with owner approval, first on an isolated Neon test branch.
-- Named area styles: how an area is drawn on both maps (fill, outline, name), chosen by the team
-- in the back office. NULL keeps the kind's style. The API checks the fields
-- (namedAreaStyleSchema in packages/shared); the table keeps it a small JSON object.
BEGIN;

ALTER TABLE realestate.named_areas ADD COLUMN style jsonb
  CHECK (style IS NULL OR (jsonb_typeof(style) = 'object' AND pg_column_size(style) < 512));

COMMIT;
