-- ============================================================================
-- KLE College Result Analysis System — Allow Course-Scoped Faculty Import
-- File: database/updated query/27_allow_faculty_course_scope_import.sql
--
-- PURPOSE:
--   Updates public.create_import_batch(JSONB, TEXT) so that active FACULTY /
--   SUBJECT_INCHARGE / ACADEMIC_COORDINATOR users with MARKS_IMPORT permission
--   who are assigned to the course in user_data_scopes (via get_my_course_ids())
--   can import marks for their assigned course even before individual
--   faculty_offering_assignments rows exist.
--
-- SAFE TO RE-RUN: Yes (idempotent CREATE OR REPLACE FUNCTION).
-- DANGEROUS: No.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_import_batch(
  p_context   JSONB,
  p_file_hash TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_actor_name TEXT;
  v_course_id  UUID;
  v_year_id    UUID;
  v_sem_id     UUID;
  v_div_id     UUID;
  v_exam_id    UUID;
  v_file_name  TEXT;
  v_batch_id   UUID;
  v_is_admin   BOOLEAN := false;
  v_is_fac     BOOLEAN := false;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'An active session is required.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_super_admin() OR public.has_permission('MARKS_IMPORT')) THEN
    RAISE EXCEPTION 'You do not have permission to import marks.'
      USING ERRCODE = '42501';
  END IF;

  v_course_id := nullif(btrim(coalesce(p_context->>'course_id', '')), '')::UUID;
  v_year_id   := nullif(btrim(coalesce(p_context->>'academic_year_id', '')), '')::UUID;
  v_sem_id    := nullif(btrim(coalesce(p_context->>'semester_id', '')), '')::UUID;
  v_div_id    := nullif(btrim(coalesce(p_context->>'division_id', '')), '')::UUID;
  v_exam_id   := nullif(btrim(coalesce(p_context->>'exam_id', '')), '')::UUID;
  v_file_name := left(coalesce(nullif(btrim(p_context->>'file_name'), ''), 'marks-import.xlsx'), 260);

  IF v_course_id IS NULL OR v_year_id IS NULL OR v_sem_id IS NULL OR v_exam_id IS NULL THEN
    RAISE EXCEPTION 'context must include academic_year_id, course_id, semester_id, and exam_id.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.exam_instances ei
    WHERE ei.id = v_exam_id
      AND ei.course_id = v_course_id
      AND ei.academic_year_id = v_year_id
  ) THEN
    RAISE EXCEPTION 'Exam instance does not match the specified course and academic year.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_super_admin() THEN
    v_is_admin := (
      public.has_role('COLLEGE_ADMIN'::public.role_code_enum)
      OR public.has_role('ACADEMIC_COORDINATOR'::public.role_code_enum)
    ) AND v_course_id = ANY(public.get_my_admin_course_ids());

    SELECT (
      v_course_id = ANY(public.get_my_course_ids())
      OR EXISTS (
        SELECT 1
        FROM public.faculty_offering_assignments foa
        JOIN public.academic_offerings ao ON ao.id = foa.offering_id
        WHERE foa.faculty_user_id = v_uid
          AND foa.is_faculty = true
          AND foa.is_active = true
          AND foa.valid_from <= CURRENT_DATE
          AND (foa.valid_to IS NULL OR foa.valid_to >= CURRENT_DATE)
          AND ao.academic_year_id = v_year_id
          AND ao.course_id = v_course_id
          AND ao.semester_id = v_sem_id
          AND (v_div_id IS NULL OR ao.division_id = v_div_id)
      )
    ) INTO v_is_fac;

    IF NOT v_is_admin AND NOT v_is_fac THEN
      RAISE EXCEPTION 'You do not have access to import marks for this scope.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT p.full_name INTO v_actor_name
  FROM public.profiles p
  WHERE p.id = v_uid;

  INSERT INTO public.import_batches (
    file_name,
    academic_year_id,
    course_id,
    semester_id,
    division_id,
    status,
    context,
    file_hash,
    staged_at,
    expires_at,
    imported_by,
    imported_by_name
  ) VALUES (
    v_file_name,
    v_year_id,
    v_course_id,
    v_sem_id,
    v_div_id,
    'staged',
    coalesce(p_context, '{}'::jsonb),
    nullif(btrim(coalesce(p_file_hash, '')), ''),
    now(),
    now() + interval '24 hours',
    v_uid,
    coalesce(nullif(v_actor_name, ''), 'User')
  )
  RETURNING id INTO v_batch_id;

  RETURN v_batch_id;
END;
$$;
