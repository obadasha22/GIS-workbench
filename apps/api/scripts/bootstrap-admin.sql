-- Bootstrap First Administrator (apps/api/scripts/bootstrap-admin.sql)
--
-- Promotes an existing user (created upon first sign-in) to active administrator.
--
-- Usage:
--   psql "$DATABASE_URL" -v email='owner@example.com' -f apps/api/scripts/bootstrap-admin.sql

\set ON_ERROR_STOP on

BEGIN;

-- Capture the psql variable into a transaction-local setting so PL/pgSQL can read it safely
-- (psql does not interpolate variables inside dollar-quoted strings)
SET LOCAL app.bootstrap_email = :'email';

DO $$
DECLARE
  v_email text := lower(trim(coalesce(current_setting('app.bootstrap_email', true), '')));
  v_user realestate.users%ROWTYPE;
  v_existing_admin realestate.users%ROWTYPE;
BEGIN
  IF v_email IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'email variable is required. Run with -v email=''user@example.com''';
  END IF;

  -- 1. Check if user exists
  SELECT * INTO v_user
  FROM realestate.users
  WHERE lower(email) = v_email;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User with email % does not exist. The owner must sign in first to create their account.', v_email;
  END IF;

  -- 2. Check if another active admin already exists
  SELECT * INTO v_existing_admin
  FROM realestate.users
  WHERE role = 'admin' AND status = 'active' AND id <> v_user.id
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'An active administrator already exists (ID: %, Email: %). Bootstrap cannot proceed.', v_existing_admin.id, v_existing_admin.email;
  END IF;

  -- 3. Idempotent: If user is already active admin, nothing to do
  IF v_user.role = 'admin' AND v_user.status = 'active' THEN
    RAISE NOTICE 'User % is already an active administrator.', v_email;
    RETURN;
  END IF;

  -- 4. Update existing user to admin/active
  UPDATE realestate.users
  SET role = 'admin',
      status = 'active',
      version = version + 1,
      updated_at = now()
  WHERE id = v_user.id;

  -- 5. Write user_events row with actor_id = NULL, reason = 'bootstrap'
  INSERT INTO realestate.user_events (
    user_id,
    kind,
    from_role,
    to_role,
    from_status,
    to_status,
    reason,
    actor_id,
    created_at
  )
  VALUES (
    v_user.id,
    'access_changed',
    v_user.role,
    'admin',
    v_user.status,
    'active',
    'bootstrap',
    NULL,
    now()
  );

  RAISE NOTICE 'Successfully bootstrapped administrator for user ID=%, Email=%', v_user.id, v_email;
END $$;

COMMIT;
