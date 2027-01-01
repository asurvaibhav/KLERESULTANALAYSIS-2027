-- ============================================================================
-- 14_triggers_and_integrity.sql
-- KLE College Result Analysis System
-- Adds server-side integrity triggers, automatic draft submission creation,
-- faculty assignment validation, generic SECURITY DEFINER audit logging,
-- append-only protection with controlled purge for login_events, and the
-- allow-listed log_event RPC for business events triggers cannot observe.
--
-- Idempotent and non-destructive. Run the entire file with nothing selected.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- (a) Validate assessment_configs (course, year, semester parity, lock, rules)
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

  IF NEW.passing_marks IS NULL OR NEW.passing_marks < 0 OR NEW.passing_marks > NEW.max_marks THEN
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

DROP TRIGGER IF EXISTS trg_assessment_configs_validate ON public.assessment_configs;
CREATE TRIGGER trg_assessment_configs_validate
  BEFORE INSERT OR UPDATE ON public.assessment_configs
  FOR EACH ROW EXECUTE FUNCTION public.tg_validate_assessment_config();

-- ----------------------------------------------------------------------------
-- (b) Auto-create draft marks_submissions row when assessment_configs is inserted
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_auto_create_marks_submission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.marks_submissions (
    offering_id,
    exam_id,
    status
  ) VALUES (
    NEW.offering_id,
    NEW.exam_id,
    'draft'::public.submission_status_enum
  )
  ON CONFLICT (offering_id, exam_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assessment_configs_create_submission ON public.assessment_configs;
CREATE TRIGGER trg_assessment_configs_create_submission
  AFTER INSERT ON public.assessment_configs
  FOR EACH ROW EXECUTE FUNCTION public.tg_auto_create_marks_submission();

-- ----------------------------------------------------------------------------
-- (c) Validate faculty_offering_assignments (reject inactive or locked users)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_validate_faculty_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status public.account_status_enum;
BEGIN
  SELECT p.account_status
  INTO v_status
  FROM public.profiles p
  WHERE p.id = NEW.faculty_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assigned faculty profile not found.'
      USING ERRCODE = '23503';
  END IF;

  IF v_status IN ('inactive'::public.account_status_enum, 'locked'::public.account_status_enum) THEN
    RAISE EXCEPTION 'Cannot assign offering to an inactive or locked user account.'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_faculty_assignments_validate ON public.faculty_offering_assignments;
CREATE TRIGGER trg_faculty_assignments_validate
  BEFORE INSERT OR UPDATE ON public.faculty_offering_assignments
  FOR EACH ROW EXECUTE FUNCTION public.tg_validate_faculty_assignment();

-- Also guard DELETE on locked marks_entries (submitted/approved or archived year)
CREATE OR REPLACE FUNCTION public.tg_prevent_delete_locked_marks()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_current BOOLEAN;
  v_sub_status public.submission_status_enum;
BEGIN
  SELECT ay.is_current, ms.status
  INTO v_is_current, v_sub_status
  FROM public.assessment_configs ac
  JOIN public.academic_offerings ao ON ao.id = ac.offering_id
  JOIN public.academic_years ay ON ay.id = ao.academic_year_id
  LEFT JOIN public.marks_submissions ms
    ON ms.offering_id = ac.offering_id
   AND ms.exam_id = ac.exam_id
  WHERE ac.id = OLD.assessment_config_id;

  IF v_is_current IS FALSE THEN
    RAISE EXCEPTION 'This academic year is read-only.'
      USING ERRCODE = '55000';
  END IF;

  IF v_sub_status IN ('submitted'::public.submission_status_enum, 'approved'::public.submission_status_enum) THEN
    RAISE EXCEPTION 'These marks are locked.'
      USING ERRCODE = '55006';
  END IF;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_marks_entry_prevent_delete_locked ON public.marks_entries;
CREATE TRIGGER trg_marks_entry_prevent_delete_locked
  BEFORE DELETE ON public.marks_entries
  FOR EACH ROW EXECUTE FUNCTION public.tg_prevent_delete_locked_marks();

-- ----------------------------------------------------------------------------
-- (d) Generic SECURITY DEFINER audit trigger across 19 audited tables
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_audit_row_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id      UUID := auth.uid();
  v_actor_name    TEXT := 'System';
  v_actor_role    TEXT := 'SYSTEM';
  v_action        TEXT;
  v_old           JSONB;
  v_new           JSONB;
  v_ref           JSONB;
  v_record_id     TEXT := '';
  v_course_id     UUID := NULL;
  v_offering_id   UUID := NULL;
  v_old_status    TEXT;
  v_new_status    TEXT;
  v_old_filtered  JSONB;
  v_new_filtered  JSONB;
  v_is_secret_row BOOLEAN := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_old := NULL;
    v_new := to_jsonb(NEW);
    v_ref := v_new;
    v_action := 'CREATE';
  ELSIF TG_OP = 'UPDATE' THEN
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    v_ref := v_new;

    -- Skip no-op updates
    IF v_old IS NOT DISTINCT FROM v_new THEN
      RETURN NEW;
    END IF;

    -- Skip profile updates that only touch sign-in bookkeeping fields
    IF TG_TABLE_NAME = 'profiles' THEN
      v_old_filtered := v_old - ARRAY['last_login_at', 'failed_login_count', 'locked_until', 'updated_at'];
      v_new_filtered := v_new - ARRAY['last_login_at', 'failed_login_count', 'locked_until', 'updated_at'];
      IF v_old_filtered IS NOT DISTINCT FROM v_new_filtered THEN
        RETURN NEW;
      END IF;
    END IF;

    v_action := 'UPDATE';

    -- Map marks_submissions status transitions to specific workflow actions
    IF TG_TABLE_NAME = 'marks_submissions' THEN
      v_old_status := v_old->>'status';
      v_new_status := v_new->>'status';
      IF v_new_status IS DISTINCT FROM v_old_status THEN
        CASE v_new_status
          WHEN 'submitted' THEN v_action := 'MARKS_SUBMITTED';
          WHEN 'approved'  THEN v_action := 'MARKS_APPROVED';
          WHEN 'returned'  THEN v_action := 'MARKS_RETURNED';
          WHEN 'reopened'  THEN v_action := 'MARKS_REOPENED';
          ELSE v_action := 'UPDATE';
        END CASE;
      END IF;
    END IF;
  ELSE
    v_old := to_jsonb(OLD);
    v_new := NULL;
    v_ref := v_old;
    v_action := 'DELETE';
  END IF;

  -- Never log secret setting values inside audit snapshots
  IF TG_TABLE_NAME = 'communication_settings' THEN
    v_is_secret_row := coalesce((v_ref->>'is_secret')::BOOLEAN, false)
      OR (v_old IS NOT NULL AND coalesce((v_old->>'is_secret')::BOOLEAN, false));
    IF v_is_secret_row THEN
      IF v_old IS NOT NULL THEN
        v_old := jsonb_set(v_old, '{setting_value}', '"[REDACTED]"'::jsonb, true);
      END IF;
      IF v_new IS NOT NULL THEN
        v_new := jsonb_set(v_new, '{setting_value}', '"[REDACTED]"'::jsonb, true);
      END IF;
    END IF;
  END IF;

  -- Determine record identifier (handles tables without an `id` column)
  IF v_ref ? 'id' AND v_ref->>'id' IS NOT NULL THEN
    v_record_id := v_ref->>'id';
  ELSIF TG_TABLE_NAME = 'user_roles' THEN
    v_record_id := coalesce(v_ref->>'user_id', '') || ':' || coalesce(v_ref->>'role_code', '');
  ELSE
    v_record_id := '';
  END IF;

  -- Resolve course_id directly from the row or via offering_id
  IF TG_TABLE_NAME = 'courses' AND v_ref ? 'id' THEN
    v_course_id := nullif(v_ref->>'id', '')::UUID;
  ELSIF v_ref ? 'course_id' AND nullif(v_ref->>'course_id', '') IS NOT NULL THEN
    v_course_id := (v_ref->>'course_id')::UUID;
  ELSIF v_ref ? 'offering_id' AND nullif(v_ref->>'offering_id', '') IS NOT NULL THEN
    v_offering_id := (v_ref->>'offering_id')::UUID;
    SELECT ao.course_id
    INTO v_course_id
    FROM public.academic_offerings ao
    WHERE ao.id = v_offering_id;
  END IF;

  -- Actor always comes from auth.uid() (never client input)
  IF v_actor_id IS NOT NULL THEN
    SELECT p.full_name
    INTO v_actor_name
    FROM public.profiles p
    WHERE p.id = v_actor_id;

    SELECT ur.role_code::text
    INTO v_actor_role
    FROM public.user_roles ur
    WHERE ur.user_id = v_actor_id
    ORDER BY CASE ur.role_code
      WHEN 'SUPER_ADMIN'          THEN 1
      WHEN 'COLLEGE_ADMIN'        THEN 2
      WHEN 'ACADEMIC_COORDINATOR' THEN 3
      WHEN 'SUBJECT_INCHARGE'     THEN 4
      ELSE 5
    END
    LIMIT 1;
  ELSE
    v_actor_name := 'System';
    v_actor_role := CASE
      WHEN current_user = 'service_role' THEN 'SERVICE_ROLE'
      ELSE 'SYSTEM'
    END;
  END IF;

  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_name,
    actor_role,
    action_code,
    entity_name,
    entity_record_id,
    course_id,
    old_value_snapshot,
    new_value_snapshot,
    source,
    remarks
  ) VALUES (
    v_actor_id,
    coalesce(nullif(v_actor_name, ''), 'System'),
    coalesce(nullif(v_actor_role, ''), 'SYSTEM'),
    v_action,
    TG_TABLE_NAME,
    left(v_record_id, 120),
    v_course_id,
    v_old,
    v_new,
    CASE WHEN v_actor_id IS NULL THEN 'API' ELSE 'DB_TRIGGER' END,
    format('%s on %s (%s)', v_action, TG_TABLE_NAME, left(v_record_id, 120))
  );

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DO $$
DECLARE
  v_table TEXT;
  v_trig  TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'colleges',
    'courses',
    'semesters',
    'divisions',
    'subjects',
    'exam_types',
    'academic_years',
    'academic_offerings',
    'faculty_offering_assignments',
    'students',
    'student_enrolments',
    'exam_instances',
    'assessment_configs',
    'marks_submissions',
    'import_batches',
    'user_roles',
    'user_data_scopes',
    'profiles',
    'communication_settings'
  ] LOOP
    v_trig := 'trg_audit_' || v_table;
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', v_trig, v_table);
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tg_audit_row_change()',
      v_trig,
      v_table
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- (e) Append-only enforcement on audit_logs & login_events + controlled purge
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_prevent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'login_events'
     AND TG_OP = 'DELETE'
     AND coalesce(current_setting('app.allow_login_events_purge', true), 'off') = 'on' THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Table % is append-only; % is not allowed.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.tg_prevent_mutation();

DROP TRIGGER IF EXISTS trg_login_events_immutable ON public.login_events;
CREATE TRIGGER trg_login_events_immutable
  BEFORE UPDATE OR DELETE ON public.login_events
  FOR EACH ROW EXECUTE FUNCTION public.tg_prevent_mutation();

CREATE OR REPLACE FUNCTION public.purge_old_login_events(
  p_retention_days INTEGER DEFAULT 365
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_jwt_role TEXT := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
  v_deleted  INTEGER := 0;
BEGIN
  IF v_jwt_role <> 'service_role' AND current_user NOT IN ('postgres', 'service_role') THEN
    RAISE EXCEPTION 'Only service_role may purge old login events.'
      USING ERRCODE = '42501';
  END IF;

  IF p_retention_days IS NULL OR p_retention_days < 30 THEN
    RAISE EXCEPTION 'Retention period must be at least 30 days.'
      USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.allow_login_events_purge', 'on', true);
  DELETE FROM public.login_events
  WHERE created_at < now() - make_interval(days => p_retention_days);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  PERFORM set_config('app.allow_login_events_purge', 'off', true);

  RETURN v_deleted;
END;
$$;

-- ----------------------------------------------------------------------------
-- (f) Allow-listed business event logger RPC (exports and imports)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.log_event(
  p_action    TEXT,
  p_entity    TEXT,
  p_entity_id TEXT  DEFAULT '',
  p_details   JSONB DEFAULT '{}'::JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id   UUID := auth.uid();
  v_actor_name TEXT := 'User';
  v_actor_role TEXT := 'FACULTY';
  v_action     TEXT := upper(btrim(coalesce(p_action, '')));
  v_entity     TEXT := lower(btrim(coalesce(p_entity, '')));
  v_course_raw TEXT;
  v_course_id  UUID := NULL;
  v_remarks    TEXT;
  v_new_id     UUID;
BEGIN
  IF v_actor_id IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'An active signed-in session is required to log events.'
      USING ERRCODE = '42501';
  END IF;

  IF v_action NOT IN (
    'EXPORT_PDF',
    'EXPORT_EXCEL',
    'EXPORT_PRINT',
    'IMPORT_STUDENTS',
    'IMPORT_MARKS'
  ) THEN
    RAISE EXCEPTION 'Action % is not allowed via log_event.', v_action
      USING ERRCODE = '22023';
  END IF;

  IF v_entity = '' THEN
    RAISE EXCEPTION 'Entity name is required.'
      USING ERRCODE = '22023';
  END IF;

  v_course_raw := nullif(btrim(coalesce(p_details->>'course_id', '')), '');
  IF v_course_raw IS NOT NULL THEN
    IF v_course_raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Invalid course_id UUID in details.'
        USING ERRCODE = '22023';
    END IF;
    v_course_id := v_course_raw::UUID;
    IF NOT public.can_access_course(v_course_id) THEN
      RAISE EXCEPTION 'You do not have access to the specified course.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT p.full_name
  INTO v_actor_name
  FROM public.profiles p
  WHERE p.id = v_actor_id;

  SELECT ur.role_code::text
  INTO v_actor_role
  FROM public.user_roles ur
  WHERE ur.user_id = v_actor_id
  ORDER BY CASE ur.role_code
    WHEN 'SUPER_ADMIN'          THEN 1
    WHEN 'COLLEGE_ADMIN'        THEN 2
    WHEN 'ACADEMIC_COORDINATOR' THEN 3
    WHEN 'SUBJECT_INCHARGE'     THEN 4
    ELSE 5
  END
  LIMIT 1;

  v_remarks := coalesce(
    nullif(left(btrim(coalesce(p_details->>'remarks', '')), 400), ''),
    format('%s on %s', v_action, v_entity)
  );

  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_name,
    actor_role,
    action_code,
    entity_name,
    entity_record_id,
    course_id,
    old_value_snapshot,
    new_value_snapshot,
    source,
    remarks
  ) VALUES (
    v_actor_id,
    coalesce(nullif(v_actor_name, ''), 'User'),
    coalesce(nullif(v_actor_role, ''), 'FACULTY'),
    v_action,
    left(v_entity, 80),
    left(coalesce(p_entity_id, ''), 120),
    v_course_id,
    NULL,
    coalesce(p_details, '{}'::JSONB),
    'WEB_UI',
    v_remarks
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_old_login_events(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_event(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.purge_old_login_events(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.log_event(TEXT, TEXT, TEXT, JSONB) TO authenticated, service_role;

COMMIT;
