-- ============================================================================
-- KLE College Result Analysis System — Bootstrap Super Administrator
-- File: database/updated query/03_bootstrap_super_admin.sql
-- Description: Promotes a Supabase Auth user to SUPER_ADMIN, sets their
--              profile status to 'active', and assigns system-wide privileges.
--
-- INSTRUCTIONS FOR SUPABASE SQL EDITOR:
--   1. Create the user in Supabase Dashboard -> Authentication -> Users (if not already created).
--   2. Set your administrator's email in the DECLARE block below (v_email).
--   3. Click 'Run' to execute this script.
-- ============================================================================

DO $$
DECLARE
  -- >>> EDIT THIS EMAIL TO MATCH YOUR SUPABASE AUTH USER <<<
  v_email TEXT := 'admin@klecollege.edu.in';

  v_auth_user RECORD;
  v_username TEXT;
BEGIN
  -- 1. Locate user in auth.users
  SELECT id, email, created_at
  INTO v_auth_user
  FROM auth.users
  WHERE lower(email) = lower(trim(v_email));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User "%" not found in Supabase Auth. Please create the user first via Dashboard -> Authentication -> Users -> Add User, then run this script again.', v_email;
  END IF;

  v_username := split_part(v_auth_user.email, '@', 1);

  -- 2. Upsert Profile with active status & verified state
  INSERT INTO public.profiles (
    id,
    college_id,
    username,
    email,
    full_name,
    designation,
    department,
    employee_code,
    account_status,
    must_change_password,
    created_via,
    activated_at
  ) VALUES (
    v_auth_user.id,
    1,
    v_username,
    v_auth_user.email,
    'Super Administrator',
    'System Administrator',
    'Administration',
    'EMP001',
    'active',
    FALSE,
    'ADMIN',
    CURRENT_TIMESTAMP
  )
  ON CONFLICT (id) DO UPDATE SET
    college_id = 1,
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name,
    designation = EXCLUDED.designation,
    account_status = 'active',
    must_change_password = FALSE,
    activated_at = coalesce(public.profiles.activated_at, CURRENT_TIMESTAMP);

  -- 3. Assign SUPER_ADMIN role
  INSERT INTO public.user_roles (user_id, role_code)
  VALUES (v_auth_user.id, 'SUPER_ADMIN')
  ON CONFLICT DO NOTHING;

  -- 4. Super Admin has unrestricted institutional access (remove any narrow course locks)
  DELETE FROM public.user_data_scopes WHERE user_id = v_auth_user.id;

  RAISE NOTICE '================================================================';
  RAISE NOTICE 'SUCCESS: User "%" is now active as SUPER_ADMIN!', v_auth_user.email;
  RAISE NOTICE 'User ID: %', v_auth_user.id;
  RAISE NOTICE 'Role: SUPER_ADMIN (Full institutional access)';
  RAISE NOTICE 'You can now sign in at /login with this email and your password.';
  RAISE NOTICE '================================================================';
END $$;

-- Verification Query
SELECT
  p.id AS user_id,
  p.email,
  p.username,
  p.full_name,
  p.account_status,
  ur.role_code
FROM public.profiles p
JOIN public.user_roles ur ON ur.user_id = p.id
WHERE ur.role_code = 'SUPER_ADMIN';
