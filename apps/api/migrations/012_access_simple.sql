-- Simpler, stronger sign-in and invitations (record 78). Apply to a live database only with the
-- owner's approval.
--
-- The invitation link is the key; the email is a label for the team. Every invitation works as
-- soon as it is made, except one that makes someone an admin: a second, different admin approves
-- it first. A client invitation can carry the client's access package (migration 011).
BEGIN;

ALTER TABLE realestate.invitations
  ADD COLUMN approved_by text REFERENCES realestate.users(id),
  ADD COLUMN approved_at timestamptz,
  ADD COLUMN package_id uuid REFERENCES realestate.access_packages(id),
  ADD COLUMN access_overrides jsonb CHECK (jsonb_typeof(access_overrides) = 'object'),
  ADD COLUMN access_until date;

-- 1. `awaiting_approval` used to mean "accepted, waiting for an admin". It now means "made,
-- waiting for a second admin before the link works", so it never has an accepting user. Old
-- rows of that kind close; their person stays pending and can be sent a new link.
UPDATE realestate.invitations
SET status = 'revoked', revoked_at = now(), version = version + 1
WHERE status = 'awaiting_approval';

ALTER TABLE realestate.invitations
  DROP CONSTRAINT invitations_accepted_check,
  ADD CONSTRAINT invitations_accepted_check CHECK (
    CASE
      WHEN status = 'accepted' THEN accepted_by IS NOT NULL AND accepted_at IS NOT NULL
      WHEN status = 'revoked' THEN (accepted_by IS NULL) = (accepted_at IS NULL)
      ELSE accepted_by IS NULL AND accepted_at IS NULL
    END
  ),
  ADD CONSTRAINT invitations_approved_check CHECK (
    (approved_by IS NULL) = (approved_at IS NULL)
    AND (approved_by IS NULL OR approved_by <> invited_by)
  ),
  ADD CONSTRAINT invitations_access_check CHECK (
    role = 'member' OR (package_id IS NULL AND access_overrides IS NULL AND access_until IS NULL)
  );

-- 2. One live invitation per email. Lapsed ones get their stored status first, and older
-- duplicates (made before this rule) close.
UPDATE realestate.invitations SET status = 'expired'
WHERE status = 'open' AND expires_at <= now();

UPDATE realestate.invitations i
SET status = 'revoked', revoked_at = now(), version = i.version + 1
WHERE i.status IN ('open', 'awaiting_approval')
  AND EXISTS (
    SELECT 1 FROM realestate.invitations newer
    WHERE newer.email = i.email AND newer.status IN ('open', 'awaiting_approval')
      AND (newer.created_at, newer.id) > (i.created_at, i.id)
  );

CREATE UNIQUE INDEX invitations_one_live_per_email ON realestate.invitations (email)
  WHERE status IN ('open', 'awaiting_approval');

COMMIT;
