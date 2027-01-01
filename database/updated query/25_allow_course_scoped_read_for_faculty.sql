-- ============================================================================
-- KLE College Result Analysis System — Allow Course-Scoped Read for Faculty
-- File: database/updated query/25_allow_course_scoped_read_for_faculty.sql
--
-- PURPOSE:
--   Allows active users (including FACULTY and SUBJECT_INCHARGE) to SELECT
--   courses, semesters, divisions, subjects, and exam_instances that belong
--   to their own assigned course(s) via public.get_my_course_ids().
--   Write policies remain strictly restricted to admins.
--
-- SAFE TO RE-RUN: Yes (idempotent DROP POLICY IF EXISTS + CREATE POLICY).
-- DANGEROUS: No (read-only SELECT policies scoped to user_data_scopes).
-- ============================================================================

BEGIN;

-- 1. courses_select
DROP POLICY IF EXISTS courses_select ON public.courses;
CREATE POLICY courses_select ON public.courses
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR id = ANY(public.get_my_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.course_id = courses.id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

-- 2. semesters_select
DROP POLICY IF EXISTS semesters_select ON public.semesters;
CREATE POLICY semesters_select ON public.semesters
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.course_id = semesters.course_id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

-- 3. divisions_select
DROP POLICY IF EXISTS divisions_select ON public.divisions;
CREATE POLICY divisions_select ON public.divisions
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.course_id = divisions.course_id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

-- 4. subjects_select
DROP POLICY IF EXISTS subjects_select ON public.subjects;
CREATE POLICY subjects_select ON public.subjects
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.subject_id = subjects.id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

-- 5. exam_instances_select
DROP POLICY IF EXISTS exam_instances_select ON public.exam_instances;
CREATE POLICY exam_instances_select ON public.exam_instances
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.assessment_configs ac
      JOIN public.academic_offerings ao ON ao.id = ac.offering_id
      WHERE ac.exam_id = exam_instances.id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

COMMIT;
