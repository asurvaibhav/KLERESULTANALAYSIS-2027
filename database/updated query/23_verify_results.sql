-- ============================================================================
-- 23_verify_results.sql
-- KLE College Result Analysis System
--
-- PURPOSE:
--   Single-transaction self-test suite verifying tests (a) through (k) of the
--   result calculation backend and import security. Uses strictly synthetic
--   data and ALWAYS rolls back via RAISE EXCEPTION at the end.
--
-- PREREQUISITES: Run 19 (alone), 20, 21, and 22 first.
-- EXPECTED FINAL MESSAGE:
--   ERROR: RESULT TESTS PASSED (<N> checks). Rolled back, nothing saved.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_tag          TEXT := replace(gen_random_uuid()::TEXT, '-', '');
  v_college_id   UUID := gen_random_uuid();
  v_prog_id      UUID;
  v_year_id      UUID := gen_random_uuid();
  v_course_bba   UUID := gen_random_uuid();
  v_course_mca   UUID := gen_random_uuid();
  v_sem1         UUID := gen_random_uuid();
  v_sem3         UUID := gen_random_uuid();
  v_sem5         UUID := gen_random_uuid();
  v_sem_mca1     UUID := gen_random_uuid();
  v_div_s1       UUID := gen_random_uuid();
  v_div_s3       UUID := gen_random_uuid();
  v_div_s3_h     UUID := gen_random_uuid();
  v_div_s3_i     UUID := gen_random_uuid();
  v_div_s3_j     UUID := gen_random_uuid();
  v_div_s5       UUID := gen_random_uuid();
  v_div_mca1     UUID := gen_random_uuid();
  v_et_id        UUID := gen_random_uuid();

  -- Exams
  v_ex_s1        UUID := gen_random_uuid();
  v_ex_s3        UUID := gen_random_uuid();
  v_ex_s3_h      UUID := gen_random_uuid();
  v_ex_s3_i      UUID := gen_random_uuid();
  v_ex_s3_j      UUID := gen_random_uuid();
  v_ex_s5        UUID := gen_random_uuid();
  v_ex_mca       UUID := gen_random_uuid();

  -- Sem I subjects (max 40,40,40,50,20,20 = 210)
  v_s1_ba        UUID := gen_random_uuid();
  v_s1_mpa       UUID := gen_random_uuid();
  v_s1_ci        UUID := gen_random_uuid();
  v_s1_pdls      UUID := gen_random_uuid();
  v_s1_itfm      UUID := gen_random_uuid();
  v_s1_eng       UUID := gen_random_uuid();

  -- Sem III subjects (max 40,40,40,20,20 = 160)
  v_s3_fm        UUID := gen_random_uuid();
  v_s3_piem      UUID := gen_random_uuid();
  v_s3_hrm       UUID := gen_random_uuid();
  v_s3_eng       UUID := gen_random_uuid();
  v_s3_qt        UUID := gen_random_uuid();

  -- Sem V subjects & specialisations
  v_s5_bt        UUID := gen_random_uuid();
  v_s5_bl        UUID := gen_random_uuid();
  v_s5_dm        UUID := gen_random_uuid();
  v_s5_sapm      UUID := gen_random_uuid();
  v_s5_idso      UUID := gen_random_uuid();
  v_s5_cp        UUID := gen_random_uuid();
  v_s5_be        UUID := gen_random_uuid();
  v_spec_fm      UUID := gen_random_uuid();
  v_spec_dm      UUID := gen_random_uuid();
  v_mca_algo     UUID := gen_random_uuid();

  -- Configs
  v_cfg_s1       UUID[] := ARRAY[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_cfg_s3       UUID[] := ARRAY[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_cfg_s3_h     UUID[] := ARRAY[gen_random_uuid(), gen_random_uuid()];
  v_off_s3_h2    UUID   := gen_random_uuid();
  v_cfg_s3_i     UUID[] := ARRAY[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_cfg_s3_j     UUID[] := ARRAY[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_off_s5_bt    UUID   := gen_random_uuid();
  v_off_s5_bl    UUID   := gen_random_uuid();
  v_off_s5_dm    UUID   := gen_random_uuid();
  v_off_s5_sapm  UUID   := gen_random_uuid();
  v_off_s5_idso  UUID   := gen_random_uuid();
  v_off_s5_cp    UUID   := gen_random_uuid();
  v_off_s5_be    UUID   := gen_random_uuid();
  v_cfg_s5_bt    UUID   := gen_random_uuid();
  v_cfg_s5_bl    UUID   := gen_random_uuid();
  v_cfg_s5_dm    UUID   := gen_random_uuid();
  v_cfg_s5_sapm  UUID   := gen_random_uuid();
  v_cfg_s5_idso  UUID   := gen_random_uuid();
  v_cfg_s5_cp    UUID   := gen_random_uuid();
  v_cfg_s5_be    UUID   := gen_random_uuid();
  v_off_mca      UUID   := gen_random_uuid();
  v_cfg_mca      UUID   := gen_random_uuid();

  -- Students & enrolments
  v_enr_a        UUID := gen_random_uuid();
  v_enr_b        UUID := gen_random_uuid();
  v_enr_c        UUID := gen_random_uuid();
  v_enr_d_ne     UUID := gen_random_uuid();
  v_enr_d_ab     UUID := gen_random_uuid();
  v_enr_e_pass   UUID := gen_random_uuid();
  v_enr_e_fail   UUID := gen_random_uuid();
  v_enr_f        UUID := gen_random_uuid();
  v_enr_g_fm     UUID := gen_random_uuid();
  v_enr_g_dm     UUID := gen_random_uuid();
  v_enr_h        UUID := gen_random_uuid();
  v_enr_i        UUID[] := ARRAY[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_enr_j        UUID[] := ARRAY[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  v_enr_mca      UUID := gen_random_uuid();

  -- Users for security tests (k)
  v_uid_bba_adm  UUID := gen_random_uuid();
  v_uid_mca_adm  UUID := gen_random_uuid();
  v_uid_fac      UUID := gen_random_uuid();
  v_batch_id     UUID;
  v_fac_batch_id UUID;

  -- Assertions
  v_r            RECORD;
  v_ranks        BIGINT[];
  v_cnt          INTEGER;
  v_blocked      BOOLEAN;
  v_passed       INTEGER := 0;
  v_failures     TEXT := '';
BEGIN
  SELECT id INTO v_prog_id FROM public.programme_levels WHERE level_code = 'UG' LIMIT 1;
  IF v_prog_id IS NULL THEN
    v_prog_id := gen_random_uuid();
    INSERT INTO public.programme_levels (id, level_code, level_name) VALUES (v_prog_id, 'UG', 'Undergraduate');
  END IF;

  INSERT INTO public.colleges (id, college_code, college_name)
  VALUES (v_college_id, 'RT-' || left(v_tag, 8), 'Result Test College');

  INSERT INTO public.result_rules (college_id, course_id, name, version, pass_percent_per_subject, class_pass_basis, is_active)
  VALUES (v_college_id, NULL, 'Test Default Rule', 1, 50.00, 'appeared', true);

  INSERT INTO public.academic_years (id, college_id, year_label, start_date, end_date, status, is_current)
  VALUES (v_year_id, v_college_id, '2026-RT-' || left(v_tag, 4), DATE '2026-06-01', DATE '2027-05-31', 'CURRENT', true);

  INSERT INTO public.courses (id, college_id, programme_level_id, course_code, course_name, duration_semesters)
  VALUES
    (v_course_bba, v_college_id, v_prog_id, 'TBBA', 'Test BBA', 6),
    (v_course_mca, v_college_id, v_prog_id, 'TMCA', 'Test MCA', 4);

  INSERT INTO public.semesters (id, course_id, semester_number, semester_name)
  VALUES
    (v_sem1,     v_course_bba, 1, 'Sem I'),
    (v_sem3,     v_course_bba, 3, 'Sem III'),
    (v_sem5,     v_course_bba, 5, 'Sem V'),
    (v_sem_mca1, v_course_mca, 1, 'MCA Sem I');

  INSERT INTO public.divisions (id, course_id, semester_id, division_code, division_name)
  VALUES
    (v_div_s1,   v_course_bba, v_sem1,     'A', 'Div A'),
    (v_div_s3,   v_course_bba, v_sem3,     'A', 'Div A'),
    (v_div_s3_h, v_course_bba, v_sem3,     'H', 'Div H'),
    (v_div_s3_i, v_course_bba, v_sem3,     'I', 'Div I'),
    (v_div_s3_j, v_course_bba, v_sem3,     'J', 'Div J'),
    (v_div_s5,   v_course_bba, v_sem5,     'A', 'Div A'),
    (v_div_mca1, v_course_mca, v_sem_mca1, 'A', 'Div A');

  INSERT INTO public.exam_types (id, college_id, exam_type_code, exam_type_name, category)
  VALUES (v_et_id, v_college_id, 'RTIA1', 'Test IA1', 'INTERNAL');

  INSERT INTO public.exam_instances (id, academic_year_id, course_id, semester_term, exam_type_id, exam_name, exam_sequence, start_date, end_date)
  VALUES
    (v_ex_s1,   v_year_id, v_course_bba, 'ODD', v_et_id, 'BBA Sem I IA1',   1, DATE '2026-09-01', DATE '2026-09-05'),
    (v_ex_s3,   v_year_id, v_course_bba, 'ODD', v_et_id, 'BBA Sem III IA1', 2, DATE '2026-09-06', DATE '2026-09-10'),
    (v_ex_s3_h, v_year_id, v_course_bba, 'ODD', v_et_id, 'BBA Sem III H',   3, DATE '2026-09-11', DATE '2026-09-12'),
    (v_ex_s3_i, v_year_id, v_course_bba, 'ODD', v_et_id, 'BBA Sem III I',   4, DATE '2026-09-13', DATE '2026-09-14'),
    (v_ex_s3_j, v_year_id, v_course_bba, 'ODD', v_et_id, 'BBA Sem III J',   5, DATE '2026-09-15', DATE '2026-09-16'),
    (v_ex_s5,   v_year_id, v_course_bba, 'ODD', v_et_id, 'BBA Sem V IA1',   6, DATE '2026-09-17', DATE '2026-09-20'),
    (v_ex_mca,  v_year_id, v_course_mca, 'ODD', v_et_id, 'MCA Sem I IA1',   1, DATE '2026-09-01', DATE '2026-09-05');

  -- Subjects
  INSERT INTO public.subjects (id, course_id, subject_code, subject_name, subject_category) VALUES
    (v_s1_ba,   v_course_bba, 'BA',    'Business Accounting', 'core'),
    (v_s1_mpa,  v_course_bba, 'MP&A',  'Management Principles', 'core'),
    (v_s1_ci,   v_course_bba, 'CI',    'Corporate Insights', 'core'),
    (v_s1_pdls, v_course_bba, 'PDLS',  'Personality Development', 'core'),
    (v_s1_itfm, v_course_bba, 'ITFM',  'IT for Managers', 'core'),
    (v_s1_eng,  v_course_bba, 'ENG1',  'English I', 'core'),
    (v_s3_fm,   v_course_bba, 'FM',    'Financial Management', 'core'),
    (v_s3_piem, v_course_bba, 'PIEM',  'Production Management', 'core'),
    (v_s3_hrm,  v_course_bba, 'HRM',   'Human Resource Management', 'core'),
    (v_s3_eng,  v_course_bba, 'ENG',   'English III', 'core'),
    (v_s3_qt,   v_course_bba, 'QT',    'Quantitative Techniques', 'core'),
    (v_s5_bt,   v_course_bba, 'BT',    'Business Taxation', 'core'),
    (v_s5_bl,   v_course_bba, 'BL',    'Business Law', 'core'),
    (v_s5_dm,   v_course_bba, 'DM',    'Derivatives Market', 'elective'),
    (v_s5_sapm, v_course_bba, 'SAPM',  'Security Analysis', 'elective'),
    (v_s5_idso, v_course_bba, 'IDSO',  'Digital Search Opt', 'elective'),
    (v_s5_cp,   v_course_bba, 'CP',    'Content Planning', 'elective'),
    (v_s5_be,   v_course_bba, 'BE',    'Brand Engagement', 'elective'),
    (v_mca_algo, v_course_mca, 'ALGO', 'Algorithms', 'core');

  -- Specialisations & electives
  INSERT INTO public.specialisations (id, course_id, name) VALUES
    (v_spec_fm, v_course_bba, 'Financial Markets'),
    (v_spec_dm, v_course_bba, 'Digital Marketing');

  INSERT INTO public.specialisation_electives (specialisation_id, course_id, slot, subject_id) VALUES
    (v_spec_fm, v_course_bba, 1, v_s5_dm),
    (v_spec_fm, v_course_bba, 2, v_s5_sapm),
    (v_spec_dm, v_course_bba, 1, v_s5_idso),
    (v_spec_dm, v_course_bba, 2, v_s5_cp),
    (v_spec_dm, v_course_bba, 3, v_s5_be);

  -- Sem I offerings + configs (max 40,40,40,50,20,20 = 210)
  DECLARE
    v_subjs UUID[] := ARRAY[v_s1_ba, v_s1_mpa, v_s1_ci, v_s1_pdls, v_s1_itfm, v_s1_eng];
    v_maxes NUMERIC[] := ARRAY[40, 40, 40, 50, 20, 20];
    v_oid   UUID;
  BEGIN
    FOR i IN 1..6 LOOP
      v_oid := gen_random_uuid();
      INSERT INTO public.academic_offerings (id, academic_year_id, course_id, semester_id, division_id, subject_id)
      VALUES (v_oid, v_year_id, v_course_bba, v_sem1, v_div_s1, v_subjs[i]);
      -- Leave passing_marks NULL to verify result_rules default (50%)
      INSERT INTO public.assessment_configs (id, offering_id, exam_id, max_marks, passing_marks, allow_decimal)
      VALUES (v_cfg_s1[i], v_oid, v_ex_s1, v_maxes[i], NULL, true);
    END LOOP;
  END;

  -- Sem III offerings + configs (a-e) max 40,40,40,20,20 = 160
  DECLARE
    v_subjs UUID[] := ARRAY[v_s3_fm, v_s3_piem, v_s3_hrm, v_s3_eng, v_s3_qt];
    v_maxes NUMERIC[] := ARRAY[40, 40, 40, 20, 20];
    v_oid   UUID;
  BEGIN
    FOR i IN 1..5 LOOP
      v_oid := gen_random_uuid();
      INSERT INTO public.academic_offerings (id, academic_year_id, course_id, semester_id, division_id, subject_id)
      VALUES (v_oid, v_year_id, v_course_bba, v_sem3, v_div_s3, v_subjs[i]);
      INSERT INTO public.assessment_configs (id, offering_id, exam_id, max_marks, passing_marks, allow_decimal)
      VALUES (v_cfg_s3[i], v_oid, v_ex_s3, v_maxes[i], v_maxes[i] * 0.5, true);

      v_oid := gen_random_uuid();
      INSERT INTO public.academic_offerings (id, academic_year_id, course_id, semester_id, division_id, subject_id)
      VALUES (v_oid, v_year_id, v_course_bba, v_sem3, v_div_s3_i, v_subjs[i]);
      INSERT INTO public.assessment_configs (id, offering_id, exam_id, max_marks, passing_marks, allow_decimal)
      VALUES (v_cfg_s3_i[i], v_oid, v_ex_s3_i, v_maxes[i], v_maxes[i] * 0.5, true);

      v_oid := gen_random_uuid();
      INSERT INTO public.academic_offerings (id, academic_year_id, course_id, semester_id, division_id, subject_id)
      VALUES (v_oid, v_year_id, v_course_bba, v_sem3, v_div_s3_j, v_subjs[i]);
      INSERT INTO public.assessment_configs (id, offering_id, exam_id, max_marks, passing_marks, allow_decimal)
      VALUES (v_cfg_s3_j[i], v_oid, v_ex_s3_j, v_maxes[i], v_maxes[i] * 0.5, true);
    END LOOP;
  END;

  -- Sem III Div H (incomplete + submit_marks test)
  DECLARE
    v_oid1 UUID := gen_random_uuid();
  BEGIN
    INSERT INTO public.academic_offerings (id, academic_year_id, course_id, semester_id, division_id, subject_id) VALUES
      (v_oid1,      v_year_id, v_course_bba, v_sem3, v_div_s3_h, v_s3_fm),
      (v_off_s3_h2, v_year_id, v_course_bba, v_sem3, v_div_s3_h, v_s3_piem);
    INSERT INTO public.assessment_configs (id, offering_id, exam_id, max_marks, passing_marks, allow_decimal) VALUES
      (v_cfg_s3_h[1], v_oid1,      v_ex_s3_h, 40, 20, true),
      (v_cfg_s3_h[2], v_off_s3_h2, v_ex_s3_h, 40, 20, true);
  END;

  -- Sem V offerings + configs (electives)
  INSERT INTO public.academic_offerings (id, academic_year_id, course_id, semester_id, division_id, subject_id) VALUES
    (v_off_s5_bt,   v_year_id, v_course_bba, v_sem5, v_div_s5, v_s5_bt),
    (v_off_s5_bl,   v_year_id, v_course_bba, v_sem5, v_div_s5, v_s5_bl),
    (v_off_s5_dm,   v_year_id, v_course_bba, v_sem5, v_div_s5, v_s5_dm),
    (v_off_s5_sapm, v_year_id, v_course_bba, v_sem5, v_div_s5, v_s5_sapm),
    (v_off_s5_idso, v_year_id, v_course_bba, v_sem5, v_div_s5, v_s5_idso),
    (v_off_s5_cp,   v_year_id, v_course_bba, v_sem5, v_div_s5, v_s5_cp),
    (v_off_s5_be,   v_year_id, v_course_bba, v_sem5, v_div_s5, v_s5_be),
    (v_off_mca,     v_year_id, v_course_mca, v_sem_mca1, v_div_mca1, v_mca_algo);

  INSERT INTO public.assessment_configs (id, offering_id, exam_id, max_marks, passing_marks, allow_decimal) VALUES
    (v_cfg_s5_bt,   v_off_s5_bt,   v_ex_s5, 40, 20, true),
    (v_cfg_s5_bl,   v_off_s5_bl,   v_ex_s5, 40, 20, true),
    (v_cfg_s5_dm,   v_off_s5_dm,   v_ex_s5, 40, 20, true),
    (v_cfg_s5_sapm, v_off_s5_sapm, v_ex_s5, 40, 20, true),
    (v_cfg_s5_idso, v_off_s5_idso, v_ex_s5, 40, 20, true),
    (v_cfg_s5_cp,   v_off_s5_cp,   v_ex_s5, 40, 20, true),
    (v_cfg_s5_be,   v_off_s5_be,   v_ex_s5, 40, 20, true),
    (v_cfg_mca,     v_off_mca,     v_ex_mca, 50, 25, true);

  -- Helper: create synthetic students & enrolments
  DECLARE
    v_sid UUID;
    v_all_specs UUID[] := ARRAY[
      v_enr_a, v_enr_b, v_enr_c, v_enr_d_ne, v_enr_d_ab, v_enr_e_pass, v_enr_e_fail,
      v_enr_f, v_enr_g_fm, v_enr_g_dm, v_enr_h, v_enr_mca
    ];
    v_idx INTEGER := 0;
  BEGIN
    FOREACH v_sid IN ARRAY v_all_specs LOOP
      v_idx := v_idx + 1;
      INSERT INTO public.students (id, college_id, admission_number, university_register_number, full_name)
      VALUES (v_sid, v_college_id, 'RT-ADM-' || v_idx || '-' || left(v_tag, 4), 'RT-USN-' || v_idx || '-' || left(v_tag, 4), 'Test Student ' || v_idx);
    END LOOP;
    FOR i IN 1..5 LOOP
      INSERT INTO public.students (id, college_id, admission_number, university_register_number, full_name)
      VALUES (v_enr_i[i], v_college_id, 'RT-I-' || i || '-' || left(v_tag, 4), 'RT-UI-' || i || '-' || left(v_tag, 4), 'Rank Student ' || i);
    END LOOP;
    FOR i IN 1..4 LOOP
      INSERT INTO public.students (id, college_id, admission_number, university_register_number, full_name)
      VALUES (v_enr_j[i], v_college_id, 'RT-J-' || i || '-' || left(v_tag, 4), 'RT-UJ-' || i || '-' || left(v_tag, 4), 'Summary Student ' || i);
    END LOOP;
  END;

  INSERT INTO public.student_enrolments (id, student_id, academic_year_id, course_id, semester_id, division_id, roll_number, specialisation_id) VALUES
    (v_enr_a,      v_enr_a,      v_year_id, v_course_bba, v_sem3, v_div_s3, '01', NULL),
    (v_enr_b,      v_enr_b,      v_year_id, v_course_bba, v_sem3, v_div_s3, '02', NULL),
    (v_enr_c,      v_enr_c,      v_year_id, v_course_bba, v_sem3, v_div_s3, '03', NULL),
    (v_enr_d_ne,   v_enr_d_ne,   v_year_id, v_course_bba, v_sem3, v_div_s3, '04', NULL),
    (v_enr_d_ab,   v_enr_d_ab,   v_year_id, v_course_bba, v_sem3, v_div_s3, '05', NULL),
    (v_enr_e_pass, v_enr_e_pass, v_year_id, v_course_bba, v_sem3, v_div_s3, '06', NULL),
    (v_enr_e_fail, v_enr_e_fail, v_year_id, v_course_bba, v_sem3, v_div_s3, '07', NULL),
    (v_enr_f,      v_enr_f,      v_year_id, v_course_bba, v_sem1, v_div_s1, '01', NULL),
    (v_enr_g_fm,   v_enr_g_fm,   v_year_id, v_course_bba, v_sem5, v_div_s5, '01', v_spec_fm),
    (v_enr_g_dm,   v_enr_g_dm,   v_year_id, v_course_bba, v_sem5, v_div_s5, '02', v_spec_dm),
    (v_enr_h,      v_enr_h,      v_year_id, v_course_bba, v_sem3, v_div_s3_h, '01', NULL),
    (v_enr_mca,    v_enr_mca,    v_year_id, v_course_mca, v_sem_mca1, v_div_mca1, '01', NULL);

  FOR i IN 1..5 LOOP
    INSERT INTO public.student_enrolments (id, student_id, academic_year_id, course_id, semester_id, division_id, roll_number)
    VALUES (v_enr_i[i], v_enr_i[i], v_year_id, v_course_bba, v_sem3, v_div_s3_i, lpad(i::TEXT, 2, '0'));
  END LOOP;
  FOR i IN 1..4 LOOP
    INSERT INTO public.student_enrolments (id, student_id, academic_year_id, course_id, semester_id, division_id, roll_number)
    VALUES (v_enr_j[i], v_enr_j[i], v_year_id, v_course_bba, v_sem3, v_div_s3_j, lpad(i::TEXT, 2, '0'));
  END LOOP;

  -- Enter marks for (a)-(e)
  INSERT INTO public.marks_entries (enrolment_id, assessment_config_id, marks_obtained, attendance_status) VALUES
    -- (a) [36,39,35,20,18] -> 148, 92.5%, PASS
    (v_enr_a, v_cfg_s3[1], 36, 'present'), (v_enr_a, v_cfg_s3[2], 39, 'present'), (v_enr_a, v_cfg_s3[3], 35, 'present'), (v_enr_a, v_cfg_s3[4], 20, 'present'), (v_enr_a, v_cfg_s3[5], 18, 'present'),
    -- (b) [19,31,33,18,19] -> 120, 75%, FAIL, failed_subject_count 1
    (v_enr_b, v_cfg_s3[1], 19, 'present'), (v_enr_b, v_cfg_s3[2], 31, 'present'), (v_enr_b, v_cfg_s3[3], 33, 'present'), (v_enr_b, v_cfg_s3[4], 18, 'present'), (v_enr_b, v_cfg_s3[5], 19, 'present'),
    -- (c) [AB,35,28,MPC,NE] -> 63, 39.375%, FAIL
    (v_enr_c, v_cfg_s3[1], NULL, 'absent'), (v_enr_c, v_cfg_s3[2], 35, 'present'), (v_enr_c, v_cfg_s3[3], 28, 'present'), (v_enr_c, v_cfg_s3[4], NULL, 'malpractice'), (v_enr_c, v_cfg_s3[5], NULL, 'not_eligible'),
    -- (d) five NE & five AB
    (v_enr_d_ne, v_cfg_s3[1], NULL, 'not_eligible'), (v_enr_d_ne, v_cfg_s3[2], NULL, 'not_eligible'), (v_enr_d_ne, v_cfg_s3[3], NULL, 'not_eligible'), (v_enr_d_ne, v_cfg_s3[4], NULL, 'not_eligible'), (v_enr_d_ne, v_cfg_s3[5], NULL, 'not_eligible'),
    (v_enr_d_ab, v_cfg_s3[1], NULL, 'absent'), (v_enr_d_ab, v_cfg_s3[2], NULL, 'absent'), (v_enr_d_ab, v_cfg_s3[3], NULL, 'absent'), (v_enr_d_ab, v_cfg_s3[4], NULL, 'absent'), (v_enr_d_ab, v_cfg_s3[5], NULL, 'absent'),
    -- (e) exact 50% PASS & 9.5 FAIL
    (v_enr_e_pass, v_cfg_s3[1], 20, 'present'), (v_enr_e_pass, v_cfg_s3[2], 20, 'present'), (v_enr_e_pass, v_cfg_s3[3], 20, 'present'), (v_enr_e_pass, v_cfg_s3[4], 10, 'present'), (v_enr_e_pass, v_cfg_s3[5], 10, 'present'),
    (v_enr_e_fail, v_cfg_s3[1], 20, 'present'), (v_enr_e_fail, v_cfg_s3[2], 20, 'present'), (v_enr_e_fail, v_cfg_s3[3], 20, 'present'), (v_enr_e_fail, v_cfg_s3[4], 10, 'present'), (v_enr_e_fail, v_cfg_s3[5], 9.5, 'present'),
    -- (f) Sem I [39,37,39,49,20,15] -> 199 / 210, 94.7619%, PASS
    (v_enr_f, v_cfg_s1[1], 39, 'present'), (v_enr_f, v_cfg_s1[2], 37, 'present'), (v_enr_f, v_cfg_s1[3], 39, 'present'), (v_enr_f, v_cfg_s1[4], 49, 'present'), (v_enr_f, v_cfg_s1[5], 20, 'present'), (v_enr_f, v_cfg_s1[6], 15, 'present'),
    -- (g) Electives: FM [40,37,40,39] -> 156/160; DM [38,36,40,35,38] -> 187/200
    (v_enr_g_fm, v_cfg_s5_bt,   40, 'present'), (v_enr_g_fm, v_cfg_s5_bl,   37, 'present'), (v_enr_g_fm, v_cfg_s5_dm,   40, 'present'), (v_enr_g_fm, v_cfg_s5_sapm, 39, 'present'),
    (v_enr_g_dm, v_cfg_s5_bt,   38, 'present'), (v_enr_g_dm, v_cfg_s5_bl,   36, 'present'), (v_enr_g_dm, v_cfg_s5_idso, 40, 'present'), (v_enr_g_dm, v_cfg_s5_cp,   35, 'present'), (v_enr_g_dm, v_cfg_s5_be, 38, 'present'),
    -- (h) Missing 2nd subject -> INCOMPLETE
    (v_enr_h, v_cfg_s3_h[1], 30, 'present'),
    -- (i) Ranks: totals [148,143,140,140,130]
    (v_enr_i[1], v_cfg_s3_i[1], 38, 'present'), (v_enr_i[1], v_cfg_s3_i[2], 38, 'present'), (v_enr_i[1], v_cfg_s3_i[3], 36, 'present'), (v_enr_i[1], v_cfg_s3_i[4], 18, 'present'), (v_enr_i[1], v_cfg_s3_i[5], 18, 'present'),
    (v_enr_i[2], v_cfg_s3_i[1], 35, 'present'), (v_enr_i[2], v_cfg_s3_i[2], 36, 'present'), (v_enr_i[2], v_cfg_s3_i[3], 36, 'present'), (v_enr_i[2], v_cfg_s3_i[4], 18, 'present'), (v_enr_i[2], v_cfg_s3_i[5], 18, 'present'),
    (v_enr_i[3], v_cfg_s3_i[1], 35, 'present'), (v_enr_i[3], v_cfg_s3_i[2], 35, 'present'), (v_enr_i[3], v_cfg_s3_i[3], 34, 'present'), (v_enr_i[3], v_cfg_s3_i[4], 18, 'present'), (v_enr_i[3], v_cfg_s3_i[5], 18, 'present'),
    (v_enr_i[4], v_cfg_s3_i[1], 34, 'present'), (v_enr_i[4], v_cfg_s3_i[2], 36, 'present'), (v_enr_i[4], v_cfg_s3_i[3], 34, 'present'), (v_enr_i[4], v_cfg_s3_i[4], 18, 'present'), (v_enr_i[4], v_cfg_s3_i[5], 18, 'present'),
    (v_enr_i[5], v_cfg_s3_i[1], 30, 'present'), (v_enr_i[5], v_cfg_s3_i[2], 32, 'present'), (v_enr_i[5], v_cfg_s3_i[3], 32, 'present'), (v_enr_i[5], v_cfg_s3_i[4], 18, 'present'), (v_enr_i[5], v_cfg_s3_i[5], 18, 'present'),
    -- (j) 1 PASS, 1 FAIL, 1 fully NE, 1 fully AB
    (v_enr_j[1], v_cfg_s3_j[1], 30, 'present'), (v_enr_j[1], v_cfg_s3_j[2], 30, 'present'), (v_enr_j[1], v_cfg_s3_j[3], 30, 'present'), (v_enr_j[1], v_cfg_s3_j[4], 15, 'present'), (v_enr_j[1], v_cfg_s3_j[5], 15, 'present'),
    (v_enr_j[2], v_cfg_s3_j[1], 15, 'present'), (v_enr_j[2], v_cfg_s3_j[2], 30, 'present'), (v_enr_j[2], v_cfg_s3_j[3], 30, 'present'), (v_enr_j[2], v_cfg_s3_j[4], 15, 'present'), (v_enr_j[2], v_cfg_s3_j[5], 15, 'present'),
    (v_enr_j[3], v_cfg_s3_j[1], NULL, 'not_eligible'), (v_enr_j[3], v_cfg_s3_j[2], NULL, 'not_eligible'), (v_enr_j[3], v_cfg_s3_j[3], NULL, 'not_eligible'), (v_enr_j[3], v_cfg_s3_j[4], NULL, 'not_eligible'), (v_enr_j[3], v_cfg_s3_j[5], NULL, 'not_eligible'),
    (v_enr_j[4], v_cfg_s3_j[1], NULL, 'absent'), (v_enr_j[4], v_cfg_s3_j[2], NULL, 'absent'), (v_enr_j[4], v_cfg_s3_j[3], NULL, 'absent'), (v_enr_j[4], v_cfg_s3_j[4], NULL, 'absent'), (v_enr_j[4], v_cfg_s3_j[5], NULL, 'absent'),
    -- MCA
    (v_enr_mca, v_cfg_mca, 40, 'present');

  -- Approve submissions for (a)-(g), (i), (j), MCA (leave v_ex_s3_h draft for test h!)
  UPDATE public.marks_submissions
  SET status = 'approved'
  WHERE exam_id IN (v_ex_s1, v_ex_s3, v_ex_s3_i, v_ex_s3_j, v_ex_s5, v_ex_mca);

  -- TEST (a)
  SELECT * INTO v_r FROM public.v_student_exam_result WHERE enrolment_id = v_enr_a;
  IF v_r.total_obtained = 148 AND v_r.total_max = 160 AND v_r.percentage = 92.5 AND v_r.overall_result = 'PASS' THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL a] got total=%s max=%s pct=%s res=%s; ', v_r.total_obtained, v_r.total_max, v_r.percentage, v_r.overall_result);
  END IF;

  -- TEST (b)
  SELECT * INTO v_r FROM public.v_student_exam_result WHERE enrolment_id = v_enr_b;
  IF v_r.total_obtained = 120 AND v_r.total_max = 160 AND v_r.percentage = 75 AND v_r.overall_result = 'FAIL' AND v_r.failed_subject_count = 1 THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL b] got total=%s pct=%s res=%s failed=%s; ', v_r.total_obtained, v_r.percentage, v_r.overall_result, v_r.failed_subject_count);
  END IF;

  -- TEST (c)
  SELECT * INTO v_r FROM public.v_student_exam_result WHERE enrolment_id = v_enr_c;
  IF v_r.total_obtained = 63 AND v_r.total_max = 160 AND round(v_r.percentage, 3) = 39.375
     AND v_r.overall_result = 'FAIL' AND v_r.absent_count = 1 AND v_r.malpractice_count = 1
     AND v_r.not_eligible_count = 1 AND v_r.appeared = true THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL c] got total=%s pct=%s res=%s ab=%s mpc=%s ne=%s app=%s; ',
      v_r.total_obtained, v_r.percentage, v_r.overall_result, v_r.absent_count, v_r.malpractice_count, v_r.not_eligible_count, v_r.appeared);
  END IF;

  -- TEST (d)
  SELECT * INTO v_r FROM public.v_student_exam_result WHERE enrolment_id = v_enr_d_ne;
  IF v_r.total_obtained = 0 AND v_r.percentage = 0 AND v_r.overall_result = 'FAIL'
     AND v_r.fully_not_eligible = true AND v_r.appeared = false AND v_r.rank_in_division IS NULL THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL d-ne] got total=%s pct=%s res=%s fne=%s app=%s rank=%s; ',
      v_r.total_obtained, v_r.percentage, v_r.overall_result, v_r.fully_not_eligible, v_r.appeared, v_r.rank_in_division);
  END IF;

  SELECT * INTO v_r FROM public.v_student_exam_result WHERE enrolment_id = v_enr_d_ab;
  IF v_r.fully_absent = true AND v_r.appeared = false AND v_r.rank_in_division IS NULL THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL d-ab] got fab=%s app=%s rank=%s; ', v_r.fully_absent, v_r.appeared, v_r.rank_in_division);
  END IF;

  -- TEST (e)
  SELECT * INTO v_r FROM public.v_student_exam_result WHERE enrolment_id = v_enr_e_pass;
  IF v_r.total_obtained = 80 AND v_r.percentage = 50 AND v_r.overall_result = 'PASS' THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL e-pass] got total=%s pct=%s res=%s; ', v_r.total_obtained, v_r.percentage, v_r.overall_result);
  END IF;

  SELECT * INTO v_r FROM public.v_student_exam_result WHERE enrolment_id = v_enr_e_fail;
  IF v_r.overall_result = 'FAIL' AND v_r.near_miss = true THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL e-fail] got res=%s near_miss=%s; ', v_r.overall_result, v_r.near_miss);
  END IF;

  -- Unlock temporarily to test 9.3 step error directly
  UPDATE public.marks_submissions SET status = 'draft' WHERE exam_id = v_ex_s3;
  v_blocked := false;
  BEGIN
    UPDATE public.marks_entries SET marks_obtained = 9.3 WHERE enrolment_id = v_enr_e_fail AND assessment_config_id = v_cfg_s3[5];
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  UPDATE public.marks_submissions SET status = 'approved' WHERE exam_id = v_ex_s3;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL e-step] 9.3 was not rejected; '; END IF;

  -- TEST (f)
  SELECT * INTO v_r FROM public.v_student_exam_result WHERE enrolment_id = v_enr_f;
  IF v_r.total_obtained = 199 AND v_r.total_max = 210 AND round(v_r.percentage, 4) = 94.7619 AND v_r.overall_result = 'PASS' THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL f] got total=%s max=%s pct=%s res=%s; ', v_r.total_obtained, v_r.total_max, round(v_r.percentage, 4), v_r.overall_result);
  END IF;

  -- TEST (g)
  SELECT * INTO v_r FROM public.v_student_exam_result WHERE enrolment_id = v_enr_g_fm;
  IF v_r.total_obtained = 156 AND v_r.total_max = 160 AND v_r.percentage = 97.5 AND v_r.overall_result = 'PASS' AND v_r.subject_count = 4 THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL g-fm] got total=%s max=%s pct=%s res=%s cnt=%s; ', v_r.total_obtained, v_r.total_max, v_r.percentage, v_r.overall_result, v_r.subject_count);
  END IF;

  SELECT * INTO v_r FROM public.v_student_exam_result WHERE enrolment_id = v_enr_g_dm;
  IF v_r.total_obtained = 187 AND v_r.total_max = 200 AND v_r.percentage = 93.5 AND v_r.overall_result = 'PASS' AND v_r.subject_count = 5 THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL g-dm] got total=%s max=%s pct=%s res=%s cnt=%s; ', v_r.total_obtained, v_r.total_max, v_r.percentage, v_r.overall_result, v_r.subject_count);
  END IF;

  -- Inserting E3 (BE) marks on Financial Markets student must fail
  UPDATE public.marks_submissions SET status = 'draft' WHERE offering_id = v_off_s5_be AND exam_id = v_ex_s5;
  v_blocked := false;
  BEGIN
    INSERT INTO public.marks_entries (enrolment_id, assessment_config_id, marks_obtained, attendance_status)
    VALUES (v_enr_g_fm, v_cfg_s5_be, 25, 'present');
  EXCEPTION WHEN check_violation THEN
    v_blocked := true;
  END;
  UPDATE public.marks_submissions SET status = 'approved' WHERE offering_id = v_off_s5_be AND exam_id = v_ex_s5;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL g-reject] E3 marks allowed on Financial Markets student; '; END IF;

  -- TEST (h)
  SELECT * INTO v_r FROM public.get_exam_summary(v_ex_s3_h, v_course_bba, v_sem3, v_div_s3_h, NULL, true);
  IF v_r.incomplete = 1 AND v_r.passed = 0 AND v_r.failed = 0 THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL h-inc] got inc=%s passed=%s failed=%s; ', v_r.incomplete, v_r.passed, v_r.failed);
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.submit_marks(v_off_s3_h2, v_ex_s3_h);
  EXCEPTION WHEN invalid_parameter_value THEN
    v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL h-submit] submit_marks allowed incomplete offering; '; END IF;

  -- TEST (i)
  SELECT array_agg(rank_in_division ORDER BY total_obtained DESC)
  INTO v_ranks
  FROM public.v_student_exam_result
  WHERE exam_id = v_ex_s3_i;
  IF v_ranks = ARRAY[1, 2, 3, 3, 5]::BIGINT[] THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL i] got ranks=%s (expected {1,2,3,3,5}); ', v_ranks::TEXT);
  END IF;

  -- TEST (j)
  SELECT * INTO v_r FROM public.get_exam_summary(v_ex_s3_j, v_course_bba, v_sem3, v_div_s3_j, NULL, false);
  IF v_r.enrolled = 4 AND v_r.appeared = 2 AND v_r.passed = 1
     AND v_r.pass_pct_of_appeared = 50 AND v_r.pass_pct_of_enrolled = 25 THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || format('[FAIL j] got enr=%s app=%s pass=%s pct_app=%s pct_enr=%s; ',
      v_r.enrolled, v_r.appeared, v_r.passed, v_r.pass_pct_of_appeared, v_r.pass_pct_of_enrolled);
  END IF;

  -- TEST (k): Security & RBAC isolation
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) VALUES
    (v_uid_bba_adm, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rt-bba-' || v_tag || '@test.local', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_mca_adm, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rt-mca-' || v_tag || '@test.local', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_fac,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rt-fac-' || v_tag || '@test.local', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

  INSERT INTO public.profiles (id, college_id, username, email, full_name, account_status) VALUES
    (v_uid_bba_adm, v_college_id, 'rtbba' || left(v_tag, 10), 'rt-bba-' || v_tag || '@test.local', 'Test BBA Admin', 'active'),
    (v_uid_mca_adm, v_college_id, 'rtmca' || left(v_tag, 10), 'rt-mca-' || v_tag || '@test.local', 'Test MCA Admin', 'active'),
    (v_uid_fac,     v_college_id, 'rtfac' || left(v_tag, 10), 'rt-fac-' || v_tag || '@test.local', 'Test BBA Faculty', 'active');

  INSERT INTO public.user_roles (user_id, role_code) VALUES
    (v_uid_bba_adm, 'COLLEGE_ADMIN'),
    (v_uid_mca_adm, 'COLLEGE_ADMIN'),
    (v_uid_fac,     'FACULTY');

  INSERT INTO public.user_data_scopes (user_id, scope_type, course_id, scope_label, access_level) VALUES
    (v_uid_bba_adm, 'course', v_course_bba, 'Test BBA', 'WRITE'),
    (v_uid_mca_adm, 'course', v_course_mca, 'Test MCA', 'WRITE');

  -- Assign faculty ONLY to BT offering (not BL)
  INSERT INTO public.faculty_offering_assignments (faculty_user_id, offering_id, is_faculty, is_subject_incharge)
  VALUES (v_uid_fac, v_off_s5_bt, true, false);

  -- Create a BBA staging batch owned by BBA Admin
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_bba_adm, 'role', 'authenticated')::TEXT, true);
  SET LOCAL ROLE authenticated;

  v_batch_id := public.create_import_batch(
    jsonb_build_object(
      'academic_year_id', v_year_id,
      'course_id', v_course_bba,
      'semester_id', v_sem3,
      'division_id', v_div_s3,
      'exam_id', v_ex_s3,
      'file_name', 'bba-test.xlsx'
    ),
    'hash-bba-1'
  );
  PERFORM public.stage_marks_import(
    v_batch_id,
    jsonb_build_array(jsonb_build_object(
      'row_number', 1, 'roll_number', '01', 'student_name', 'Test Student 1',
      'cells', jsonb_build_array(jsonb_build_object('code', 'FM', 'value', '36', 'max_marks', 40))
    ))
  );

  SELECT count(*) INTO v_cnt FROM public.get_exam_sheet(v_ex_s3, v_div_s3, false);
  IF v_cnt = 7 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL k-bba-sheet] got %s rows (expected 7); ', v_cnt); END IF;

  SELECT count(*) INTO v_cnt FROM public.marks_import_rows WHERE import_batch_id = v_batch_id;
  IF v_cnt = 1 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL k-bba-stage] got %s rows (expected 1); ', v_cnt); END IF;

  SELECT enrolled INTO v_cnt FROM public.get_exam_summary(v_ex_s3, v_course_bba, v_sem3, v_div_s3, NULL, false);
  IF v_cnt = 7 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL k-bba-sum] got %s (expected 7); ', v_cnt); END IF;

  RESET ROLE;

  -- MCA Admin must see 0 BBA sheets, summaries, and staging rows
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_mca_adm, 'role', 'authenticated')::TEXT, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_cnt FROM public.get_exam_sheet(v_ex_s3, v_div_s3, false);
  IF v_cnt = 0 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL k-mca-sheet] leaked %s BBA rows; ', v_cnt); END IF;

  SELECT enrolled INTO v_cnt FROM public.get_exam_summary(v_ex_s3, v_course_bba, v_sem3, v_div_s3, NULL, false);
  IF v_cnt = 0 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL k-mca-sum] leaked %s BBA enrolled; ', v_cnt); END IF;

  SELECT count(*) INTO v_cnt FROM public.marks_import_rows WHERE import_batch_id = v_batch_id;
  IF v_cnt = 0 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL k-mca-stage] leaked %s BBA staging rows; ', v_cnt); END IF;

  RESET ROLE;

  -- Faculty cannot import for unassigned offering (BL) and cannot commit with p_approve=true
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_fac, 'role', 'authenticated')::TEXT, true);
  SET LOCAL ROLE authenticated;

  v_fac_batch_id := public.create_import_batch(
    jsonb_build_object(
      'academic_year_id', v_year_id,
      'course_id', v_course_bba,
      'semester_id', v_sem5,
      'division_id', v_div_s5,
      'exam_id', v_ex_s5,
      'file_name', 'fac-test.xlsx'
    ),
    'hash-fac-1'
  );
  PERFORM public.stage_marks_import(
    v_fac_batch_id,
    jsonb_build_array(jsonb_build_object(
      'row_number', 1, 'roll_number', '01', 'student_name', 'Test Student 9',
      'cells', jsonb_build_array(jsonb_build_object('code', 'BL', 'value', '30', 'max_marks', 40))
    ))
  );

  SELECT count(*) INTO v_cnt
  FROM public.marks_import_rows mir
  CROSS JOIN jsonb_array_elements(mir.issues) iss
  WHERE mir.import_batch_id = v_fac_batch_id
    AND iss->>'code' = 'NOT_ASSIGNED_OFFERING';
  IF v_cnt >= 1 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL k-fac-unassigned] did not flag unassigned offering; '; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.commit_marks_import(v_fac_batch_id, true, false, true);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL k-fac-approve] commit with p_approve=true allowed without MARKS_IMPORT_APPROVE; '; END IF;

  RESET ROLE;

  -- anon reads nothing
  PERFORM set_config('request.jwt.claims', '{}', true);
  SET LOCAL ROLE anon;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.v_student_exam_result LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL k-anon-view] anon read v_student_exam_result; '; END IF;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.marks_import_rows LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL k-anon-stage] anon read marks_import_rows; '; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.get_exam_summary(v_ex_s3, v_course_bba, v_sem3, v_div_s3, NULL, false);
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL k-anon-fn] anon called get_exam_summary; '; END IF;

  RESET ROLE;

  IF v_failures <> '' THEN
    RAISE EXCEPTION 'RESULT TESTS FAILED (% passed). Rolled back. Failures: %', v_passed, v_failures;
  END IF;

  RAISE EXCEPTION 'RESULT TESTS PASSED (% checks). Rolled back, nothing saved.', v_passed;
END $$;

ROLLBACK;
