-- ============================================================================
-- KLE College Result Analysis System — College Admin Course-Scoped Access
-- File: database/updated query/26_college_admin_course_scoped_access.sql
--
-- PURPOSE:
--   Ensures COLLEGE_ADMIN has full administrative permissions (masters,
--   exams, assessment configs, offerings, allocations, students, marks)
--   strictly within their own assigned course(s), and cannot create/edit
--   records for any other course.
--
-- SAFE TO RE-RUN: Yes (idempotent INSERT ON CONFLICT + CREATE OR REPLACE).
-- DANGEROUS: No.
-- ============================================================================

BEGIN;

-- 1. Ensure COLLEGE_ADMIN has all course-level operational permissions
INSERT INTO public.role_permissions (role_code, permission_code)
SELECT 'COLLEGE_ADMIN'::public.role_code_enum, p.permission_code
FROM public.permissions p
WHERE p.permission_code IN (
  'COLLEGE_VIEW', 'COLLEGE_EDIT',
  'MASTERS_VIEW', 'MASTERS_CREATE', 'MASTERS_EDIT', 'MASTERS_DELETE',
  'USERS_VIEW', 'USERS_CREATE', 'USERS_EDIT', 'USERS_DELETE',
  'ACADEMIC_YEAR_VIEW', 'ACADEMIC_YEAR_CREATE', 'ACADEMIC_YEAR_EDIT',
  'ALLOCATION_VIEW', 'ALLOCATION_CREATE', 'ALLOCATION_EDIT', 'ALLOCATION_DELETE',
  'STUDENT_VIEW', 'STUDENT_CREATE', 'STUDENT_EDIT', 'STUDENT_IMPORT', 'STUDENT_PROMOTE',
  'EXAM_VIEW', 'EXAM_CREATE', 'EXAM_EDIT',
  'MARKS_VIEW', 'MARKS_EDIT', 'MARKS_IMPORT', 'MARKS_IMPORT_APPROVE',
  'MARKS_SUBMIT', 'MARKS_APPROVE', 'MARKS_REOPEN',
  'RESULTS_VIEW', 'REPORTS_VIEW', 'REPORT_EXPORT',
  'AUDIT_VIEW', 'LOGIN_AUDIT_VIEW', 'LOGIN_AUDIT_EXPORT',
  'COMMS_VIEW', 'COMMS_RETRY', 'CREDENTIALS_RESEND',
  'COLLEGE_PERFORMANCE_VIEW'
)
ON CONFLICT (role_code, permission_code) DO NOTHING;

-- 2. Ensure get_my_admin_course_ids() returns active course scopes for COLLEGE_ADMIN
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
        AND (uds.valid_from IS NULL OR uds.valid_from <= CURRENT_DATE)
        AND (uds.valid_to IS NULL OR uds.valid_to >= CURRENT_DATE)
    )
    ELSE ARRAY[]::UUID[]
  END;
$$;

-- 3. Enforce strict course-scoped write access on exam_instances & assessment_configs
DROP POLICY IF EXISTS exam_instances_write ON public.exam_instances;
CREATE POLICY exam_instances_write ON public.exam_instances
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      (public.has_permission('EXAM_CREATE') OR public.has_permission('EXAM_EDIT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      (public.has_permission('EXAM_CREATE') OR public.has_permission('EXAM_EDIT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  );

DROP POLICY IF EXISTS assessment_configs_write ON public.assessment_configs;
CREATE POLICY assessment_configs_write ON public.assessment_configs
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      (public.has_permission('EXAM_CREATE') OR public.has_permission('EXAM_EDIT'))
      AND EXISTS (
        SELECT 1
        FROM public.academic_offerings ao
        WHERE ao.id = assessment_configs.offering_id
          AND ao.course_id = ANY(public.get_my_admin_course_ids())
      )
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      (public.has_permission('EXAM_CREATE') OR public.has_permission('EXAM_EDIT'))
      AND EXISTS (
        SELECT 1
        FROM public.academic_offerings ao
        WHERE ao.id = assessment_configs.offering_id
          AND ao.course_id = ANY(public.get_my_admin_course_ids())
      )
    )
  );

COMMIT;
