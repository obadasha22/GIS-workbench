-- Apply only with owner approval, first on an isolated Neon test branch.
-- UX plan (docs/plans/ux-production-plan.md): staff invitations wait for an admin (UX-9), and a
-- logged call or WhatsApp tap can be marked as followed up (UX-10).
BEGIN;

-- 1. A staff invitation is accepted by the person and then approved by an admin. The account
-- stays pending until then, so the invitation carries its own version for the approval.
ALTER TABLE realestate.invitations
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0);

ALTER TABLE realestate.invitations DROP CONSTRAINT IF EXISTS invitations_status_check;
ALTER TABLE realestate.invitations ADD CONSTRAINT invitations_status_check CHECK (
  status IN ('open', 'accepted', 'awaiting_approval', 'revoked', 'expired')
);

-- `awaiting_approval` also has an accepting user, so the old accepted-only pairing no longer
-- holds; a staff invitation the admin rejects is `revoked` and keeps who accepted it.
-- Replaced together with the revoked pairing, whose constraint name may follow it.
ALTER TABLE realestate.invitations
  DROP CONSTRAINT IF EXISTS invitations_check,
  DROP CONSTRAINT IF EXISTS invitations_check1,
  ADD CONSTRAINT invitations_accepted_check CHECK (
    CASE
      WHEN status IN ('accepted', 'awaiting_approval')
        THEN accepted_by IS NOT NULL AND accepted_at IS NOT NULL
      WHEN status = 'revoked' THEN (accepted_by IS NULL) = (accepted_at IS NULL)
      ELSE accepted_by IS NULL AND accepted_at IS NULL
    END
  ),
  ADD CONSTRAINT invitations_revoked_check CHECK ((status = 'revoked') = (revoked_at IS NOT NULL));

-- 2. The follow-up mark on realestate.contact_reveals. The tap itself stays append-only: the
-- trigger now lets an update touch the two mark columns only, and still refuses deletes.
ALTER TABLE realestate.contact_reveals
  ADD COLUMN followed_up_at timestamptz,
  ADD COLUMN followed_up_by text REFERENCES realestate.users(id);

CREATE FUNCTION realestate.contact_reveals_mark_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.id <> OLD.id OR NEW.listing_id <> OLD.listing_id
     OR NEW.viewer_id <> OLD.viewer_id OR NEW.revealed_at <> OLD.revealed_at THEN
    RAISE EXCEPTION 'append_only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION realestate.contact_reveals_mark_only() FROM PUBLIC;
DROP TRIGGER IF EXISTS contact_reveals_append_only ON realestate.contact_reveals;
CREATE TRIGGER contact_reveals_append_only BEFORE UPDATE OR DELETE
  ON realestate.contact_reveals FOR EACH ROW EXECUTE FUNCTION realestate.contact_reveals_mark_only();
CREATE INDEX contact_reveals_open_idx ON realestate.contact_reveals(listing_id, viewer_id)
  WHERE followed_up_at IS NULL;
COMMIT;
