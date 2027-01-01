-- ============================================================================
-- 16_verify_security.sql
-- KLE College Result Analysis System
-- Single-transaction self-test that creates temporary fixtures as postgres,
-- impersonates BCA College Admin, MCA College Admin, Super Admin, Faculty, and
-- anon, asserts isolation and privilege enforcement, and ALWAYS rolls back via
-- RAISE EXCEPTION at the end so zero test rows are persisted.
--
-- Run AFTER 13, 14, and 15. Run the entire file with nothing selected.
-- Expected outcome: ERROR: SECURITY TESTS PASSED (<N> checks). Rolled back, nothing saved.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_college_id        UUID := gen_random_uuid();
  v_prog_level_id     UUID;
  v_year_id           UUID := gen_random_uuid();
  v_course_bca        UUID := gen_random_uuid();
  v_course_mca        UUID := gen_random_uuid();
  v_sem_bca           UUID := gen_random_uuid();
  v_sem_mca           UUID := gen_random_uuid();
  v_div_bca           UUID := gen_random_uuid();
  v_div_mca           UUID := gen_random_uuid();
  v_subj_bca          UUID := gen_random_uuid();
  v_subj_bca_2        UUID := gen_random_uuid();
  v_subj_mca          UUID := gen_random_uuid();
  v_off_bca           UUID := gen_random_uuid();
  v_off_bca_2         UUID := gen_random_uuid();
  v_off_mca           UUID := gen_random_uuid();
  v_exam_type_id      UUID := gen_random_uuid();
  v_exam_bca          UUID := gen_random_uuid();
  v_exam_mca          UUID := gen_random_uuid();
  v_cfg_bca           UUID := gen_random_uuid();
  v_cfg_bca_2         UUID := gen_random_uuid();
  v_cfg_mca           UUID := gen_random_uuid();
  v_stu_bca           UUID := gen_random_uuid();
  v_stu_mca           UUID := gen_random_uuid();
  v_enr_bca           UUID := gen_random_uuid();
  v_enr_mca           UUID := gen_random_uuid();
  v_sub_bca_id        UUID;
  v_uid_super         UUID := gen_random_uuid();
  v_uid_admin_bca     UUID := gen_random_uuid();
  v_uid_admin_mca     UUID := gen_random_uuid();
  v_uid_faculty_bca   UUID := gen_random_uuid();
  v_tag               TEXT := replace(gen_random_uuid()::text, '-', '');
  v_cnt               INTEGER;
  v_passed            INTEGER := 0;
  v_failures          TEXT := '';
  v_blocked           BOOLEAN;
  v_event_id          UUID;
BEGIN
  -- Helper logic: record check results inline
  -- 1. Seed temporary reference and academic fixtures inside this transaction
  SELECT id INTO v_prog_level_id FROM public.programme_levels WHERE level_code = 'UG' LIMIT 1;
  IF v_prog_level_id IS NULL THEN
    v_prog_level_id := gen_random_uuid();
    INSERT INTO public.programme_levels (id, level_code, level_name)
    VALUES (v_prog_level_id, 'UG', 'Undergraduate');
  END IF;

  INSERT INTO public.colleges (id, college_code, college_name)
  VALUES (v_college_id, 'TST-' || left(v_tag, 8), 'Security Test College');

  INSERT INTO public.academic_years (id, college_id, year_label, start_date, end_date, status, is_current)
  VALUES (v_year_id, v_college_id, '2026-TST-' || left(v_tag, 4), DATE '2026-06-01', DATE '2027-05-31', 'CURRENT', true);

  INSERT INTO public.courses (id, college_id, programme_level_id, course_code, course_name, duration_semesters)
  VALUES
    (v_course_bca, v_college_id, v_prog_level_id, 'TBCA', 'Test BCA', 6),
    (v_course_mca, v_college_id, v_prog_level_id, 'TMCA', 'Test MCA', 4);

  INSERT INTO public.semesters (id, course_id, semester_number, semester_name)
  VALUES
    (v_sem_bca, v_course_bca, 1, 'BCA Sem 1'),
    (v_sem_mca, v_course_mca, 1, 'MCA Sem 1');

  INSERT INTO public.divisions (id, course_id, semester_id, division_code, division_name)
  VALUES
    (v_div_bca, v_course_bca, v_sem_bca, 'A', 'Div A'),
    (v_div_mca, v_course_mca, v_sem_mca, 'A', 'Div A');

  INSERT INTO public.subjects (id, course_id, subject_code, subject_name)
  VALUES
    (v_subj_bca,   v_course_bca, 'BCA101', 'Test C Programming'),
    (v_subj_bca_2, v_course_bca, 'BCA102', 'Test DBMS'),
    (v_subj_mca,   v_course_mca, 'MCA101', 'Test Algorithms');

  INSERT INTO public.academic_offerings (id, academic_year_id, course_id, semester_id, division_id, subject_id)
  VALUES
    (v_off_bca,   v_year_id, v_course_bca, v_sem_bca, v_div_bca, v_subj_bca),
    (v_off_bca_2, v_year_id, v_course_bca, v_sem_bca, v_div_bca, v_subj_bca_2),
    (v_off_mca,   v_year_id, v_course_mca, v_sem_mca, v_div_mca, v_subj_mca);

  INSERT INTO public.exam_types (id, college_id, exam_type_code, exam_type_name, category)
  VALUES (v_exam_type_id, v_college_id, 'TIA1', 'Test IA1', 'INTERNAL');

  INSERT INTO public.exam_instances (id, academic_year_id, course_id, semester_term, exam_type_id, exam_name, start_date, end_date)
  VALUES
    (v_exam_bca, v_year_id, v_course_bca, 'ODD', v_exam_type_id, 'Test BCA IA1', DATE '2026-09-01', DATE '2026-09-05'),
    (v_exam_mca, v_year_id, v_course_mca, 'ODD', v_exam_type_id, 'Test MCA IA1', DATE '2026-09-01', DATE '2026-09-05');

  -- Inserting assessment_configs also tests auto-creation of draft marks_submissions
  INSERT INTO public.assessment_configs (id, offering_id, exam_id, max_marks, passing_marks)
  VALUES
    (v_cfg_bca,   v_off_bca,   v_exam_bca, 50, 20),
    (v_cfg_bca_2, v_off_bca_2, v_exam_bca, 50, 20),
    (v_cfg_mca,   v_off_mca,   v_exam_mca, 50, 20);

  SELECT id INTO v_sub_bca_id
  FROM public.marks_submissions
  WHERE offering_id = v_off_bca AND exam_id = v_exam_bca;

  IF v_sub_bca_id IS NOT NULL THEN
    v_passed := v_passed + 1;
  ELSE
    v_failures := v_failures || '[FAIL] auto-create draft marks_submissions trigger did not fire; ';
  END IF;

  INSERT INTO public.students (id, college_id, admission_number, university_register_number, full_name)
  VALUES
    (v_stu_bca, v_college_id, 'ADM-BCA-' || left(v_tag, 6), 'USN-BCA-' || left(v_tag, 6), 'BCA Test Student'),
    (v_stu_mca, v_college_id, 'ADM-MCA-' || left(v_tag, 6), 'USN-MCA-' || left(v_tag, 6), 'MCA Test Student');

  INSERT INTO public.student_enrolments (id, student_id, academic_year_id, course_id, semester_id, division_id, roll_number)
  VALUES
    (v_enr_bca, v_stu_bca, v_year_id, v_course_bca, v_sem_bca, v_div_bca, '01'),
    (v_enr_mca, v_stu_mca, v_year_id, v_course_mca, v_sem_mca, v_div_mca, '01');

  INSERT INTO public.marks_entries (enrolment_id, assessment_config_id, marks_obtained, attendance_status)
  VALUES
    (v_enr_bca, v_cfg_bca, 42, 'present'),
    (v_enr_mca, v_cfg_mca, 38, 'present');

  -- 2. Seed temporary auth users, profiles, roles, scopes, and assignment
  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) VALUES
    (v_uid_super,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sup-' || v_tag || '@test.local', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_admin_bca,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bca-' || v_tag || '@test.local', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_admin_mca,   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mca-' || v_tag || '@test.local', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_faculty_bca, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fac-' || v_tag || '@test.local', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

  INSERT INTO public.profiles (id, college_id, username, email, full_name, account_status)
  VALUES
    (v_uid_super,       v_college_id, 'sup' || left(v_tag, 12), 'sup-' || v_tag || '@test.local', 'Test Super Admin', 'active'),
    (v_uid_admin_bca,   v_college_id, 'bca' || left(v_tag, 12), 'bca-' || v_tag || '@test.local', 'Test BCA Admin',   'active'),
    (v_uid_admin_mca,   v_college_id, 'mca' || left(v_tag, 12), 'mca-' || v_tag || '@test.local', 'Test MCA Admin',   'active'),
    (v_uid_faculty_bca, v_college_id, 'fac' || left(v_tag, 12), 'fac-' || v_tag || '@test.local', 'Test BCA Faculty', 'active');

  INSERT INTO public.user_roles (user_id, role_code)
  VALUES
    (v_uid_super,       'SUPER_ADMIN'),
    (v_uid_admin_bca,   'COLLEGE_ADMIN'),
    (v_uid_admin_mca,   'COLLEGE_ADMIN'),
    (v_uid_faculty_bca, 'FACULTY');

  INSERT INTO public.user_data_scopes (user_id, scope_type, course_id, scope_label, access_level)
  VALUES
    (v_uid_admin_bca, 'course', v_course_bca, 'Test BCA', 'WRITE'),
    (v_uid_admin_mca, 'course', v_course_mca, 'Test MCA', 'WRITE');

  -- Only assign Faculty to v_off_bca (NOT v_off_bca_2 or v_off_mca)
  INSERT INTO public.faculty_offering_assignments (faculty_user_id, offering_id, is_faculty, is_subject_incharge)
  VALUES (v_uid_faculty_bca, v_off_bca, true, false);

  -- Seed server-only rows and anonymous login event
  INSERT INTO public.login_events (college_id, user_id, login_status, identifier_attempted, event_type)
  VALUES (v_college_id, NULL, 'LOGIN_FAILURE', 'unknown@test.local', 'LOGIN_FAILURE');

  INSERT INTO public.otp_challenges (user_id, purpose, channel, destination_masked, code_hash, expires_at)
  VALUES (v_uid_admin_bca, 'LOGIN', 'EMAIL', 'b***@test.local', 'hash-placeholder-test-only', now() + interval '10 minutes');

  INSERT INTO public.onboarding_tokens (user_id, token_type, token_hash, expires_at)
  VALUES (v_uid_admin_bca, 'ACTIVATE', 'tok-' || v_tag, now() + interval '1 hour');

  INSERT INTO public.rate_limits (bucket_key, hit_count)
  VALUES ('test-bucket-' || v_tag, 1);

  -- Approve BCA submission temporarily later; first check BCA Admin isolation
  -- 3. Impersonate BCA College Admin
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_admin_bca, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_cnt FROM public.students WHERE id IN (v_stu_bca, v_stu_mca);
  IF v_cnt = 1 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL] BCA admin saw %s test students (expected 1); ', v_cnt); END IF;

  SELECT count(*) INTO v_cnt FROM public.student_enrolments WHERE id = v_enr_mca;
  IF v_cnt = 0 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] BCA admin saw MCA enrolment; '; END IF;

  SELECT count(*) INTO v_cnt FROM public.profiles WHERE id = v_uid_admin_mca;
  IF v_cnt = 0 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] BCA admin saw MCA admin profile; '; END IF;

  SELECT count(*) INTO v_cnt FROM public.profiles WHERE id = v_uid_faculty_bca;
  IF v_cnt = 1 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] BCA admin could not see BCA faculty profile; '; END IF;

  SELECT count(*) INTO v_cnt FROM public.login_events WHERE college_id = v_college_id AND user_id IS NULL;
  IF v_cnt = 0 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] BCA admin saw NULL-user login_events; '; END IF;

  SELECT count(*) INTO v_cnt FROM public.v_course_result_summary WHERE course_id IN (v_course_bca, v_course_mca);
  IF v_cnt = 2 THEN
    -- v_off_bca and v_off_bca_2 belong to TBCA (2 rows, 0 rows for TMCA)
    SELECT count(*) INTO v_cnt FROM public.v_course_result_summary WHERE course_id = v_course_mca;
    IF v_cnt = 0 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] v_course_result_summary leaked MCA to BCA admin; '; END IF;
  ELSE
    v_failures := v_failures || format('[FAIL] BCA admin saw %s view rows for test courses (expected 2); ', v_cnt);
  END IF;

  -- Blocked direct inserts on append-only logs
  v_blocked := false;
  BEGIN
    INSERT INTO public.audit_logs (action_code, entity_name) VALUES ('FORGED', 'students');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] BCA admin inserted directly into audit_logs; '; END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.login_events (login_status) VALUES ('FORGED');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] BCA admin inserted directly into login_events; '; END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.notification_logs (recipient) VALUES ('forged@test.local');
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] BCA admin inserted directly into notification_logs; '; END IF;

  -- Blocked direct selects on server-only tables
  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.otp_challenges LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] Authenticated read otp_challenges; '; END IF;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.onboarding_tokens LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] Authenticated read onboarding_tokens; '; END IF;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.rate_limits LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] Authenticated read rate_limits; '; END IF;

  -- Blocked privileged profile column update
  v_blocked := false;
  BEGIN
    UPDATE public.profiles SET account_status = 'inactive' WHERE id = v_uid_admin_bca;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] Authenticated updated profiles.account_status; '; END IF;

  -- log_event allows EXPORT_PDF for own course, blocks FORGED action & MCA course
  v_event_id := public.log_event('EXPORT_PDF', 'results', v_course_bca::text, jsonb_build_object('course_id', v_course_bca::text));
  IF v_event_id IS NOT NULL THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] log_event EXPORT_PDF failed for BCA admin; '; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.log_event('FORGED_ACTION', 'results', '', '{}'::jsonb);
  EXCEPTION WHEN invalid_parameter_value THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] log_event allowed non-allowlisted action; '; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.log_event('EXPORT_PDF', 'results', v_course_mca::text, jsonb_build_object('course_id', v_course_mca::text));
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] log_event allowed BCA admin to log MCA course; '; END IF;

  RESET ROLE;

  -- 4. Impersonate MCA College Admin
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_admin_mca, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_cnt FROM public.students WHERE id IN (v_stu_bca, v_stu_mca);
  IF v_cnt = 1 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL] MCA admin saw %s test students (expected 1); ', v_cnt); END IF;

  SELECT count(*) INTO v_cnt FROM public.v_course_result_summary WHERE course_id = v_course_bca;
  IF v_cnt = 0 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] v_course_result_summary leaked BCA to MCA admin; '; END IF;

  RESET ROLE;

  -- 5. Lock BCA submission as postgres, then impersonate Faculty
  UPDATE public.marks_submissions SET status = 'submitted' WHERE id = v_sub_bca_id;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_faculty_bca, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_cnt FROM public.academic_offerings WHERE id IN (v_off_bca, v_off_bca_2, v_off_mca);
  IF v_cnt = 1 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL] Faculty saw %s offerings (expected 1 assigned); ', v_cnt); END IF;

  SELECT count(*) INTO v_cnt FROM public.marks_entries WHERE assessment_config_id IN (v_cfg_bca, v_cfg_bca_2, v_cfg_mca);
  IF v_cnt = 1 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL] Faculty saw %s marks rows (expected 1 assigned); ', v_cnt); END IF;

  -- Update on submitted marks must affect 0 rows (RLS) or raise lock error (trigger)
  v_blocked := false;
  BEGIN
    UPDATE public.marks_entries SET marks_obtained = 49 WHERE assessment_config_id = v_cfg_bca;
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
    IF v_cnt = 0 THEN v_blocked := true; END IF;
  EXCEPTION WHEN OTHERS THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] Faculty modified submitted marks; '; END IF;

  RESET ROLE;

  -- 6. Impersonate Super Admin
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_uid_super, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_cnt FROM public.students WHERE id IN (v_stu_bca, v_stu_mca);
  IF v_cnt = 2 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL] Super Admin saw %s test students (expected 2); ', v_cnt); END IF;

  SELECT count(*) INTO v_cnt FROM public.v_course_result_summary WHERE course_id IN (v_course_bca, v_course_mca);
  IF v_cnt = 3 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || format('[FAIL] Super Admin saw %s view rows for test courses (expected 3); ', v_cnt); END IF;

  SELECT count(*) INTO v_cnt FROM public.login_events WHERE college_id = v_college_id AND user_id IS NULL;
  IF v_cnt = 1 THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] Super Admin could not see NULL-user login_events; '; END IF;

  RESET ROLE;

  -- 7. Impersonate anon (must be completely blocked)
  PERFORM set_config('request.jwt.claims', '{}', true);
  SET LOCAL ROLE anon;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.courses LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] anon read courses; '; END IF;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.students LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] anon read students; '; END IF;

  v_blocked := false;
  BEGIN
    PERFORM 1 FROM public.profiles LIMIT 1;
  EXCEPTION WHEN insufficient_privilege THEN v_blocked := true;
  END;
  IF v_blocked THEN v_passed := v_passed + 1; ELSE v_failures := v_failures || '[FAIL] anon read profiles; '; END IF;

  RESET ROLE;

  IF v_failures <> '' THEN
    RAISE EXCEPTION 'SECURITY TESTS FAILED (% passed). Rolled back. Failures: %', v_passed, v_failures;
  END IF;

  RAISE EXCEPTION 'SECURITY TESTS PASSED (% checks). Rolled back, nothing saved.', v_passed;
END $$;

ROLLBACK;
