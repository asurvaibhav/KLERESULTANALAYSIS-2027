-- ============================================================================
-- 22_update_triggers_and_submit.sql
-- KLE College Result Analysis System
--
-- PURPOSE:
--   Minimal, idempotent updates to existing triggers and submit_marks RPC:
--     1. tg_validate_assessment_config: default passing_marks from
--        result_rules when NULL is sent on insert.
--     2. tg_validate_marks_entry:
--        - accept 'not_eligible' and 'malpractice' statuses
--        - force marks_obtained = NULL for all non-'present' statuses
--        - when allow_decimal is true, accept ONLY multiples of 0.5
--        - when allow_decimal is false, require whole integers
--        - reject marks for an elective subject outside the student's
--          specialisation
--        - compute result_status via calc_subject_status()
--     3. submit_marks: completeness check counts ONLY applicable students
--        (elective offerings require marks only from students of that
--        specialisation).
--   Signatures of get_result_summary and get_top_performers are untouched.
--
-- PREREQUISITES: Run 19 (alone), 20, and 21 first.
-- SAFE TO RE-RUN: Yes (CREATE OR REPLACE).
-- DANGEROUS: No (no drops, no data deletion).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Update tg_validate_assessment_config (default passing_marks from result_rules)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_validate_assessment_config()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_off       RECORD;
  v_exam      RECORD;
  v_sem_num   SMALLINT;
  v_term_calc TEXT;
  v_has_marks BOOLEAN;
  v_pass_pct  NUMERIC := 50.0;
BEGIN
  SELECT ao.id, ao.course_id, ao.academic_year_id, ao.semester_id
  INTO v_off
  FROM public.academic_offerings ao
  WHERE ao.id = NEW.offering_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Academic offering not found.'
      USING ERRCODE = '23503';
  END IF;

  SELECT ei.id, ei.course_id, ei.academic_year_id, ei.semester_term
  INTO v_exam
  FROM public.exam_instances ei
  WHERE ei.id = NEW.exam_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Exam instance not found.'
      USING ERRCODE = '23503';
  END IF;

  IF v_off.course_id <> v_exam.course_id THEN
    RAISE EXCEPTION 'Assessment configuration offering and exam must belong to the same course.'
      USING ERRCODE = '22023';
  END IF;

  IF v_off.academic_year_id <> v_exam.academic_year_id THEN
    RAISE EXCEPTION 'Assessment configuration offering and exam must belong to the same academic year.'
      USING ERRCODE = '22023';
  END IF;

  SELECT s.semester_number
  INTO v_sem_num
  FROM public.semesters s
  WHERE s.id = v_off.semester_id;

  v_term_calc := CASE WHEN mod(v_sem_num, 2) = 1 THEN 'ODD' ELSE 'EVEN' END;
  IF v_exam.semester_term::text <> v_term_calc THEN
    RAISE EXCEPTION 'Offering semester % (%) does not match exam term %.',
      v_sem_num, v_term_calc, v_exam.semester_term
      USING ERRCODE = '22023';
  END IF;

  IF NEW.max_marks IS NULL OR NEW.max_marks <= 0 THEN
    RAISE EXCEPTION 'Maximum marks must be greater than zero.'
      USING ERRCODE = '23514';
  END IF;

  -- Supply default passing_marks from active result_rules when omitted/NULL
  IF NEW.passing_marks IS NULL THEN
    SELECT coalesce(er.pass_percent_per_subject, 50.0)
    INTO v_pass_pct
    FROM public.get_effective_result_rule(v_off.course_id) er;

    NEW.passing_marks := public.calc_default_passing_marks(NEW.max_marks, coalesce(v_pass_pct, 50.0));
  END IF;

  IF NEW.passing_marks < 0 OR NEW.passing_marks > NEW.max_marks THEN
    RAISE EXCEPTION 'Passing marks must be between 0 and maximum marks.'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.marks_entries me
      WHERE me.assessment_config_id = OLD.id
    ) INTO v_has_marks;

    IF v_has_marks AND (
      NEW.offering_id IS DISTINCT FROM OLD.offering_id
      OR NEW.exam_id IS DISTINCT FROM OLD.exam_id
      OR NEW.max_marks IS DISTINCT FROM OLD.max_marks
      OR NEW.passing_marks IS DISTINCT FROM OLD.passing_marks
      OR NEW.allow_decimal IS DISTINCT FROM OLD.allow_decimal
      OR NEW.absent_handling IS DISTINCT FROM OLD.absent_handling
    ) THEN
      RAISE EXCEPTION 'Assessment configuration cannot be modified after marks entries exist.'
        USING ERRCODE = '55006';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Update tg_validate_marks_entry
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_validate_marks_entry()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cfg        RECORD;
  v_is_current BOOLEAN;
  v_sub_status public.submission_status_enum;
  v_spec_id    UUID;
BEGIN
  SELECT
    ac.max_marks,
    ac.passing_marks,
    ac.allow_decimal,
    ac.offering_id,
    ac.exam_id,
    ao.academic_year_id,
    ao.subject_id,
    subj.subject_category,
    subj.subject_code
  INTO v_cfg
  FROM public.assessment_configs ac
  JOIN public.academic_offerings ao ON ao.id = ac.offering_id
  JOIN public.subjects subj ON subj.id = ao.subject_id
  WHERE ac.id = NEW.assessment_config_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assessment configuration not found.' USING ERRCODE = '23503';
  END IF;

  SELECT is_current INTO v_is_current
  FROM public.academic_years WHERE id = v_cfg.academic_year_id;
  IF v_is_current IS FALSE THEN
    RAISE EXCEPTION 'This academic year is read-only' USING ERRCODE = '55000';
  END IF;

  SELECT status INTO v_sub_status
  FROM public.marks_submissions
  WHERE offering_id = v_cfg.offering_id AND exam_id = v_cfg.exam_id;

  IF v_sub_status IN ('submitted'::public.submission_status_enum, 'approved'::public.submission_status_enum) THEN
    RAISE EXCEPTION 'These marks are locked' USING ERRCODE = '55006';
  END IF;

  -- Reject marks for an elective subject outside the student's specialisation
  IF v_cfg.subject_category = 'elective'::public.subject_category_enum THEN
    SELECT se.specialisation_id
    INTO v_spec_id
    FROM public.student_enrolments se
    WHERE se.id = NEW.enrolment_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Student enrolment not found.' USING ERRCODE = '23503';
    END IF;

    IF v_spec_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.specialisation_electives spe
      WHERE spe.specialisation_id = v_spec_id
        AND spe.subject_id = v_cfg.subject_id
    ) THEN
      RAISE EXCEPTION 'Elective subject % does not belong to this student''s specialisation.', v_cfg.subject_code
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Non-present statuses always store NULL marks (never coerced to 0)
  IF NEW.attendance_status IN (
    'absent'::public.attendance_status_enum,
    'not_eligible'::public.attendance_status_enum,
    'malpractice'::public.attendance_status_enum,
    'withheld'::public.attendance_status_enum,
    'exempt'::public.attendance_status_enum,
    'not_applicable'::public.attendance_status_enum
  ) THEN
    NEW.marks_obtained := NULL;
  END IF;

  IF NEW.marks_obtained IS NOT NULL THEN
    IF NEW.marks_obtained < 0 THEN
      RAISE EXCEPTION 'Marks (%) cannot be negative.', NEW.marks_obtained
        USING ERRCODE = '23514';
    END IF;

    IF NEW.marks_obtained > v_cfg.max_marks THEN
      RAISE EXCEPTION 'Marks (%) exceed maximum marks (%).', NEW.marks_obtained, v_cfg.max_marks
        USING ERRCODE = '23514';
    END IF;

    IF coalesce(v_cfg.allow_decimal, false) THEN
      IF mod(NEW.marks_obtained * 2, 1) <> 0 THEN
        RAISE EXCEPTION 'Marks (%) must be in multiples of 0.5.', NEW.marks_obtained
          USING ERRCODE = '23514';
      END IF;
    ELSE
      IF NEW.marks_obtained <> trunc(NEW.marks_obtained) THEN
        RAISE EXCEPTION 'Decimal marks (%) are not allowed for this assessment configuration.', NEW.marks_obtained
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  -- Single source of truth for subject status
  NEW.result_status := public.calc_subject_status(
    NEW.marks_obtained,
    NEW.attendance_status::TEXT,
    v_cfg.passing_marks
  )::public.result_status_enum;

  IF TG_OP = 'UPDATE' THEN
    NEW.version_no := coalesce(OLD.version_no, 1) + 1;
  END IF;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Update submit_marks (applicability-aware completeness check)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_marks(
  p_offering_id UUID,
  p_exam_id     UUID
)
RETURNS public.marks_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_off              RECORD;
  v_cfg_id           UUID;
  v_applicable_count INTEGER := 0;
  v_completed_count  INTEGER := 0;
  v_actor_name       TEXT;
  v_sub              public.marks_submissions;
BEGIN
  SELECT
    ao.id,
    ao.academic_year_id,
    ao.course_id,
    ao.semester_id,
    ao.division_id,
    ao.subject_id,
    subj.subject_category,
    subj.subject_code
  INTO v_off
  FROM public.academic_offerings ao
  JOIN public.subjects subj ON subj.id = ao.subject_id
  WHERE ao.id = p_offering_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Academic offering not found.' USING ERRCODE = '23503';
  END IF;

  IF NOT (
    public.is_super_admin()
    OR (public.has_permission('MARKS_SUBMIT') AND public.can_access_course(v_off.course_id))
    OR public.is_assigned_to_offering(p_offering_id)
  ) THEN
    RAISE EXCEPTION 'You do not have access to this' USING ERRCODE = '42501';
  END IF;

  SELECT ac.id INTO v_cfg_id
  FROM public.assessment_configs ac
  WHERE ac.offering_id = p_offering_id
    AND ac.exam_id = p_exam_id
    AND ac.is_active = true;

  IF v_cfg_id IS NULL THEN
    RAISE EXCEPTION 'Active assessment configuration not found for this offering and exam.'
      USING ERRCODE = '23503';
  END IF;

  -- Count ONLY active enrolments to whom this subject applies
  SELECT
    count(*)::INTEGER,
    count(me.id) FILTER (
      WHERE me.attendance_status <> 'present'::public.attendance_status_enum
         OR me.marks_obtained IS NOT NULL
    )::INTEGER
  INTO v_applicable_count, v_completed_count
  FROM public.student_enrolments se
  LEFT JOIN public.marks_entries me
    ON me.enrolment_id = se.id
   AND me.assessment_config_id = v_cfg_id
  WHERE se.academic_year_id = v_off.academic_year_id
    AND se.course_id = v_off.course_id
    AND se.semester_id = v_off.semester_id
    AND se.division_id = v_off.division_id
    AND se.enrolment_status = 'ACTIVE'::public.enrolment_status_enum
    AND (
      v_off.subject_category <> 'elective'::public.subject_category_enum
      OR (
        se.specialisation_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.specialisation_electives spe
          WHERE spe.specialisation_id = se.specialisation_id
            AND spe.subject_id = v_off.subject_id
        )
      )
    );

  IF v_applicable_count = 0 THEN
    RAISE EXCEPTION 'No applicable enrolled students found for %.', v_off.subject_code
      USING ERRCODE = '22023';
  END IF;

  IF v_completed_count < v_applicable_count THEN
    RAISE EXCEPTION 'Cannot submit %: % of % applicable student(s) are missing marks.',
      v_off.subject_code, (v_applicable_count - v_completed_count), v_applicable_count
      USING ERRCODE = '22023';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.marks_submissions (
    offering_id, exam_id, submitted_by, submitted_by_name, submitted_at, status
  ) VALUES (
    p_offering_id, p_exam_id, auth.uid(), coalesce(v_actor_name, 'Faculty'), now(), 'submitted'
  )
  ON CONFLICT (offering_id, exam_id) DO UPDATE SET
    submitted_by      = auth.uid(),
    submitted_by_name = coalesce(v_actor_name, 'Faculty'),
    submitted_at      = now(),
    status            = 'submitted',
    updated_at        = now()
  RETURNING * INTO v_sub;

  UPDATE public.marks_entries me
  SET submission_id = v_sub.id
  WHERE me.assessment_config_id = v_cfg_id;

  RETURN v_sub;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_marks(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_marks(UUID, UUID) TO authenticated, service_role;

COMMIT;
