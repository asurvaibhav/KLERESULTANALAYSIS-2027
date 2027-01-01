-- ==============================================================================
-- 04_clear_demo_data.sql
-- KLE College Result Analysis System — Database Demo Data Cleanup Script
-- Target Platform: Supabase PostgreSQL (Project Ref: acttbjfshiidjowbmzvb)
-- ==============================================================================
-- PURPOSE:
-- Safely clears all transactional, student, exam, offering, subject, and messaging
-- sample records created during demo/testing phases.
--
-- GUARANTEES:
-- 1. KEEPS: colleges, programme_levels, courses, semesters, divisions, exam_types,
--    academic_years, roles, permissions, role_permissions, communication_settings,
--    storage buckets, audit_logs and login_events (append-only), and EVERY row
--    of profiles, user_roles, and user_data_scopes.
-- 2. GUARDED: Part B raises an exception unless confirm_text is set to 'DELETE DEMO DATA'.
-- 3. Disables USER triggers during deletion so past-year and marks-locked triggers
--    do not abort the cleanup, then re-enables them immediately.
-- ==============================================================================

-- ==============================================================================
-- PART A: READ-ONLY PREVIEW (Run this first to preview current table counts)
-- ==============================================================================
SELECT
  'marks_entries' AS table_name, count(*) AS current_rows FROM public.marks_entries
UNION ALL
SELECT 'marks_submissions', count(*) FROM public.marks_submissions
UNION ALL
SELECT 'assessment_configs', count(*) FROM public.assessment_configs
UNION ALL
SELECT 'exam_instances', count(*) FROM public.exam_instances
UNION ALL
SELECT 'student_enrolments', count(*) FROM public.student_enrolments
UNION ALL
SELECT 'students', count(*) FROM public.students
UNION ALL
SELECT 'faculty_offering_assignments', count(*) FROM public.faculty_offering_assignments
UNION ALL
SELECT 'academic_offerings', count(*) FROM public.academic_offerings
UNION ALL
SELECT 'subjects', count(*) FROM public.subjects
UNION ALL
SELECT 'notifications', count(*) FROM public.notifications
UNION ALL
SELECT 'notification_logs', count(*) FROM public.notification_logs
UNION ALL
SELECT 'otp_challenges', count(*) FROM public.otp_challenges
UNION ALL
SELECT 'onboarding_tokens', count(*) FROM public.onboarding_tokens
ORDER BY table_name;

-- ==============================================================================
-- PART B: DESTRUCTIVE CLEANUP (GUARDED TRANSACTION)
-- To execute, change confirm_text to: 'DELETE DEMO DATA'
-- ==============================================================================
DO $$
DECLARE
  confirm_text TEXT := ''; -- <--- SET TO 'DELETE DEMO DATA' TO RUN
  t_name TEXT;
  target_tables TEXT[] := ARRAY[
    'marks_entry_history',
    'marks_entries',
    'marks_submissions',
    'assessment_configs',
    'exam_instances',
    'student_enrolments',
    'students',
    'faculty_offering_assignments',
    'academic_offerings',
    'subjects',
    'import_row_errors',
    'import_batches',
    'notifications',
    'notification_logs',
    'otp_challenges',
    'onboarding_tokens',
    'rate_limits'
  ];
BEGIN
  IF confirm_text <> 'DELETE DEMO DATA' THEN
    RAISE EXCEPTION 'SAFETY GUARD: Execution aborted! You must set confirm_text := ''DELETE DEMO DATA'' at the top of the DO block to proceed.';
  END IF;

  RAISE NOTICE 'Starting guarded demo data deletion in dependency order...';

  -- 1. Temporarily disable USER triggers on existing target tables
  FOREACH t_name IN ARRAY target_tables
  LOOP
    IF to_regclass('public.' || t_name) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER;', t_name);
    END IF;
  END LOOP;

  -- 2. Empty tables in strict foreign-key dependency order
  IF to_regclass('public.marks_entry_history') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.marks_entry_history;';
  END IF;

  IF to_regclass('public.marks_entries') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.marks_entries;';
  END IF;

  IF to_regclass('public.marks_submissions') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.marks_submissions;';
  END IF;

  IF to_regclass('public.assessment_configs') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.assessment_configs;';
  END IF;

  IF to_regclass('public.exam_instances') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.exam_instances;';
  END IF;

  IF to_regclass('public.student_enrolments') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.student_enrolments;';
  END IF;

  IF to_regclass('public.students') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.students;';
  END IF;

  IF to_regclass('public.faculty_offering_assignments') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.faculty_offering_assignments;';
  END IF;

  IF to_regclass('public.academic_offerings') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.academic_offerings;';
  END IF;

  IF to_regclass('public.subjects') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.subjects;';
  END IF;

  IF to_regclass('public.import_row_errors') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.import_row_errors;';
  END IF;

  IF to_regclass('public.import_batches') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.import_batches;';
  END IF;

  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.notifications;';
  END IF;

  IF to_regclass('public.notification_logs') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.notification_logs;';
  END IF;

  IF to_regclass('public.otp_challenges') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.otp_challenges;';
  END IF;

  IF to_regclass('public.onboarding_tokens') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.onboarding_tokens;';
  END IF;

  IF to_regclass('public.rate_limits') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.rate_limits;';
  END IF;

  -- 3. Re-enable USER triggers
  FOREACH t_name IN ARRAY target_tables
  LOOP
    IF to_regclass('public.' || t_name) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER USER;', t_name);
    END IF;
  END LOOP;

  RAISE NOTICE 'Guarded demo data deletion complete. All user triggers re-enabled.';
END $$;

-- ==============================================================================
-- PART C: POST-DELETION VERIFICATION SELECT
-- ==============================================================================
SELECT
  'marks_entries' AS table_name, count(*) AS remaining_rows FROM public.marks_entries
UNION ALL
SELECT 'marks_submissions', count(*) FROM public.marks_submissions
UNION ALL
SELECT 'assessment_configs', count(*) FROM public.assessment_configs
UNION ALL
SELECT 'exam_instances', count(*) FROM public.exam_instances
UNION ALL
SELECT 'student_enrolments', count(*) FROM public.student_enrolments
UNION ALL
SELECT 'students', count(*) FROM public.students
UNION ALL
SELECT 'faculty_offering_assignments', count(*) FROM public.faculty_offering_assignments
UNION ALL
SELECT 'academic_offerings', count(*) FROM public.academic_offerings
UNION ALL
SELECT 'subjects', count(*) FROM public.subjects
UNION ALL
SELECT 'notifications', count(*) FROM public.notifications
UNION ALL
SELECT 'notification_logs', count(*) FROM public.notification_logs
UNION ALL
SELECT 'otp_challenges', count(*) FROM public.otp_challenges
UNION ALL
SELECT 'onboarding_tokens', count(*) FROM public.onboarding_tokens
UNION ALL
SELECT 'profiles (PRESERVED)', count(*) FROM public.profiles
UNION ALL
SELECT 'user_roles (PRESERVED)', count(*) FROM public.user_roles
UNION ALL
SELECT 'colleges (PRESERVED)', count(*) FROM public.colleges
UNION ALL
SELECT 'courses (PRESERVED)', count(*) FROM public.courses
UNION ALL
SELECT 'academic_years (PRESERVED)', count(*) FROM public.academic_years
ORDER BY table_name;
