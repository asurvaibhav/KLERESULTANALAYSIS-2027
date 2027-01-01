-- ============================================================================
-- KLE College Result Analysis System — Restrict Super Admin Creation Matrix
-- File: database/updated query/18_restrict_super_admin_create_matrix.sql
--
-- PURPOSE:
--   Re-creates public.admin_provision_user with the exact same signature and
--   service_role-only grants, enforcing the updated user creation matrix:
--     - SUPER_ADMIN may provision ONLY COLLEGE_ADMIN (exactly 1 course).
--       (First Super Admin comes only from bootstrap SQL or /setup.)
--     - COLLEGE_ADMIN may provision ONLY ACADEMIC_COORDINATOR,
--       SUBJECT_INCHARGE, or FACULTY inside their own active courses.
--     - No other role may provision users.
--   Existing management actions (view, edit, deactivate, unlock, resend) are
--   unchanged.
--
-- SAFE TO RE-RUN: Yes (idempotent CREATE OR REPLACE FUNCTION + GRANT/REVOKE).
-- DANGEROUS: No (does not alter tables, RLS policies, or existing rows).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_provision_user(
  p_user_id               UUID,
  p_actor_user_id         UUID,
  p_college_id            UUID,
  p_username              TEXT,
  p_email                 TEXT,
  p_phone                 TEXT,
  p_full_name             TEXT,
  p_employee_code         TEXT DEFAULT NULL,
  p_designation           TEXT DEFAULT '',
  p_department            TEXT DEFAULT '',
  p_roles                 TEXT[] DEFAULT ARRAY[]::TEXT[],
  p_course_ids            UUID[] DEFAULT ARRAY[]::UUID[],
  p_activation_expires_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_jwt_role         TEXT := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
  v_actor_status     public.account_status_enum;
  v_actor_is_super   BOOLEAN := false;
  v_actor_is_college BOOLEAN := false;
  v_actor_courses    UUID[]  := ARRAY[]::UUID[];
  v_roles_enum       public.role_code_enum[];
  v_role_text        TEXT;
  v_course_id        UUID;
  v_college_id       UUID;
  v_email_norm       TEXT;
  v_base_username    TEXT;
  v_username         TEXT;
  v_suffix           INTEGER := 1;
  v_phone_norm       TEXT;
  v_course_count     INTEGER;
BEGIN
  IF v_jwt_role <> 'service_role' AND current_user NOT IN ('postgres', 'service_role') THEN
    RAISE EXCEPTION 'This operation is restricted to service_role.'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user_id) THEN
    RAISE EXCEPTION 'Target auth user does not exist.'
      USING ERRCODE = '23503';
  END IF;

  SELECT p.account_status, p.college_id
  INTO v_actor_status, v_college_id
  FROM public.profiles p
  WHERE p.id = p_actor_user_id;

  IF NOT FOUND OR v_actor_status <> 'active' THEN
    RAISE EXCEPTION 'Actor account is not active.'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    coalesce(bool_or(ur.role_code = 'SUPER_ADMIN'::public.role_code_enum), false),
    coalesce(bool_or(ur.role_code = 'COLLEGE_ADMIN'::public.role_code_enum), false)
  INTO v_actor_is_super, v_actor_is_college
  FROM public.user_roles ur
  WHERE ur.user_id = p_actor_user_id;

  IF NOT v_actor_is_super AND NOT v_actor_is_college THEN
    RAISE EXCEPTION 'Only Super Admin or College Admin may provision users.'
      USING ERRCODE = '42501';
  END IF;

  IF p_roles IS NULL OR coalesce(array_length(p_roles, 1), 0) = 0 THEN
    RAISE EXCEPTION 'At least one role is required.'
      USING ERRCODE = '22023';
  END IF;

  v_roles_enum := ARRAY[]::public.role_code_enum[];
  FOREACH v_role_text IN ARRAY p_roles
  LOOP
    IF v_role_text NOT IN (
      'SUPER_ADMIN',
      'COLLEGE_ADMIN',
      'ACADEMIC_COORDINATOR',
      'SUBJECT_INCHARGE',
      'FACULTY'
    ) THEN
      RAISE EXCEPTION 'Invalid role code supplied.'
        USING ERRCODE = '22023';
    END IF;
    v_roles_enum := array_append(v_roles_enum, v_role_text::public.role_code_enum);
  END LOOP;

  SELECT coalesce(array_agg(DISTINCT r), ARRAY[]::public.role_code_enum[])
  INTO v_roles_enum
  FROM unnest(v_roles_enum) AS r;

  v_course_count := coalesce(array_length(p_course_ids, 1), 0);

  -- Enforce strict creation matrix:
  -- SUPER_ADMIN -> ONLY COLLEGE_ADMIN (with exactly 1 course)
  -- COLLEGE_ADMIN -> ONLY ACADEMIC_COORDINATOR, SUBJECT_INCHARGE, FACULTY in own courses
  IF v_actor_is_super THEN
    IF array_length(v_roles_enum, 1) <> 1
       OR v_roles_enum[1] <> 'COLLEGE_ADMIN'::public.role_code_enum THEN
      RAISE EXCEPTION 'You do not have permission to assign the requested role.'
        USING ERRCODE = '42501';
    END IF;

    IF v_course_count <> 1 THEN
      RAISE EXCEPTION 'A College Admin must be assigned to exactly one course.'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    IF 'SUPER_ADMIN'::public.role_code_enum = ANY(v_roles_enum)
       OR 'COLLEGE_ADMIN'::public.role_code_enum = ANY(v_roles_enum) THEN
      RAISE EXCEPTION 'You do not have permission to assign the requested role.'
        USING ERRCODE = '42501';
    END IF;

    IF v_course_count = 0 THEN
      RAISE EXCEPTION 'At least one course scope is required.'
        USING ERRCODE = '22023';
    END IF;

    SELECT coalesce(array_agg(DISTINCT uds.course_id), ARRAY[]::UUID[])
    INTO v_actor_courses
    FROM public.user_data_scopes uds
    WHERE uds.user_id = p_actor_user_id
      AND uds.is_active = true
      AND uds.scope_type = 'course'
      AND uds.course_id IS NOT NULL
      AND uds.valid_from <= CURRENT_DATE
      AND (uds.valid_to IS NULL OR uds.valid_to >= CURRENT_DATE);

    FOREACH v_course_id IN ARRAY p_course_ids
    LOOP
      IF NOT (v_course_id = ANY(v_actor_courses)) THEN
        RAISE EXCEPTION 'College Admins may only provision users inside their own courses.'
          USING ERRCODE = '42501';
      END IF;
    END LOOP;
  END IF;

  IF p_college_id IS NOT NULL THEN
    v_college_id := p_college_id;
  END IF;

  IF v_college_id IS NULL THEN
    SELECT c.id INTO v_college_id
    FROM public.colleges c
    WHERE c.is_active = true
    ORDER BY c.created_at
    LIMIT 1;
  END IF;

  v_email_norm := lower(btrim(coalesce(p_email, '')));
  IF v_email_norm = '' OR position('@' IN v_email_norm) = 0 THEN
    RAISE EXCEPTION 'A valid email address is required.'
      USING ERRCODE = '22023';
  END IF;

  v_phone_norm := nullif(btrim(coalesce(p_phone, '')), '');

  -- Generic uniqueness check without revealing which field collided
  IF EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_user_id
       OR lower(p.email) = v_email_norm
       OR (v_phone_norm IS NOT NULL AND p.phone = v_phone_norm)
  ) THEN
    RAISE EXCEPTION 'Account already exists.'
      USING ERRCODE = '23505';
  END IF;

  -- Build deterministic unique username matching ^[a-z0-9._-]+$ from email local part
  v_base_username := regexp_replace(
    lower(split_part(v_email_norm, '@', 1)),
    '[^a-z0-9._-]',
    '',
    'g'
  );
  IF v_base_username = '' THEN
    v_base_username := 'user';
  END IF;
  v_base_username := left(v_base_username, 70);

  IF p_username IS NOT NULL
     AND lower(btrim(p_username)) ~ '^[a-z0-9._-]+$'
     AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.username = lower(btrim(p_username))) THEN
    v_username := lower(btrim(p_username));
  ELSE
    v_username := v_base_username;
    WHILE EXISTS (SELECT 1 FROM public.profiles p WHERE p.username = v_username) LOOP
      v_suffix := v_suffix + 1;
      v_username := left(v_base_username, 68) || v_suffix::text;
    END LOOP;
  END IF;

  INSERT INTO public.profiles (
    id,
    college_id,
    username,
    email,
    phone,
    full_name,
    employee_code,
    designation,
    department,
    account_status,
    must_change_password,
    created_via,
    activation_expires_at
  ) VALUES (
    p_user_id,
    v_college_id,
    v_username,
    v_email_norm,
    v_phone_norm,
    btrim(p_full_name),
    coalesce(btrim(p_employee_code), ''),
    coalesce(btrim(p_designation), ''),
    coalesce(btrim(p_department), ''),
    'invited'::public.account_status_enum,
    true,
    'ADMIN'::public.created_via_enum,
    p_activation_expires_at
  );

  INSERT INTO public.user_roles (user_id, role_code, assigned_by)
  SELECT p_user_id, r, p_actor_user_id
  FROM unnest(v_roles_enum) AS r
  ON CONFLICT (user_id, role_code) DO NOTHING;

  IF v_course_count > 0 THEN
    INSERT INTO public.user_data_scopes (
      user_id,
      scope_type,
      course_id,
      scope_label,
      access_level,
      is_active
    )
    SELECT
      p_user_id,
      'course'::public.scope_type_enum,
      c.id,
      c.course_name,
      'WRITE'::public.access_level_enum,
      true
    FROM public.courses c
    WHERE c.id = ANY(p_course_ids)
    ON CONFLICT (user_id, course_id) WHERE scope_type = 'course' DO NOTHING;
  END IF;

  RETURN p_user_id;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'Account already exists.'
      USING ERRCODE = '23505';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_provision_user(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], UUID[], TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_provision_user(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], UUID[], TIMESTAMPTZ) TO service_role;
