-- ============================================================================
-- KLE College Result Analysis System — Allow Course-Scoped Read for Faculty
-- File: database/updated query/28_allow_faculty_course_scoped_read_all.sql
--
-- PURPOSE:
--   Allows active users (including FACULTY and SUBJECT_INCHARGE) assigned to
--   a course via user_data_scopes to view analytics, dashboard stats,
--   students, offerings, configs, marks, and submissions for their own course
--   (public.get_my_course_ids()). Write policies remain unchanged.
--
-- SAFE TO RE-RUN: Yes (idempotent DROP POLICY IF EXISTS + CREATE POLICY).
-- DANGEROUS: No (read-only SELECT policies strictly scoped to own course).
-- ============================================================================

BEGIN;

-- 1. academic_offerings_select
DROP POLICY IF EXISTS academic_offerings_select ON public.academic_offerings;
CREATE POLICY academic_offerings_select ON public.academic_offerings
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_course_ids())
    OR public.is_assigned_to_offering(id)
  );

-- 2. assessment_configs_select
DROP POLICY IF EXISTS assessment_configs_select ON public.assessment_configs;
CREATE POLICY assessment_configs_select ON public.assessment_configs
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.id = assessment_configs.offering_id
        AND (
          ao.course_id = ANY(public.get_my_course_ids())
          OR public.is_assigned_to_offering(ao.id)
        )
    )
  );

-- 3. students_select
DROP POLICY IF EXISTS students_select ON public.students;
CREATE POLICY students_select ON public.students
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.student_enrolments se
      WHERE se.student_id = students.id
        AND se.course_id = ANY(public.get_my_course_ids())
    )
  );

-- 4. student_enrolments_select
DROP POLICY IF EXISTS student_enrolments_select ON public.student_enrolments;
CREATE POLICY student_enrolments_select ON public.student_enrolments
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_course_ids())
  );

-- 5. marks_entries_select
DROP POLICY IF EXISTS marks_entries_select ON public.marks_entries;
CREATE POLICY marks_entries_select ON public.marks_entries
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.assessment_configs ac
      JOIN public.academic_offerings ao ON ao.id = ac.offering_id
      WHERE ac.id = marks_entries.assessment_config_id
        AND (
          ao.course_id = ANY(public.get_my_course_ids())
          OR public.is_assigned_to_offering(ao.id)
        )
    )
  );

-- 6. marks_submissions_select
DROP POLICY IF EXISTS marks_submissions_select ON public.marks_submissions;
CREATE POLICY marks_submissions_select ON public.marks_submissions
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.id = marks_submissions.offering_id
        AND (
          ao.course_id = ANY(public.get_my_course_ids())
          OR public.is_assigned_to_offering(ao.id)
        )
    )
  );

COMMIT;
