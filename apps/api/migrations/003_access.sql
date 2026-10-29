-- Apply only with owner approval, first on an isolated Neon test branch.
-- Real-estate contract: access and roles migration (Phase 3, step 1).
-- Roles: admin, supervisor, editor, observer, agent, member.
-- Tables: invitations, access_requests, user_events.
BEGIN;

-- 1. Update realestate.users:
-- Drop default and previous role check
ALTER TABLE realestate.users ALTER COLUMN role DROP DEFAULT;
ALTER TABLE realestate.users DROP CONSTRAINT IF EXISTS users_role_check;

-- Map previous roles to v3 roles
UPDATE realestate.users SET role = 'supervisor' WHERE role = 'reviewer';
UPDATE realestate.users SET role = 'editor' WHERE role = 'data_entry';
UPDATE realestate.users SET role = 'member' WHERE role = 'client';

-- Add status column (default pending, set existing rows to active)
ALTER TABLE realestate.users ADD COLUMN status text NOT NULL DEFAULT 'pending'
  CHECK (status IN ('pending', 'active', 'suspended', 'closed'));
UPDATE realestate.users SET status = 'active';

-- Add email column (lowercase, max 254 chars)
ALTER TABLE realestate.users ADD COLUMN email text
  CHECK (email IS NULL OR (length(email) <= 254 AND email = lower(email)));

-- Make role nullable with the new role check and status correspondence
ALTER TABLE realestate.users ALTER COLUMN role DROP NOT NULL;
ALTER TABLE realestate.users ADD CONSTRAINT users_role_check
  CHECK (role IS NULL OR role IN ('admin', 'supervisor', 'editor', 'observer', 'agent', 'member'));
ALTER TABLE realestate.users ADD CONSTRAINT users_role_pending_check
  CHECK ((role IS NULL) = (status = 'pending'));

-- 2. Invitations table
CREATE TABLE realestate.invitations (
  id uuid PRIMARY KEY,
  token_hash text UNIQUE NOT NULL,
  email text NOT NULL CHECK (length(email) <= 254 AND email = lower(email)),
  role text NOT NULL CHECK (role IN ('admin', 'supervisor', 'editor', 'observer', 'agent', 'member')),
  agency_id uuid REFERENCES realestate.agencies(id),
  note text CHECK (length(note) <= 300),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'revoked', 'expired')),
  invited_by text NOT NULL REFERENCES realestate.users(id),
  expires_at timestamptz NOT NULL,
  accepted_by text REFERENCES realestate.users(id),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'accepted') = (accepted_by IS NOT NULL AND accepted_at IS NOT NULL)),
  CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))
);
CREATE INDEX invitations_email_status_idx ON realestate.invitations(email, status);

-- 3. Access requests table
CREATE TABLE realestate.access_requests (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES realestate.users(id),
  email text NOT NULL CHECK (length(email) <= 254 AND email = lower(email)),
  kind text NOT NULL CHECK (kind IN ('agent', 'member')),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 100),
  phone text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  reason text NOT NULL CHECK (length(reason) BETWEEN 10 AND 500),
  agency_name text CHECK (length(agency_name) BETWEEN 1 AND 200),
  license_no text CHECK (length(license_no) BETWEEN 1 AND 50),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by text REFERENCES realestate.users(id),
  decided_at timestamptz,
  rejection_reason text CHECK (length(rejection_reason) <= 500),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'agent' OR agency_name IS NOT NULL),
  CHECK ((status IN ('approved', 'rejected')) = (decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CHECK ((status = 'rejected') = (rejection_reason IS NOT NULL))
);
CREATE UNIQUE INDEX access_requests_user_pending_idx ON realestate.access_requests(user_id) WHERE status = 'pending';

-- 4. User events table (append-only)
CREATE TABLE realestate.user_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id text NOT NULL REFERENCES realestate.users(id),
  kind text NOT NULL CHECK (kind IN ('invited', 'invitation_accepted', 'request_submitted', 'request_approved', 'request_rejected', 'access_changed')),
  from_role text CHECK (from_role IN ('admin', 'supervisor', 'editor', 'observer', 'agent', 'member')),
  to_role text CHECK (to_role IN ('admin', 'supervisor', 'editor', 'observer', 'agent', 'member')),
  from_status text CHECK (from_status IN ('pending', 'active', 'suspended', 'closed')),
  to_status text CHECK (to_status IN ('pending', 'active', 'suspended', 'closed')),
  reason text CHECK (length(reason) <= 500),
  actor_id text REFERENCES realestate.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_events_user_idx ON realestate.user_events(user_id, created_at DESC);
CREATE TRIGGER user_events_append_only BEFORE UPDATE OR DELETE
  ON realestate.user_events FOR EACH ROW EXECUTE FUNCTION realestate.append_only();

-- Permissions
REVOKE ALL ON ALL TABLES IN SCHEMA realestate FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA realestate FROM PUBLIC;
COMMIT;
