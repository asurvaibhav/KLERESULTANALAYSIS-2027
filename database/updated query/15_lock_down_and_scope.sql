-- ============================================================================
-- 15_lock_down_and_scope.sql
-- KLE College Result Analysis System
-- Applies least-privilege GRANTs, drops client-insert policies on log tables,
-- tightens RLS policies on every scoped table using existing helpers plus
-- get_my_admin_course_ids() and can_view_profile(), cleans any secret rows from
-- communication_settings (logging only keys), seeds required non-secret keys,
-- and finishes with verification SELECT queries.
--
-- Idempotent. Run AFTER 13_add_missing_functions.sql and
-- 14_triggers_and_integrity.sql. Run the entire file with nothing selected.
--
-- SCHEMA NOTE (profiles column-level UPDATE grant):
--   The live public.profiles table does NOT have a `media_updated_at` column.
--   The real profile media columns in public.profiles are:
--     avatar_path, banner_path, has_avatar, has_banner,
--     avatar_updated_at, banner_updated_at, banner_position
--   The column-level UPDATE grant below targets those exact existing columns.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- (a) Revoke broad grants and apply exact least-privilege GRANTs
-- ----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.v_course_result_summary FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA public TO authenticated, service_role;

-- service_role retains full access to all tables, views, and sequences
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT SELECT ON TABLE public.v_course_result_summary TO service_role;

-- Read-only reference tables for authenticated
GRANT SELECT ON TABLE
  public.roles,
  public.permissions,
  public.role_permissions,
  public.colleges,
  public.programme_levels,
  public.courses,
  public.exam_types,
  public.academic_years
TO authenticated;

-- Academic planning & configuration tables (RLS-scoped)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.subjects,
  public.semesters,
  public.divisions,
  public.academic_offerings,
  public.faculty_offering_assignments,
  public.exam_instances,
  public.assessment_configs
TO authenticated;

-- Student records & import tracking (no client DELETE)
GRANT SELECT, INSERT, UPDATE ON TABLE
  public.students,
  public.student_enrolments,
  public.import_batches,
  public.import_row_errors
TO authenticated;

-- Marks entries (locked submissions enforced by both RLS and triggers)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.marks_entries
TO authenticated;

-- Server-managed / append-only / view objects (SELECT only for authenticated)
GRANT SELECT ON TABLE
  public.marks_submissions,
  public.marks_entry_history,
  public.audit_logs,
  public.login_events,
  public.notification_logs,
  public.user_roles,
  public.user_data_scopes,
  public.communication_settings,
  public.v_course_result_summary
TO authenticated;

-- profiles: SELECT + column-level UPDATE on real non-privileged columns only
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (
  full_name,
  employee_code,
  phone,
  designation,
  department,
  avatar_path,
  banner_path,
  has_avatar,
  has_banner,
  avatar_updated_at,
  banner_updated_at,
  banner_position
) ON TABLE public.profiles TO authenticated;

-- notifications: SELECT, mark-read UPDATE(read_at), DELETE (no client INSERT)
GRANT SELECT, DELETE ON TABLE public.notifications TO authenticated;
GRANT UPDATE (read_at) ON TABLE public.notifications TO authenticated;

-- notification_preferences: full access on own rows (RLS-enforced)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notification_preferences TO authenticated;

-- Server-only tables (otp_challenges, onboarding_tokens, rate_limits):
-- explicitly no privileges granted to anon or authenticated.
REVOKE ALL ON TABLE
  public.otp_challenges,
  public.onboarding_tokens,
  public.rate_limits
FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- (b) Drop client-insert policies on log and notification tables
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS audit_logs_insert        ON public.audit_logs;
DROP POLICY IF EXISTS login_events_insert      ON public.login_events;
DROP POLICY IF EXISTS notification_logs_insert ON public.notification_logs;
DROP POLICY IF EXISTS notifications_insert     ON public.notifications;

-- ----------------------------------------------------------------------------
-- (c) Rewrite SELECT policies on audit_logs, login_events, notification_logs
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS audit_logs_select        ON public.audit_logs;
CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING (
    actor_user_id = auth.uid()
    OR public.is_super_admin()
    OR (
      public.has_permission('AUDIT_VIEW')
      AND (
        (course_id IS NOT NULL AND course_id = ANY(public.get_my_admin_course_ids()))
        OR (actor_user_id IS NOT NULL AND public.can_view_profile(actor_user_id))
      )
    )
  );

DROP POLICY IF EXISTS login_events_select      ON public.login_events;
CREATE POLICY login_events_select ON public.login_events
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_super_admin()
    OR (
      public.has_permission('LOGIN_AUDIT_VIEW')
      AND user_id IS NOT NULL
      AND public.can_view_profile(user_id)
    )
  );

DROP POLICY IF EXISTS notification_logs_select ON public.notification_logs;
CREATE POLICY notification_logs_select ON public.notification_logs
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_super_admin()
    OR (
      public.has_permission('COMMS_VIEW')
      AND (
        (course_id IS NOT NULL AND course_id = ANY(public.get_my_admin_course_ids()))
        OR (user_id IS NOT NULL AND public.can_view_profile(user_id))
      )
    )
  );

-- ----------------------------------------------------------------------------
-- (d) Drop and recreate under-scoped policies across all scoped tables
-- ----------------------------------------------------------------------------

-- profiles
DROP POLICY IF EXISTS profiles_select                ON public.profiles;
DROP POLICY IF EXISTS profiles_update_self_or_admin  ON public.profiles;
DROP POLICY IF EXISTS profiles_insert_admin          ON public.profiles;

CREATE POLICY profiles_select ON public.profiles
  FOR SELECT TO authenticated
  USING (public.can_view_profile(id));

CREATE POLICY profiles_update_self_or_admin ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    (id = auth.uid() AND public.is_active_user())
    OR public.is_super_admin()
    OR (public.has_permission('USERS_EDIT') AND public.can_view_profile(id))
  )
  WITH CHECK (
    (id = auth.uid() AND public.is_active_user())
    OR public.is_super_admin()
    OR (public.has_permission('USERS_EDIT') AND public.can_view_profile(id))
  );

CREATE POLICY profiles_insert_admin ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

-- user_roles (SELECT-only for authenticated)
DROP POLICY IF EXISTS user_roles_select ON public.user_roles;
DROP POLICY IF EXISTS user_roles_write  ON public.user_roles;

CREATE POLICY user_roles_select ON public.user_roles
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_super_admin()
    OR (public.has_permission('USERS_VIEW') AND public.can_view_profile(user_id))
  );

-- user_data_scopes (SELECT-only for authenticated)
DROP POLICY IF EXISTS user_data_scopes_select ON public.user_data_scopes;
DROP POLICY IF EXISTS user_data_scopes_write  ON public.user_data_scopes;

CREATE POLICY user_data_scopes_select ON public.user_data_scopes
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_super_admin()
    OR (public.has_permission('USERS_VIEW') AND public.can_view_profile(user_id))
  );

-- courses (admin courses OR assigned offering's course; SELECT-only grant)
DROP POLICY IF EXISTS courses_select ON public.courses;
DROP POLICY IF EXISTS courses_write  ON public.courses;

CREATE POLICY courses_select ON public.courses
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR id = ANY(public.get_my_admin_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.course_id = courses.id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

-- semesters
DROP POLICY IF EXISTS semesters_select ON public.semesters;
DROP POLICY IF EXISTS semesters_write  ON public.semesters;

CREATE POLICY semesters_select ON public.semesters
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_admin_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.course_id = semesters.course_id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

CREATE POLICY semesters_write ON public.semesters
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      (public.has_permission('MASTERS_CREATE') OR public.has_permission('MASTERS_EDIT') OR public.has_permission('MASTERS_DELETE'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      (public.has_permission('MASTERS_CREATE') OR public.has_permission('MASTERS_EDIT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  );

-- divisions
DROP POLICY IF EXISTS divisions_select ON public.divisions;
DROP POLICY IF EXISTS divisions_write  ON public.divisions;

CREATE POLICY divisions_select ON public.divisions
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_admin_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.course_id = divisions.course_id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

CREATE POLICY divisions_write ON public.divisions
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      (public.has_permission('MASTERS_CREATE') OR public.has_permission('MASTERS_EDIT') OR public.has_permission('MASTERS_DELETE'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      (public.has_permission('MASTERS_CREATE') OR public.has_permission('MASTERS_EDIT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  );

-- subjects
DROP POLICY IF EXISTS subjects_select ON public.subjects;
DROP POLICY IF EXISTS subjects_write  ON public.subjects;

CREATE POLICY subjects_select ON public.subjects
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_admin_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.subject_id = subjects.id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

CREATE POLICY subjects_write ON public.subjects
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      (public.has_permission('MASTERS_CREATE') OR public.has_permission('MASTERS_EDIT') OR public.has_permission('MASTERS_DELETE'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      (public.has_permission('MASTERS_CREATE') OR public.has_permission('MASTERS_EDIT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  );

-- academic_offerings
DROP POLICY IF EXISTS academic_offerings_select ON public.academic_offerings;
DROP POLICY IF EXISTS academic_offerings_write  ON public.academic_offerings;

CREATE POLICY academic_offerings_select ON public.academic_offerings
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_admin_course_ids())
    OR public.is_assigned_to_offering(id)
  );

CREATE POLICY academic_offerings_write ON public.academic_offerings
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      (public.has_permission('ALLOCATION_CREATE') OR public.has_permission('ALLOCATION_EDIT') OR public.has_permission('ALLOCATION_DELETE'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      (public.has_permission('ALLOCATION_CREATE') OR public.has_permission('ALLOCATION_EDIT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  );

-- faculty_offering_assignments
DROP POLICY IF EXISTS faculty_assignments_select ON public.faculty_offering_assignments;
DROP POLICY IF EXISTS faculty_assignments_write  ON public.faculty_offering_assignments;

CREATE POLICY faculty_assignments_select ON public.faculty_offering_assignments
  FOR SELECT TO authenticated
  USING (
    faculty_user_id = auth.uid()
    OR public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND ao.course_id = ANY(public.get_my_admin_course_ids())
    )
  );

CREATE POLICY faculty_assignments_write ON public.faculty_offering_assignments
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND (public.has_permission('ALLOCATION_CREATE') OR public.has_permission('ALLOCATION_EDIT') OR public.has_permission('ALLOCATION_DELETE'))
        AND ao.course_id = ANY(public.get_my_admin_course_ids())
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND (public.has_permission('ALLOCATION_CREATE') OR public.has_permission('ALLOCATION_EDIT'))
        AND ao.course_id = ANY(public.get_my_admin_course_ids())
    )
  );

-- students
DROP POLICY IF EXISTS students_select ON public.students;
DROP POLICY IF EXISTS students_write  ON public.students;

CREATE POLICY students_select ON public.students
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.student_enrolments se
      WHERE se.student_id = students.id
        AND se.course_id = ANY(public.get_my_admin_course_ids())
    )
    OR EXISTS (
      SELECT 1
      FROM public.student_enrolments se
      JOIN public.academic_offerings ao
        ON ao.academic_year_id = se.academic_year_id
       AND ao.course_id = se.course_id
       AND ao.semester_id = se.semester_id
       AND ao.division_id = se.division_id
      WHERE se.student_id = students.id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

CREATE POLICY students_write ON public.students
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      (public.has_permission('STUDENT_CREATE') OR public.has_permission('STUDENT_EDIT'))
      AND (
        EXISTS (
          SELECT 1
          FROM public.student_enrolments se
          WHERE se.student_id = students.id
            AND se.course_id = ANY(public.get_my_admin_course_ids())
        )
      )
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      (public.has_permission('STUDENT_CREATE') OR public.has_permission('STUDENT_EDIT'))
      AND (
        NOT EXISTS (
          SELECT 1
          FROM public.student_enrolments se
          WHERE se.student_id = students.id
        )
        OR EXISTS (
          SELECT 1
          FROM public.student_enrolments se
          WHERE se.student_id = students.id
            AND se.course_id = ANY(public.get_my_admin_course_ids())
        )
      )
    )
  );

-- student_enrolments
DROP POLICY IF EXISTS student_enrolments_select ON public.student_enrolments;
DROP POLICY IF EXISTS student_enrolments_write  ON public.student_enrolments;

CREATE POLICY student_enrolments_select ON public.student_enrolments
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_admin_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.academic_year_id = student_enrolments.academic_year_id
        AND ao.course_id = student_enrolments.course_id
        AND ao.semester_id = student_enrolments.semester_id
        AND ao.division_id = student_enrolments.division_id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

CREATE POLICY student_enrolments_write ON public.student_enrolments
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      (public.has_permission('STUDENT_CREATE') OR public.has_permission('STUDENT_EDIT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      (public.has_permission('STUDENT_CREATE') OR public.has_permission('STUDENT_EDIT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  );

-- exam_instances
DROP POLICY IF EXISTS exam_instances_select ON public.exam_instances;
DROP POLICY IF EXISTS exam_instances_write  ON public.exam_instances;

CREATE POLICY exam_instances_select ON public.exam_instances
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_admin_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.assessment_configs ac
      JOIN public.academic_offerings ao ON ao.id = ac.offering_id
      WHERE ac.exam_id = exam_instances.id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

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

-- assessment_configs
DROP POLICY IF EXISTS assessment_configs_select ON public.assessment_configs;
DROP POLICY IF EXISTS assessment_configs_write  ON public.assessment_configs;

CREATE POLICY assessment_configs_select ON public.assessment_configs
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND (
          ao.course_id = ANY(public.get_my_admin_course_ids())
          OR public.is_assigned_to_offering(ao.id)
        )
    )
  );

CREATE POLICY assessment_configs_write ON public.assessment_configs
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND (public.has_permission('EXAM_CREATE') OR public.has_permission('EXAM_EDIT'))
        AND ao.course_id = ANY(public.get_my_admin_course_ids())
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND (public.has_permission('EXAM_CREATE') OR public.has_permission('EXAM_EDIT'))
        AND ao.course_id = ANY(public.get_my_admin_course_ids())
    )
  );

-- marks_submissions (SELECT-only for authenticated; writes via RPC/trigger)
DROP POLICY IF EXISTS marks_submissions_select ON public.marks_submissions;
DROP POLICY IF EXISTS marks_submissions_write  ON public.marks_submissions;

CREATE POLICY marks_submissions_select ON public.marks_submissions
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_assigned_to_offering(offering_id)
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND ao.course_id = ANY(public.get_my_admin_course_ids())
    )
  );

-- marks_entries
DROP POLICY IF EXISTS marks_entries_select ON public.marks_entries;
DROP POLICY IF EXISTS marks_entries_write  ON public.marks_entries;

CREATE POLICY marks_entries_select ON public.marks_entries
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.assessment_configs ac
      JOIN public.academic_offerings ao ON ao.id = ac.offering_id
      WHERE ac.id = assessment_config_id
        AND (
          ao.course_id = ANY(public.get_my_admin_course_ids())
          OR public.is_assigned_to_offering(ao.id)
        )
    )
  );

CREATE POLICY marks_entries_write ON public.marks_entries
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.assessment_configs ac
      JOIN public.academic_offerings ao ON ao.id = ac.offering_id
      LEFT JOIN public.marks_submissions ms
        ON ms.offering_id = ac.offering_id
       AND ms.exam_id = ac.exam_id
      WHERE ac.id = assessment_config_id
        AND (
          (public.has_permission('MARKS_EDIT') AND ao.course_id = ANY(public.get_my_admin_course_ids()))
          OR public.is_assigned_to_offering(ao.id)
        )
        AND coalesce(ms.status, 'draft'::public.submission_status_enum) IN (
          'draft'::public.submission_status_enum,
          'returned'::public.submission_status_enum,
          'reopened'::public.submission_status_enum
        )
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.assessment_configs ac
      JOIN public.academic_offerings ao ON ao.id = ac.offering_id
      LEFT JOIN public.marks_submissions ms
        ON ms.offering_id = ac.offering_id
       AND ms.exam_id = ac.exam_id
      WHERE ac.id = assessment_config_id
        AND (
          (public.has_permission('MARKS_EDIT') AND ao.course_id = ANY(public.get_my_admin_course_ids()))
          OR public.is_assigned_to_offering(ao.id)
        )
        AND coalesce(ms.status, 'draft'::public.submission_status_enum) IN (
          'draft'::public.submission_status_enum,
          'returned'::public.submission_status_enum,
          'reopened'::public.submission_status_enum
        )
    )
  );

-- marks_entry_history (course-scoped for non-Super Admins)
DROP POLICY IF EXISTS marks_history_select ON public.marks_entry_history;

CREATE POLICY marks_history_select ON public.marks_entry_history
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.has_permission('AUDIT_VIEW')
      AND EXISTS (
        SELECT 1
        FROM public.assessment_configs ac
        JOIN public.academic_offerings ao ON ao.id = ac.offering_id
        WHERE ac.id = marks_entry_history.assessment_config_id
          AND ao.course_id = ANY(public.get_my_admin_course_ids())
      )
    )
  );

-- import_batches
DROP POLICY IF EXISTS import_batches_select ON public.import_batches;
DROP POLICY IF EXISTS import_batches_insert ON public.import_batches;
DROP POLICY IF EXISTS import_batches_update ON public.import_batches;

CREATE POLICY import_batches_select ON public.import_batches
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR imported_by = auth.uid()
    OR (course_id IS NOT NULL AND course_id = ANY(public.get_my_admin_course_ids()))
  );

CREATE POLICY import_batches_insert ON public.import_batches
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (
      public.has_permission('STUDENT_IMPORT')
      AND course_id IS NOT NULL
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  );

CREATE POLICY import_batches_update ON public.import_batches
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR imported_by = auth.uid()
  )
  WITH CHECK (
    public.is_super_admin()
    OR imported_by = auth.uid()
  );

-- import_row_errors
DROP POLICY IF EXISTS import_row_errors_select ON public.import_row_errors;
DROP POLICY IF EXISTS import_row_errors_insert ON public.import_row_errors;
DROP POLICY IF EXISTS import_row_errors_update ON public.import_row_errors;

CREATE POLICY import_row_errors_select ON public.import_row_errors
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.import_batches ib
      WHERE ib.id = import_row_errors.import_batch_id
        AND (
          ib.imported_by = auth.uid()
          OR (ib.course_id IS NOT NULL AND ib.course_id = ANY(public.get_my_admin_course_ids()))
        )
    )
  );

CREATE POLICY import_row_errors_insert ON public.import_row_errors
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.import_batches ib
      WHERE ib.id = import_row_errors.import_batch_id
        AND public.has_permission('STUDENT_IMPORT')
        AND (
          ib.imported_by = auth.uid()
          OR (ib.course_id IS NOT NULL AND ib.course_id = ANY(public.get_my_admin_course_ids()))
        )
    )
  );

CREATE POLICY import_row_errors_update ON public.import_row_errors
  FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.import_batches ib
      WHERE ib.id = import_row_errors.import_batch_id
        AND ib.imported_by = auth.uid()
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.import_batches ib
      WHERE ib.id = import_row_errors.import_batch_id
        AND ib.imported_by = auth.uid()
    )
  );

-- notifications (keep own read/update/delete; no client insert policy)
DROP POLICY IF EXISTS notifications_select ON public.notifications;
DROP POLICY IF EXISTS notifications_update ON public.notifications;
DROP POLICY IF EXISTS notifications_delete ON public.notifications;

CREATE POLICY notifications_select ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin());

CREATE POLICY notifications_update ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY notifications_delete ON public.notifications
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- (e) Clean any is_secret = true rows from communication_settings & lock policy
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_keys TEXT;
  v_del  INTEGER := 0;
BEGIN
  SELECT string_agg(DISTINCT cs.setting_key, ', ' ORDER BY cs.setting_key)
  INTO v_keys
  FROM public.communication_settings cs
  WHERE cs.is_secret = true;

  IF v_keys IS NOT NULL THEN
    RAISE NOTICE 'Deleting secret communication_settings rows (keys only): %', v_keys;
    DELETE FROM public.communication_settings WHERE is_secret = true;
    GET DIAGNOSTICS v_del = ROW_COUNT;
    RAISE NOTICE 'Deleted % secret communication_settings row(s).', v_del;
  ELSE
    RAISE NOTICE 'No is_secret = true rows found in communication_settings.';
  END IF;
END $$;

DROP POLICY IF EXISTS communication_settings_select ON public.communication_settings;
DROP POLICY IF EXISTS communication_settings_write  ON public.communication_settings;

CREATE POLICY communication_settings_select ON public.communication_settings
  FOR SELECT TO authenticated
  USING (
    is_secret = false
    AND (public.is_super_admin() OR public.has_permission('COMMS_VIEW'))
  );

CREATE POLICY communication_settings_write ON public.communication_settings
  FOR ALL TO authenticated
  USING (public.is_super_admin())
  WITH CHECK (public.is_super_admin());

-- Ensure baseline non-secret keys exist for every college
INSERT INTO public.communication_settings (college_id, setting_key, setting_value, is_secret)
SELECT c.id, k.setting_key, k.setting_value, false
FROM public.colleges c
CROSS JOIN (
  VALUES
    ('require_login_otp', 'false'),
    ('email_enabled',     'false'),
    ('sms_enabled',       'false')
) AS k(setting_key, setting_value)
ON CONFLICT (college_id, setting_key) DO NOTHING;

COMMIT;

-- ----------------------------------------------------------------------------
-- (f) Verification queries (read-only)
-- ----------------------------------------------------------------------------

-- 1. Expected functions present in schema public
SELECT
  expected.proname AS function_name,
  CASE WHEN EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = expected.proname
  ) THEN 'PRESENT' ELSE 'MISSING' END AS status
FROM (
  VALUES
    ('is_super_admin'),
    ('has_role'),
    ('has_permission'),
    ('get_my_course_ids'),
    ('get_my_admin_course_ids'),
    ('can_access_course'),
    ('is_assigned_to_offering'),
    ('is_active_user'),
    ('can_view_profile'),
    ('promote_students'),
    ('admin_provision_user'),
    ('consume_rate_limit'),
    ('get_result_summary'),
    ('get_top_performers'),
    ('log_event'),
    ('purge_old_login_events'),
    ('tg_validate_assessment_config'),
    ('tg_auto_create_marks_submission'),
    ('tg_validate_faculty_assignment'),
    ('tg_audit_row_change'),
    ('tg_prevent_mutation')
) AS expected(proname)
ORDER BY expected.proname;

-- 2. Tables in public with RLS disabled (expected: 0 rows)
SELECT c.relname AS table_without_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND NOT c.relrowsecurity
ORDER BY c.relname;

-- 3. Policy counts and policy names per table in public
SELECT
  tablename,
  count(*) AS policy_count,
  string_agg(policyname || ' (' || cmd || ')', ', ' ORDER BY policyname) AS policies
FROM pg_policies
WHERE schemaname = 'public'
GROUP BY tablename
ORDER BY tablename;

-- 4. Any privileges granted to anon on public tables/views (expected: 0 rows)
SELECT table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee = 'anon'
ORDER BY table_name, privilege_type;

-- 5. Any privileges granted to authenticated on server-only tables (expected: 0 rows)
SELECT table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee = 'authenticated'
  AND table_name IN ('otp_challenges', 'onboarding_tokens', 'rate_limits')
ORDER BY table_name, privilege_type;

-- 6. security_invoker status of every view in schema public
SELECT
  c.relname AS view_name,
  coalesce(c.reloptions::text, '{}') AS reloptions,
  CASE
    WHEN c.reloptions IS NOT NULL AND 'security_invoker=true' = ANY(c.reloptions)
      THEN 'OK (security_invoker=true)'
    ELSE 'CHECK (missing security_invoker=true)'
  END AS security_invoker_status
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'v'
ORDER BY c.relname;
