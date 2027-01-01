-- ============================================================================
-- 17_bootstrap_first_super_admin_rpc.sql
-- KLE College Result Analysis System
-- Adds the atomic, service_role-only RPC used by the bootstrap-super-admin
-- Edge Function to insert the very first Super Admin profile, SUPER_ADMIN role,
-- and college link in ONE transaction.
--
-- Non-destructive and idempotent. Run the entire file with nothing selected.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.bootstrap_first_super_admin(
  p_user_id   UUID,
  p_username  TEXT,
  p_email     TEXT,
  p_phone     TEXT,
  p_full_name TEXT
)
RETURNS TABLE (
  user_id    UUID,
  college_id UUID,
  username   TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_jwt_role      TEXT := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
  v_college_id    UUID := NULL;
  v_email_norm    TEXT;
  v_phone_norm    TEXT;
  v_base_username TEXT;
  v_username      TEXT;
  v_suffix        INTEGER := 1;
BEGIN
  IF v_jwt_role <> 'service_role' AND current_user NOT IN ('postgres', 'service_role') THEN
    RAISE EXCEPTION 'Setup is not available.'
      USING ERRCODE = '42501';
  END IF;

  -- Serialize concurrent first-run setup requests inside this transaction
  PERFORM pg_advisory_xact_lock(hashtext('kle_bootstrap_first_super_admin'));

  -- Refuse if ANY profile already holds the SUPER_ADMIN role
  IF EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.role_code = 'SUPER_ADMIN'::public.role_code_enum
  ) THEN
    RAISE EXCEPTION 'Setup is not available.'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user_id) THEN
    RAISE EXCEPTION 'Target auth user does not exist.'
      USING ERRCODE = '23503';
  END IF;

  v_email_norm := lower(btrim(coalesce(p_email, '')));
  IF v_email_norm = '' OR position('@' IN v_email_norm) = 0 THEN
    RAISE EXCEPTION 'A valid email address is required.'
      USING ERRCODE = '22023';
  END IF;

  v_phone_norm := nullif(btrim(coalesce(p_phone, '')), '');

  -- Pick the first active college (or first college if none marked active)
  SELECT c.id
  INTO v_college_id
  FROM public.colleges c
  ORDER BY c.is_active DESC, c.created_at ASC
  LIMIT 1;

  -- Build deterministic unique username matching ^[a-z0-9._-]+$
  v_base_username := regexp_replace(
    lower(coalesce(nullif(btrim(p_username), ''), split_part(v_email_norm, '@', 1))),
    '[^a-z0-9._-]',
    '',
    'g'
  );
  IF v_base_username = '' THEN
    v_base_username := 'superadmin';
  END IF;
  v_base_username := left(v_base_username, 70);

  v_username := v_base_username;
  WHILE EXISTS (SELECT 1 FROM public.profiles p WHERE p.username = v_username) LOOP
    v_suffix := v_suffix + 1;
    v_username := left(v_base_username, 68) || v_suffix::text;
  END LOOP;

  INSERT INTO public.profiles (
    id,
    college_id,
    username,
    email,
    phone,
    full_name,
    designation,
    department,
    account_status,
    must_change_password,
    created_via,
    activated_at
  ) VALUES (
    p_user_id,
    v_college_id,
    v_username,
    v_email_norm,
    v_phone_norm,
    btrim(p_full_name),
    'Super Administrator',
    'Administration',
    'active'::public.account_status_enum,
    false,
    'SEED'::public.created_via_enum,
    now()
  );

  INSERT INTO public.user_roles (user_id, role_code, assigned_by)
  VALUES (p_user_id, 'SUPER_ADMIN'::public.role_code_enum, NULL);

  user_id := p_user_id;
  college_id := v_college_id;
  username := v_username;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_first_super_admin(UUID, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_first_super_admin(UUID, TEXT, TEXT, TEXT, TEXT)
  TO service_role;

COMMIT;
