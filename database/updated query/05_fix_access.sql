-- ==============================================================================
-- 05_fix_access.sql
-- KLE College Result Analysis System — Schema Access, Compatibility & RPCs
-- Target Platform: Supabase PostgreSQL (Project Ref: acttbjfshiidjowbmzvb)
-- ==============================================================================
-- Strictly idempotent and additive-only:
--   - Uses CREATE TABLE IF NOT EXISTS and ADD COLUMN IF NOT EXISTS
--   - Never drops data or changes existing column types
--   - Matches public.has_permission(p_permission TEXT) from 01_supabase_all_in_one.sql
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Missing supporting tables (idempotent)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  sms_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  in_app_notifications BOOLEAN NOT NULL DEFAULT TRUE,
  marks_submitted BOOLEAN NOT NULL DEFAULT TRUE,
  marks_reviewed BOOLEAN NOT NULL DEFAULT TRUE,
  imports_completed BOOLEAN NOT NULL DEFAULT TRUE,
  user_invites BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_notification_preferences_user UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS public.import_batches (
  id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL DEFAULT 1,
  academic_year_id BIGINT,
  course_id BIGINT,
  semester_id BIGINT,
  division_id BIGINT,
  entity_type VARCHAR(40) NOT NULL DEFAULT 'STUDENTS',
  file_name VARCHAR(255) NOT NULL DEFAULT 'import.xlsx',
  total_rows INTEGER NOT NULL DEFAULT 0,
  valid_rows INTEGER NOT NULL DEFAULT 0,
  error_rows INTEGER NOT NULL DEFAULT 0,
  imported_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  imported_by_name VARCHAR(160) NOT NULL DEFAULT 'Admin',
  status VARCHAR(30) NOT NULL DEFAULT 'COMPLETED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.import_row_errors (
  id BIGSERIAL PRIMARY KEY,
  batch_id BIGINT NOT NULL REFERENCES public.import_batches(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  field_name VARCHAR(80),
  raw_value TEXT,
  error_message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.marks_entry_history (
  id BIGSERIAL PRIMARY KEY,
  marks_entry_id BIGINT REFERENCES public.marks_entries(id) ON DELETE SET NULL,
  enrolment_id BIGINT NOT NULL,
  assessment_config_id BIGINT NOT NULL,
  previous_marks NUMERIC(5,2),
  new_marks NUMERIC(5,2),
  previous_status VARCHAR(20),
  new_status VARCHAR(20),
  changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  change_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rate_limits (
  bucket_key TEXT PRIMARY KEY,
  hit_count INTEGER NOT NULL DEFAULT 1,
  window_reset_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------------------
-- 2. Additive compatibility columns on existing tables (zero data loss)
-- ------------------------------------------------------------------------------
ALTER TABLE public.login_events ADD COLUMN IF NOT EXISTS college_id BIGINT DEFAULT 1;
ALTER TABLE public.login_events ADD COLUMN IF NOT EXISTS identifier_attempted VARCHAR(160);
ALTER TABLE public.login_events ADD COLUMN IF NOT EXISTS event_type VARCHAR(40);
ALTER TABLE public.login_events ADD COLUMN IF NOT EXISTS method VARCHAR(40) DEFAULT 'PASSWORD';

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS notification_type VARCHAR(60) DEFAULT 'system';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS severity VARCHAR(20) DEFAULT 'info';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS actor_name VARCHAR(160) DEFAULT 'System';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS actor_role VARCHAR(40) DEFAULT 'SYSTEM';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS entity_type VARCHAR(60) DEFAULT 'system';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS entity_id VARCHAR(80) DEFAULT '';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS route VARCHAR(255) DEFAULT '/';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS actionable BOOLEAN DEFAULT FALSE;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS action_status VARCHAR(80) DEFAULT '';

ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS college_id BIGINT DEFAULT 1;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS recipient_email VARCHAR(160);
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS notification_type VARCHAR(60) DEFAULT 'TEST_MESSAGE';
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS attempts INTEGER DEFAULT 1;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS failure_reason TEXT;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;

ALTER TABLE public.communication_settings ADD COLUMN IF NOT EXISTS require_login_otp BOOLEAN DEFAULT FALSE;

-- ------------------------------------------------------------------------------
-- 3. Enable RLS & Grant permissions
-- ------------------------------------------------------------------------------
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_row_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marks_entry_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Read grants for reference/master checks when signed out or signed in
GRANT SELECT ON public.colleges, public.programme_levels, public.roles, public.permissions, public.role_permissions TO anon;

-- Full DML grants for authenticated users (controlled by RLS policies below)
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.colleges,
  public.programme_levels,
  public.courses,
  public.academic_years,
  public.semesters,
  public.divisions,
  public.subjects,
  public.academic_offerings,
  public.profiles,
  public.user_roles,
  public.user_data_scopes,
  public.students,
  public.student_enrolments,
  public.exam_types,
  public.exam_instances,
  public.assessment_configs,
  public.marks_submissions,
  public.marks_entries,
  public.marks_entry_history,
  public.faculty_offering_assignments,
  public.user_profile_media,
  public.notifications,
  public.notification_preferences,
  public.notification_logs,
  public.communication_settings,
  public.import_batches,
  public.import_row_errors
TO authenticated;

GRANT SELECT, INSERT ON public.audit_logs, public.login_events TO authenticated;
GRANT SELECT ON public.roles, public.permissions, public.role_permissions TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

-- Sequence usage grants so BIGSERIAL/IDENTITY inserts work for authenticated role
DO $$
DECLARE
  seq_record RECORD;
BEGIN
  FOR seq_record IN
    SELECT sequence_schema, sequence_name
    FROM information_schema.sequences
    WHERE sequence_schema = 'public'
  LOOP
    EXECUTE format(
      'GRANT USAGE, SELECT ON SEQUENCE %I.%I TO authenticated, service_role;',
      seq_record.sequence_schema,
      seq_record.sequence_name
    );
  END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 4. RLS Policies (uses 1-arg public.has_permission(TEXT))
-- ------------------------------------------------------------------------------

-- notification_preferences (owner read/write/delete, or Super Admin)
DROP POLICY IF EXISTS "Users can read own notification preferences" ON public.notification_preferences;
CREATE POLICY "Users can read own notification preferences"
  ON public.notification_preferences FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role_code = 'SUPER_ADMIN')
  );

DROP POLICY IF EXISTS "Users can insert own notification preferences" ON public.notification_preferences;
CREATE POLICY "Users can insert own notification preferences"
  ON public.notification_preferences FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role_code = 'SUPER_ADMIN')
  );

DROP POLICY IF EXISTS "Users can update own notification preferences" ON public.notification_preferences;
CREATE POLICY "Users can update own notification preferences"
  ON public.notification_preferences FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role_code = 'SUPER_ADMIN')
  )
  WITH CHECK (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role_code = 'SUPER_ADMIN')
  );

DROP POLICY IF EXISTS "Users can delete own notification preferences" ON public.notification_preferences;
CREATE POLICY "Users can delete own notification preferences"
  ON public.notification_preferences FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role_code = 'SUPER_ADMIN')
  );

-- notifications (owner update/delete)
DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
CREATE POLICY "Users can update own notifications"
  ON public.notifications FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own notifications" ON public.notifications;
CREATE POLICY "Users can delete own notifications"
  ON public.notifications FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- login_events (previously had RLS enabled with ZERO policies)
DROP POLICY IF EXISTS "login_events_select" ON public.login_events;
CREATE POLICY "login_events_select"
  ON public.login_events FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR public.has_permission('AUDIT_VIEW')
  );

DROP POLICY IF EXISTS "login_events_insert" ON public.login_events;
CREATE POLICY "login_events_insert"
  ON public.login_events FOR INSERT TO authenticated
  WITH CHECK (true);

-- notification_logs (previously had RLS enabled with ZERO policies)
DROP POLICY IF EXISTS "notification_logs_select" ON public.notification_logs;
CREATE POLICY "notification_logs_select"
  ON public.notification_logs FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR public.has_permission('USERS_MANAGE')
    OR public.has_permission('AUDIT_VIEW')
  );

DROP POLICY IF EXISTS "notification_logs_insert" ON public.notification_logs;
CREATE POLICY "notification_logs_insert"
  ON public.notification_logs FOR INSERT TO authenticated
  WITH CHECK (
    public.has_permission('USERS_MANAGE')
    OR public.has_permission('AUDIT_VIEW')
  );

DROP POLICY IF EXISTS "notification_logs_update" ON public.notification_logs;
CREATE POLICY "notification_logs_update"
  ON public.notification_logs FOR UPDATE TO authenticated
  USING (
    public.has_permission('USERS_MANAGE')
    OR public.has_permission('AUDIT_VIEW')
  );

-- import_batches & import_row_errors
DROP POLICY IF EXISTS "import_batches_select" ON public.import_batches;
CREATE POLICY "import_batches_select"
  ON public.import_batches FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "import_batches_write" ON public.import_batches;
CREATE POLICY "import_batches_write"
  ON public.import_batches FOR ALL TO authenticated
  USING (public.has_permission('STUDENTS_MANAGE') OR public.has_permission('MASTERS_MANAGE'))
  WITH CHECK (public.has_permission('STUDENTS_MANAGE') OR public.has_permission('MASTERS_MANAGE'));

DROP POLICY IF EXISTS "import_row_errors_select" ON public.import_row_errors;
CREATE POLICY "import_row_errors_select"
  ON public.import_row_errors FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "import_row_errors_write" ON public.import_row_errors;
CREATE POLICY "import_row_errors_write"
  ON public.import_row_errors FOR ALL TO authenticated
  USING (public.has_permission('STUDENTS_MANAGE') OR public.has_permission('MASTERS_MANAGE'))
  WITH CHECK (public.has_permission('STUDENTS_MANAGE') OR public.has_permission('MASTERS_MANAGE'));

-- marks_entry_history
DROP POLICY IF EXISTS "marks_entry_history_select" ON public.marks_entry_history;
CREATE POLICY "marks_entry_history_select"
  ON public.marks_entry_history FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "marks_entry_history_insert" ON public.marks_entry_history;
CREATE POLICY "marks_entry_history_insert"
  ON public.marks_entry_history FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('MARKS_ENTER') OR public.has_permission('MARKS_APPROVE'));

-- ------------------------------------------------------------------------------
-- 5. Transactional RPC helpers (get_my_context, create_current_academic_year,
--    save_marks_batch, submit_marks, review_submission)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_context()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_profile RECORD;
  v_roles TEXT[];
  v_permissions TEXT[];
  v_courses BIGINT[];
  v_current_year_id BIGINT;
  v_result JSONB;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('authenticated', false);
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('authenticated', true, 'profile_exists', false, 'user_id', NULL, 'roles', '[]'::jsonb);
  END IF;

  SELECT coalesce(array_agg(role_code), ARRAY[]::TEXT[])
  INTO v_roles
  FROM public.user_roles
  WHERE user_id = v_uid;

  SELECT coalesce(array_agg(DISTINCT p.permission_code), ARRAY[]::TEXT[])
  INTO v_permissions
  FROM public.role_permissions rp
  JOIN public.permissions p ON p.permission_code = rp.permission_code
  WHERE rp.role_code = ANY(v_roles);

  SELECT coalesce(array_agg(DISTINCT scope_record_id::bigint), ARRAY[]::BIGINT[])
  INTO v_courses
  FROM public.user_data_scopes
  WHERE user_id = v_uid
    AND is_active = TRUE
    AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
    AND scope_record_id ~ '^\d+$';

  SELECT id INTO v_current_year_id
  FROM public.academic_years
  WHERE is_current = TRUE
  ORDER BY id DESC
  LIMIT 1;

  v_result := jsonb_build_object(
    'authenticated', true,
    'profile_exists', true,
    'user_id', v_profile.id,
    'id', v_profile.id,
    'college_id', v_profile.college_id,
    'username', v_profile.username,
    'email', v_profile.email,
    'phone', v_profile.phone,
    'full_name', v_profile.full_name,
    'designation', v_profile.designation,
    'department', v_profile.department,
    'employee_code', v_profile.employee_code,
    'account_status', v_profile.account_status,
    'must_change_password', v_profile.must_change_password,
    'roles', to_jsonb(v_roles),
    'permissions', to_jsonb(v_permissions),
    'course_ids', to_jsonb(v_courses),
    'current_academic_year_id', v_current_year_id,
    'has_avatar', v_profile.has_avatar,
    'has_banner', v_profile.has_banner,
    'avatar_updated_at', v_profile.avatar_updated_at,
    'banner_updated_at', v_profile.banner_updated_at,
    'banner_position', v_profile.banner_position
  );

  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_current_academic_year(
  p_year_label TEXT,
  p_start_date DATE,
  p_end_date DATE,
  p_college_id BIGINT DEFAULT 1
)
RETURNS public.academic_years
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.academic_years;
BEGIN
  IF NOT public.has_permission('MASTERS_MANAGE') THEN
    RAISE EXCEPTION 'You do not have access to manage academic years' USING ERRCODE = '42501';
  END IF;

  UPDATE public.academic_years
  SET is_current = FALSE, status = 'ARCHIVED'
  WHERE college_id = p_college_id AND is_current = TRUE;

  INSERT INTO public.academic_years (
    college_id, year_label, start_date, end_date, status, is_current
  ) VALUES (
    p_college_id, p_year_label, p_start_date, p_end_date, 'CURRENT', TRUE
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_marks_batch(
  p_offering_id BIGINT,
  p_exam_id BIGINT,
  p_rows JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_config public.assessment_configs;
  v_sub public.marks_submissions;
  v_item JSONB;
  v_saved INTEGER := 0;
  v_enrolment_id BIGINT;
  v_marks NUMERIC(5,2);
  v_att TEXT;
  v_res TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_config
  FROM public.assessment_configs
  WHERE offering_id = p_offering_id AND exam_id = p_exam_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assessment configuration not found for this offering and exam' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_sub
  FROM public.marks_submissions
  WHERE offering_id = p_offering_id AND exam_id = p_exam_id
  LIMIT 1;

  IF FOUND AND v_sub.status IN ('submitted', 'approved') THEN
    RAISE EXCEPTION 'These marks are locked until they are returned or reopened' USING ERRCODE = '55006';
  END IF;

  IF NOT FOUND THEN
    INSERT INTO public.marks_submissions (
      offering_id, exam_id, submitted_by, status, total_students, entered_count
    ) VALUES (
      p_offering_id, p_exam_id, v_uid, 'draft', jsonb_array_length(p_rows), 0
    )
    RETURNING * INTO v_sub;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_rows)
  LOOP
    v_enrolment_id := (v_item->>'enrolment_id')::BIGINT;
    v_marks := CASE WHEN v_item->>'marks_obtained' IS NULL OR v_item->>'marks_obtained' = '' THEN NULL ELSE (v_item->>'marks_obtained')::NUMERIC(5,2) END;
    v_att := coalesce(v_item->>'attendance_status', 'present');
    v_res := coalesce(v_item->>'result_status', 'PENDING');

    INSERT INTO public.marks_entries (
      enrolment_id, assessment_config_id, marks_obtained, attendance_status,
      result_status, entered_by, updated_by, submission_id, version_no, updated_at
    ) VALUES (
      v_enrolment_id, v_config.id, v_marks, v_att,
      v_res, v_uid, v_uid, v_sub.id, 1, now()
    )
    ON CONFLICT (enrolment_id, assessment_config_id) DO UPDATE SET
      marks_obtained = EXCLUDED.marks_obtained,
      attendance_status = EXCLUDED.attendance_status,
      result_status = EXCLUDED.result_status,
      updated_by = v_uid,
      submission_id = v_sub.id,
      version_no = public.marks_entries.version_no + 1,
      updated_at = now();

    v_saved := v_saved + 1;
  END LOOP;

  UPDATE public.marks_submissions
  SET
    entered_count = v_saved,
    updated_at = now()
  WHERE id = v_sub.id;

  RETURN jsonb_build_object('submission_id', v_sub.id, 'saved_count', v_saved);
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_marks(
  p_offering_id BIGINT,
  p_exam_id BIGINT
)
RETURNS public.marks_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_name TEXT;
  v_sub public.marks_submissions;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT full_name INTO v_name FROM public.profiles WHERE id = v_uid;

  SELECT * INTO v_sub
  FROM public.marks_submissions
  WHERE offering_id = p_offering_id AND exam_id = p_exam_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No draft marks submission found to submit' USING ERRCODE = 'P0002';
  END IF;

  IF v_sub.status = 'approved' THEN
    RAISE EXCEPTION 'These marks are locked until they are returned or reopened' USING ERRCODE = '55006';
  END IF;

  UPDATE public.marks_submissions
  SET
    status = 'submitted',
    submitted_by = v_uid,
    submitted_by_name = coalesce(v_name, 'Faculty'),
    submitted_at = now(),
    updated_at = now()
  WHERE id = v_sub.id
  RETURNING * INTO v_sub;

  RETURN v_sub;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_submission(
  p_submission_id BIGINT,
  p_action TEXT,
  p_comment TEXT DEFAULT NULL
)
RETURNS public.marks_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_name TEXT;
  v_sub public.marks_submissions;
  v_next_status TEXT;
BEGIN
  IF v_uid IS NULL OR NOT public.has_permission('MARKS_APPROVE') THEN
    RAISE EXCEPTION 'You do not have access to review submissions' USING ERRCODE = '42501';
  END IF;

  SELECT full_name INTO v_name FROM public.profiles WHERE id = v_uid;

  v_next_status := CASE lower(p_action)
    WHEN 'approve' THEN 'approved'
    WHEN 'return' THEN 'returned'
    WHEN 'reopen' THEN 'draft'
    ELSE NULL
  END;

  IF v_next_status IS NULL THEN
    RAISE EXCEPTION 'Invalid review action: %', p_action USING ERRCODE = '23514';
  END IF;

  UPDATE public.marks_submissions
  SET
    status = v_next_status,
    reviewed_by = v_uid,
    reviewed_by_name = coalesce(v_name, 'Reviewer'),
    reviewed_at = now(),
    reviewer_comments = coalesce(p_comment, reviewer_comments),
    approved_at = CASE WHEN v_next_status = 'approved' THEN now() ELSE approved_at END,
    reopen_reason = CASE WHEN lower(p_action) = 'reopen' THEN p_comment ELSE reopen_reason END,
    updated_at = now()
  WHERE id = p_submission_id
  RETURNING * INTO v_sub;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN v_sub;
END;
$$;

GRANT EXECUTE ON FUNCTION
  public.get_my_context(),
  public.has_permission(TEXT),
  public.create_current_academic_year(TEXT, DATE, DATE, BIGINT),
  public.save_marks_batch(BIGINT, BIGINT, JSONB),
  public.submit_marks(BIGINT, BIGINT),
  public.review_submission(BIGINT, TEXT, TEXT)
TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. Storage Bucket policies (profile-media)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    DROP POLICY IF EXISTS "profile_media_bucket_select" ON storage.objects;
    CREATE POLICY "profile_media_bucket_select" ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'profile-media');

    DROP POLICY IF EXISTS "profile_media_bucket_insert" ON storage.objects;
    CREATE POLICY "profile_media_bucket_insert" ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'profile-media' AND (auth.uid())::text = (storage.foldername(name))[1]);

    DROP POLICY IF EXISTS "profile_media_bucket_update" ON storage.objects;
    CREATE POLICY "profile_media_bucket_update" ON storage.objects FOR UPDATE TO authenticated
      USING (bucket_id = 'profile-media' AND (auth.uid())::text = (storage.foldername(name))[1]);

    DROP POLICY IF EXISTS "profile_media_bucket_delete" ON storage.objects;
    CREATE POLICY "profile_media_bucket_delete" ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'profile-media' AND (auth.uid())::text = (storage.foldername(name))[1]);
  END IF;
END $$;

COMMIT;

-- Verification output
SELECT 'notification_preferences' AS object_name, count(*) AS row_count FROM public.notification_preferences
UNION ALL
SELECT 'import_batches', count(*) FROM public.import_batches
UNION ALL
SELECT 'import_row_errors', count(*) FROM public.import_row_errors
UNION ALL
SELECT 'marks_entry_history', count(*) FROM public.marks_entry_history
UNION ALL
SELECT 'rate_limits', count(*) FROM public.rate_limits;
