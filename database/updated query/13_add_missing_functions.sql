-- ============================================================================
-- 13_add_missing_functions.sql
-- KLE College Result Analysis System
-- Adds missing RPC and authorization helper functions using the existing
-- helper names (can_access_course, get_my_course_ids, has_role,
-- has_permission, is_active_user, is_super_admin, is_assigned_to_offering).
--
-- Non-destructive: does not drop tables or delete data.
-- Runs as one atomic transaction. Run the entire file with nothing selected.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Admin-level course scope helper (distinct from faculty assignments)
-- ----------------------------------------------------------------------------
-- Returns course IDs for which the active caller holds an administrative role
-- (SUPER_ADMIN -> all courses; COLLEGE_ADMIN or ACADEMIC_COORDINATOR -> active
-- course-level rows in public.user_data_scopes). Faculty/Subject In-charge
-- never receive admin course IDs even if an erroneous scope row exists.
CREATE OR REPLACE FUNCTION public.get_my_admin_course_ids()
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN public.is_super_admin() THEN (
      SELECT coalesce(array_agg(c.id), ARRAY[]::UUID[])
      FROM public.courses c
    )
    WHEN public.is_active_user() AND (
      public.has_role('COLLEGE_ADMIN'::public.role_code_enum)
      OR public.has_role('ACADEMIC_COORDINATOR'::public.role_code_enum)
    ) THEN (
      SELECT coalesce(array_agg(DISTINCT uds.course_id), ARRAY[]::UUID[])
      FROM public.user_data_scopes uds
      WHERE uds.user_id = auth.uid()
        AND uds.is_active = true
        AND uds.scope_type = 'course'
        AND uds.course_id IS NOT NULL
        AND uds.valid_from <= CURRENT_DATE
        AND (uds.valid_to IS NULL OR uds.valid_to >= CURRENT_DATE)
    )
    ELSE ARRAY[]::UUID[]
  END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Profile visibility helper
-- ----------------------------------------------------------------------------
-- Rules:
-- - Caller can always view their own profile.
-- - SUPER_ADMIN can view all profiles.
-- - Active COLLEGE_ADMIN / ACADEMIC_COORDINATOR can view users whose active
--   course scopes or active offering assignments overlap the caller's admin
--   courses, EXCEPT users holding SUPER_ADMIN or COLLEGE_ADMIN roles.
CREATE OR REPLACE FUNCTION public.can_view_profile(p_target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR p_target_user_id IS NULL THEN false
    WHEN p_target_user_id = auth.uid() THEN true
    WHEN public.is_super_admin() THEN true
    WHEN public.is_active_user() AND (
      public.has_role('COLLEGE_ADMIN'::public.role_code_enum)
      OR public.has_role('ACADEMIC_COORDINATOR'::public.role_code_enum)
    ) THEN (
      NOT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = p_target_user_id
          AND ur.role_code IN (
            'SUPER_ADMIN'::public.role_code_enum,
            'COLLEGE_ADMIN'::public.role_code_enum
          )
      )
      AND (
        EXISTS (
          SELECT 1
          FROM public.user_data_scopes uds
          WHERE uds.user_id = p_target_user_id
            AND uds.is_active = true
            AND uds.scope_type = 'course'
            AND uds.course_id = ANY(public.get_my_admin_course_ids())
            AND uds.valid_from <= CURRENT_DATE
            AND (uds.valid_to IS NULL OR uds.valid_to >= CURRENT_DATE)
        )
        OR EXISTS (
          SELECT 1
          FROM public.faculty_offering_assignments foa
          JOIN public.academic_offerings ao ON ao.id = foa.offering_id
          WHERE foa.faculty_user_id = p_target_user_id
            AND foa.is_active = true
            AND ao.course_id = ANY(public.get_my_admin_course_ids())
            AND foa.valid_from <= CURRENT_DATE
            AND (foa.valid_to IS NULL OR foa.valid_to >= CURRENT_DATE)
        )
      )
    )
    ELSE false
  END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Student promotion RPC (append-only enrolments in current academic year)
-- ----------------------------------------------------------------------------
-- Note: The live permission code in public.permissions is 'STUDENT_PROMOTE'
-- (singular). Requires STUDENT_PROMOTE and admin scope over the target course.
-- Inserts NEW rows in public.student_enrolments referencing the source row via
-- promoted_from_enrolment_id, skips already-enrolled students in the current
-- academic year, never mutates prior enrolment rows, and returns the count.
CREATE OR REPLACE FUNCTION public.promote_students(
  p_enrolment_ids      UUID[],
  p_target_semester_id UUID,
  p_target_division_id UUID,
  p_is_repeater        BOOLEAN DEFAULT false
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target_course_id  UUID;
  v_college_id        UUID;
  v_current_year_id   UUID;
  v_enrolment_id      UUID;
  v_src               RECORD;
  v_promoted_count    INTEGER := 0;
  v_inserted_id       UUID;
BEGIN
  IF NOT public.is_active_user() OR NOT public.has_permission('STUDENT_PROMOTE') THEN
    RAISE EXCEPTION 'You do not have permission to promote students.'
      USING ERRCODE = '42501';
  END IF;

  IF p_enrolment_ids IS NULL OR coalesce(array_length(p_enrolment_ids, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  SELECT s.course_id, c.college_id
  INTO v_target_course_id, v_college_id
  FROM public.semesters s
  JOIN public.divisions d ON d.semester_id = s.id AND d.id = p_target_division_id
  JOIN public.courses c ON c.id = s.course_id
  WHERE s.id = p_target_semester_id
    AND d.course_id = s.course_id;

  IF v_target_course_id IS NULL THEN
    RAISE EXCEPTION 'Target semester and division do not match a valid course.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    public.is_super_admin()
    OR v_target_course_id = ANY(public.get_my_admin_course_ids())
  ) THEN
    RAISE EXCEPTION 'You do not have administrative access to the target course.'
      USING ERRCODE = '42501';
  END IF;

  SELECT ay.id
  INTO v_current_year_id
  FROM public.academic_years ay
  WHERE ay.college_id = v_college_id
    AND ay.is_current = true
  LIMIT 1;

  IF v_current_year_id IS NULL THEN
    RAISE EXCEPTION 'No current academic year is configured for this college.'
      USING ERRCODE = '55000';
  END IF;

  FOREACH v_enrolment_id IN ARRAY p_enrolment_ids
  LOOP
    SELECT se.*
    INTO v_src
    FROM public.student_enrolments se
    WHERE se.id = v_enrolment_id;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    IF v_src.course_id <> v_target_course_id THEN
      RAISE EXCEPTION 'Source enrolment belongs to a different course than the target.'
        USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.student_enrolments existing
      WHERE existing.student_id = v_src.student_id
        AND existing.academic_year_id = v_current_year_id
    ) THEN
      CONTINUE;
    END IF;

    v_inserted_id := NULL;
    INSERT INTO public.student_enrolments (
      student_id,
      academic_year_id,
      course_id,
      semester_id,
      division_id,
      roll_number,
      enrolment_status,
      admission_type,
      promoted_from_enrolment_id,
      is_repeater
    ) VALUES (
      v_src.student_id,
      v_current_year_id,
      v_target_course_id,
      p_target_semester_id,
      p_target_division_id,
      v_src.roll_number,
      CASE
        WHEN coalesce(p_is_repeater, false) THEN 'REPEATED'::public.enrolment_status_enum
        ELSE 'ACTIVE'::public.enrolment_status_enum
      END,
      v_src.admission_type,
      v_src.id,
      coalesce(p_is_repeater, false)
    )
    ON CONFLICT (student_id, academic_year_id) DO NOTHING
    RETURNING id INTO v_inserted_id;

    IF v_inserted_id IS NOT NULL THEN
      v_promoted_count := v_promoted_count + 1;
    END IF;
  END LOOP;

  RETURN v_promoted_count;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Server-only user provisioning RPC (called by admin-create-user Edge Fn)
-- ----------------------------------------------------------------------------
-- Parameter names match supabase/functions/admin-create-user/handler.ts.
-- Restricted strictly to service_role. Enforces creation matrix, username
-- format and uniqueness, single-course rule for COLLEGE_ADMIN targets, and
-- generic duplicate-account error messages.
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

  IF 'COLLEGE_ADMIN'::public.role_code_enum = ANY(v_roles_enum) AND v_course_count <> 1 THEN
    RAISE EXCEPTION 'A College Admin must be assigned to exactly one course.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT v_actor_is_super THEN
    IF 'SUPER_ADMIN'::public.role_code_enum = ANY(v_roles_enum)
       OR 'COLLEGE_ADMIN'::public.role_code_enum = ANY(v_roles_enum) THEN
      RAISE EXCEPTION 'College Admins may only provision Coordinator, Subject In-charge, or Faculty accounts.'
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

-- ----------------------------------------------------------------------------
-- 5. Server-only fixed-window rate limiter RPC
-- ----------------------------------------------------------------------------
-- Parameter names and return columns match supabase/functions/_shared/rateLimit.ts.
CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_bucket_key     TEXT,
  p_max_count      INTEGER,
  p_window_seconds INTEGER
)
RETURNS TABLE (
  allowed             BOOLEAN,
  remaining           INTEGER,
  retry_after_seconds INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_jwt_role     TEXT := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
  v_now          TIMESTAMPTZ := now();
  v_hit_count    INTEGER;
  v_window_start TIMESTAMPTZ;
  v_window_end   TIMESTAMPTZ;
BEGIN
  IF v_jwt_role <> 'service_role' AND current_user NOT IN ('postgres', 'service_role') THEN
    RAISE EXCEPTION 'This operation is restricted to service_role.'
      USING ERRCODE = '42501';
  END IF;

  IF p_bucket_key IS NULL OR btrim(p_bucket_key) = '' THEN
    RAISE EXCEPTION 'Rate limit bucket key is required.'
      USING ERRCODE = '22023';
  END IF;
  IF p_max_count IS NULL OR p_max_count < 1 OR p_window_seconds IS NULL OR p_window_seconds < 1 THEN
    RAISE EXCEPTION 'Rate limit max count and window must be positive integers.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.rate_limits AS rl (bucket_key, hit_count, window_start, updated_at)
  VALUES (left(btrim(p_bucket_key), 200), 1, v_now, v_now)
  ON CONFLICT (bucket_key) DO UPDATE SET
    hit_count = CASE
      WHEN rl.window_start + make_interval(secs => p_window_seconds) <= v_now THEN 1
      ELSE rl.hit_count + 1
    END,
    window_start = CASE
      WHEN rl.window_start + make_interval(secs => p_window_seconds) <= v_now THEN v_now
      ELSE rl.window_start
    END,
    updated_at = v_now
  RETURNING rl.hit_count, rl.window_start
  INTO v_hit_count, v_window_start;

  v_window_end := v_window_start + make_interval(secs => p_window_seconds);

  allowed := v_hit_count <= p_max_count;
  remaining := GREATEST(0, p_max_count - v_hit_count);
  retry_after_seconds := GREATEST(1, ceil(EXTRACT(EPOCH FROM (v_window_end - v_now)))::INTEGER);
  RETURN NEXT;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Result analytics RPCs (SECURITY INVOKER — respects caller RLS)
-- ----------------------------------------------------------------------------
-- Only approved marks are included. MAKEUP exams are excluded unless
-- p_include_makeup = true. pass_pct is NULL when appeared = 0. All aggregates
-- are recomputed from raw sums/counts (never averaged percentages).
CREATE OR REPLACE FUNCTION public.get_result_summary(
  p_group_by         TEXT    DEFAULT 'overall',
  p_academic_year_id UUID    DEFAULT NULL,
  p_course_id        UUID    DEFAULT NULL,
  p_semester_id      UUID    DEFAULT NULL,
  p_division_id      UUID    DEFAULT NULL,
  p_subject_id       UUID    DEFAULT NULL,
  p_exam_id          UUID    DEFAULT NULL,
  p_include_makeup   BOOLEAN DEFAULT false
)
RETURNS TABLE (
  group_id       UUID,
  group_label    TEXT,
  total_entries  BIGINT,
  appeared       BIGINT,
  passed         BIGINT,
  failed         BIGINT,
  absent         BIGINT,
  withheld       BIGINT,
  exempt         BIGINT,
  pass_pct       NUMERIC(6,2),
  total_obtained NUMERIC(14,2),
  total_max      NUMERIC(14,2),
  avg_pct        NUMERIC(6,2)
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_group TEXT := lower(btrim(coalesce(p_group_by, 'overall')));
BEGIN
  IF v_group NOT IN ('overall', 'course', 'semester', 'division', 'subject', 'exam', 'year') THEN
    RAISE EXCEPTION 'Invalid group_by value: %. Allowed: overall, course, semester, division, subject, exam, year.', p_group_by
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      ao.academic_year_id,
      ay.year_label,
      ao.course_id,
      c.course_name,
      ao.semester_id,
      s.semester_name,
      ao.division_id,
      d.division_name,
      ao.subject_id,
      subj.subject_name,
      ac.exam_id,
      ei.exam_name,
      me.attendance_status,
      me.result_status,
      me.marks_obtained,
      ac.max_marks
    FROM public.marks_entries me
    JOIN public.assessment_configs ac ON ac.id = me.assessment_config_id
    JOIN public.academic_offerings ao ON ao.id = ac.offering_id
    JOIN public.marks_submissions ms
      ON ms.offering_id = ao.id
     AND ms.exam_id = ac.exam_id
     AND ms.status = 'approved'::public.submission_status_enum
    JOIN public.exam_instances ei ON ei.id = ac.exam_id
    JOIN public.exam_types et ON et.id = ei.exam_type_id
    JOIN public.academic_years ay ON ay.id = ao.academic_year_id
    JOIN public.courses c ON c.id = ao.course_id
    JOIN public.semesters s ON s.id = ao.semester_id
    JOIN public.divisions d ON d.id = ao.division_id
    JOIN public.subjects subj ON subj.id = ao.subject_id
    WHERE (p_include_makeup OR et.category <> 'MAKEUP'::public.exam_category_enum)
      AND (p_academic_year_id IS NULL OR ao.academic_year_id = p_academic_year_id)
      AND (p_course_id IS NULL OR ao.course_id = p_course_id)
      AND (p_semester_id IS NULL OR ao.semester_id = p_semester_id)
      AND (p_division_id IS NULL OR ao.division_id = p_division_id)
      AND (p_subject_id IS NULL OR ao.subject_id = p_subject_id)
      AND (p_exam_id IS NULL OR ac.exam_id = p_exam_id)
  ),
  grouped AS (
    SELECT
      CASE v_group
        WHEN 'course'   THEN b.course_id
        WHEN 'semester' THEN b.semester_id
        WHEN 'division' THEN b.division_id
        WHEN 'subject'  THEN b.subject_id
        WHEN 'exam'     THEN b.exam_id
        WHEN 'year'     THEN b.academic_year_id
        ELSE NULL::UUID
      END AS g_id,
      CASE v_group
        WHEN 'course'   THEN b.course_name::TEXT
        WHEN 'semester' THEN b.semester_name::TEXT
        WHEN 'division' THEN b.division_name::TEXT
        WHEN 'subject'  THEN b.subject_name::TEXT
        WHEN 'exam'     THEN b.exam_name::TEXT
        WHEN 'year'     THEN b.year_label::TEXT
        ELSE 'Overall'
      END AS g_label,
      count(*)::BIGINT AS cnt_total,
      count(*) FILTER (
        WHERE b.attendance_status = 'present'::public.attendance_status_enum
          AND b.marks_obtained IS NOT NULL
      )::BIGINT AS cnt_appeared,
      count(*) FILTER (WHERE b.result_status = 'PASS'::public.result_status_enum)::BIGINT AS cnt_passed,
      count(*) FILTER (WHERE b.result_status = 'FAIL'::public.result_status_enum)::BIGINT AS cnt_failed,
      count(*) FILTER (WHERE b.attendance_status = 'absent'::public.attendance_status_enum)::BIGINT AS cnt_absent,
      count(*) FILTER (WHERE b.attendance_status = 'withheld'::public.attendance_status_enum)::BIGINT AS cnt_withheld,
      count(*) FILTER (
        WHERE b.attendance_status IN (
          'exempt'::public.attendance_status_enum,
          'not_applicable'::public.attendance_status_enum
        )
      )::BIGINT AS cnt_exempt,
      coalesce(sum(b.marks_obtained) FILTER (
        WHERE b.attendance_status = 'present'::public.attendance_status_enum
          AND b.marks_obtained IS NOT NULL
      ), 0)::NUMERIC(14,2) AS sum_obtained,
      coalesce(sum(b.max_marks) FILTER (
        WHERE b.attendance_status = 'present'::public.attendance_status_enum
          AND b.marks_obtained IS NOT NULL
      ), 0)::NUMERIC(14,2) AS sum_max
    FROM base b
    GROUP BY g_id, g_label
  )
  SELECT
    g.g_id AS group_id,
    g.g_label AS group_label,
    g.cnt_total AS total_entries,
    g.cnt_appeared AS appeared,
    g.cnt_passed AS passed,
    g.cnt_failed AS failed,
    g.cnt_absent AS absent,
    g.cnt_withheld AS withheld,
    g.cnt_exempt AS exempt,
    CASE
      WHEN g.cnt_appeared = 0 THEN NULL::NUMERIC(6,2)
      ELSE round((g.cnt_passed::NUMERIC / g.cnt_appeared::NUMERIC) * 100.0, 2)::NUMERIC(6,2)
    END AS pass_pct,
    g.sum_obtained AS total_obtained,
    g.sum_max AS total_max,
    CASE
      WHEN g.sum_max = 0 THEN NULL::NUMERIC(6,2)
      ELSE round((g.sum_obtained / g.sum_max) * 100.0, 2)::NUMERIC(6,2)
    END AS avg_pct
  FROM grouped g
  ORDER BY g.g_label ASC;
END;
$$;

-- Top performers (SECURITY INVOKER, approved marks only, excludes MAKEUP unless
-- asked, requires a complete subject set for the selected cohort, ties broken
-- deterministically by student name and USN).
CREATE OR REPLACE FUNCTION public.get_top_performers(
  p_academic_year_id UUID,
  p_course_id        UUID,
  p_semester_id      UUID    DEFAULT NULL,
  p_division_id      UUID    DEFAULT NULL,
  p_exam_id          UUID    DEFAULT NULL,
  p_limit            INTEGER DEFAULT 10,
  p_include_makeup   BOOLEAN DEFAULT false
)
RETURNS TABLE (
  rank_position  BIGINT,
  student_id     UUID,
  usn            TEXT,
  student_name   TEXT,
  semester_id    UUID,
  division_id    UUID,
  subject_count  BIGINT,
  total_obtained NUMERIC(14,2),
  total_max      NUMERIC(14,2),
  percentage     NUMERIC(6,2)
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH expected_configs AS (
    SELECT
      ao.semester_id,
      ao.division_id,
      count(ac.id)::BIGINT AS expected_count
    FROM public.academic_offerings ao
    JOIN public.assessment_configs ac ON ac.offering_id = ao.id AND ac.is_active = true
    JOIN public.marks_submissions ms
      ON ms.offering_id = ao.id
     AND ms.exam_id = ac.exam_id
     AND ms.status = 'approved'::public.submission_status_enum
    JOIN public.exam_instances ei ON ei.id = ac.exam_id
    JOIN public.exam_types et ON et.id = ei.exam_type_id
    WHERE ao.academic_year_id = p_academic_year_id
      AND ao.course_id = p_course_id
      AND (p_semester_id IS NULL OR ao.semester_id = p_semester_id)
      AND (p_division_id IS NULL OR ao.division_id = p_division_id)
      AND (p_exam_id IS NULL OR ac.exam_id = p_exam_id)
      AND (p_include_makeup OR et.category <> 'MAKEUP'::public.exam_category_enum)
    GROUP BY ao.semester_id, ao.division_id
  ),
  student_totals AS (
    SELECT
      st.id AS student_id,
      st.university_register_number::TEXT AS usn,
      st.full_name::TEXT AS student_name,
      se.semester_id,
      se.division_id,
      count(me.id)::BIGINT AS present_count,
      ec.expected_count,
      sum(me.marks_obtained)::NUMERIC(14,2) AS sum_obtained,
      sum(ac.max_marks)::NUMERIC(14,2) AS sum_max
    FROM public.student_enrolments se
    JOIN public.students st ON st.id = se.student_id
    JOIN expected_configs ec
      ON ec.semester_id = se.semester_id
     AND ec.division_id = se.division_id
    JOIN public.academic_offerings ao
      ON ao.academic_year_id = se.academic_year_id
     AND ao.course_id = se.course_id
     AND ao.semester_id = se.semester_id
     AND ao.division_id = se.division_id
    JOIN public.assessment_configs ac ON ac.offering_id = ao.id AND ac.is_active = true
    JOIN public.marks_submissions ms
      ON ms.offering_id = ao.id
     AND ms.exam_id = ac.exam_id
     AND ms.status = 'approved'::public.submission_status_enum
    JOIN public.exam_instances ei ON ei.id = ac.exam_id
    JOIN public.exam_types et ON et.id = ei.exam_type_id
    JOIN public.marks_entries me
      ON me.enrolment_id = se.id
     AND me.assessment_config_id = ac.id
     AND me.attendance_status = 'present'::public.attendance_status_enum
     AND me.marks_obtained IS NOT NULL
    WHERE se.academic_year_id = p_academic_year_id
      AND se.course_id = p_course_id
      AND (p_semester_id IS NULL OR se.semester_id = p_semester_id)
      AND (p_division_id IS NULL OR se.division_id = p_division_id)
      AND (p_exam_id IS NULL OR ac.exam_id = p_exam_id)
      AND (p_include_makeup OR et.category <> 'MAKEUP'::public.exam_category_enum)
    GROUP BY st.id, st.university_register_number, st.full_name, se.semester_id, se.division_id, ec.expected_count
    HAVING ec.expected_count > 0
       AND count(me.id) = ec.expected_count
       AND sum(ac.max_marks) > 0
  ),
  ranked AS (
    SELECT
      dense_rank() OVER (
        ORDER BY round((t.sum_obtained / t.sum_max) * 100.0, 2) DESC,
                 t.sum_obtained DESC
      )::BIGINT AS rank_position,
      t.student_id,
      t.usn,
      t.student_name,
      t.semester_id,
      t.division_id,
      t.present_count AS subject_count,
      t.sum_obtained AS total_obtained,
      t.sum_max AS total_max,
      round((t.sum_obtained / t.sum_max) * 100.0, 2)::NUMERIC(6,2) AS percentage
    FROM student_totals t
  )
  SELECT *
  FROM ranked
  ORDER BY percentage DESC, total_obtained DESC, student_name ASC, usn ASC
  LIMIT GREATEST(1, least(coalesce(p_limit, 10), 100));
$$;

-- ----------------------------------------------------------------------------
-- 7. Ensure v_course_result_summary uses security_invoker = true
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_course_result_summary
WITH (security_invoker = true) AS
SELECT
  ao.academic_year_id,
  ao.course_id,
  c.course_code,
  c.course_name,
  ao.semester_id,
  ao.division_id,
  ao.subject_id,
  ac.exam_id,
  count(se.id) AS total_students,
  count(me.id) FILTER (
    WHERE me.attendance_status = 'present'::public.attendance_status_enum
      AND me.marks_obtained IS NOT NULL
  ) AS appeared,
  count(me.id) FILTER (WHERE me.result_status = 'PASS'::public.result_status_enum) AS passed,
  count(me.id) FILTER (WHERE me.result_status = 'FAIL'::public.result_status_enum) AS failed,
  count(me.id) FILTER (WHERE me.attendance_status = 'absent'::public.attendance_status_enum) AS absent,
  count(me.id) FILTER (WHERE me.attendance_status = 'withheld'::public.attendance_status_enum) AS withheld,
  count(me.id) FILTER (
    WHERE me.attendance_status IN (
      'exempt'::public.attendance_status_enum,
      'not_applicable'::public.attendance_status_enum
    )
  ) AS exempt,
  round(avg(me.marks_obtained) FILTER (
    WHERE me.attendance_status = 'present'::public.attendance_status_enum
      AND me.marks_obtained IS NOT NULL
  ), 2) AS avg_marks
FROM public.academic_offerings ao
JOIN public.courses c ON c.id = ao.course_id
LEFT JOIN public.assessment_configs ac ON ac.offering_id = ao.id
LEFT JOIN public.student_enrolments se
  ON se.academic_year_id = ao.academic_year_id
 AND se.course_id = ao.course_id
 AND se.semester_id = ao.semester_id
 AND se.division_id = ao.division_id
LEFT JOIN public.marks_entries me
  ON me.enrolment_id = se.id
 AND me.assessment_config_id = ac.id
GROUP BY
  ao.academic_year_id,
  ao.course_id,
  c.course_code,
  c.course_name,
  ao.semester_id,
  ao.division_id,
  ao.subject_id,
  ac.exam_id;

-- ----------------------------------------------------------------------------
-- 8. Explicit function execution privileges
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.get_my_admin_course_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_view_profile(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.promote_students(UUID[], UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_provision_user(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], UUID[], TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_result_summary(TEXT, UUID, UUID, UUID, UUID, UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_top_performers(UUID, UUID, UUID, UUID, UUID, INTEGER, BOOLEAN) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_my_admin_course_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_view_profile(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.promote_students(UUID[], UUID, UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_provision_user(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], UUID[], TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_result_summary(TEXT, UUID, UUID, UUID, UUID, UUID, UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_top_performers(UUID, UUID, UUID, UUID, UUID, INTEGER, BOOLEAN) TO authenticated, service_role;

COMMIT;
