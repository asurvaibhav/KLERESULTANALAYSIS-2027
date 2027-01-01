-- ============================================================================
-- KLE College Result Analysis System — Seed All BBA Divisions, Offerings & Configs
-- File: database/updated query/29_seed_bba_all_divisions_offerings.sql
--
-- PURPOSE:
--   Ensures all BBA divisions (Sem I: A-D, Sem III: A-D, Sem V: A-C),
--   academic_offerings, and assessment_configs exist and are properly linked
--   to the current academic year and all ODD-semester exam instances for BBA.
--   Also ensures all BBA core subjects have subject_category = 'core' so
--   consolidated mark sheet imports never fail with ELECTIVE_NOT_APPLICABLE.
--
-- SAFE TO RE-RUN: Yes (100% idempotent; uses ON CONFLICT DO NOTHING).
-- DANGEROUS: No (does not delete or overwrite existing marks or students).
-- ============================================================================

DO $$
DECLARE
  v_year_id     UUID;
  v_course_id   UUID;
  v_sem_id      UUID;
  v_div_id      UUID;
  v_off_id      UUID;
  v_exam_rec    RECORD;
  v_sem_rec     RECORD;
  v_div_code    TEXT;
  v_div_codes   TEXT[];
  v_subj_rec    RECORD;
BEGIN
  -- 1. Resolve current academic year & BBA course
  SELECT id INTO v_year_id
  FROM public.academic_years
  WHERE is_current = true
  ORDER BY start_date DESC
  LIMIT 1;

  IF v_year_id IS NULL THEN
    RAISE EXCEPTION 'No current academic year found (academic_years.is_current = true). Create one first.';
  END IF;

  SELECT id INTO v_course_id
  FROM public.courses
  WHERE upper(btrim(course_code)) = 'BBA'
  ORDER BY is_active DESC, created_at ASC
  LIMIT 1;

  IF v_course_id IS NULL THEN
    RAISE EXCEPTION 'BBA course not found in public.courses (expected course_code = BBA).';
  END IF;

  -- 2. Ensure core BBA subjects are marked 'core' (prevents ELECTIVE_NOT_APPLICABLE)
  UPDATE public.subjects
  SET subject_category = 'core'::public.subject_category_enum,
      updated_at = now()
  WHERE course_id = v_course_id
    AND subject_code IN (
      'BBA101','BBA102','BBA103','BBA104','BBA105','BBA106',
      'BBA301','BBA302','BBA303','BBA304','BBA305',
      'BBA501','BBA502'
    )
    AND subject_category <> 'core'::public.subject_category_enum;

  -- 3. Ensure divisions exist for Sem 1 (A-D), Sem 3 (A-D), Sem 5 (A-C)
  FOR v_sem_rec IN
    SELECT s.id, s.semester_number
    FROM public.semesters s
    WHERE s.course_id = v_course_id
      AND s.semester_number IN (1, 3, 5)
    ORDER BY s.semester_number
  LOOP
    v_sem_id := v_sem_rec.id;
    IF v_sem_rec.semester_number IN (1, 3) THEN
      v_div_codes := ARRAY['A', 'B', 'C', 'D'];
    ELSE
      v_div_codes := ARRAY['A', 'B', 'C'];
    END IF;

    FOREACH v_div_code IN ARRAY v_div_codes
    LOOP
      INSERT INTO public.divisions (
        course_id,
        semester_id,
        division_code,
        division_name,
        is_active
      ) VALUES (
        v_course_id,
        v_sem_id,
        v_div_code,
        'Division ' || v_div_code,
        true
      )
      ON CONFLICT (semester_id, division_code) DO NOTHING;

      SELECT id INTO v_div_id
      FROM public.divisions
      WHERE semester_id = v_sem_id
        AND upper(btrim(division_code)) = v_div_code
      LIMIT 1;

      -- 4. Seed offerings & assessment configs for every subject in this semester
      FOR v_subj_rec IN
        SELECT
          sub.id AS subject_id,
          sub.subject_code,
          m.max_marks,
          m.passing_marks
        FROM (VALUES
          -- Semester I
          (1, 'BBA101',  40::numeric, 20::numeric),
          (1, 'BBA102',  40::numeric, 20::numeric),
          (1, 'BBA103',  40::numeric, 20::numeric),
          (1, 'BBA104',  50::numeric, 25::numeric),
          (1, 'BBA105',  20::numeric, 10::numeric),
          (1, 'BBA106',  20::numeric, 10::numeric),
          -- Semester III
          (3, 'BBA301',  40::numeric, 20::numeric),
          (3, 'BBA302',  40::numeric, 20::numeric),
          (3, 'BBA303',  40::numeric, 20::numeric),
          (3, 'BBA304',  20::numeric, 10::numeric),
          (3, 'BBA305',  20::numeric, 10::numeric),
          -- Semester V (Core)
          (5, 'BBA501',  40::numeric, 20::numeric),
          (5, 'BBA502',  40::numeric, 20::numeric),
          -- Semester V (Specialisation Electives)
          (5, 'BBA5BA1', 40::numeric, 20::numeric),
          (5, 'BBA5BA2', 40::numeric, 20::numeric),
          (5, 'BBA5BA3', 40::numeric, 20::numeric),
          (5, 'BBA5DM1', 40::numeric, 20::numeric),
          (5, 'BBA5DM2', 40::numeric, 20::numeric),
          (5, 'BBA5DM3', 40::numeric, 20::numeric),
          (5, 'BBA5EM1', 40::numeric, 20::numeric),
          (5, 'BBA5EM2', 40::numeric, 20::numeric),
          (5, 'BBA5FM1', 40::numeric, 20::numeric),
          (5, 'BBA5FM2', 40::numeric, 20::numeric),
          (5, 'BBA5FS1', 40::numeric, 20::numeric),
          (5, 'BBA5FS2', 40::numeric, 20::numeric),
          (5, 'BBA5FS3', 40::numeric, 20::numeric),
          (5, 'BBA5SC1', 40::numeric, 20::numeric),
          (5, 'BBA5SC2', 40::numeric, 20::numeric),
          (5, 'BBA5SC3', 40::numeric, 20::numeric)
        ) AS m(sem_num, code, max_marks, passing_marks)
        JOIN public.subjects sub
          ON sub.course_id = v_course_id
         AND upper(btrim(sub.subject_code)) = m.code
        WHERE m.sem_num = v_sem_rec.semester_number
      LOOP
        INSERT INTO public.academic_offerings (
          academic_year_id,
          course_id,
          semester_id,
          division_id,
          subject_id,
          status
        ) VALUES (
          v_year_id,
          v_course_id,
          v_sem_id,
          v_div_id,
          v_subj_rec.subject_id,
          'ACTIVE'::public.offering_status_enum
        )
        ON CONFLICT (academic_year_id, division_id, subject_id) DO NOTHING;

        SELECT id INTO v_off_id
        FROM public.academic_offerings
        WHERE academic_year_id = v_year_id
          AND division_id = v_div_id
          AND subject_id = v_subj_rec.subject_id
        LIMIT 1;

        -- Link to EVERY ODD exam instance for BBA in the current academic year
        FOR v_exam_rec IN
          SELECT id
          FROM public.exam_instances
          WHERE academic_year_id = v_year_id
            AND course_id = v_course_id
            AND semester_term = 'ODD'
        LOOP
          INSERT INTO public.assessment_configs (
            offering_id,
            exam_id,
            max_marks,
            passing_marks,
            weightage,
            allow_decimal,
            is_active
          ) VALUES (
            v_off_id,
            v_exam_rec.id,
            v_subj_rec.max_marks,
            v_subj_rec.passing_marks,
            100,
            true,
            true
          )
          ON CONFLICT (offering_id, exam_id) DO NOTHING;
        END LOOP;
      END LOOP;
    END LOOP;
  END LOOP;

  RAISE NOTICE 'BBA divisions, offerings, and assessment configs seeded successfully for academic_year_id = %', v_year_id;
END;
$$;

-- Verification summary: divisions, offerings, and assessment configs per semester
SELECT
  sem.semester_number,
  d.division_code,
  count(DISTINCT ao.id) AS offerings_count,
  count(DISTINCT ac.id) AS assessment_configs_count
FROM public.semesters sem
JOIN public.courses c ON c.id = sem.course_id
JOIN public.divisions d ON d.semester_id = sem.id
LEFT JOIN public.academic_offerings ao
  ON ao.division_id = d.id
 AND ao.academic_year_id = (
   SELECT id FROM public.academic_years WHERE is_current = true ORDER BY start_date DESC LIMIT 1
 )
LEFT JOIN public.assessment_configs ac ON ac.offering_id = ao.id
WHERE upper(btrim(c.course_code)) = 'BBA'
  AND sem.semester_number IN (1, 3, 5)
GROUP BY sem.semester_number, d.division_code
ORDER BY sem.semester_number, d.division_code;
