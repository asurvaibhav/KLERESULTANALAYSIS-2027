-- ============================================================================
-- 20_result_schema_and_staging.sql
-- KLE College Result Analysis System
--
-- PURPOSE:
--   Additive schema extensions for real internal-assessment mark sheets:
--     - public.result_rules (college default + optional course overrides)
--     - public.specialisations & public.specialisation_electives (composite FK
--       enforcing same course) + student_enrolments.specialisation_id
--     - public.subject_aliases (normalised lookup per course)
--     - public.students.is_provisional
--     - public.import_batches staging columns + status constraint
--     - public.marks_import_rows staging table with strict RLS (no client
--       UPDATE/DELETE)
--     - permissions: MARKS_IMPORT_APPROVE (COLLEGE_ADMIN, SUPER_ADMIN only),
--       MARKS_IMPORT (ensure COLLEGE_ADMIN also has it), RESULTS_VIEW (ensure)
--     - Least-privilege GRANTs and audit triggers on new configuration tables
--
-- PREREQUISITE: Run 19_add_attendance_enum_values.sql ALONE first.
-- SAFE TO RE-RUN: Yes (idempotent).
-- DANGEROUS: No (additive only; no drops, no data deletion).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Ensure composite unique constraint on public.subjects (course_id, id)
--    so specialisation_electives can enforce same-course integrity via FK.
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'subjects'
      AND con.conname = 'uq_subjects_course_id_id'
  ) THEN
    ALTER TABLE public.subjects
      ADD CONSTRAINT uq_subjects_course_id_id UNIQUE (course_id, id);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. public.result_rules (supplies defaults for new configs & KPI basis)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.result_rules (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id               UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  course_id                UUID REFERENCES public.courses(id) ON DELETE CASCADE,
  name                     VARCHAR(160) NOT NULL,
  version                  INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  pass_percent_per_subject NUMERIC(5,2) NOT NULL DEFAULT 50.00
    CHECK (pass_percent_per_subject > 0 AND pass_percent_per_subject <= 100),
  class_pass_basis         TEXT NOT NULL DEFAULT 'appeared'
    CHECK (class_pass_basis IN ('appeared', 'enrolled')),
  effective_from           DATE NOT NULL DEFAULT CURRENT_DATE,
  is_active                BOOLEAN NOT NULL DEFAULT true,
  created_by               UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_result_rules_active_college_default
  ON public.result_rules (college_id)
  WHERE course_id IS NULL AND is_active = true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_result_rules_active_course
  ON public.result_rules (college_id, course_id)
  WHERE course_id IS NOT NULL AND is_active = true;

-- Seed one college default rule row per existing college (no demo data)
INSERT INTO public.result_rules (
  college_id,
  course_id,
  name,
  version,
  pass_percent_per_subject,
  class_pass_basis,
  effective_from,
  is_active
)
SELECT
  c.id,
  NULL,
  'College Default Internal Assessment Rule',
  1,
  50.00,
  'appeared',
  CURRENT_DATE,
  true
FROM public.colleges c
WHERE NOT EXISTS (
  SELECT 1
  FROM public.result_rules rr
  WHERE rr.college_id = c.id
    AND rr.course_id IS NULL
    AND rr.is_active = true
);

-- ----------------------------------------------------------------------------
-- 3. public.specialisations & public.specialisation_electives
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.specialisations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id   UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  name        VARCHAR(160) NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_specialisations_course_name UNIQUE (course_id, name),
  CONSTRAINT uq_specialisations_course_id_id UNIQUE (course_id, id)
);

CREATE TABLE IF NOT EXISTS public.specialisation_electives (
  specialisation_id UUID NOT NULL,
  course_id         UUID NOT NULL,
  slot              SMALLINT NOT NULL CHECK (slot BETWEEN 1 AND 3),
  subject_id        UUID NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (specialisation_id, slot),
  CONSTRAINT uq_spec_electives_spec_subject UNIQUE (specialisation_id, subject_id),
  CONSTRAINT fk_spec_electives_specialisation
    FOREIGN KEY (course_id, specialisation_id)
    REFERENCES public.specialisations (course_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_spec_electives_subject
    FOREIGN KEY (course_id, subject_id)
    REFERENCES public.subjects (course_id, id)
    ON DELETE CASCADE
);

-- Populate course_id automatically if a caller omits it on insert
CREATE OR REPLACE FUNCTION public.tg_fill_spec_elective_course()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.course_id IS NULL THEN
    SELECT s.course_id
    INTO NEW.course_id
    FROM public.specialisations s
    WHERE s.id = NEW.specialisation_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_spec_electives_fill_course ON public.specialisation_electives;
CREATE TRIGGER trg_spec_electives_fill_course
  BEFORE INSERT OR UPDATE ON public.specialisation_electives
  FOR EACH ROW EXECUTE FUNCTION public.tg_fill_spec_elective_course();

-- Add nullable specialisation_id to public.student_enrolments
ALTER TABLE public.student_enrolments
  ADD COLUMN IF NOT EXISTS specialisation_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'student_enrolments'
      AND con.conname = 'fk_student_enrolments_specialisation'
  ) THEN
    ALTER TABLE public.student_enrolments
      ADD CONSTRAINT fk_student_enrolments_specialisation
      FOREIGN KEY (specialisation_id)
      REFERENCES public.specialisations (id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_student_enrolments_specialisation
  ON public.student_enrolments (specialisation_id)
  WHERE specialisation_id IS NOT NULL;

-- Enforce specialisation belongs to the same course as the enrolment
CREATE OR REPLACE FUNCTION public.tg_validate_enrolment_specialisation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_spec_course_id UUID;
BEGIN
  IF NEW.specialisation_id IS NOT NULL THEN
    SELECT s.course_id
    INTO v_spec_course_id
    FROM public.specialisations s
    WHERE s.id = NEW.specialisation_id;

    IF v_spec_course_id IS NULL THEN
      RAISE EXCEPTION 'Selected specialisation does not exist.'
        USING ERRCODE = '23503';
    END IF;

    IF v_spec_course_id <> NEW.course_id THEN
      RAISE EXCEPTION 'Specialisation does not belong to the enrolment course.'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enrolments_validate_specialisation ON public.student_enrolments;
CREATE TRIGGER trg_enrolments_validate_specialisation
  BEFORE INSERT OR UPDATE ON public.student_enrolments
  FOR EACH ROW EXECUTE FUNCTION public.tg_validate_enrolment_specialisation();

-- ----------------------------------------------------------------------------
-- 4. public.subject_aliases (no seed rows; created by import wizard)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subject_aliases (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id        UUID NOT NULL,
  subject_id       UUID NOT NULL,
  alias_normalised VARCHAR(120) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_subject_aliases_course_alias UNIQUE (course_id, alias_normalised),
  CONSTRAINT fk_subject_aliases_subject
    FOREIGN KEY (course_id, subject_id)
    REFERENCES public.subjects (course_id, id)
    ON DELETE CASCADE
);

-- ----------------------------------------------------------------------------
-- 5. public.students.is_provisional
-- ----------------------------------------------------------------------------
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS is_provisional BOOLEAN NOT NULL DEFAULT false;

-- ----------------------------------------------------------------------------
-- 6. Staging columns on public.import_batches & new public.marks_import_rows
-- ----------------------------------------------------------------------------
ALTER TABLE public.import_batches
  ADD COLUMN IF NOT EXISTS status     TEXT NOT NULL DEFAULT 'staged',
  ADD COLUMN IF NOT EXISTS context    JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS file_hash  TEXT,
  ADD COLUMN IF NOT EXISTS staged_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '24 hours');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'import_batches'
      AND con.conname = 'chk_import_batches_status'
  ) THEN
    ALTER TABLE public.import_batches
      ADD CONSTRAINT chk_import_batches_status
      CHECK (status IN ('staged', 'validated', 'committed', 'failed', 'cancelled'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_import_batches_expires
  ON public.import_batches (expires_at)
  WHERE status IN ('staged', 'validated');

CREATE TABLE IF NOT EXISTS public.marks_import_rows (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_batch_id     UUID NOT NULL REFERENCES public.import_batches(id) ON DELETE CASCADE,
  row_number          INTEGER NOT NULL CHECK (row_number >= 1),
  roll_number         VARCHAR(60) NOT NULL DEFAULT '',
  division_code       VARCHAR(20) NOT NULL DEFAULT '',
  student_name        VARCHAR(200) NOT NULL DEFAULT '',
  specialisation_name VARCHAR(160) NOT NULL DEFAULT '',
  raw                 JSONB NOT NULL DEFAULT '{}'::jsonb,
  parsed              JSONB NOT NULL DEFAULT '[]'::jsonb,
  enrolment_id        UUID REFERENCES public.student_enrolments(id) ON DELETE SET NULL,
  issues              JSONB NOT NULL DEFAULT '[]'::jsonb,
  sheet_total         NUMERIC,
  sheet_percent       NUMERIC,
  sheet_result        TEXT,
  computed_total      NUMERIC,
  computed_max        NUMERIC,
  computed_percent    NUMERIC,
  computed_result     TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_marks_import_rows_batch_row UNIQUE (import_batch_id, row_number)
);

CREATE INDEX IF NOT EXISTS idx_marks_import_rows_batch
  ON public.marks_import_rows (import_batch_id, row_number);

-- ----------------------------------------------------------------------------
-- 7. Permissions (add MARKS_IMPORT_APPROVE; ensure MARKS_IMPORT & RESULTS_VIEW)
-- ----------------------------------------------------------------------------
INSERT INTO public.permissions (permission_code, permission_name, category)
VALUES
  ('MARKS_IMPORT',         'Import Marks',          'Marks'),
  ('MARKS_IMPORT_APPROVE', 'Approve Imported Marks','Marks'),
  ('RESULTS_VIEW',         'View Results',          'Results')
ON CONFLICT (permission_code) DO NOTHING;

-- MARKS_IMPORT_APPROVE strictly for COLLEGE_ADMIN and SUPER_ADMIN only
INSERT INTO public.role_permissions (role_code, permission_code)
VALUES
  ('SUPER_ADMIN'::public.role_code_enum,   'MARKS_IMPORT_APPROVE'),
  ('COLLEGE_ADMIN'::public.role_code_enum, 'MARKS_IMPORT_APPROVE')
ON CONFLICT (role_code, permission_code) DO NOTHING;

-- Ensure COLLEGE_ADMIN holds MARKS_IMPORT as required by import matrix
INSERT INTO public.role_permissions (role_code, permission_code)
VALUES
  ('SUPER_ADMIN'::public.role_code_enum,   'MARKS_IMPORT'),
  ('COLLEGE_ADMIN'::public.role_code_enum, 'MARKS_IMPORT')
ON CONFLICT (role_code, permission_code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 8. updated_at & audit triggers on new configuration tables
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_result_rules_updated_at ON public.result_rules;
CREATE TRIGGER trg_result_rules_updated_at
  BEFORE UPDATE ON public.result_rules
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_specialisations_updated_at ON public.specialisations;
CREATE TRIGGER trg_specialisations_updated_at
  BEFORE UPDATE ON public.specialisations
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_audit_result_rules ON public.result_rules;
CREATE TRIGGER trg_audit_result_rules
  AFTER INSERT OR UPDATE OR DELETE ON public.result_rules
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_row_change();

DROP TRIGGER IF EXISTS trg_audit_specialisations ON public.specialisations;
CREATE TRIGGER trg_audit_specialisations
  AFTER INSERT OR UPDATE OR DELETE ON public.specialisations
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_row_change();

DROP TRIGGER IF EXISTS trg_audit_specialisation_electives ON public.specialisation_electives;
CREATE TRIGGER trg_audit_specialisation_electives
  AFTER INSERT OR UPDATE OR DELETE ON public.specialisation_electives
  FOR EACH ROW EXECUTE FUNCTION public.tg_audit_row_change();

-- ----------------------------------------------------------------------------
-- 9. Enable RLS, policies & least-privilege GRANTs
-- ----------------------------------------------------------------------------
ALTER TABLE public.result_rules              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.specialisations           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.specialisation_electives  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subject_aliases           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marks_import_rows         ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public.result_rules,
  public.specialisations,
  public.specialisation_electives,
  public.subject_aliases,
  public.marks_import_rows
FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE
  public.result_rules,
  public.specialisations,
  public.specialisation_electives,
  public.subject_aliases,
  public.marks_import_rows
TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.result_rules,
  public.specialisations,
  public.specialisation_electives,
  public.subject_aliases
TO authenticated;

-- Staging rows: SELECT only for authenticated (no client INSERT/UPDATE/DELETE)
GRANT SELECT ON TABLE public.marks_import_rows TO authenticated;

-- result_rules policies
DROP POLICY IF EXISTS result_rules_select ON public.result_rules;
DROP POLICY IF EXISTS result_rules_write  ON public.result_rules;

CREATE POLICY result_rules_select ON public.result_rules
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id IS NULL
    OR course_id = ANY(public.get_my_admin_course_ids())
    OR public.can_access_course(course_id)
  );

CREATE POLICY result_rules_write ON public.result_rules
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      course_id IS NOT NULL
      AND (public.has_permission('EXAM_EDIT') OR public.has_permission('MASTERS_EDIT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      course_id IS NOT NULL
      AND (public.has_permission('EXAM_EDIT') OR public.has_permission('MASTERS_EDIT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  );

-- specialisations policies
DROP POLICY IF EXISTS specialisations_select ON public.specialisations;
DROP POLICY IF EXISTS specialisations_write  ON public.specialisations;

CREATE POLICY specialisations_select ON public.specialisations
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_admin_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.course_id = specialisations.course_id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

CREATE POLICY specialisations_write ON public.specialisations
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

-- specialisation_electives policies
DROP POLICY IF EXISTS specialisation_electives_select ON public.specialisation_electives;
DROP POLICY IF EXISTS specialisation_electives_write  ON public.specialisation_electives;

CREATE POLICY specialisation_electives_select ON public.specialisation_electives
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_admin_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.course_id = specialisation_electives.course_id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

CREATE POLICY specialisation_electives_write ON public.specialisation_electives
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

-- subject_aliases policies
DROP POLICY IF EXISTS subject_aliases_select ON public.subject_aliases;
DROP POLICY IF EXISTS subject_aliases_write  ON public.subject_aliases;

CREATE POLICY subject_aliases_select ON public.subject_aliases
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR course_id = ANY(public.get_my_admin_course_ids())
    OR EXISTS (
      SELECT 1
      FROM public.academic_offerings ao
      WHERE ao.course_id = subject_aliases.course_id
        AND public.is_assigned_to_offering(ao.id)
    )
  );

CREATE POLICY subject_aliases_write ON public.subject_aliases
  FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      (public.has_permission('MASTERS_EDIT') OR public.has_permission('MARKS_IMPORT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      (public.has_permission('MASTERS_EDIT') OR public.has_permission('MARKS_IMPORT'))
      AND course_id = ANY(public.get_my_admin_course_ids())
    )
  );

-- marks_import_rows policies: SELECT ONLY for batch owner, course College Admin, Super Admin
DROP POLICY IF EXISTS marks_import_rows_select ON public.marks_import_rows;

CREATE POLICY marks_import_rows_select ON public.marks_import_rows
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.import_batches ib
      WHERE ib.id = marks_import_rows.import_batch_id
        AND (
          ib.imported_by = auth.uid()
          OR (
            ib.course_id IS NOT NULL
            AND ib.course_id = ANY(public.get_my_admin_course_ids())
            AND public.has_role('COLLEGE_ADMIN'::public.role_code_enum)
          )
        )
    )
  );

COMMIT;
