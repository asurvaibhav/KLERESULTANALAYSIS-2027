-- ============================================================================
-- KLE College Result Analysis System — Faculty Import -> Admin Approval Flow
-- File: database/updated query/30_faculty_import_submit_for_approval.sql
--
-- PURPOSE:
--   1. Allows active Faculty / Subject In-charge / Academic Coordinator users
--      scoped to a course (user_data_scopes via get_my_course_ids()) to stage
--      and commit mark sheets for their own course without NOT_ASSIGNED_OFFERING.
--   2. Automatically sets marks_submissions.status = 'submitted' when a Faculty
--      member commits an import, sending it straight to the College Admin's
--      Marks Review Queue for approval (never directly approved by Faculty).
--   3. Logs MARKS_SUBMITTED in audit_logs.
--   4. College Admin / Super Admin retains full approval control.
--
-- SAFE TO RE-RUN: Yes (idempotent CREATE OR REPLACE FUNCTION).
-- DANGEROUS: No (preserves all existing marks and students).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.stage_marks_import(
  p_batch_id UUID,
  p_rows     JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_batch         RECORD;
  v_exam_id       UUID;
  v_is_admin      BOOLEAN := false;
  v_row           JSONB;
  v_row_no        INTEGER;
  v_roll          TEXT;
  v_div_code      TEXT;
  v_row_div_id    UUID;
  v_stu_name      TEXT;
  v_spec_name     TEXT;
  v_spec_id       UUID;
  v_enr_id        UUID;
  v_enr_name      TEXT;
  v_dup_key       TEXT;
  v_seen_keys     TEXT[] := ARRAY[]::TEXT[];
  v_seen_enrs     UUID[] := ARRAY[]::UUID[];
  v_cells         JSONB;
  v_cell          JSONB;
  v_code_raw      TEXT;
  v_code_norm     TEXT;
  v_val_raw       TEXT;
  v_val_up        TEXT;
  v_sheet_max     NUMERIC;
  v_subj_id       UUID;
  v_subj_cat      public.subject_category_enum;
  v_cfg_max       NUMERIC;
  v_cfg_pass      NUMERIC;
  v_off_id        UUID;
  v_allow_dec     BOOLEAN;
  v_att           TEXT;
  v_marks         NUMERIC;
  v_status        TEXT;
  v_parsed        JSONB;
  v_issues        JSONB;
  v_statuses      TEXT[];
  v_total         NUMERIC;
  v_max_total     NUMERIC;
  v_pct           NUMERIC;
  v_overall       TEXT;
  v_sim           NUMERIC;
  v_sheet_total   NUMERIC;
  v_sheet_pct     NUMERIC;
  v_sheet_res     TEXT;
  v_rule_pct      NUMERIC := 50;
  v_total_rows    INTEGER := 0;
  v_valid_rows    INTEGER := 0;
  v_error_rows    INTEGER := 0;
  v_has_error     BOOLEAN;
  v_missing_rec   RECORD;
  v_missing_count INTEGER := 0;
  v_is_fac_off    BOOLEAN;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'An active session is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_batch
  FROM public.import_batches ib
  WHERE ib.id = p_batch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Import batch not found.'
      USING ERRCODE = '23503';
  END IF;

  IF v_batch.status NOT IN ('staged', 'validated') THEN
    RAISE EXCEPTION 'Import batch % is in status % and cannot be re-staged.', p_batch_id, v_batch.status
      USING ERRCODE = '55006';
  END IF;

  IF v_batch.expires_at < now() THEN
    RAISE EXCEPTION 'Import batch has expired. Create a new import batch.'
      USING ERRCODE = '55000';
  END IF;

  v_is_admin := public.has_role('COLLEGE_ADMIN'::public.role_code_enum)
    AND v_batch.course_id = ANY(public.get_my_admin_course_ids());

  IF NOT (public.is_super_admin() OR v_is_admin OR v_batch.imported_by = v_uid) THEN
    RAISE EXCEPTION 'You do not have access to stage rows for this batch.'
      USING ERRCODE = '42501';
  END IF;

  v_exam_id := nullif(btrim(coalesce(v_batch.context->>'exam_id', '')), '')::UUID;

  SELECT coalesce(er.pass_percent_per_subject, 50)
  INTO v_rule_pct
  FROM public.get_effective_result_rule(v_batch.course_id) er;
  v_rule_pct := coalesce(v_rule_pct, 50);

  DELETE FROM public.marks_import_rows WHERE import_batch_id = p_batch_id;
  DELETE FROM public.import_row_errors WHERE import_batch_id = p_batch_id;

  FOR v_row IN SELECT * FROM jsonb_array_elements(coalesce(p_rows, '[]'::jsonb))
  LOOP
    v_total_rows := v_total_rows + 1;
    v_row_no := coalesce(nullif(v_row->>'row_number', '')::INTEGER, v_total_rows);
    v_roll := upper(btrim(coalesce(v_row->>'roll_number', '')));
    v_div_code := upper(btrim(coalesce(v_row->>'division_code', '')));
    v_stu_name := btrim(coalesce(v_row->>'student_name', ''));
    v_spec_name := btrim(coalesce(v_row->>'specialisation_name', ''));
    v_sheet_total := CASE WHEN nullif(btrim(coalesce(v_row->>'sheet_total', '')), '') ~ '^-?\d+(\.\d+)?$' THEN (v_row->>'sheet_total')::NUMERIC ELSE NULL END;
    v_sheet_pct := CASE WHEN nullif(btrim(coalesce(v_row->>'sheet_percent', '')), '') ~ '^-?\d+(\.\d+)?$' THEN (v_row->>'sheet_percent')::NUMERIC ELSE NULL END;
    v_sheet_res := nullif(upper(btrim(coalesce(v_row->>'sheet_result', ''))), '');

    v_issues := '[]'::jsonb;
    v_parsed := '[]'::jsonb;
    v_statuses := ARRAY[]::TEXT[];
    v_total := 0;
    v_max_total := 0;
    v_has_error := false;
    v_enr_id := NULL;
    v_enr_name := NULL;
    v_spec_id := NULL;
    v_row_div_id := v_batch.division_id;

    -- Resolve division per row if supplied
    IF v_div_code <> '' THEN
      SELECT d.id INTO v_row_div_id
      FROM public.divisions d
      WHERE d.semester_id = v_batch.semester_id
        AND upper(d.division_code) = v_div_code
      LIMIT 1;

      IF v_row_div_id IS NULL THEN
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
          'level', 'error', 'code', 'UNKNOWN_DIVISION',
          'message', format('Division "%s" was not found in this semester.', v_div_code),
          'field', 'division_code'
        ));
        v_has_error := true;
      END IF;
    END IF;

    -- Duplicate check inside sheet
    v_dup_key := coalesce(v_row_div_id::TEXT, '') || '|' || v_roll;
    IF v_roll = '' THEN
      v_issues := v_issues || jsonb_build_array(jsonb_build_object(
        'level', 'error', 'code', 'MISSING_ROLL',
        'message', 'Roll number is required.',
        'field', 'roll_number'
      ));
      v_has_error := true;
    ELSIF v_dup_key = ANY(v_seen_keys) THEN
      v_issues := v_issues || jsonb_build_array(jsonb_build_object(
        'level', 'error', 'code', 'DUPLICATE_ROLL',
        'message', format('Duplicate roll number "%s" in sheet.', v_roll),
        'field', 'roll_number'
      ));
      v_has_error := true;
    ELSE
      v_seen_keys := array_append(v_seen_keys, v_dup_key);
    END IF;

    -- Resolve specialisation
    IF v_spec_name <> '' THEN
      SELECT sp.id INTO v_spec_id
      FROM public.specialisations sp
      WHERE sp.course_id = v_batch.course_id
        AND lower(btrim(sp.name)) = lower(v_spec_name)
      LIMIT 1;

      IF v_spec_id IS NULL THEN
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
          'level', 'warning', 'code', 'UNKNOWN_SPECIALISATION',
          'message', format('Specialisation "%s" was not found for this course.', v_spec_name),
          'field', 'specialisation_name'
        ));
      END IF;
    END IF;

    -- Match enrolment by roll number inside batch context
    IF v_roll <> '' AND v_row_div_id IS NOT NULL THEN
      DECLARE
        v_matched_spec_id UUID;
      BEGIN
        SELECT se.id, st.full_name, se.specialisation_id
        INTO v_enr_id, v_enr_name, v_matched_spec_id
        FROM public.student_enrolments se
        JOIN public.students st ON st.id = se.student_id
        WHERE se.academic_year_id = v_batch.academic_year_id
          AND se.course_id = v_batch.course_id
          AND se.semester_id = v_batch.semester_id
          AND se.division_id = v_row_div_id
          AND upper(btrim(se.roll_number)) = v_roll
        LIMIT 1;

        IF v_enr_id IS NOT NULL AND v_spec_id IS NULL THEN
          v_spec_id := v_matched_spec_id;
        END IF;
      END;

      IF v_enr_id IS NULL THEN
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
          'level', 'error', 'code', 'UNKNOWN_ROLL',
          'message', format('No student enrolment found for roll number "%s".', v_roll),
          'field', 'roll_number'
        ));
        v_has_error := true;
      ELSE
        v_seen_enrs := array_append(v_seen_enrs, v_enr_id);
        IF v_stu_name <> '' THEN
          v_sim := public.calc_name_similarity(v_stu_name, v_enr_name);
          IF v_sim < 0.5 THEN
            v_issues := v_issues || jsonb_build_array(jsonb_build_object(
              'level', 'warning', 'code', 'NAME_MISMATCH',
              'message', format('Sheet name "%s" differs from enrolled name "%s" (similarity %s).', v_stu_name, v_enr_name, round(v_sim, 2)),
              'field', 'student_name'
            ));
          END IF;
        END IF;
      END IF;
    END IF;

    -- Parse cells (accepts "cells", "subjects", or "parsed")
    v_cells := coalesce(v_row->'cells', v_row->'subjects', v_row->'parsed', '[]'::jsonb);

    FOR v_cell IN SELECT * FROM jsonb_array_elements(v_cells)
    LOOP
      v_code_raw := btrim(coalesce(v_cell->>'code', v_cell->>'subject_code', ''));
      v_code_norm := public.normalize_subject_alias(v_code_raw);
      v_val_raw := btrim(coalesce(v_cell->>'value', v_cell->>'marks', ''));
      v_val_up := upper(v_val_raw);
      v_sheet_max := CASE WHEN nullif(btrim(coalesce(v_cell->>'max_marks', v_cell->>'max', '')), '') ~ '^\d+(\.\d+)?$' THEN coalesce(v_cell->>'max_marks', v_cell->>'max')::NUMERIC ELSE NULL END;

      v_subj_id := NULL;
      v_subj_cat := NULL;
      v_off_id := NULL;
      v_cfg_max := NULL;
      v_cfg_pass := NULL;
      v_allow_dec := true;
      v_att := 'present';
      v_marks := NULL;

      -- Resolve subject by code/name or subject_aliases
      SELECT s.id, s.subject_category
      INTO v_subj_id, v_subj_cat
      FROM public.subjects s
      WHERE s.course_id = v_batch.course_id
        AND (
          public.normalize_subject_alias(s.subject_code) = v_code_norm
          OR public.normalize_subject_alias(s.subject_name) = v_code_norm
        )
      LIMIT 1;

      IF v_subj_id IS NULL THEN
        SELECT s.id, s.subject_category
        INTO v_subj_id, v_subj_cat
        FROM public.subject_aliases sa
        JOIN public.subjects s ON s.id = sa.subject_id
        WHERE sa.course_id = v_batch.course_id
          AND sa.alias_normalised = v_code_norm
        LIMIT 1;
      END IF;

      IF v_subj_id IS NULL THEN
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
          'level', 'error', 'code', 'UNKNOWN_SUBJECT',
          'message', format('Subject "%s" could not be matched in this course.', v_code_raw),
          'field', v_code_raw
        ));
        v_has_error := true;
        CONTINUE;
      END IF;

      -- Look up offering + config if present
      IF v_row_div_id IS NOT NULL AND v_exam_id IS NOT NULL THEN
        SELECT ao.id, ac.max_marks, ac.passing_marks, ac.allow_decimal
        INTO v_off_id, v_cfg_max, v_cfg_pass, v_allow_dec
        FROM public.academic_offerings ao
        LEFT JOIN public.assessment_configs ac
          ON ac.offering_id = ao.id
         AND ac.exam_id = v_exam_id
         AND ac.is_active = true
        WHERE ao.academic_year_id = v_batch.academic_year_id
          AND ao.course_id = v_batch.course_id
          AND ao.semester_id = v_batch.semester_id
          AND ao.division_id = v_row_div_id
          AND ao.subject_id = v_subj_id
        LIMIT 1;
      END IF;

      -- Faculty scope check: allow course-scoped faculty (own course) OR offering-assigned faculty
      IF NOT public.is_super_admin() AND NOT v_is_admin THEN
        IF v_batch.course_id = ANY(public.get_my_course_ids()) THEN
          v_is_fac_off := true;
        ELSIF v_off_id IS NOT NULL THEN
          SELECT EXISTS (
            SELECT 1
            FROM public.faculty_offering_assignments foa
            WHERE foa.faculty_user_id = v_uid
              AND foa.offering_id = v_off_id
              AND foa.is_faculty = true
              AND foa.is_active = true
              AND foa.valid_from <= CURRENT_DATE
              AND (foa.valid_to IS NULL OR foa.valid_to >= CURRENT_DATE)
          ) INTO v_is_fac_off;
        ELSE
          v_is_fac_off := false;
        END IF;

        IF NOT v_is_fac_off THEN
          v_issues := v_issues || jsonb_build_array(jsonb_build_object(
            'level', 'error', 'code', 'NOT_ASSIGNED_OFFERING',
            'message', format('You do not have access to import marks for offering "%s".', v_code_raw),
            'field', v_code_raw
          ));
          v_has_error := true;
        END IF;
      END IF;

      v_cfg_max := coalesce(v_cfg_max, v_sheet_max);
      v_cfg_pass := coalesce(v_cfg_pass, public.calc_default_passing_marks(v_cfg_max, v_rule_pct));

      -- Parse cell value
      IF v_val_raw = '' OR v_val_up = '-' OR v_val_up = 'NA' THEN
        v_att := 'present';
        v_marks := NULL;
      ELSIF v_val_up = 'AB' THEN
        v_att := 'absent';
        v_marks := NULL;
      ELSIF v_val_up = 'NE' THEN
        v_att := 'not_eligible';
        v_marks := NULL;
      ELSIF v_val_up = 'MPC' THEN
        v_att := 'malpractice';
        v_marks := NULL;
      ELSIF v_val_raw ~ '^-?\d+(\.\d+)?$' THEN
        v_att := 'present';
        v_marks := v_val_raw::NUMERIC;
        IF v_marks < 0 THEN
          v_issues := v_issues || jsonb_build_array(jsonb_build_object(
            'level', 'error', 'code', 'NEGATIVE_MARKS',
            'message', format('Negative marks (%s) are not allowed for %s.', v_marks, v_code_raw),
            'field', v_code_raw
          ));
          v_has_error := true;
        ELSIF mod(v_marks * 2, 1) <> 0 THEN
          v_issues := v_issues || jsonb_build_array(jsonb_build_object(
            'level', 'error', 'code', 'INVALID_DECIMAL_STEP',
            'message', format('Marks (%s) for %s must be in multiples of 0.5.', v_marks, v_code_raw),
            'field', v_code_raw
          ));
          v_has_error := true;
        ELSIF v_cfg_max IS NOT NULL AND v_marks > v_cfg_max THEN
          v_issues := v_issues || jsonb_build_array(jsonb_build_object(
            'level', 'error', 'code', 'ABOVE_MAX',
            'message', format('Marks (%s) for %s exceed maximum (%s).', v_marks, v_code_raw, v_cfg_max),
            'field', v_code_raw
          ));
          v_has_error := true;
        END IF;
      ELSE
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
          'level', 'error', 'code', 'INVALID_MARKER',
          'message', format('Unknown cell value "%s" for %s. Allowed: number, AB, NE, MPC.', v_val_raw, v_code_raw),
          'field', v_code_raw
        ));
        v_has_error := true;
        v_att := 'present';
        v_marks := NULL;
      END IF;

      -- Elective applicability check
      IF v_subj_cat = 'elective'::public.subject_category_enum THEN
        IF v_spec_id IS NULL OR NOT EXISTS (
          SELECT 1
          FROM public.specialisation_electives spe
          WHERE spe.specialisation_id = v_spec_id
            AND spe.subject_id = v_subj_id
        ) THEN
          IF v_att <> 'present' OR v_marks IS NOT NULL THEN
            v_issues := v_issues || jsonb_build_array(jsonb_build_object(
              'level', 'error', 'code', 'ELECTIVE_NOT_APPLICABLE',
              'message', format('Elective subject "%s" does not belong to the student''s specialisation.', v_code_raw),
              'field', v_code_raw
            ));
            v_has_error := true;
          END IF;
          CONTINUE;
        END IF;
      END IF;

      v_status := public.calc_subject_status(v_marks, v_att, v_cfg_pass);
      v_statuses := array_append(v_statuses, v_status);

      IF v_status IN ('PASS', 'FAIL') THEN
        v_total := v_total + v_marks;
      END IF;
      IF v_status NOT IN ('EXEMPT', 'NOT_APPLICABLE') AND v_cfg_max IS NOT NULL THEN
        v_max_total := v_max_total + v_cfg_max;
      END IF;

      v_parsed := v_parsed || jsonb_build_array(jsonb_build_object(
        'code', v_code_raw,
        'subject_id', v_subj_id,
        'status', v_att,
        'result_status', v_status,
        'marks', v_marks,
        'max_marks', v_cfg_max,
        'passing_marks', v_cfg_pass
      ));
    END LOOP;

    v_pct := CASE WHEN v_max_total = 0 THEN NULL::NUMERIC ELSE (v_total / v_max_total) * 100.0 END;
    v_overall := public.calc_overall_result(v_statuses);

    INSERT INTO public.marks_import_rows (
      import_batch_id,
      row_number,
      roll_number,
      division_code,
      student_name,
      specialisation_name,
      raw,
      parsed,
      enrolment_id,
      issues,
      sheet_total,
      sheet_percent,
      sheet_result,
      computed_total,
      computed_max,
      computed_percent,
      computed_result
    ) VALUES (
      p_batch_id,
      v_row_no,
      v_roll,
      v_div_code,
      v_stu_name,
      v_spec_name,
      coalesce(v_row->'raw', v_row),
      v_parsed,
      v_enr_id,
      v_issues,
      v_sheet_total,
      v_sheet_pct,
      v_sheet_res,
      v_total,
      v_max_total,
      v_pct,
      v_overall
    );

    IF v_has_error THEN
      v_error_rows := v_error_rows + 1;
      INSERT INTO public.import_row_errors (import_batch_id, row_number, field_name, error_message, raw_row_json)
      SELECT
        p_batch_id,
        v_row_no,
        coalesce(iss->>'field', ''),
        coalesce(iss->>'message', 'Validation error'),
        v_row
      FROM jsonb_array_elements(v_issues) iss
      WHERE iss->>'level' = 'error';
    ELSE
      v_valid_rows := v_valid_rows + 1;
    END IF;
  END LOOP;

  -- Flag enrolled students in scope missing from the sheet
  FOR v_missing_rec IN
    SELECT se.id, se.roll_number, st.full_name, d.division_code
    FROM public.student_enrolments se
    JOIN public.students st ON st.id = se.student_id
    JOIN public.divisions d ON d.id = se.division_id
    WHERE se.academic_year_id = v_batch.academic_year_id
      AND se.course_id = v_batch.course_id
      AND se.semester_id = v_batch.semester_id
      AND (v_batch.division_id IS NULL OR se.division_id = v_batch.division_id)
      AND se.enrolment_status = 'ACTIVE'::public.enrolment_status_enum
      AND NOT (se.id = ANY(v_seen_enrs))
  LOOP
    v_missing_count := v_missing_count + 1;
    INSERT INTO public.import_row_errors (import_batch_id, row_number, field_name, error_message, raw_row_json)
    VALUES (
      p_batch_id,
      0,
      'missing_student',
      format('Enrolled student missing from sheet: %s (%s, Div %s).', v_missing_rec.full_name, v_missing_rec.roll_number, v_missing_rec.division_code),
      jsonb_build_object('enrolment_id', v_missing_rec.id, 'roll_number', v_missing_rec.roll_number, 'student_name', v_missing_rec.full_name, 'division_code', v_missing_rec.division_code)
    );
  END LOOP;

  UPDATE public.import_batches
  SET
    total_rows = v_total_rows,
    valid_rows = v_valid_rows,
    error_rows = v_error_rows,
    status = 'validated',
    staged_at = now()
  WHERE id = p_batch_id;

  RETURN jsonb_build_object(
    'batch_id', p_batch_id,
    'total_rows', v_total_rows,
    'valid_rows', v_valid_rows,
    'error_rows', v_error_rows,
    'missing_students', v_missing_count,
    'status', 'validated'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.commit_marks_import(
  p_batch_id         UUID,
  p_approve          BOOLEAN DEFAULT false,
  p_create_students  BOOLEAN DEFAULT false,
  p_overwrite_drafts BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid              UUID := auth.uid();
  v_actor_name       TEXT;
  v_actor_role       TEXT := 'SYSTEM';
  v_batch            RECORD;
  v_exam_id          UUID;
  v_college_id       UUID;
  v_is_admin         BOOLEAN := false;
  v_can_create_stu   BOOLEAN := false;
  v_allow_cfg        BOOLEAN := false;
  v_rule_pct         NUMERIC := 50;
  v_row              RECORD;
  v_cell             JSONB;
  v_iss              JSONB;
  v_row_div_id       UUID;
  v_spec_id          UUID;
  v_enr_id           UUID;
  v_new_stu_id       UUID;
  v_subj_id          UUID;
  v_off_id           UUID;
  v_cfg_id           UUID;
  v_cfg_max          NUMERIC;
  v_sheet_max        NUMERIC;
  v_sub_id           UUID;
  v_sub_status       public.submission_status_enum;
  v_att              public.attendance_status_enum;
  v_marks            NUMERIC;
  v_touched_subs     UUID[] := ARRAY[]::UUID[];
  v_touched_offs     UUID[] := ARRAY[]::UUID[];
  v_created_students INTEGER := 0;
  v_created_configs  INTEGER := 0;
  v_upserted_marks   INTEGER := 0;
  v_skipped_marks    INTEGER := 0;
  v_approved_subs    INTEGER := 0;
  v_is_fac_off       BOOLEAN;
  v_tag              TEXT;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'An active session is required.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_super_admin() OR public.has_permission('MARKS_IMPORT')) THEN
    RAISE EXCEPTION 'You do not have permission to commit marks imports.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_batch
  FROM public.import_batches ib
  WHERE ib.id = p_batch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Import batch not found.'
      USING ERRCODE = '23503';
  END IF;

  IF v_batch.status NOT IN ('staged', 'validated') THEN
    RAISE EXCEPTION 'Import batch % cannot be committed from status %.', p_batch_id, v_batch.status
      USING ERRCODE = '55006';
  END IF;

  IF v_batch.expires_at < now() THEN
    RAISE EXCEPTION 'Import batch has expired. Re-stage the sheet before committing.'
      USING ERRCODE = '55000';
  END IF;

  v_is_admin := public.has_role('COLLEGE_ADMIN'::public.role_code_enum)
    AND v_batch.course_id = ANY(public.get_my_admin_course_ids());

  IF NOT (public.is_super_admin() OR v_is_admin OR v_batch.imported_by = v_uid) THEN
    RAISE EXCEPTION 'You do not have access to commit this import batch.'
      USING ERRCODE = '42501';
  END IF;

  IF p_approve THEN
    IF NOT (
      public.is_super_admin()
      OR (
        public.has_permission('MARKS_IMPORT_APPROVE')
        AND v_batch.course_id = ANY(public.get_my_admin_course_ids())
      )
    ) THEN
      RAISE EXCEPTION 'You do not have permission to approve imported marks.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_create_students THEN
    v_can_create_stu := public.is_super_admin()
      OR (public.has_permission('STUDENT_CREATE') AND v_batch.course_id = ANY(public.get_my_admin_course_ids()));
    IF NOT v_can_create_stu THEN
      RAISE EXCEPTION 'You do not have permission (STUDENT_CREATE) to create provisional students.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  v_exam_id := nullif(btrim(coalesce(v_batch.context->>'exam_id', '')), '')::UUID;
  v_allow_cfg := coalesce((v_batch.context->>'allow_create_configs')::BOOLEAN, false)
    AND coalesce((v_batch.context->>'confirmed_create_configs')::BOOLEAN, false);

  SELECT c.college_id INTO v_college_id FROM public.courses c WHERE c.id = v_batch.course_id;
  SELECT coalesce(er.pass_percent_per_subject, 50) INTO v_rule_pct
  FROM public.get_effective_result_rule(v_batch.course_id) er;
  v_rule_pct := coalesce(v_rule_pct, 50);

  SELECT p.full_name INTO v_actor_name FROM public.profiles p WHERE p.id = v_uid;
  SELECT ur.role_code::TEXT INTO v_actor_role
  FROM public.user_roles ur
  WHERE ur.user_id = v_uid
  ORDER BY CASE ur.role_code
    WHEN 'SUPER_ADMIN'          THEN 1
    WHEN 'COLLEGE_ADMIN'        THEN 2
    WHEN 'ACADEMIC_COORDINATOR' THEN 3
    WHEN 'SUBJECT_INCHARGE'     THEN 4
    ELSE 5
  END
  LIMIT 1;

  -- Check for blocking staging errors
  FOR v_row IN
    SELECT * FROM public.marks_import_rows WHERE import_batch_id = p_batch_id ORDER BY row_number ASC
  LOOP
    FOR v_iss IN SELECT * FROM jsonb_array_elements(v_row.issues)
    LOOP
      IF v_iss->>'level' = 'error' THEN
        IF v_iss->>'code' = 'UNKNOWN_ROLL' AND p_create_students THEN
          CONTINUE;
        END IF;
        RAISE EXCEPTION 'Cannot commit batch: row % has blocking error (%) — %',
          v_row.row_number, v_iss->>'code', v_iss->>'message'
          USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END LOOP;

  -- Process each staged row inside ONE transaction
  FOR v_row IN
    SELECT * FROM public.marks_import_rows WHERE import_batch_id = p_batch_id ORDER BY row_number ASC
  LOOP
    v_row_div_id := v_batch.division_id;
    IF v_row.division_code <> '' THEN
      SELECT d.id INTO v_row_div_id
      FROM public.divisions d
      WHERE d.semester_id = v_batch.semester_id
        AND upper(d.division_code) = upper(v_row.division_code)
      LIMIT 1;
    END IF;

    v_spec_id := NULL;
    IF v_row.specialisation_name <> '' THEN
      SELECT sp.id INTO v_spec_id
      FROM public.specialisations sp
      WHERE sp.course_id = v_batch.course_id
        AND lower(btrim(sp.name)) = lower(btrim(v_row.specialisation_name))
      LIMIT 1;
    END IF;

    v_enr_id := v_row.enrolment_id;
    IF v_enr_id IS NULL AND p_create_students THEN
      v_tag := replace(gen_random_uuid()::TEXT, '-', '');
      INSERT INTO public.students (
        college_id,
        admission_number,
        university_register_number,
        full_name,
        is_provisional,
        status
      ) VALUES (
        v_college_id,
        'PROV-ADM-' || upper(left(v_tag, 10)),
        'PROV-USN-' || upper(left(v_tag, 10)),
        coalesce(nullif(btrim(v_row.student_name), ''), 'Provisional ' || v_row.roll_number),
        true,
        'ACTIVE'::public.student_status_enum
      )
      RETURNING id INTO v_new_stu_id;

      INSERT INTO public.student_enrolments (
        student_id,
        academic_year_id,
        course_id,
        semester_id,
        division_id,
        roll_number,
        specialisation_id,
        enrolment_status
      ) VALUES (
        v_new_stu_id,
        v_batch.academic_year_id,
        v_batch.course_id,
        v_batch.semester_id,
        v_row_div_id,
        v_row.roll_number,
        v_spec_id,
        'ACTIVE'::public.enrolment_status_enum
      )
      RETURNING id INTO v_enr_id;

      v_created_students := v_created_students + 1;
    END IF;

    IF v_enr_id IS NULL THEN
      RAISE EXCEPTION 'Missing enrolment for roll number % at row %.', v_row.roll_number, v_row.row_number
        USING ERRCODE = '23503';
    END IF;

    FOR v_cell IN SELECT * FROM jsonb_array_elements(v_row.parsed)
    LOOP
      v_subj_id := nullif(v_cell->>'subject_id', '')::UUID;
      v_sheet_max := CASE WHEN v_cell->>'max_marks' IS NULL THEN NULL ELSE (v_cell->>'max_marks')::NUMERIC END;
      v_att := coalesce((v_cell->>'status')::public.attendance_status_enum, 'present'::public.attendance_status_enum);
      v_marks := CASE WHEN v_cell->>'marks' IS NULL THEN NULL ELSE (v_cell->>'marks')::NUMERIC END;

      -- Skip blank cells (no marks entered yet)
      IF v_att = 'present'::public.attendance_status_enum AND v_marks IS NULL THEN
        v_skipped_marks := v_skipped_marks + 1;
        CONTINUE;
      END IF;

      -- Locate or optionally create offering
      SELECT ao.id INTO v_off_id
      FROM public.academic_offerings ao
      WHERE ao.academic_year_id = v_batch.academic_year_id
        AND ao.course_id = v_batch.course_id
        AND ao.semester_id = v_batch.semester_id
        AND ao.division_id = v_row_div_id
        AND ao.subject_id = v_subj_id
      LIMIT 1;

      IF v_off_id IS NULL THEN
        IF NOT v_allow_cfg THEN
          RAISE EXCEPTION 'Offering missing for subject % in this division. Enable and confirm config creation first.', coalesce(v_cell->>'code', v_subj_id::TEXT)
            USING ERRCODE = '23503';
        END IF;
        INSERT INTO public.academic_offerings (
          academic_year_id, course_id, semester_id, division_id, subject_id
        ) VALUES (
          v_batch.academic_year_id, v_batch.course_id, v_batch.semester_id, v_row_div_id, v_subj_id
        )
        RETURNING id INTO v_off_id;
      END IF;

      -- Enforce faculty course scope (or offering assignment) at commit time
      IF NOT public.is_super_admin() AND NOT v_is_admin THEN
        IF v_batch.course_id = ANY(public.get_my_course_ids()) THEN
          v_is_fac_off := true;
        ELSE
          SELECT EXISTS (
            SELECT 1
            FROM public.faculty_offering_assignments foa
            WHERE foa.faculty_user_id = v_uid
              AND foa.offering_id = v_off_id
              AND foa.is_faculty = true
              AND foa.is_active = true
              AND foa.valid_from <= CURRENT_DATE
              AND (foa.valid_to IS NULL OR foa.valid_to >= CURRENT_DATE)
          ) INTO v_is_fac_off;
        END IF;

        IF NOT v_is_fac_off THEN
          RAISE EXCEPTION 'You do not have access to import marks for this course.'
            USING ERRCODE = '42501';
        END IF;
      END IF;

      -- Locate or optionally create assessment config
      SELECT ac.id, ac.max_marks INTO v_cfg_id, v_cfg_max
      FROM public.assessment_configs ac
      WHERE ac.offering_id = v_off_id
        AND ac.exam_id = v_exam_id
      LIMIT 1;

      IF v_cfg_id IS NULL THEN
        IF NOT v_allow_cfg OR v_sheet_max IS NULL OR v_sheet_max <= 0 THEN
          RAISE EXCEPTION 'Assessment config missing for subject % and config creation is not confirmed.', coalesce(v_cell->>'code', v_subj_id::TEXT)
            USING ERRCODE = '23503';
        END IF;
        INSERT INTO public.assessment_configs (
          offering_id, exam_id, max_marks, passing_marks, allow_decimal
        ) VALUES (
          v_off_id, v_exam_id, v_sheet_max,
          public.calc_default_passing_marks(v_sheet_max, v_rule_pct),
          true
        )
        RETURNING id, max_marks INTO v_cfg_id, v_cfg_max;
        v_created_configs := v_created_configs + 1;
      ELSIF v_sheet_max IS NOT NULL AND v_cfg_max <> v_sheet_max THEN
        RAISE EXCEPTION 'Existing assessment config for % has max_marks %, which differs from sheet max_marks %.',
          coalesce(v_cell->>'code', v_subj_id::TEXT), v_cfg_max, v_sheet_max
          USING ERRCODE = '22023';
      END IF;

      -- Check submission lock status
      SELECT ms.id, ms.status INTO v_sub_id, v_sub_status
      FROM public.marks_submissions ms
      WHERE ms.offering_id = v_off_id
        AND ms.exam_id = v_exam_id;

      IF v_sub_status IN ('submitted'::public.submission_status_enum, 'approved'::public.submission_status_enum) THEN
        RAISE EXCEPTION 'Marks submission for % is already %. Return or reopen it before importing.',
          coalesce(v_cell->>'code', v_subj_id::TEXT), v_sub_status
          USING ERRCODE = '55006';
      END IF;

      IF v_sub_id IS NULL THEN
        INSERT INTO public.marks_submissions (offering_id, exam_id, status)
        VALUES (v_off_id, v_exam_id, 'draft'::public.submission_status_enum)
        ON CONFLICT (offering_id, exam_id) DO NOTHING;

        SELECT ms.id INTO v_sub_id
        FROM public.marks_submissions ms
        WHERE ms.offering_id = v_off_id AND ms.exam_id = v_exam_id;
      END IF;

      IF NOT (v_sub_id = ANY(v_touched_subs)) THEN
        v_touched_subs := array_append(v_touched_subs, v_sub_id);
        v_touched_offs := array_append(v_touched_offs, v_off_id);
      END IF;

      IF p_overwrite_drafts THEN
        INSERT INTO public.marks_entries (
          enrolment_id,
          assessment_config_id,
          marks_obtained,
          attendance_status,
          entered_by,
          updated_by,
          submission_id
        ) VALUES (
          v_enr_id,
          v_cfg_id,
          v_marks,
          v_att,
          v_uid,
          v_uid,
          v_sub_id
        )
        ON CONFLICT (enrolment_id, assessment_config_id) DO UPDATE SET
          marks_obtained    = EXCLUDED.marks_obtained,
          attendance_status = EXCLUDED.attendance_status,
          updated_by        = v_uid,
          submission_id     = v_sub_id;
        v_upserted_marks := v_upserted_marks + 1;
      ELSE
        INSERT INTO public.marks_entries (
          enrolment_id,
          assessment_config_id,
          marks_obtained,
          attendance_status,
          entered_by,
          updated_by,
          submission_id
        ) VALUES (
          v_enr_id,
          v_cfg_id,
          v_marks,
          v_att,
          v_uid,
          v_uid,
          v_sub_id
        )
        ON CONFLICT (enrolment_id, assessment_config_id) DO NOTHING;
        IF FOUND THEN
          v_upserted_marks := v_upserted_marks + 1;
        ELSE
          v_skipped_marks := v_skipped_marks + 1;
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  -- When Faculty / non-admin commits, automatically submit to College Admin Review Queue
  IF NOT p_approve AND NOT public.is_super_admin() AND NOT v_is_admin AND coalesce(array_length(v_touched_subs, 1), 0) > 0 THEN
    UPDATE public.marks_submissions
    SET
      status            = 'submitted'::public.submission_status_enum,
      submitted_by      = v_uid,
      submitted_by_name = coalesce(nullif(v_actor_name, ''), 'Faculty'),
      submitted_at      = now(),
      updated_at        = now()
    WHERE id = ANY(v_touched_subs)
      AND status IN ('draft'::public.submission_status_enum, 'returned'::public.submission_status_enum);

    INSERT INTO public.audit_logs (
      actor_user_id,
      actor_name,
      actor_role,
      action_code,
      entity_name,
      entity_record_id,
      course_id,
      new_value_snapshot,
      source,
      remarks
    ) VALUES (
      v_uid,
      coalesce(v_actor_name, 'Faculty'),
      coalesce(v_actor_role, 'FACULTY'),
      'MARKS_SUBMITTED',
      'import_batches',
      p_batch_id::TEXT,
      v_batch.course_id,
      jsonb_build_object(
        'batch_id', p_batch_id,
        'submitted_submissions', coalesce(array_length(v_touched_subs, 1), 0),
        'upserted_marks', v_upserted_marks
      ),
      'FACULTY_IMPORT_SUBMITTED',
      'Faculty submitted imported marks for College Admin approval (' || p_batch_id::TEXT || ')'
    );
  END IF;

  -- Approve touched submissions when requested and authorized
  IF p_approve AND coalesce(array_length(v_touched_subs, 1), 0) > 0 THEN
    UPDATE public.marks_submissions
    SET
      status            = 'approved'::public.submission_status_enum,
      submitted_by      = coalesce(submitted_by, v_uid),
      submitted_by_name = coalesce(nullif(submitted_by_name, ''), coalesce(v_actor_name, 'Admin')),
      submitted_at      = coalesce(submitted_at, now()),
      reviewed_by       = v_uid,
      reviewed_by_name  = coalesce(v_actor_name, 'Admin'),
      reviewed_at       = now(),
      reviewer_comments = 'Imported from official sheet ' || p_batch_id::TEXT,
      updated_at        = now()
    WHERE id = ANY(v_touched_subs);

    GET DIAGNOSTICS v_approved_subs = ROW_COUNT;

    INSERT INTO public.audit_logs (
      actor_user_id,
      actor_name,
      actor_role,
      action_code,
      entity_name,
      entity_record_id,
      course_id,
      new_value_snapshot,
      source,
      remarks
    ) VALUES (
      v_uid,
      coalesce(v_actor_name, 'Admin'),
      coalesce(v_actor_role, 'COLLEGE_ADMIN'),
      'MARKS_APPROVED',
      'import_batches',
      p_batch_id::TEXT,
      v_batch.course_id,
      jsonb_build_object(
        'batch_id', p_batch_id,
        'approved_submissions', v_approved_subs,
        'upserted_marks', v_upserted_marks,
        'created_students', v_created_students
      ),
      'ADMIN_IMPORT_APPROVED',
      'Imported from official sheet ' || p_batch_id::TEXT
    );
  END IF;

  UPDATE public.import_batches
  SET status = 'committed'
  WHERE id = p_batch_id;

  RETURN jsonb_build_object(
    'batch_id', p_batch_id,
    'status', 'committed',
    'created_students', v_created_students,
    'created_configs', v_created_configs,
    'upserted_marks', v_upserted_marks,
    'skipped_marks', v_skipped_marks,
    'approved_submissions', v_approved_subs
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Maintenance purge function (includes expired staging rows purge)
--    Called by supabase/functions/maintenance/handler.ts (service_role).
-- ----------------------------------------------------------------------------
