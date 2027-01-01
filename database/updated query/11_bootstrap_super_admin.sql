-- ============================================================================
-- KLE College Result Analysis System — Bootstrap Super Administrator
-- File: database/updated query/11_bootstrap_super_admin.sql
-- Project Ref: YOUR-PROJECT-REF
--
-- PREREQUISITES:
--   1. Create the user in Supabase Dashboard -> Authentication -> Users
--      with Auto Confirm User enabled.
--   2. Run `10_clean_rebuild.sql` (Part B) so schema `public` exists.
--   3. Verify `v_email` and `v_full_name` below match your Auth user.
--   4. Safe to run multiple times (idempotent ON CONFLICT DO UPDATE).
-- ============================================================================

DO $$
DECLARE
  -- >>> EDIT THESE TWO VARIABLES BEFORE RUNNING <<<
  v_email     TEXT := 'admin@example.edu.in';
  v_full_name TEXT := 'Super Admin';

  v_auth_user  RECORD;
  v_college_id UUID;
  v_username   TEXT;
BEGIN
  -- 1. Locate existing user in auth.users
  SELECT id, email
  INTO v_auth_user
  FROM auth.users
  WHERE lower(email) = lower(trim(v_email))
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'User "%" was not found in auth.users. Go to Supabase Dashboard -> Authentication -> Users -> Add user (Auto Confirm checked), then re-run 11_bootstrap_super_admin.sql.',
      v_email;
  END IF;

  -- 2. Locate active college
  SELECT id INTO v_college_id
  FROM public.colleges
  WHERE college_code = 'KLE'
  LIMIT 1;

  IF v_college_id IS NULL THEN
    SELECT id INTO v_college_id
    FROM public.colleges
    WHERE is_active = true
    ORDER BY created_at
    LIMIT 1;
  END IF;

  IF v_college_id IS NULL THEN
    RAISE EXCEPTION
      'No college row found in public.colleges. Run 10_clean_rebuild.sql Part B first.';
  END IF;

  -- 3. Sanitise username from email local part to match ^[a-z0-9._-]+$
  v_username := regexp_replace(
    lower(split_part(v_auth_user.email, '@', 1)),
    '[^a-z0-9._-]+',
    '.',
    'g'
  );
  v_username := trim(BOTH '.' FROM v_username);
  IF v_username = '' THEN
    v_username := 'superadmin';
  END IF;

  -- 4. Upsert active SUPER_ADMIN profile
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
    v_college_id,
    v_username,
    lower(v_auth_user.email),
    trim(v_full_name),
    'Principal / Super Administrator',
    'Administration',
    'KLE-SA-001',
    'active',
    false,
    'SEED',
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    college_id           = EXCLUDED.college_id,
    email                = EXCLUDED.email,
    full_name            = EXCLUDED.full_name,
    account_status       = 'active',
    must_change_password = false,
    created_via          = 'SEED',
    activated_at         = coalesce(public.profiles.activated_at, now()),
    updated_at           = now();

  -- 5. Assign SUPER_ADMIN role
  INSERT INTO public.user_roles (user_id, role_code, assigned_by)
  VALUES (v_auth_user.id, 'SUPER_ADMIN', v_auth_user.id)
  ON CONFLICT (user_id, role_code) DO NOTHING;

  -- 6. Remove any narrow course locks for Super Admin
  DELETE FROM public.user_data_scopes WHERE user_id = v_auth_user.id;

  RAISE NOTICE 'SUCCESS: Bootstrapped SUPER_ADMIN "%" (username: %, id: %).',
    v_auth_user.email, v_username, v_auth_user.id;
END $$;

-- Verification report: profile, roles, and effective permission count
SELECT
  p.id AS user_id,
  p.email,
  p.username,
  p.full_name,
  p.account_status,
  p.created_via,
  p.must_change_password,
  p.activated_at,
  c.college_code,
  array_agg(DISTINCT ur.role_code::text) AS roles,
  count(DISTINCT rp.permission_code) AS permission_count
FROM public.profiles p
LEFT JOIN public.colleges c ON c.id = p.college_id
LEFT JOIN public.user_roles ur ON ur.user_id = p.id
LEFT JOIN public.role_permissions rp ON rp.role_code = ur.role_code
WHERE lower(p.email) = lower('admin@example.edu.in')
GROUP BY p.id, c.college_code;
