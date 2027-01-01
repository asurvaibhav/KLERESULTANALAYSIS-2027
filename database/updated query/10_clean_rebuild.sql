-- >>> EDIT THESE TWO LINES BEFORE RUNNING <<<
-- confirm_text must be exactly: REBUILD EMPTY DATABASE
-- allow_non_empty: true only if you accept that old demo rows are deleted
SELECT set_config('app.confirm_text', '', false);
SELECT set_config('app.allow_non_empty', 'false', false);

-- ============================================================================
-- KLE College Result Analysis System — Guarded Clean Rebuild (UUID Schema)
-- File: database/updated query/10_clean_rebuild.sql
-- Project Ref: acttbjfshiidjowbmzvb
--
-- SAFETY NOTICE:
--   - PART A is strictly READ-ONLY. Run PART A first to inspect existing tables.
--   - PART B is DESTRUCTIVE to schema `public` only, wrapped in ONE transaction,
--     and reads `app.confirm_text` and `app.allow_non_empty` from the top block.
--   - NEVER touches schema `auth`, `auth.users`, extensions, storage buckets,
--     existing files in storage, or any Supabase-managed schema.
--   - Creates ZERO demo students, marks, or users.
--
-- HOW TO RUN:
--   1. Edit the two `set_config` lines at the very top of this file.
--      - For inspection only, leave `app.confirm_text` as ''.
--      - To execute the rebuild, set `app.confirm_text` to 'REBUILD EMPTY DATABASE'.
--      - Leave `app.allow_non_empty` as 'false' unless you accept deleting rows
--        from protected tables (for example old demo rows).
--   2. Click Run in the Supabase SQL Editor with nothing selected (one click).
--   3. Review PART A (reference tables, protected tables, safe_to_rebuild).
--   4. Review the FINAL REPORT tables at the bottom. Every row must read OK.
--   5. Next, run `11_bootstrap_super_admin.sql`.
-- ============================================================================

-- ============================================================================
-- PART A — READ-ONLY INSPECTION (SAFE TO RUN ANYTIME)
-- Uses exact `SELECT count(*)` per table via dynamic `query_to_xml` (never
-- pg_stat_user_tables estimates). Prints:
--   A1. Reference tables that will be dropped and re-seeded (with exact counts)
--   A2. Protected tables (with exact counts and legacy flags)
--   A3. Rebuild safety summary (`safe_to_rebuild`: 'yes' or 'no')
-- ============================================================================

-- A1. REFERENCE TABLES — DROPPED AND RE-SEEDED (ALLOWED TO BE NON-EMPTY)
-- Note: `subjects` is listed here ONLY when it has zero dependent rows.
WITH subjects_dep_detail AS (
  SELECT
    rn.nspname AS ref_schema,
    rc.relname AS ref_table,
    (
      xpath(
        '/row/cnt/text()',
        query_to_xml(
          format(
            'SELECT count(*) AS cnt FROM %I.%I WHERE %s',
            rn.nspname,
            rc.relname,
            (
              SELECT string_agg(format('%I IS NOT NULL', ra.attname), ' AND ')
              FROM unnest(con.conkey) AS ck(attnum)
              JOIN pg_attribute ra
                ON ra.attrelid = con.conrelid
               AND ra.attnum = ck.attnum
            )
          ),
          false,
          true,
          ''
        )
      )
    )[1]::text::bigint AS dep_count
  FROM pg_constraint con
  JOIN pg_class rc ON rc.oid = con.conrelid
  JOIN pg_namespace rn ON rn.oid = rc.relnamespace
  WHERE con.contype = 'f'
    AND con.confrelid = (
      SELECT c2.oid
      FROM pg_class c2
      JOIN pg_namespace n2 ON n2.oid = c2.relnamespace
      WHERE n2.nspname = 'public' AND c2.relname = 'subjects' AND c2.relkind = 'r'
    )
),
subjects_deps AS (
  SELECT coalesce(sum(dep_count), 0)::bigint AS total_deps
  FROM subjects_dep_detail
),
table_info AS (
  SELECT
    c.relname AS table_name,
    c.relrowsecurity AS rls_enabled,
    (
      xpath(
        '/row/cnt/text()',
        query_to_xml(
          format('SELECT count(*) AS cnt FROM %I.%I', 'public', c.relname),
          false,
          true,
          ''
        )
      )
    )[1]::text::bigint AS exact_row_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
)
SELECT
  t.table_name,
  t.exact_row_count,
  t.rls_enabled,
  CASE
    WHEN t.table_name = 'subjects' THEN 'ALLOWED (0 dependent rows) — WILL DROP & REBUILD'
    WHEN t.table_name IN ('grade_schemes', 'grade_bands') THEN 'ALLOWED (legacy reference) — WILL DROP'
    ELSE 'ALLOWED (reference) — WILL DROP & RE-SEED'
  END AS rebuild_action
FROM table_info t
CROSS JOIN subjects_deps sd
WHERE t.table_name IN (
  'colleges', 'programme_levels', 'courses', 'semesters', 'divisions',
  'exam_types', 'academic_years', 'roles', 'permissions', 'role_permissions',
  'communication_settings', 'grade_schemes', 'grade_bands'
)
OR (t.table_name = 'subjects' AND sd.total_deps = 0)
ORDER BY t.table_name;

-- A2. PROTECTED TABLES (ANY NON-EMPTY TABLE HERE BLOCKS PART B)
-- Includes `subjects` if it has dependent rows, plus any table in schema public
-- not in the allowed reference list above.
WITH subjects_dep_detail AS (
  SELECT
    rn.nspname AS ref_schema,
    rc.relname AS ref_table,
    (
      xpath(
        '/row/cnt/text()',
        query_to_xml(
          format(
            'SELECT count(*) AS cnt FROM %I.%I WHERE %s',
            rn.nspname,
            rc.relname,
            (
              SELECT string_agg(format('%I IS NOT NULL', ra.attname), ' AND ')
              FROM unnest(con.conkey) AS ck(attnum)
              JOIN pg_attribute ra
                ON ra.attrelid = con.conrelid
               AND ra.attnum = ck.attnum
            )
          ),
          false,
          true,
          ''
        )
      )
    )[1]::text::bigint AS dep_count
  FROM pg_constraint con
  JOIN pg_class rc ON rc.oid = con.conrelid
  JOIN pg_namespace rn ON rn.oid = rc.relnamespace
  WHERE con.contype = 'f'
    AND con.confrelid = (
      SELECT c2.oid
      FROM pg_class c2
      JOIN pg_namespace n2 ON n2.oid = c2.relnamespace
      WHERE n2.nspname = 'public' AND c2.relname = 'subjects' AND c2.relkind = 'r'
    )
),
subjects_deps AS (
  SELECT coalesce(sum(dep_count), 0)::bigint AS total_deps
  FROM subjects_dep_detail
),
table_info AS (
  SELECT
    c.relname AS table_name,
    c.relrowsecurity AS rls_enabled,
    (
      xpath(
        '/row/cnt/text()',
        query_to_xml(
          format('SELECT count(*) AS cnt FROM %I.%I', 'public', c.relname),
          false,
          true,
          ''
        )
      )
    )[1]::text::bigint AS exact_row_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
),
legacy_flags AS (
  SELECT
    col.table_name,
    array_agg(DISTINCT flag) FILTER (WHERE flag IS NOT NULL) AS flags
  FROM information_schema.columns col
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN col.table_name = 'faculty_profiles' THEN 'LEGACY_TABLE:faculty_profiles'
      WHEN col.table_name = 'user_profile_media' THEN 'LEGACY_TABLE:user_profile_media'
      WHEN col.table_name = 'user_data_scopes' AND col.column_name = 'scope_record_id' THEN 'POLYMORPHIC_COLUMN:scope_record_id'
      WHEN col.table_name = 'faculty_offering_assignments' AND col.column_name = 'responsibility_type' THEN 'LEGACY_COLUMN:responsibility_type'
      WHEN col.table_name = 'exam_instances' AND col.column_name = 'semester_id' THEN 'LEGACY_COLUMN:exam_instances.semester_id'
      WHEN col.column_name = 'id' AND col.data_type IN ('bigint', 'integer', 'smallint') THEN 'NON_UUID_PK:' || col.data_type
      WHEN col.udt_name = 'profile_media_kind_enum' THEN 'LEGACY_ENUM:profile_media_kind_enum'
      ELSE NULL
    END AS flag
  ) f
  WHERE col.table_schema = 'public'
  GROUP BY col.table_name
)
SELECT
  t.table_name,
  t.exact_row_count,
  t.rls_enabled,
  CASE
    WHEN t.exact_row_count > 0 AND t.table_name = 'subjects' THEN 'BLOCKING (' || sd.total_deps || ' dependent rows)'
    WHEN t.exact_row_count > 0 THEN 'BLOCKING (non-empty protected table)'
    ELSE 'OK (empty)'
  END AS protection_status,
  coalesce(array_to_string(lf.flags, ', '), '') AS flagged_issues
FROM table_info t
CROSS JOIN subjects_deps sd
LEFT JOIN legacy_flags lf ON lf.table_name = t.table_name
WHERE t.table_name NOT IN (
  'colleges', 'programme_levels', 'courses', 'semesters', 'divisions',
  'exam_types', 'academic_years', 'roles', 'permissions', 'role_permissions',
  'communication_settings', 'grade_schemes', 'grade_bands'
)
AND NOT (t.table_name = 'subjects' AND sd.total_deps = 0)
ORDER BY (t.exact_row_count > 0) DESC, t.table_name;

-- A3. SAFE TO REBUILD SUMMARY ("Safe to rebuild: yes" or "no")
WITH subjects_dep_detail AS (
  SELECT
    (
      xpath(
        '/row/cnt/text()',
        query_to_xml(
          format(
            'SELECT count(*) AS cnt FROM %I.%I WHERE %s',
            rn.nspname,
            rc.relname,
            (
              SELECT string_agg(format('%I IS NOT NULL', ra.attname), ' AND ')
              FROM unnest(con.conkey) AS ck(attnum)
              JOIN pg_attribute ra
                ON ra.attrelid = con.conrelid
               AND ra.attnum = ck.attnum
            )
          ),
          false,
          true,
          ''
        )
      )
    )[1]::text::bigint AS dep_count
  FROM pg_constraint con
  JOIN pg_class rc ON rc.oid = con.conrelid
  JOIN pg_namespace rn ON rn.oid = rc.relnamespace
  WHERE con.contype = 'f'
    AND con.confrelid = (
      SELECT c2.oid
      FROM pg_class c2
      JOIN pg_namespace n2 ON n2.oid = c2.relnamespace
      WHERE n2.nspname = 'public' AND c2.relname = 'subjects' AND c2.relkind = 'r'
    )
),
subjects_deps AS (
  SELECT coalesce(sum(dep_count), 0)::bigint AS total_deps
  FROM subjects_dep_detail
),
table_info AS (
  SELECT
    c.relname AS table_name,
    (
      xpath(
        '/row/cnt/text()',
        query_to_xml(
          format('SELECT count(*) AS cnt FROM %I.%I', 'public', c.relname),
          false,
          true,
          ''
        )
      )
    )[1]::text::bigint AS exact_row_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
),
blocking AS (
  SELECT t.table_name, t.exact_row_count
  FROM table_info t
  CROSS JOIN subjects_deps sd
  WHERE t.exact_row_count > 0
    AND (
      t.table_name NOT IN (
        'colleges', 'programme_levels', 'courses', 'semesters', 'divisions',
        'subjects', 'exam_types', 'academic_years', 'roles', 'permissions',
        'role_permissions', 'communication_settings', 'grade_schemes', 'grade_bands'
      )
      OR (t.table_name = 'subjects' AND sd.total_deps > 0)
    )
)
SELECT
  CASE WHEN count(*) = 0 THEN 'yes' ELSE 'no' END AS safe_to_rebuild,
  count(*) AS protected_non_empty_count,
  coalesce(
    string_agg(format('%s (%s rows)', table_name, exact_row_count), ', ' ORDER BY table_name),
    'none'
  ) AS protected_non_empty_tables,
  (SELECT total_deps FROM subjects_deps) AS subjects_dependent_rows,
  CASE WHEN EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'profiles'
  ) THEN 'PRESENT' ELSE 'MISSING' END AS profiles_table_status,
  (SELECT count(*) FROM auth.users) AS auth_users_count
FROM blocking;

-- ============================================================================
-- PART B — GUARDED CLEAN REBUILD (ONE TRANSACTION)
-- ============================================================================
BEGIN;

DO $$
DECLARE
  -- Read both settings from the single config block at the top of the file
  confirm_text        TEXT    := coalesce(current_setting('app.confirm_text', true), '');
  allow_non_empty_raw TEXT    := lower(btrim(coalesce(current_setting('app.allow_non_empty', true), 'false')));
  allow_non_empty     BOOLEAN := false;

  -- Reference tables ALLOWED to contain rows (dropped and re-seeded).
  -- `subjects` is checked separately below: allowed ONLY if it has no dependent rows.
  c_ref_tables    CONSTANT TEXT[] := ARRAY[
    'colleges',
    'programme_levels',
    'courses',
    'semesters',
    'divisions',
    'exam_types',
    'academic_years',
    'roles',
    'permissions',
    'role_permissions',
    'communication_settings',
    'grade_schemes',
    'grade_bands'
  ];

  v_tbl                 RECORD;
  v_fk                  RECORD;
  v_cnt                 BIGINT;
  v_dep_cnt             BIGINT;
  v_dep_summary         TEXT;
  v_subjects_has_deps   BOOLEAN;
  v_ref_non_empty       TEXT := '';
  v_protected_non_empty TEXT := '';
  v_obj                 RECORD;
BEGIN
  IF allow_non_empty_raw NOT IN ('true', 'false') THEN
    RAISE EXCEPTION
      'Aborted safely: app.allow_non_empty at the top of the file must be ''true'' or ''false'', got "%".',
      allow_non_empty_raw;
  END IF;
  allow_non_empty := (allow_non_empty_raw = 'true');

  IF confirm_text IS DISTINCT FROM 'REBUILD EMPTY DATABASE' THEN
    RAISE EXCEPTION
      'Aborted safely: confirm_text is "%". To run the clean rebuild of schema public, edit set_config(''app.confirm_text'', ''REBUILD EMPTY DATABASE'', false) at the top of this file.',
      confirm_text;
  END IF;

  -- Count EXACT rows with dynamic SQL per table in schema public
  FOR v_tbl IN
    SELECT c.oid, c.relname AS table_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
    ORDER BY c.relname
  LOOP
    EXECUTE format('SELECT count(*) FROM %I.%I', 'public', v_tbl.table_name) INTO v_cnt;

    IF v_cnt = 0 THEN
      CONTINUE;
    END IF;

    IF v_tbl.table_name = ANY(c_ref_tables) THEN
      -- Always allowed reference table (will be dropped and re-seeded)
      v_ref_non_empty := v_ref_non_empty ||
        format('  - %s: %s rows (reference — will drop & re-seed)%s', v_tbl.table_name, v_cnt, E'\n');

    ELSIF v_tbl.table_name = 'subjects' THEN
      -- Allowed ONLY if no dependent rows reference public.subjects
      v_subjects_has_deps := false;
      v_dep_summary := '';

      FOR v_fk IN
        SELECT
          rn.nspname AS ref_schema,
          rc.relname AS ref_table,
          (
            SELECT string_agg(format('%I IS NOT NULL', ra.attname), ' AND ')
            FROM unnest(con.conkey) AS ck(attnum)
            JOIN pg_attribute ra
              ON ra.attrelid = con.conrelid
             AND ra.attnum = ck.attnum
          ) AS not_null_clause
        FROM pg_constraint con
        JOIN pg_class rc ON rc.oid = con.conrelid
        JOIN pg_namespace rn ON rn.oid = rc.relnamespace
        WHERE con.contype = 'f'
          AND con.confrelid = v_tbl.oid
        ORDER BY rn.nspname, rc.relname
      LOOP
        IF v_fk.not_null_clause IS NOT NULL THEN
          EXECUTE format(
            'SELECT count(*) FROM %I.%I WHERE %s',
            v_fk.ref_schema,
            v_fk.ref_table,
            v_fk.not_null_clause
          ) INTO v_dep_cnt;

          IF v_dep_cnt > 0 THEN
            v_subjects_has_deps := true;
            v_dep_summary := v_dep_summary ||
              format('%s.%s=%s ', v_fk.ref_schema, v_fk.ref_table, v_dep_cnt);
          END IF;
        END IF;
      END LOOP;

      IF v_subjects_has_deps THEN
        v_protected_non_empty := v_protected_non_empty ||
          format('  - subjects: %s rows (has dependent rows: %s)%s', v_cnt, btrim(v_dep_summary), E'\n');
      ELSE
        v_ref_non_empty := v_ref_non_empty ||
          format('  - subjects: %s rows (no dependent rows — allowed to drop)%s', v_cnt, E'\n');
      END IF;

    ELSE
      -- Every other table in schema public is PROTECTED
      v_protected_non_empty := v_protected_non_empty ||
        format('  - %s: %s rows%s', v_tbl.table_name, v_cnt, E'\n');
    END IF;
  END LOOP;

  IF v_ref_non_empty <> '' THEN
    RAISE NOTICE 'Reference tables to be dropped and re-seeded:%',
      E'\n' || v_ref_non_empty;
  END IF;

  IF v_protected_non_empty <> '' AND NOT allow_non_empty THEN
    RAISE EXCEPTION
      'Protected public tables are not empty. Back up or clear these tables first (or edit set_config(''app.allow_non_empty'', ''true'', false) at the top of this file to override).%Protected non-empty tables:%',
      E'\n', E'\n' || v_protected_non_empty;
  ELSIF v_protected_non_empty <> '' AND allow_non_empty THEN
    RAISE WARNING 'app.allow_non_empty is true — dropping non-empty protected tables:%',
      E'\n' || v_protected_non_empty;
  END IF;

  -- 1. Drop storage policies created by this app (NEVER touch buckets or objects)
  FOR v_obj IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname IN (
        'profile_media_read',
        'profile_media_insert_own',
        'profile_media_update_own',
        'profile_media_delete_own',
        'import_reports_read',
        'import_reports_insert',
        'import_reports_delete',
        'Profile media read',
        'Profile media insert own',
        'Profile media update own',
        'Profile media delete own',
        'profile_media_select_authenticated',
        'profile_media_insert_owner',
        'profile_media_update_owner',
        'profile_media_delete_owner'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', v_obj.policyname);
  END LOOP;

  -- 2. Drop all views in schema public (excluding extension-owned)
  FOR v_obj IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('v', 'm')
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.objid = c.oid AND d.deptype = 'e'
      )
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_class c2
      JOIN pg_namespace n2 ON n2.oid = c2.relnamespace
      WHERE n2.nspname = 'public' AND c2.relname = v_obj.relname AND c2.relkind = 'm'
    ) THEN
      EXECUTE format('DROP MATERIALIZED VIEW IF EXISTS public.%I CASCADE', v_obj.relname);
    ELSE
      EXECUTE format('DROP VIEW IF EXISTS public.%I CASCADE', v_obj.relname);
    END IF;
  END LOOP;

  -- 3. Drop all tables in schema public (excluding extension-owned)
  FOR v_obj IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.objid = c.oid AND d.deptype = 'e'
      )
  LOOP
    EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', v_obj.relname);
  END LOOP;

  -- 4. Drop all functions and procedures in schema public (excluding extension-owned)
  FOR v_obj IN
    SELECT
      p.oid,
      p.proname,
      p.prokind,
      pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.objid = p.oid AND d.deptype = 'e'
      )
  LOOP
    IF v_obj.prokind = 'p' THEN
      EXECUTE format('DROP PROCEDURE IF EXISTS public.%I(%s) CASCADE', v_obj.proname, v_obj.args);
    ELSE
      EXECUTE format('DROP FUNCTION IF EXISTS public.%I(%s) CASCADE', v_obj.proname, v_obj.args);
    END IF;
  END LOOP;

  -- 5. Drop all enum types in schema public (excluding extension-owned)
  FOR v_obj IN
    SELECT t.typname
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typtype = 'e'
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.objid = t.oid AND d.deptype = 'e'
      )
  LOOP
    EXECUTE format('DROP TYPE IF EXISTS public.%I CASCADE', v_obj.typname);
  END LOOP;

  RAISE NOTICE 'Schema public cleaned successfully. Rebuilding target UUID schema...';
END $$;

-- ============================================================================
-- EXTENSIONS
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================================
-- ENUMS
-- ============================================================================
CREATE TYPE public.role_code_enum AS ENUM (
  'SUPER_ADMIN',
  'COLLEGE_ADMIN',
  'ACADEMIC_COORDINATOR',
  'SUBJECT_INCHARGE',
  'FACULTY'
);

CREATE TYPE public.account_status_enum AS ENUM (
  'invited',
  'active',
  'inactive',
  'locked'
);

CREATE TYPE public.created_via_enum AS ENUM (
  'SELF_SIGNUP',
  'ADMIN',
  'SEED'
);

CREATE TYPE public.scope_type_enum AS ENUM (
  'course',
  'year',
  'semester',
  'division',
  'subject',
  'offering'
);

CREATE TYPE public.access_level_enum AS ENUM (
  'READ',
  'WRITE'
);

CREATE TYPE public.academic_year_status_enum AS ENUM (
  'CURRENT',
  'ARCHIVED'
);

CREATE TYPE public.semester_term_enum AS ENUM (
  'ODD',
  'EVEN'
);

CREATE TYPE public.subject_category_enum AS ENUM (
  'core',
  'elective',
  'special'
);

CREATE TYPE public.exam_category_enum AS ENUM (
  'INTERNAL',
  'END_SEMESTER',
  'MAKEUP'
);

CREATE TYPE public.exam_status_enum AS ENUM (
  'SCHEDULED',
  'OPEN',
  'COMPLETED'
);

CREATE TYPE public.student_status_enum AS ENUM (
  'ACTIVE',
  'INACTIVE',
  'GRADUATED'
);

CREATE TYPE public.enrolment_status_enum AS ENUM (
  'ACTIVE',
  'PROMOTED',
  'REPEATED',
  'DROPPED'
);

CREATE TYPE public.admission_type_enum AS ENUM (
  'REGULAR',
  'LATERAL'
);

CREATE TYPE public.offering_status_enum AS ENUM (
  'ACTIVE',
  'INACTIVE'
);

CREATE TYPE public.absent_handling_enum AS ENUM (
  'EXCLUDE_APPEARED',
  'MARK_ABSENT'
);

CREATE TYPE public.attendance_status_enum AS ENUM (
  'present',
  'absent',
  'withheld',
  'exempt',
  'not_applicable'
);

CREATE TYPE public.result_status_enum AS ENUM (
  'PASS',
  'FAIL',
  'ABSENT',
  'WITHHELD',
  'EXEMPT',
  'PENDING'
);

CREATE TYPE public.submission_status_enum AS ENUM (
  'draft',
  'submitted',
  'approved',
  'returned',
  'reopened'
);

CREATE TYPE public.notification_channel_enum AS ENUM (
  'EMAIL',
  'SMS',
  'IN_APP'
);

CREATE TYPE public.delivery_status_enum AS ENUM (
  'QUEUED',
  'SENT',
  'FAILED',
  'SKIPPED'
);

-- ============================================================================
-- CORE MASTER & IDENTITY TABLES (UUID PRIMARY KEYS)
-- ============================================================================
CREATE TABLE public.colleges (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_code      VARCHAR(40)  NOT NULL UNIQUE,
  college_name      VARCHAR(200) NOT NULL,
  short_name        VARCHAR(80)  NOT NULL DEFAULT '',
  city              VARCHAR(100) NOT NULL DEFAULT '',
  state             VARCHAR(100) NOT NULL DEFAULT '',
  address           TEXT         NOT NULL DEFAULT '',
  email             VARCHAR(160) NOT NULL DEFAULT '',
  phone             VARCHAR(40)  NOT NULL DEFAULT '',
  affiliation_name  VARCHAR(200) NOT NULL DEFAULT '',
  is_active         BOOLEAN      NOT NULL DEFAULT true,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE public.programme_levels (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  level_code  VARCHAR(20)  NOT NULL UNIQUE CHECK (level_code IN ('UG', 'PG')),
  level_name  VARCHAR(100) NOT NULL,
  is_active   BOOLEAN      NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE public.roles (
  role_code    public.role_code_enum PRIMARY KEY,
  role_name    VARCHAR(100) NOT NULL,
  description  TEXT         NOT NULL DEFAULT '',
  hierarchy    SMALLINT     NOT NULL,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE public.permissions (
  permission_code  VARCHAR(80)  PRIMARY KEY,
  permission_name  VARCHAR(160) NOT NULL,
  category         VARCHAR(80)  NOT NULL DEFAULT 'General',
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE public.role_permissions (
  role_code        public.role_code_enum NOT NULL REFERENCES public.roles(role_code) ON DELETE CASCADE,
  permission_code  VARCHAR(80)           NOT NULL REFERENCES public.permissions(permission_code) ON DELETE CASCADE,
  created_at       TIMESTAMPTZ           NOT NULL DEFAULT now(),
  PRIMARY KEY (role_code, permission_code)
);

CREATE TABLE public.profiles (
  id                     UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  college_id             UUID REFERENCES public.colleges(id) ON DELETE SET NULL,
  username               VARCHAR(80)  NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]+$'),
  email                  VARCHAR(180) NOT NULL UNIQUE,
  phone                  VARCHAR(32)  UNIQUE,
  full_name              VARCHAR(180) NOT NULL,
  designation            VARCHAR(120) NOT NULL DEFAULT '',
  department             VARCHAR(140) NOT NULL DEFAULT '',
  employee_code          VARCHAR(60)  NOT NULL DEFAULT '',
  qualification          VARCHAR(160) NOT NULL DEFAULT '',
  specialization         VARCHAR(160) NOT NULL DEFAULT '',
  joined_date            DATE,
  avatar_path            TEXT,
  banner_path            TEXT,
  has_avatar             BOOLEAN      NOT NULL DEFAULT false,
  has_banner             BOOLEAN      NOT NULL DEFAULT false,
  avatar_updated_at      TIMESTAMPTZ,
  banner_updated_at      TIMESTAMPTZ,
  banner_position        VARCHAR(40)  NOT NULL DEFAULT '50% 50%',
  account_status         public.account_status_enum NOT NULL DEFAULT 'invited',
  must_change_password   BOOLEAN      NOT NULL DEFAULT false,
  created_via            public.created_via_enum    NOT NULL DEFAULT 'ADMIN',
  activated_at           TIMESTAMPTZ,
  activation_expires_at  TIMESTAMPTZ,
  failed_login_count     INTEGER      NOT NULL DEFAULT 0,
  locked_until           TIMESTAMPTZ,
  password_changed_at    TIMESTAMPTZ,
  last_login_at          TIMESTAMPTZ,
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE public.user_roles (
  user_id      UUID                  NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_code    public.role_code_enum NOT NULL REFERENCES public.roles(role_code) ON DELETE CASCADE,
  assigned_by  UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ           NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_code)
);

-- ============================================================================
-- ACADEMIC STRUCTURE TABLES
-- ============================================================================
CREATE TABLE public.academic_years (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id  UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  year_label  VARCHAR(40) NOT NULL,
  start_date  DATE NOT NULL,
  end_date    DATE NOT NULL,
  status      public.academic_year_status_enum NOT NULL DEFAULT 'ARCHIVED',
  is_current  BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_academic_year_dates CHECK (end_date > start_date),
  CONSTRAINT chk_academic_year_current_status CHECK (
    (is_current = true  AND status = 'CURRENT') OR
    (is_current = false AND status = 'ARCHIVED')
  ),
  CONSTRAINT uq_academic_year_label UNIQUE (college_id, year_label)
);

-- Enforce strictly ONE current academic year per college
CREATE UNIQUE INDEX uq_one_current_academic_year
  ON public.academic_years (college_id)
  WHERE is_current = true;

CREATE TABLE public.courses (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id          UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  programme_level_id  UUID NOT NULL REFERENCES public.programme_levels(id) ON DELETE RESTRICT,
  course_code         VARCHAR(30)  NOT NULL,
  course_name         VARCHAR(180) NOT NULL,
  duration_semesters  SMALLINT     NOT NULL CHECK (duration_semesters BETWEEN 1 AND 12),
  is_active           BOOLEAN      NOT NULL DEFAULT true,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT uq_course_code UNIQUE (college_id, course_code)
);

CREATE TABLE public.semesters (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id        UUID        NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_number  SMALLINT    NOT NULL CHECK (semester_number BETWEEN 1 AND 12),
  semester_name    VARCHAR(80) NOT NULL,
  is_active        BOOLEAN     NOT NULL DEFAULT true,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_semester_number UNIQUE (course_id, semester_number)
);

CREATE TABLE public.divisions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id      UUID        NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_id    UUID        NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
  division_code  VARCHAR(20) NOT NULL,
  division_name  VARCHAR(60) NOT NULL,
  is_active      BOOLEAN     NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_division_code UNIQUE (semester_id, division_code)
);

CREATE TABLE public.subjects (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id           UUID        NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  subject_code        VARCHAR(40) NOT NULL,
  subject_name        VARCHAR(200) NOT NULL,
  subject_category    public.subject_category_enum NOT NULL DEFAULT 'core',
  is_special_subject  BOOLEAN     NOT NULL DEFAULT false,
  credits             NUMERIC(4,1) NOT NULL DEFAULT 4 CHECK (credits >= 0),
  is_active           BOOLEAN     NOT NULL DEFAULT true,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_subject_code UNIQUE (course_id, subject_code)
);

CREATE TABLE public.academic_offerings (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year_id  UUID NOT NULL REFERENCES public.academic_years(id) ON DELETE CASCADE,
  course_id         UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_id       UUID NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
  division_id       UUID NOT NULL REFERENCES public.divisions(id) ON DELETE CASCADE,
  subject_id        UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  section_label     VARCHAR(80) NOT NULL DEFAULT '',
  status            public.offering_status_enum NOT NULL DEFAULT 'ACTIVE',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_academic_offering UNIQUE (academic_year_id, division_id, subject_id)
);

-- Typed nullable FK scope columns (NO polymorphic scope_record_id)
CREATE TABLE public.user_data_scopes (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  scope_type        public.scope_type_enum   NOT NULL,
  course_id         UUID REFERENCES public.courses(id) ON DELETE CASCADE,
  academic_year_id  UUID REFERENCES public.academic_years(id) ON DELETE CASCADE,
  semester_id       UUID REFERENCES public.semesters(id) ON DELETE CASCADE,
  division_id       UUID REFERENCES public.divisions(id) ON DELETE CASCADE,
  subject_id        UUID REFERENCES public.subjects(id) ON DELETE CASCADE,
  offering_id       UUID REFERENCES public.academic_offerings(id) ON DELETE CASCADE,
  scope_label       VARCHAR(180) NOT NULL DEFAULT '',
  access_level      public.access_level_enum NOT NULL DEFAULT 'WRITE',
  valid_from        DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_to          DATE,
  is_active         BOOLEAN NOT NULL DEFAULT true,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_scope_exact_fk CHECK (
    (scope_type = 'course'   AND course_id IS NOT NULL        AND academic_year_id IS NULL AND semester_id IS NULL AND division_id IS NULL AND subject_id IS NULL AND offering_id IS NULL) OR
    (scope_type = 'year'     AND academic_year_id IS NOT NULL AND course_id IS NULL        AND semester_id IS NULL AND division_id IS NULL AND subject_id IS NULL AND offering_id IS NULL) OR
    (scope_type = 'semester' AND semester_id IS NOT NULL      AND course_id IS NULL        AND academic_year_id IS NULL AND division_id IS NULL AND subject_id IS NULL AND offering_id IS NULL) OR
    (scope_type = 'division' AND division_id IS NOT NULL      AND course_id IS NULL        AND academic_year_id IS NULL AND semester_id IS NULL AND subject_id IS NULL AND offering_id IS NULL) OR
    (scope_type = 'subject'  AND subject_id IS NOT NULL       AND course_id IS NULL        AND academic_year_id IS NULL AND semester_id IS NULL AND division_id IS NULL AND offering_id IS NULL) OR
    (scope_type = 'offering' AND offering_id IS NOT NULL      AND course_id IS NULL        AND academic_year_id IS NULL AND semester_id IS NULL AND division_id IS NULL AND subject_id IS NULL)
  ),
  CONSTRAINT chk_scope_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
);

CREATE UNIQUE INDEX uq_user_scope_course   ON public.user_data_scopes (user_id, course_id)        WHERE scope_type = 'course';
CREATE UNIQUE INDEX uq_user_scope_year     ON public.user_data_scopes (user_id, academic_year_id) WHERE scope_type = 'year';
CREATE UNIQUE INDEX uq_user_scope_semester ON public.user_data_scopes (user_id, semester_id)      WHERE scope_type = 'semester';
CREATE UNIQUE INDEX uq_user_scope_division ON public.user_data_scopes (user_id, division_id)      WHERE scope_type = 'division';
CREATE UNIQUE INDEX uq_user_scope_subject  ON public.user_data_scopes (user_id, subject_id)       WHERE scope_type = 'subject';
CREATE UNIQUE INDEX uq_user_scope_offering ON public.user_data_scopes (user_id, offering_id)      WHERE scope_type = 'offering';

-- Two boolean flags (NO responsibility_type)
CREATE TABLE public.faculty_offering_assignments (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  offering_id          UUID NOT NULL REFERENCES public.academic_offerings(id) ON DELETE CASCADE,
  is_faculty           BOOLEAN NOT NULL DEFAULT true,
  is_subject_incharge  BOOLEAN NOT NULL DEFAULT false,
  valid_from           DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_to             DATE,
  is_primary           BOOLEAN NOT NULL DEFAULT false,
  is_active            BOOLEAN NOT NULL DEFAULT true,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_assignment_role CHECK (is_faculty OR is_subject_incharge),
  CONSTRAINT chk_assignment_dates CHECK (valid_to IS NULL OR valid_to >= valid_from),
  CONSTRAINT uq_faculty_offering UNIQUE (faculty_user_id, offering_id)
);

-- ============================================================================
-- STUDENTS & ENROLMENTS
-- ============================================================================
CREATE TABLE public.students (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id                  UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  admission_number            VARCHAR(60) NOT NULL,
  university_register_number  VARCHAR(60) NOT NULL,
  full_name                   VARCHAR(180) NOT NULL,
  date_of_birth               DATE,
  gender                      VARCHAR(20) CHECK (gender IS NULL OR gender IN ('Male', 'Female', 'Other')),
  email                       VARCHAR(180),
  phone                       VARCHAR(32),
  admission_date              DATE NOT NULL DEFAULT CURRENT_DATE,
  status                      public.student_status_enum NOT NULL DEFAULT 'ACTIVE',
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_student_adm UNIQUE (college_id, admission_number),
  CONSTRAINT uq_student_usn UNIQUE (college_id, university_register_number)
);

CREATE TABLE public.student_enrolments (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id                  UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year_id            UUID NOT NULL REFERENCES public.academic_years(id) ON DELETE CASCADE,
  course_id                   UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_id                 UUID NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
  division_id                 UUID NOT NULL REFERENCES public.divisions(id) ON DELETE CASCADE,
  roll_number                 VARCHAR(40) NOT NULL DEFAULT '',
  enrolment_status            public.enrolment_status_enum NOT NULL DEFAULT 'ACTIVE',
  admission_type              public.admission_type_enum   NOT NULL DEFAULT 'REGULAR',
  promoted_from_enrolment_id  UUID REFERENCES public.student_enrolments(id) ON DELETE SET NULL,
  is_repeater                 BOOLEAN NOT NULL DEFAULT false,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_student_year_enrolment UNIQUE (student_id, academic_year_id)
);

-- ============================================================================
-- EXAMS, ASSESSMENT CONFIGS, MARKS & SUBMISSIONS
-- ============================================================================
CREATE TABLE public.exam_types (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id        UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  exam_type_code    VARCHAR(30)  NOT NULL,
  exam_type_name    VARCHAR(120) NOT NULL,
  category          public.exam_category_enum NOT NULL,
  default_sequence  SMALLINT NOT NULL DEFAULT 1,
  is_active         BOOLEAN NOT NULL DEFAULT true,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_exam_type_code UNIQUE (college_id, exam_type_code)
);

-- Uses semester_term (ODD | EVEN), NO semester_id
CREATE TABLE public.exam_instances (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year_id  UUID NOT NULL REFERENCES public.academic_years(id) ON DELETE CASCADE,
  course_id         UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_term     public.semester_term_enum NOT NULL,
  exam_type_id      UUID NOT NULL REFERENCES public.exam_types(id) ON DELETE RESTRICT,
  exam_name         VARCHAR(160) NOT NULL,
  exam_sequence     SMALLINT NOT NULL DEFAULT 1,
  start_date        DATE NOT NULL,
  end_date          DATE NOT NULL,
  status            public.exam_status_enum NOT NULL DEFAULT 'SCHEDULED',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_exam_dates CHECK (end_date >= start_date),
  CONSTRAINT uq_exam_instance UNIQUE (academic_year_id, course_id, semester_term, exam_type_id, exam_sequence)
);

CREATE TABLE public.assessment_configs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id      UUID NOT NULL REFERENCES public.academic_offerings(id) ON DELETE CASCADE,
  exam_id          UUID NOT NULL REFERENCES public.exam_instances(id) ON DELETE CASCADE,
  max_marks        NUMERIC(6,2) NOT NULL CHECK (max_marks > 0),
  passing_marks    NUMERIC(6,2) NOT NULL CHECK (passing_marks >= 0),
  weightage        NUMERIC(5,2) NOT NULL DEFAULT 100 CHECK (weightage >= 0 AND weightage <= 100),
  allow_decimal    BOOLEAN NOT NULL DEFAULT false,
  absent_handling  public.absent_handling_enum NOT NULL DEFAULT 'EXCLUDE_APPEARED',
  is_active        BOOLEAN NOT NULL DEFAULT true,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_passing_lte_max CHECK (passing_marks <= max_marks),
  CONSTRAINT uq_assessment_config UNIQUE (offering_id, exam_id)
);

CREATE TABLE public.marks_submissions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id        UUID NOT NULL REFERENCES public.academic_offerings(id) ON DELETE CASCADE,
  exam_id            UUID NOT NULL REFERENCES public.exam_instances(id) ON DELETE CASCADE,
  submitted_by       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by_name  VARCHAR(180) NOT NULL DEFAULT '',
  submitted_at       TIMESTAMPTZ,
  status             public.submission_status_enum NOT NULL DEFAULT 'draft',
  reviewed_by        UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_by_name   VARCHAR(180),
  reviewed_at        TIMESTAMPTZ,
  reviewer_comments  TEXT,
  reopen_reason      TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_marks_submission UNIQUE (offering_id, exam_id)
);

CREATE TABLE public.marks_entries (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrolment_id          UUID NOT NULL REFERENCES public.student_enrolments(id) ON DELETE CASCADE,
  assessment_config_id  UUID NOT NULL REFERENCES public.assessment_configs(id) ON DELETE CASCADE,
  marks_obtained        NUMERIC(6,2) CHECK (marks_obtained IS NULL OR marks_obtained >= 0),
  attendance_status     public.attendance_status_enum NOT NULL DEFAULT 'present',
  result_status         public.result_status_enum     NOT NULL DEFAULT 'PENDING',
  entered_by            UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by            UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submission_id         UUID REFERENCES public.marks_submissions(id) ON DELETE SET NULL,
  version_no            INTEGER NOT NULL DEFAULT 1,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_marks_entry UNIQUE (enrolment_id, assessment_config_id)
);

CREATE TABLE public.marks_entry_history (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  marks_entry_id        UUID REFERENCES public.marks_entries(id) ON DELETE SET NULL,
  enrolment_id          UUID NOT NULL,
  assessment_config_id  UUID NOT NULL,
  previous_marks        NUMERIC(6,2),
  new_marks             NUMERIC(6,2),
  previous_attendance   public.attendance_status_enum,
  new_attendance        public.attendance_status_enum,
  previous_result       public.result_status_enum,
  new_result            public.result_status_enum,
  version_no            INTEGER NOT NULL DEFAULT 1,
  changed_by            UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  change_reason         TEXT NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- IMPORT TRACKING
-- ============================================================================
CREATE TABLE public.import_batches (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name         VARCHAR(260) NOT NULL,
  storage_path      TEXT,
  academic_year_id  UUID REFERENCES public.academic_years(id) ON DELETE SET NULL,
  course_id         UUID REFERENCES public.courses(id) ON DELETE SET NULL,
  semester_id       UUID REFERENCES public.semesters(id) ON DELETE SET NULL,
  division_id       UUID REFERENCES public.divisions(id) ON DELETE SET NULL,
  total_rows        INTEGER NOT NULL DEFAULT 0,
  valid_rows        INTEGER NOT NULL DEFAULT 0,
  error_rows        INTEGER NOT NULL DEFAULT 0,
  imported_by       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  imported_by_name  VARCHAR(180) NOT NULL DEFAULT '',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.import_row_errors (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  import_batch_id  UUID NOT NULL REFERENCES public.import_batches(id) ON DELETE CASCADE,
  row_number       INTEGER NOT NULL,
  field_name       VARCHAR(100) NOT NULL DEFAULT '',
  error_message    TEXT NOT NULL,
  raw_row_json     JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- AUDIT, AUTH EVENTS, OTP, NOTIFICATIONS & SETTINGS
-- ============================================================================
CREATE TABLE public.audit_logs (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id       UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name          VARCHAR(180) NOT NULL DEFAULT 'System',
  actor_role          VARCHAR(60)  NOT NULL DEFAULT 'SYSTEM',
  action_code         VARCHAR(80)  NOT NULL,
  entity_name         VARCHAR(80)  NOT NULL,
  entity_record_id    VARCHAR(120) NOT NULL DEFAULT '',
  course_id           UUID REFERENCES public.courses(id) ON DELETE SET NULL,
  old_value_snapshot  JSONB,
  new_value_snapshot  JSONB,
  source              VARCHAR(40)  NOT NULL DEFAULT 'WEB_UI',
  remarks             TEXT         NOT NULL DEFAULT '',
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE public.login_events (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id            UUID REFERENCES public.colleges(id) ON DELETE SET NULL,
  user_id               UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  login_status          VARCHAR(40)  NOT NULL,
  identifier_attempted  VARCHAR(200) NOT NULL DEFAULT '',
  event_type            VARCHAR(40)  NOT NULL DEFAULT 'LOGIN_SUCCESS',
  method                VARCHAR(40)  NOT NULL DEFAULT 'PASSWORD',
  failure_reason        VARCHAR(80),
  ip_address            VARCHAR(64)  NOT NULL DEFAULT '',
  user_agent            TEXT         NOT NULL DEFAULT '',
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE public.otp_challenges (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  purpose             VARCHAR(40) NOT NULL,
  channel             public.notification_channel_enum NOT NULL,
  destination_masked  VARCHAR(180) NOT NULL,
  code_hash           TEXT NOT NULL,
  attempts_used       SMALLINT NOT NULL DEFAULT 0,
  max_attempts        SMALLINT NOT NULL DEFAULT 5,
  expires_at          TIMESTAMPTZ NOT NULL,
  verified_at         TIMESTAMPTZ,
  consumed_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.onboarding_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token_type   VARCHAR(40) NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.notification_logs (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id          UUID REFERENCES public.colleges(id) ON DELETE SET NULL,
  user_id             UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  course_id           UUID REFERENCES public.courses(id) ON DELETE SET NULL,
  channel             public.notification_channel_enum NOT NULL DEFAULT 'EMAIL',
  recipient           VARCHAR(200) NOT NULL,
  template_code       VARCHAR(80)  NOT NULL DEFAULT 'GENERAL',
  subject             VARCHAR(260),
  status              public.delivery_status_enum NOT NULL DEFAULT 'QUEUED',
  provider            VARCHAR(60),
  provider_reference  VARCHAR(200),
  attempts            SMALLINT NOT NULL DEFAULT 0,
  error_message       TEXT,
  sent_at             TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.notifications (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notification_type  VARCHAR(60)  NOT NULL DEFAULT 'system',
  severity           VARCHAR(20)  NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'success', 'warning', 'error')),
  title              VARCHAR(220) NOT NULL,
  description        TEXT         NOT NULL DEFAULT '',
  actor_name         VARCHAR(180) NOT NULL DEFAULT 'System',
  actor_role         VARCHAR(60)  NOT NULL DEFAULT 'SYSTEM',
  entity_type        VARCHAR(80)  NOT NULL DEFAULT 'system',
  entity_id          VARCHAR(120) NOT NULL DEFAULT '',
  route              VARCHAR(200) NOT NULL DEFAULT '/',
  actionable         BOOLEAN      NOT NULL DEFAULT false,
  action_status      VARCHAR(40)  NOT NULL DEFAULT '',
  read_at            TIMESTAMPTZ,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE public.notification_preferences (
  user_id               UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  email_notifications   BOOLEAN NOT NULL DEFAULT true,
  sms_notifications     BOOLEAN NOT NULL DEFAULT true,
  in_app_notifications  BOOLEAN NOT NULL DEFAULT true,
  marks_submitted       BOOLEAN NOT NULL DEFAULT true,
  marks_reviewed        BOOLEAN NOT NULL DEFAULT true,
  imports_completed     BOOLEAN NOT NULL DEFAULT true,
  user_invites          BOOLEAN NOT NULL DEFAULT true,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.communication_settings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id     UUID NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  setting_key    VARCHAR(100) NOT NULL,
  setting_value  TEXT NOT NULL DEFAULT '',
  is_secret      BOOLEAN NOT NULL DEFAULT false,
  updated_by     UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_comm_setting UNIQUE (college_id, setting_key)
);

CREATE TABLE public.rate_limits (
  bucket_key    VARCHAR(200) PRIMARY KEY,
  hit_count     INTEGER NOT NULL DEFAULT 1,
  window_start  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- PERFORMANCE INDEXES
-- ============================================================================
CREATE INDEX idx_profiles_college_status       ON public.profiles (college_id, account_status);
CREATE INDEX idx_user_roles_role               ON public.user_roles (role_code);
CREATE INDEX idx_user_data_scopes_user         ON public.user_data_scopes (user_id, is_active);
CREATE INDEX idx_user_data_scopes_course       ON public.user_data_scopes (course_id) WHERE is_active = true;
CREATE INDEX idx_offerings_year_course         ON public.academic_offerings (academic_year_id, course_id);
CREATE INDEX idx_offerings_sem_div             ON public.academic_offerings (semester_id, division_id);
CREATE INDEX idx_allocations_faculty           ON public.faculty_offering_assignments (faculty_user_id, is_active);
CREATE INDEX idx_allocations_offering          ON public.faculty_offering_assignments (offering_id, is_active);
CREATE INDEX idx_enrolments_year_course        ON public.student_enrolments (academic_year_id, course_id, semester_id, division_id);
CREATE INDEX idx_exam_instances_year_course    ON public.exam_instances (academic_year_id, course_id, semester_term);
CREATE INDEX idx_marks_entries_config          ON public.marks_entries (assessment_config_id);
CREATE INDEX idx_marks_entries_submission      ON public.marks_entries (submission_id);
CREATE INDEX idx_marks_history_entry           ON public.marks_entry_history (marks_entry_id, created_at DESC);
CREATE INDEX idx_submissions_status            ON public.marks_submissions (status, exam_id);
CREATE INDEX idx_audit_logs_created            ON public.audit_logs (created_at DESC);
CREATE INDEX idx_audit_logs_course             ON public.audit_logs (course_id, created_at DESC);
CREATE INDEX idx_login_events_created          ON public.login_events (created_at DESC);
CREATE INDEX idx_login_events_user             ON public.login_events (user_id, created_at DESC);
CREATE INDEX idx_notifications_user_created    ON public.notifications (user_id, created_at DESC);
CREATE INDEX idx_notification_logs_created     ON public.notification_logs (created_at DESC);
CREATE INDEX idx_otp_challenges_user           ON public.otp_challenges (user_id, purpose, expires_at DESC);

-- ============================================================================
-- UPDATED_AT & IMMUTABILITY TRIGGER FUNCTIONS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tg_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tg_prevent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; % is not allowed.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

-- Attach updated_at triggers
DO $$
DECLARE
  v_t TEXT;
BEGIN
  FOREACH v_t IN ARRAY ARRAY[
    'colleges', 'programme_levels', 'profiles', 'academic_years', 'courses',
    'semesters', 'divisions', 'subjects', 'academic_offerings',
    'user_data_scopes', 'faculty_offering_assignments', 'students',
    'student_enrolments', 'exam_types', 'exam_instances',
    'assessment_configs', 'marks_submissions', 'marks_entries',
    'notification_logs', 'notification_preferences', 'communication_settings',
    'rate_limits'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at()',
      'trg_' || v_t || '_updated_at', v_t
    );
  END LOOP;
END $$;

-- Append-only enforcement on audit_logs and login_events
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.tg_prevent_mutation();

CREATE TRIGGER trg_login_events_immutable
  BEFORE UPDATE OR DELETE ON public.login_events
  FOR EACH ROW EXECUTE FUNCTION public.tg_prevent_mutation();

-- ============================================================================
-- SECURITY DEFINER HELPER FUNCTIONS (set search_path = '')
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE p.id = auth.uid()
      AND p.account_status = 'active'
      AND ur.role_code = 'SUPER_ADMIN'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_role(p_role public.role_code_enum)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE p.id = auth.uid()
      AND p.account_status = 'active'
      AND ur.role_code = p_role
  );
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    JOIN public.role_permissions rp ON rp.role_code = ur.role_code
    WHERE p.id = auth.uid()
      AND p.account_status = 'active'
      AND rp.permission_code = p_permission
  );
$$;

CREATE OR REPLACE FUNCTION public.get_my_course_ids()
RETURNS UUID[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN public.is_super_admin() THEN (
      SELECT coalesce(array_agg(id), ARRAY[]::UUID[]) FROM public.courses
    )
    ELSE (
      SELECT coalesce(array_agg(DISTINCT uds.course_id), ARRAY[]::UUID[])
      FROM public.user_data_scopes uds
      WHERE uds.user_id = auth.uid()
        AND uds.is_active = true
        AND uds.scope_type = 'course'
        AND uds.course_id IS NOT NULL
        AND uds.valid_from <= CURRENT_DATE
        AND (uds.valid_to IS NULL OR uds.valid_to >= CURRENT_DATE)
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.can_access_course(p_course_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.is_super_admin()
    OR (p_course_id IS NOT NULL AND p_course_id = ANY(public.get_my_course_ids()));
$$;

CREATE OR REPLACE FUNCTION public.is_assigned_to_offering(p_offering_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.faculty_offering_assignments foa
    WHERE foa.faculty_user_id = auth.uid()
      AND foa.offering_id = p_offering_id
      AND foa.is_active = true
      AND foa.valid_from <= CURRENT_DATE
      AND (foa.valid_to IS NULL OR foa.valid_to >= CURRENT_DATE)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.account_status = 'active'
  );
$$;

-- ============================================================================
-- VALIDATION, ARCHIVED-YEAR, LOCK & HISTORY TRIGGERS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tg_check_academic_year_writable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_year_id UUID;
  v_is_current BOOLEAN;
BEGIN
  IF TG_TABLE_NAME = 'academic_offerings' THEN
    v_year_id := coalesce(NEW.academic_year_id, OLD.academic_year_id);
  ELSIF TG_TABLE_NAME = 'student_enrolments' THEN
    v_year_id := coalesce(NEW.academic_year_id, OLD.academic_year_id);
  ELSIF TG_TABLE_NAME = 'exam_instances' THEN
    v_year_id := coalesce(NEW.academic_year_id, OLD.academic_year_id);
  END IF;

  IF v_year_id IS NOT NULL THEN
    SELECT is_current INTO v_is_current
    FROM public.academic_years WHERE id = v_year_id;
    IF v_is_current IS FALSE THEN
      RAISE EXCEPTION 'This academic year is read-only'
        USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER trg_offerings_year_writable
  BEFORE INSERT OR UPDATE OR DELETE ON public.academic_offerings
  FOR EACH ROW EXECUTE FUNCTION public.tg_check_academic_year_writable();

CREATE TRIGGER trg_enrolments_year_writable
  BEFORE INSERT OR UPDATE OR DELETE ON public.student_enrolments
  FOR EACH ROW EXECUTE FUNCTION public.tg_check_academic_year_writable();

CREATE TRIGGER trg_exams_year_writable
  BEFORE INSERT OR UPDATE OR DELETE ON public.exam_instances
  FOR EACH ROW EXECUTE FUNCTION public.tg_check_academic_year_writable();

CREATE OR REPLACE FUNCTION public.tg_validate_marks_entry()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cfg RECORD;
  v_is_current BOOLEAN;
  v_sub_status public.submission_status_enum;
BEGIN
  SELECT ac.max_marks, ac.passing_marks, ac.offering_id, ac.exam_id, ao.academic_year_id
  INTO v_cfg
  FROM public.assessment_configs ac
  JOIN public.academic_offerings ao ON ao.id = ac.offering_id
  WHERE ac.id = NEW.assessment_config_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assessment configuration not found.' USING ERRCODE = '23503';
  END IF;

  SELECT is_current INTO v_is_current
  FROM public.academic_years WHERE id = v_cfg.academic_year_id;
  IF v_is_current IS FALSE THEN
    RAISE EXCEPTION 'This academic year is read-only' USING ERRCODE = '55000';
  END IF;

  SELECT status INTO v_sub_status
  FROM public.marks_submissions
  WHERE offering_id = v_cfg.offering_id AND exam_id = v_cfg.exam_id;

  IF v_sub_status IN ('submitted', 'approved') THEN
    RAISE EXCEPTION 'These marks are locked' USING ERRCODE = '55006';
  END IF;

  -- Missing marks remain NULL (never coerced to 0)
  IF NEW.attendance_status IN ('absent', 'withheld', 'exempt', 'not_applicable') THEN
    NEW.marks_obtained := NULL;
  END IF;

  IF NEW.marks_obtained IS NOT NULL AND NEW.marks_obtained > v_cfg.max_marks THEN
    RAISE EXCEPTION 'Marks (%) exceed maximum marks (%).', NEW.marks_obtained, v_cfg.max_marks
      USING ERRCODE = '23514';
  END IF;

  IF NEW.attendance_status = 'absent' THEN
    NEW.result_status := 'ABSENT';
  ELSIF NEW.attendance_status = 'withheld' THEN
    NEW.result_status := 'WITHHELD';
  ELSIF NEW.attendance_status IN ('exempt', 'not_applicable') THEN
    NEW.result_status := 'EXEMPT';
  ELSIF NEW.marks_obtained IS NULL THEN
    NEW.result_status := 'PENDING';
  ELSIF NEW.marks_obtained >= v_cfg.passing_marks THEN
    NEW.result_status := 'PASS';
  ELSE
    NEW.result_status := 'FAIL';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.version_no := coalesce(OLD.version_no, 1) + 1;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_marks_entry_validate
  BEFORE INSERT OR UPDATE ON public.marks_entries
  FOR EACH ROW EXECUTE FUNCTION public.tg_validate_marks_entry();

CREATE OR REPLACE FUNCTION public.tg_record_marks_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.marks_entry_history (
    marks_entry_id, enrolment_id, assessment_config_id,
    previous_marks, new_marks,
    previous_attendance, new_attendance,
    previous_result, new_result,
    version_no, changed_by, change_reason
  ) VALUES (
    NEW.id, NEW.enrolment_id, NEW.assessment_config_id,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.marks_obtained ELSE NULL END,
    NEW.marks_obtained,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.attendance_status ELSE NULL END,
    NEW.attendance_status,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.result_status ELSE NULL END,
    NEW.result_status,
    NEW.version_no,
    coalesce(NEW.updated_by, auth.uid()),
    CASE WHEN TG_OP = 'INSERT' THEN 'Initial entry' ELSE 'Updated entry' END
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_marks_entry_history
  AFTER INSERT OR UPDATE ON public.marks_entries
  FOR EACH ROW EXECUTE FUNCTION public.tg_record_marks_history();

-- Notify course admins when a marks submission is submitted
CREATE OR REPLACE FUNCTION public.tg_notify_submission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_course_id UUID;
  v_admin RECORD;
BEGIN
  IF NEW.status = 'submitted' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'submitted') THEN
    SELECT course_id INTO v_course_id
    FROM public.academic_offerings WHERE id = NEW.offering_id;

    FOR v_admin IN
      SELECT DISTINCT p.id
      FROM public.profiles p
      JOIN public.user_roles ur ON ur.user_id = p.id
      LEFT JOIN public.user_data_scopes uds
        ON uds.user_id = p.id AND uds.scope_type = 'course' AND uds.is_active = true
      WHERE p.account_status = 'active'
        AND (
          ur.role_code = 'SUPER_ADMIN'
          OR (ur.role_code = 'COLLEGE_ADMIN' AND uds.course_id = v_course_id)
        )
    LOOP
      INSERT INTO public.notifications (
        user_id, notification_type, severity, title, description,
        actor_name, actor_role, entity_type, entity_id, route, actionable
      ) VALUES (
        v_admin.id, 'marks_submitted', 'info',
        'Marks submitted for review',
        format('%s submitted marks for review.', coalesce(nullif(NEW.submitted_by_name, ''), 'Faculty')),
        coalesce(nullif(NEW.submitted_by_name, ''), 'Faculty'),
        'FACULTY',
        'marks_submission', NEW.id::text, '/review-queue', true
      );
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_marks_submission_notify
  AFTER INSERT OR UPDATE ON public.marks_submissions
  FOR EACH ROW EXECUTE FUNCTION public.tg_notify_submission();

-- ============================================================================
-- RPC FUNCTIONS
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_my_context()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile RECORD;
  v_roles TEXT[];
  v_perms TEXT[];
  v_course_ids UUID[];
  v_current_year_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(array_agg(DISTINCT ur.role_code::text), ARRAY[]::TEXT[])
  INTO v_roles
  FROM public.user_roles ur
  WHERE ur.user_id = v_uid;

  SELECT coalesce(array_agg(DISTINCT rp.permission_code), ARRAY[]::TEXT[])
  INTO v_perms
  FROM public.user_roles ur
  JOIN public.role_permissions rp ON rp.role_code = ur.role_code
  WHERE ur.user_id = v_uid;

  v_course_ids := public.get_my_course_ids();

  SELECT id INTO v_current_year_id
  FROM public.academic_years
  WHERE college_id = v_profile.college_id
    AND is_current = true
  LIMIT 1;

  RETURN jsonb_build_object(
    'user_id', v_profile.id,
    'college_id', v_profile.college_id,
    'username', v_profile.username,
    'email', v_profile.email,
    'phone', v_profile.phone,
    'full_name', v_profile.full_name,
    'designation', v_profile.designation,
    'department', v_profile.department,
    'employee_code', v_profile.employee_code,
    'qualification', v_profile.qualification,
    'specialization', v_profile.specialization,
    'avatar_path', v_profile.avatar_path,
    'banner_path', v_profile.banner_path,
    'has_avatar', v_profile.has_avatar,
    'has_banner', v_profile.has_banner,
    'avatar_updated_at', v_profile.avatar_updated_at,
    'banner_updated_at', v_profile.banner_updated_at,
    'banner_position', v_profile.banner_position,
    'account_status', v_profile.account_status,
    'must_change_password', v_profile.must_change_password,
    'created_via', v_profile.created_via,
    'activated_at', v_profile.activated_at,
    'activation_expires_at', v_profile.activation_expires_at,
    'failed_login_count', v_profile.failed_login_count,
    'locked_until', v_profile.locked_until,
    'password_changed_at', v_profile.password_changed_at,
    'last_login_at', v_profile.last_login_at,
    'roles', v_roles,
    'permissions', v_perms,
    'course_ids', v_course_ids,
    'current_academic_year_id', v_current_year_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_current_academic_year(
  p_year_label TEXT,
  p_start_date DATE,
  p_end_date   DATE,
  p_college_id UUID DEFAULT NULL
)
RETURNS public.academic_years
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_college_id UUID := p_college_id;
  v_row public.academic_years;
BEGIN
  IF NOT (public.is_super_admin() OR public.has_permission('ACADEMIC_YEAR_CREATE')) THEN
    RAISE EXCEPTION 'You do not have access to this' USING ERRCODE = '42501';
  END IF;

  IF v_college_id IS NULL THEN
    SELECT college_id INTO v_college_id FROM public.profiles WHERE id = auth.uid();
  END IF;
  IF v_college_id IS NULL THEN
    SELECT id INTO v_college_id FROM public.colleges WHERE is_active = true ORDER BY created_at LIMIT 1;
  END IF;

  UPDATE public.academic_years
  SET is_current = false, status = 'ARCHIVED', updated_at = now()
  WHERE college_id = v_college_id AND is_current = true;

  INSERT INTO public.academic_years (
    college_id, year_label, start_date, end_date, status, is_current
  ) VALUES (
    v_college_id, trim(p_year_label), p_start_date, p_end_date, 'CURRENT', true
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_marks_batch(
  p_offering_id UUID,
  p_exam_id     UUID,
  p_rows        JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cfg_id UUID;
  v_course_id UUID;
  v_item JSONB;
  v_saved INTEGER := 0;
  v_att public.attendance_status_enum;
  v_marks NUMERIC(6,2);
BEGIN
  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'You do not have access to this' USING ERRCODE = '42501';
  END IF;

  SELECT ao.course_id, ac.id
  INTO v_course_id, v_cfg_id
  FROM public.academic_offerings ao
  JOIN public.assessment_configs ac ON ac.offering_id = ao.id AND ac.exam_id = p_exam_id
  WHERE ao.id = p_offering_id;

  IF v_cfg_id IS NULL THEN
    RAISE EXCEPTION 'Assessment configuration not found for this offering and exam.' USING ERRCODE = '23503';
  END IF;

  IF NOT (
    public.is_super_admin()
    OR (public.has_permission('MARKS_EDIT') AND public.can_access_course(v_course_id))
    OR public.is_assigned_to_offering(p_offering_id)
  ) THEN
    RAISE EXCEPTION 'You do not have access to this' USING ERRCODE = '42501';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(coalesce(p_rows, '[]'::jsonb))
  LOOP
    v_att := coalesce((v_item->>'attendance_status')::public.attendance_status_enum, 'present');
    v_marks := CASE
      WHEN v_item->>'marks_obtained' IS NULL OR v_item->>'marks_obtained' = '' THEN NULL
      ELSE (v_item->>'marks_obtained')::NUMERIC(6,2)
    END;

    INSERT INTO public.marks_entries (
      enrolment_id, assessment_config_id, marks_obtained, attendance_status,
      entered_by, updated_by
    ) VALUES (
      (v_item->>'enrolment_id')::UUID,
      v_cfg_id,
      v_marks,
      v_att,
      auth.uid(),
      auth.uid()
    )
    ON CONFLICT (enrolment_id, assessment_config_id) DO UPDATE SET
      marks_obtained    = EXCLUDED.marks_obtained,
      attendance_status = EXCLUDED.attendance_status,
      updated_by        = auth.uid();

    v_saved := v_saved + 1;
  END LOOP;

  RETURN jsonb_build_object('saved', v_saved, 'assessment_config_id', v_cfg_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_marks(
  p_offering_id UUID,
  p_exam_id     UUID
)
RETURNS public.marks_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_course_id UUID;
  v_actor_name TEXT;
  v_sub public.marks_submissions;
BEGIN
  SELECT course_id INTO v_course_id
  FROM public.academic_offerings WHERE id = p_offering_id;

  IF NOT (
    public.is_super_admin()
    OR (public.has_permission('MARKS_SUBMIT') AND public.can_access_course(v_course_id))
    OR public.is_assigned_to_offering(p_offering_id)
  ) THEN
    RAISE EXCEPTION 'You do not have access to this' USING ERRCODE = '42501';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.marks_submissions (
    offering_id, exam_id, submitted_by, submitted_by_name, submitted_at, status
  ) VALUES (
    p_offering_id, p_exam_id, auth.uid(), coalesce(v_actor_name, 'Faculty'), now(), 'submitted'
  )
  ON CONFLICT (offering_id, exam_id) DO UPDATE SET
    submitted_by      = auth.uid(),
    submitted_by_name = coalesce(v_actor_name, 'Faculty'),
    submitted_at      = now(),
    status            = 'submitted',
    updated_at        = now()
  RETURNING * INTO v_sub;

  UPDATE public.marks_entries me
  SET submission_id = v_sub.id
  FROM public.assessment_configs ac
  WHERE me.assessment_config_id = ac.id
    AND ac.offering_id = p_offering_id
    AND ac.exam_id = p_exam_id;

  RETURN v_sub;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_submission(
  p_submission_id UUID,
  p_action        TEXT,
  p_comment       TEXT DEFAULT NULL
)
RETURNS public.marks_submissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sub public.marks_submissions;
  v_course_id UUID;
  v_reviewer_name TEXT;
  v_next_status public.submission_status_enum;
BEGIN
  SELECT ms.*, ao.course_id
  INTO v_sub
  FROM public.marks_submissions ms
  JOIN public.academic_offerings ao ON ao.id = ms.offering_id
  WHERE ms.id = p_submission_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Submission not found.' USING ERRCODE = '23503';
  END IF;

  SELECT course_id INTO v_course_id FROM public.academic_offerings WHERE id = v_sub.offering_id;

  IF p_action = 'reopen' THEN
    IF NOT (public.is_super_admin() OR (public.has_permission('MARKS_REOPEN') AND public.can_access_course(v_course_id))) THEN
      RAISE EXCEPTION 'You do not have access to this' USING ERRCODE = '42501';
    END IF;
    v_next_status := 'reopened';
  ELSIF p_action = 'approve' THEN
    IF NOT (public.is_super_admin() OR (public.has_permission('MARKS_APPROVE') AND public.can_access_course(v_course_id))) THEN
      RAISE EXCEPTION 'You do not have access to this' USING ERRCODE = '42501';
    END IF;
    v_next_status := 'approved';
  ELSIF p_action = 'return' THEN
    IF NOT (public.is_super_admin() OR (public.has_permission('MARKS_APPROVE') AND public.can_access_course(v_course_id))) THEN
      RAISE EXCEPTION 'You do not have access to this' USING ERRCODE = '42501';
    END IF;
    v_next_status := 'returned';
  ELSE
    RAISE EXCEPTION 'Invalid review action: %', p_action USING ERRCODE = '23514';
  END IF;

  SELECT full_name INTO v_reviewer_name FROM public.profiles WHERE id = auth.uid();

  UPDATE public.marks_submissions
  SET
    status            = v_next_status,
    reviewed_by       = auth.uid(),
    reviewed_by_name  = coalesce(v_reviewer_name, 'Reviewer'),
    reviewed_at       = now(),
    reviewer_comments = CASE WHEN p_action IN ('approve', 'return') THEN p_comment ELSE reviewer_comments END,
    reopen_reason     = CASE WHEN p_action = 'reopen' THEN p_comment ELSE reopen_reason END,
    updated_at        = now()
  WHERE id = p_submission_id
  RETURNING * INTO v_sub;

  RETURN v_sub;
END;
$$;

-- ============================================================================
-- VIEWS & ANALYTICS (security_invoker = true)
-- ============================================================================
CREATE VIEW public.v_course_result_summary
WITH (security_invoker = true) AS
SELECT
  ao.academic_year_id,
  ao.course_id,
  c.course_code,
  c.course_name,
  ao.semester_id,
  ao.division_id,
  ao.subject_id,
  ac.exam_id,
  count(se.id) AS total_students,
  count(me.id) FILTER (WHERE me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL) AS appeared,
  count(me.id) FILTER (WHERE me.result_status = 'PASS') AS passed,
  count(me.id) FILTER (WHERE me.result_status = 'FAIL') AS failed,
  count(me.id) FILTER (WHERE me.attendance_status = 'absent') AS absent,
  count(me.id) FILTER (WHERE me.attendance_status = 'withheld') AS withheld,
  count(me.id) FILTER (WHERE me.attendance_status IN ('exempt', 'not_applicable')) AS exempt,
  round(avg(me.marks_obtained) FILTER (WHERE me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL), 2) AS avg_marks
FROM public.academic_offerings ao
JOIN public.courses c ON c.id = ao.course_id
LEFT JOIN public.assessment_configs ac ON ac.offering_id = ao.id
LEFT JOIN public.student_enrolments se
  ON se.academic_year_id = ao.academic_year_id
  AND se.course_id = ao.course_id
  AND se.semester_id = ao.semester_id
  AND se.division_id = ao.division_id
LEFT JOIN public.marks_entries me
  ON me.enrolment_id = se.id
  AND me.assessment_config_id = ac.id
GROUP BY ao.academic_year_id, ao.course_id, c.course_code, c.course_name, ao.semester_id, ao.division_id, ao.subject_id, ac.exam_id;

-- ============================================================================
-- ROW LEVEL SECURITY (ENABLED ON EVERY TABLE) & EXPLICIT POLICIES
-- ============================================================================
DO $$
DECLARE
  v_t TEXT;
BEGIN
  FOREACH v_t IN ARRAY ARRAY[
    'colleges', 'programme_levels', 'roles', 'permissions', 'role_permissions',
    'profiles', 'user_roles', 'academic_years', 'courses', 'semesters',
    'divisions', 'subjects', 'academic_offerings', 'user_data_scopes',
    'faculty_offering_assignments', 'students', 'student_enrolments',
    'exam_types', 'exam_instances', 'assessment_configs', 'marks_submissions',
    'marks_entries', 'marks_entry_history', 'import_batches',
    'import_row_errors', 'audit_logs', 'login_events', 'otp_challenges',
    'onboarding_tokens', 'notification_logs', 'notifications',
    'notification_preferences', 'communication_settings', 'rate_limits'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_t);
  END LOOP;
END $$;

-- Colleges & Reference tables
CREATE POLICY colleges_select ON public.colleges FOR SELECT TO authenticated USING (true);
CREATE POLICY colleges_write  ON public.colleges FOR ALL    TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY programme_levels_select ON public.programme_levels FOR SELECT TO authenticated USING (true);
CREATE POLICY programme_levels_write  ON public.programme_levels FOR ALL    TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY roles_select            ON public.roles            FOR SELECT TO authenticated USING (true);
CREATE POLICY permissions_select      ON public.permissions      FOR SELECT TO authenticated USING (true);
CREATE POLICY role_permissions_select ON public.role_permissions FOR SELECT TO authenticated USING (true);

-- Profiles
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.is_super_admin()
    OR public.has_permission('USERS_VIEW')
    OR public.is_active_user()
  );
CREATE POLICY profiles_update_self_or_admin ON public.profiles FOR UPDATE TO authenticated
  USING (
    id = auth.uid()
    OR public.is_super_admin()
    OR public.has_permission('USERS_EDIT')
  )
  WITH CHECK (
    id = auth.uid()
    OR public.is_super_admin()
    OR public.has_permission('USERS_EDIT')
  );
CREATE POLICY profiles_insert_admin ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin());

-- User roles & scopes
CREATE POLICY user_roles_select ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin() OR public.has_permission('USERS_VIEW'));
CREATE POLICY user_roles_write ON public.user_roles FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY user_data_scopes_select ON public.user_data_scopes FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin() OR public.has_permission('USERS_VIEW'));
CREATE POLICY user_data_scopes_write ON public.user_data_scopes FOR ALL TO authenticated
  USING (public.is_super_admin() OR (public.has_permission('USERS_EDIT') AND public.can_access_course(course_id)))
  WITH CHECK (public.is_super_admin() OR (public.has_permission('USERS_EDIT') AND public.can_access_course(course_id)));

-- Academic structure
CREATE POLICY academic_years_select ON public.academic_years FOR SELECT TO authenticated USING (true);
CREATE POLICY academic_years_write  ON public.academic_years FOR ALL    TO authenticated
  USING (public.is_super_admin() OR public.has_permission('ACADEMIC_YEAR_CREATE'))
  WITH CHECK (public.is_super_admin() OR public.has_permission('ACADEMIC_YEAR_CREATE'));

CREATE POLICY courses_select ON public.courses FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.can_access_course(id) OR public.is_active_user());
CREATE POLICY courses_write  ON public.courses FOR ALL    TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY semesters_select ON public.semesters FOR SELECT TO authenticated USING (true);
CREATE POLICY semesters_write  ON public.semesters FOR ALL    TO authenticated
  USING (public.is_super_admin() OR (public.has_permission('MASTERS_EDIT') AND public.can_access_course(course_id)))
  WITH CHECK (public.is_super_admin() OR (public.has_permission('MASTERS_EDIT') AND public.can_access_course(course_id)));

CREATE POLICY divisions_select ON public.divisions FOR SELECT TO authenticated USING (true);
CREATE POLICY divisions_write  ON public.divisions FOR ALL    TO authenticated
  USING (public.is_super_admin() OR (public.has_permission('MASTERS_EDIT') AND public.can_access_course(course_id)))
  WITH CHECK (public.is_super_admin() OR (public.has_permission('MASTERS_EDIT') AND public.can_access_course(course_id)));

CREATE POLICY subjects_select ON public.subjects FOR SELECT TO authenticated USING (true);
CREATE POLICY subjects_write  ON public.subjects FOR ALL    TO authenticated
  USING (public.is_super_admin() OR (public.has_permission('MASTERS_EDIT') AND public.can_access_course(course_id)))
  WITH CHECK (public.is_super_admin() OR (public.has_permission('MASTERS_EDIT') AND public.can_access_course(course_id)));

CREATE POLICY academic_offerings_select ON public.academic_offerings FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.can_access_course(course_id) OR public.is_assigned_to_offering(id));
CREATE POLICY academic_offerings_write  ON public.academic_offerings FOR ALL    TO authenticated
  USING (public.is_super_admin() OR (public.has_permission('ALLOCATION_CREATE') AND public.can_access_course(course_id)))
  WITH CHECK (public.is_super_admin() OR (public.has_permission('ALLOCATION_CREATE') AND public.can_access_course(course_id)));

CREATE POLICY faculty_assignments_select ON public.faculty_offering_assignments FOR SELECT TO authenticated
  USING (
    faculty_user_id = auth.uid()
    OR public.is_super_admin()
    OR public.has_permission('ALLOCATION_VIEW')
  );
CREATE POLICY faculty_assignments_write ON public.faculty_offering_assignments FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND public.has_permission('ALLOCATION_CREATE')
        AND public.can_access_course(ao.course_id)
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND public.has_permission('ALLOCATION_CREATE')
        AND public.can_access_course(ao.course_id)
    )
  );

-- Students & enrolments
CREATE POLICY students_select ON public.students FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.has_permission('STUDENT_VIEW') OR public.is_active_user());
CREATE POLICY students_write  ON public.students FOR ALL    TO authenticated
  USING (public.is_super_admin() OR public.has_permission('STUDENT_CREATE') OR public.has_permission('STUDENT_EDIT'))
  WITH CHECK (public.is_super_admin() OR public.has_permission('STUDENT_CREATE') OR public.has_permission('STUDENT_EDIT'));

CREATE POLICY student_enrolments_select ON public.student_enrolments FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.can_access_course(course_id) OR public.has_permission('STUDENT_VIEW'));
CREATE POLICY student_enrolments_write  ON public.student_enrolments FOR ALL    TO authenticated
  USING (public.is_super_admin() OR (public.has_permission('STUDENT_CREATE') AND public.can_access_course(course_id)))
  WITH CHECK (public.is_super_admin() OR (public.has_permission('STUDENT_CREATE') AND public.can_access_course(course_id)));

-- Exams & marks
CREATE POLICY exam_types_select ON public.exam_types FOR SELECT TO authenticated USING (true);
CREATE POLICY exam_types_write  ON public.exam_types FOR ALL    TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

CREATE POLICY exam_instances_select ON public.exam_instances FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.can_access_course(course_id) OR public.is_active_user());
CREATE POLICY exam_instances_write  ON public.exam_instances FOR ALL    TO authenticated
  USING (public.is_super_admin() OR (public.has_permission('EXAM_CREATE') AND public.can_access_course(course_id)))
  WITH CHECK (public.is_super_admin() OR (public.has_permission('EXAM_CREATE') AND public.can_access_course(course_id)));

CREATE POLICY assessment_configs_select ON public.assessment_configs FOR SELECT TO authenticated USING (true);
CREATE POLICY assessment_configs_write  ON public.assessment_configs FOR ALL    TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND public.has_permission('EXAM_EDIT')
        AND public.can_access_course(ao.course_id)
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND public.has_permission('EXAM_EDIT')
        AND public.can_access_course(ao.course_id)
    )
  );

CREATE POLICY marks_submissions_select ON public.marks_submissions FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_assigned_to_offering(offering_id)
    OR EXISTS (
      SELECT 1 FROM public.academic_offerings ao
      WHERE ao.id = offering_id AND public.can_access_course(ao.course_id)
    )
  );
CREATE POLICY marks_submissions_write ON public.marks_submissions FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR public.is_assigned_to_offering(offering_id)
    OR EXISTS (
      SELECT 1 FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND (public.has_permission('MARKS_APPROVE') OR public.has_permission('MARKS_SUBMIT'))
        AND public.can_access_course(ao.course_id)
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR public.is_assigned_to_offering(offering_id)
    OR EXISTS (
      SELECT 1 FROM public.academic_offerings ao
      WHERE ao.id = offering_id
        AND (public.has_permission('MARKS_APPROVE') OR public.has_permission('MARKS_SUBMIT'))
        AND public.can_access_course(ao.course_id)
    )
  );

CREATE POLICY marks_entries_select ON public.marks_entries FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.assessment_configs ac
      JOIN public.academic_offerings ao ON ao.id = ac.offering_id
      WHERE ac.id = assessment_config_id
        AND (public.can_access_course(ao.course_id) OR public.is_assigned_to_offering(ao.id))
    )
  );
CREATE POLICY marks_entries_write ON public.marks_entries FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.assessment_configs ac
      JOIN public.academic_offerings ao ON ao.id = ac.offering_id
      WHERE ac.id = assessment_config_id
        AND ((public.has_permission('MARKS_EDIT') AND public.can_access_course(ao.course_id)) OR public.is_assigned_to_offering(ao.id))
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.assessment_configs ac
      JOIN public.academic_offerings ao ON ao.id = ac.offering_id
      WHERE ac.id = assessment_config_id
        AND ((public.has_permission('MARKS_EDIT') AND public.can_access_course(ao.course_id)) OR public.is_assigned_to_offering(ao.id))
    )
  );

CREATE POLICY marks_history_select ON public.marks_entry_history FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.has_permission('AUDIT_VIEW'));

-- Imports
CREATE POLICY import_batches_select ON public.import_batches FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.can_access_course(course_id) OR imported_by = auth.uid());
CREATE POLICY import_batches_insert ON public.import_batches FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() OR (public.has_permission('STUDENT_IMPORT') AND (course_id IS NULL OR public.can_access_course(course_id))));

CREATE POLICY import_row_errors_select ON public.import_row_errors FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.has_permission('STUDENT_IMPORT'));
CREATE POLICY import_row_errors_insert ON public.import_row_errors FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() OR public.has_permission('STUDENT_IMPORT'));

-- Append-only Audit & Login Events (no UPDATE/DELETE policies)
CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.has_permission('AUDIT_VIEW') AND (course_id IS NULL OR public.can_access_course(course_id))));
CREATE POLICY audit_logs_insert ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY login_events_select ON public.login_events FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin() OR public.has_permission('LOGIN_AUDIT_VIEW'));
CREATE POLICY login_events_insert ON public.login_events FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL);

-- Notifications & Preferences
CREATE POLICY notifications_select ON public.notifications FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_super_admin());
CREATE POLICY notifications_update ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY notifications_delete ON public.notifications FOR DELETE TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY notifications_insert ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (public.is_active_user());

CREATE POLICY notification_preferences_own ON public.notification_preferences FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY notification_logs_select ON public.notification_logs FOR SELECT TO authenticated
  USING (public.is_super_admin() OR (public.has_permission('COMMS_VIEW') AND (course_id IS NULL OR public.can_access_course(course_id))));
CREATE POLICY notification_logs_insert ON public.notification_logs FOR INSERT TO authenticated
  WITH CHECK (public.is_super_admin() OR public.has_permission('COMMS_TEST'));

CREATE POLICY communication_settings_select ON public.communication_settings FOR SELECT TO authenticated
  USING (public.is_super_admin() OR public.has_permission('COMMS_VIEW'));
CREATE POLICY communication_settings_write ON public.communication_settings FOR ALL TO authenticated
  USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());

-- Server-only tables (Edge Functions use service_role key; deny direct client access)
CREATE POLICY otp_challenges_deny     ON public.otp_challenges     FOR ALL TO authenticated USING (false) WITH CHECK (false);
CREATE POLICY onboarding_tokens_deny  ON public.onboarding_tokens  FOR ALL TO authenticated USING (false) WITH CHECK (false);
CREATE POLICY rate_limits_deny        ON public.rate_limits        FOR ALL TO authenticated USING (false) WITH CHECK (false);

-- ============================================================================
-- EXPLICIT GRANTS (NOTHING GRANTED TO `anon`)
-- ============================================================================
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;

GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_role(public.role_code_enum) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_permission(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_course_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_access_course(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_assigned_to_offering(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_context() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_current_academic_year(TEXT, DATE, DATE, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_marks_batch(UUID, UUID, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_marks(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.review_submission(UUID, TEXT, TEXT) TO authenticated, service_role;

-- ============================================================================
-- PRIVATE STORAGE BUCKETS & POLICIES (DO NOT ALTER EXISTING FILES/BUCKETS)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('profile-media', 'profile-media', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('import-reports', 'import-reports', false, 10485760, ARRAY['text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY profile_media_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'profile-media');
CREATE POLICY profile_media_insert_own ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'profile-media' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY profile_media_update_own ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'profile-media' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY profile_media_delete_own ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'profile-media' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY import_reports_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'import-reports' AND (public.is_super_admin() OR public.has_permission('STUDENT_IMPORT')));
CREATE POLICY import_reports_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'import-reports' AND (public.is_super_admin() OR public.has_permission('STUDENT_IMPORT')));
CREATE POLICY import_reports_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'import-reports' AND public.is_super_admin());

-- ============================================================================
-- REFERENCE SEED DATA (NO DEMO STUDENTS, MARKS, OR USERS)
-- ============================================================================
INSERT INTO public.roles (role_code, role_name, description, hierarchy) VALUES
  ('SUPER_ADMIN',          'Super Administrator',  'Unrestricted institutional access across all courses.', 1),
  ('COLLEGE_ADMIN',        'College Administrator','Full administrative access within assigned course.',    2),
  ('ACADEMIC_COORDINATOR', 'Academic Coordinator', 'Academic planning, exams, students, and marks review.', 3),
  ('SUBJECT_INCHARGE',     'Subject In-charge',    'Subject-level marks entry, review, and submission.',    4),
  ('FACULTY',              'Faculty',              'Marks entry and submission for assigned offerings.',    5)
ON CONFLICT (role_code) DO NOTHING;

INSERT INTO public.permissions (permission_code, permission_name, category) VALUES
  ('COLLEGE_VIEW',             'View College Details',         'College'),
  ('COLLEGE_EDIT',             'Edit College Details',         'College'),
  ('MASTERS_VIEW',             'View Academic Masters',        'Masters'),
  ('MASTERS_CREATE',           'Create Academic Masters',      'Masters'),
  ('MASTERS_EDIT',             'Edit Academic Masters',        'Masters'),
  ('MASTERS_DELETE',           'Delete Academic Masters',      'Masters'),
  ('USERS_VIEW',               'View Users',                   'Users'),
  ('USERS_CREATE',             'Create Users',                 'Users'),
  ('USERS_EDIT',               'Edit Users',                   'Users'),
  ('USERS_DELETE',             'Delete Users',                 'Users'),
  ('ACADEMIC_YEAR_VIEW',       'View Academic Years',          'Academic Year'),
  ('ACADEMIC_YEAR_CREATE',     'Create Academic Years',        'Academic Year'),
  ('ACADEMIC_YEAR_EDIT',       'Edit Academic Years',          'Academic Year'),
  ('ALLOCATION_VIEW',          'View Allocations',             'Allocations'),
  ('ALLOCATION_CREATE',        'Create Allocations',           'Allocations'),
  ('ALLOCATION_EDIT',          'Edit Allocations',             'Allocations'),
  ('ALLOCATION_DELETE',        'Delete Allocations',           'Allocations'),
  ('STUDENT_VIEW',             'View Students',                'Students'),
  ('STUDENT_CREATE',           'Create Students',              'Students'),
  ('STUDENT_EDIT',             'Edit Students',                'Students'),
  ('STUDENT_IMPORT',           'Import Students',              'Students'),
  ('STUDENT_PROMOTE',          'Promote Students',             'Students'),
  ('EXAM_VIEW',                'View Exams',                   'Exams'),
  ('EXAM_CREATE',              'Create Exams',                 'Exams'),
  ('EXAM_EDIT',                'Edit Exams',                   'Exams'),
  ('MARKS_VIEW',               'View Marks',                   'Marks'),
  ('MARKS_EDIT',               'Edit Marks',                   'Marks'),
  ('MARKS_IMPORT',             'Import Marks',                 'Marks'),
  ('MARKS_SUBMIT',             'Submit Marks',                 'Marks'),
  ('MARKS_APPROVE',            'Approve Marks',                'Marks'),
  ('MARKS_REOPEN',             'Reopen Marks',                 'Marks'),
  ('RESULTS_VIEW',             'View Results',                 'Results'),
  ('REPORTS_VIEW',             'View Reports',                 'Reports'),
  ('REPORT_EXPORT',            'Export Reports',               'Reports'),
  ('AUDIT_VIEW',               'View Audit Logs',              'Audit'),
  ('LOGIN_AUDIT_VIEW',         'View Login Events',            'Audit'),
  ('LOGIN_AUDIT_EXPORT',       'Export Login Events',          'Audit'),
  ('COMMS_VIEW',               'View Communications',          'Communications'),
  ('COMMS_TEST',               'Send Test Communications',     'Communications'),
  ('COMMS_RETRY',              'Retry Communication Delivery', 'Communications'),
  ('SECURITY_SETTINGS_EDIT',   'Edit Security Settings',       'Security'),
  ('CREDENTIALS_RESEND',       'Resend Onboarding Credentials','Security'),
  ('COLLEGE_PERFORMANCE_VIEW', 'View College Performance',     'Analytics')
ON CONFLICT (permission_code) DO NOTHING;

-- SUPER_ADMIN: all 43 permissions
INSERT INTO public.role_permissions (role_code, permission_code)
SELECT 'SUPER_ADMIN'::public.role_code_enum, permission_code FROM public.permissions
ON CONFLICT DO NOTHING;

-- COLLEGE_ADMIN
INSERT INTO public.role_permissions (role_code, permission_code)
SELECT 'COLLEGE_ADMIN'::public.role_code_enum, code
FROM unnest(ARRAY[
  'COLLEGE_VIEW','COLLEGE_EDIT','MASTERS_VIEW','MASTERS_CREATE','MASTERS_EDIT','MASTERS_DELETE',
  'USERS_VIEW','USERS_CREATE','USERS_EDIT','USERS_DELETE',
  'ACADEMIC_YEAR_VIEW','ACADEMIC_YEAR_CREATE','ACADEMIC_YEAR_EDIT',
  'ALLOCATION_VIEW','ALLOCATION_CREATE','ALLOCATION_EDIT','ALLOCATION_DELETE',
  'STUDENT_VIEW','STUDENT_CREATE','STUDENT_EDIT','STUDENT_IMPORT','STUDENT_PROMOTE',
  'EXAM_VIEW','EXAM_CREATE','EXAM_EDIT',
  'MARKS_VIEW','MARKS_APPROVE','MARKS_REOPEN',
  'RESULTS_VIEW','REPORTS_VIEW','REPORT_EXPORT',
  'AUDIT_VIEW','LOGIN_AUDIT_VIEW','LOGIN_AUDIT_EXPORT',
  'COMMS_VIEW','COMMS_RETRY','CREDENTIALS_RESEND','COLLEGE_PERFORMANCE_VIEW'
]) AS code
ON CONFLICT DO NOTHING;

-- ACADEMIC_COORDINATOR
INSERT INTO public.role_permissions (role_code, permission_code)
SELECT 'ACADEMIC_COORDINATOR'::public.role_code_enum, code
FROM unnest(ARRAY[
  'ACADEMIC_YEAR_VIEW','ACADEMIC_YEAR_EDIT',
  'ALLOCATION_VIEW','ALLOCATION_CREATE','ALLOCATION_EDIT',
  'STUDENT_VIEW','STUDENT_CREATE','STUDENT_EDIT','STUDENT_IMPORT','STUDENT_PROMOTE',
  'EXAM_VIEW','EXAM_CREATE','EXAM_EDIT',
  'MARKS_VIEW','MARKS_APPROVE',
  'RESULTS_VIEW','REPORTS_VIEW','REPORT_EXPORT'
]) AS code
ON CONFLICT DO NOTHING;

-- SUBJECT_INCHARGE
INSERT INTO public.role_permissions (role_code, permission_code)
SELECT 'SUBJECT_INCHARGE'::public.role_code_enum, code
FROM unnest(ARRAY[
  'ACADEMIC_YEAR_VIEW','MARKS_VIEW','MARKS_EDIT','MARKS_IMPORT','MARKS_SUBMIT',
  'MARKS_APPROVE','RESULTS_VIEW','REPORTS_VIEW','REPORT_EXPORT'
]) AS code
ON CONFLICT DO NOTHING;

-- FACULTY
INSERT INTO public.role_permissions (role_code, permission_code)
SELECT 'FACULTY'::public.role_code_enum, code
FROM unnest(ARRAY[
  'STUDENT_VIEW','MARKS_VIEW','MARKS_EDIT','MARKS_IMPORT','MARKS_SUBMIT',
  'RESULTS_VIEW','REPORTS_VIEW','REPORT_EXPORT'
]) AS code
ON CONFLICT DO NOTHING;

-- Reference institutional seed
DO $$
DECLARE
  v_college_id UUID;
  v_ug_id      UUID;
  v_pg_id      UUID;
  v_course_rec RECORD;
  v_sem_id     UUID;
  v_sem_num    INT;
  v_div_code   TEXT;
BEGIN
  INSERT INTO public.colleges (
    college_code, college_name, short_name, city, state, affiliation_name, is_active
  ) VALUES (
    'KLE', 'KLE Society''s College, Belagavi', 'KLE College', 'Belagavi', 'Karnataka',
    'Rani Channamma University, Belagavi', true
  )
  RETURNING id INTO v_college_id;

  INSERT INTO public.programme_levels (level_code, level_name, is_active)
  VALUES ('UG', 'Undergraduate', true) RETURNING id INTO v_ug_id;

  INSERT INTO public.programme_levels (level_code, level_name, is_active)
  VALUES ('PG', 'Postgraduate', true) RETURNING id INTO v_pg_id;

  INSERT INTO public.courses (college_id, programme_level_id, course_code, course_name, duration_semesters, is_active) VALUES
    (v_college_id, v_ug_id, 'BCA', 'Bachelor of Computer Applications', 6, true),
    (v_college_id, v_ug_id, 'BBA', 'Bachelor of Business Administration', 6, true),
    (v_college_id, v_pg_id, 'MCA', 'Master of Computer Applications',     4, true),
    (v_college_id, v_pg_id, 'MBA', 'Master of Business Administration',   4, true);

  -- Semesters & Divisions A and B for every course
  FOR v_course_rec IN SELECT id, course_code, duration_semesters FROM public.courses LOOP
    FOR v_sem_num IN 1..v_course_rec.duration_semesters LOOP
      INSERT INTO public.semesters (course_id, semester_number, semester_name, is_active)
      VALUES (v_course_rec.id, v_sem_num, format('Semester %s', v_sem_num), true)
      RETURNING id INTO v_sem_id;

      FOREACH v_div_code IN ARRAY ARRAY['A', 'B'] LOOP
        INSERT INTO public.divisions (course_id, semester_id, division_code, division_name, is_active)
        VALUES (v_course_rec.id, v_sem_id, v_div_code, format('Division %s', v_div_code), true);
      END LOOP;
    END LOOP;
  END LOOP;

  -- Academic years (historical archived + current)
  INSERT INTO public.academic_years (college_id, year_label, start_date, end_date, status, is_current) VALUES
    (v_college_id, '2024-25', '2024-06-01', '2025-05-31', 'ARCHIVED', false),
    (v_college_id, '2025-26', '2025-06-01', '2026-05-31', 'ARCHIVED', false),
    (v_college_id, '2026-27', '2026-06-01', '2027-05-31', 'CURRENT',  true);

  -- Exam types including MAKEUP
  INSERT INTO public.exam_types (college_id, exam_type_code, exam_type_name, category, default_sequence, is_active) VALUES
    (v_college_id, 'IA1',     'Internal Assessment 1', 'INTERNAL',     1, true),
    (v_college_id, 'IA2',     'Internal Assessment 2', 'INTERNAL',     2, true),
    (v_college_id, 'IA3',     'Internal Assessment 3', 'INTERNAL',     3, true),
    (v_college_id, 'END_SEM', 'End Semester Exam',     'END_SEMESTER', 4, true),
    (v_college_id, 'MAKEUP',  'Makeup Examination',    'MAKEUP',       5, true);

  -- Default non-secret communication settings
  INSERT INTO public.communication_settings (college_id, setting_key, setting_value, is_secret) VALUES
    (v_college_id, 'require_login_otp', 'false', false),
    (v_college_id, 'email_enabled',     'false', false),
    (v_college_id, 'sms_enabled',       'false', false),
    (v_college_id, 'email_driver',      'resend', false),
    (v_college_id, 'sms_provider',      'console', false);
END $$;

COMMIT;

-- ============================================================================
-- FINAL REPORT (EVERY CHECK MUST READ OK)
-- ============================================================================
WITH expected(table_name) AS (
  VALUES
    ('colleges'), ('programme_levels'), ('roles'), ('permissions'),
    ('role_permissions'), ('profiles'), ('user_roles'), ('academic_years'),
    ('courses'), ('semesters'), ('divisions'), ('subjects'),
    ('academic_offerings'), ('user_data_scopes'),
    ('faculty_offering_assignments'), ('students'), ('student_enrolments'),
    ('exam_types'), ('exam_instances'), ('assessment_configs'),
    ('marks_submissions'), ('marks_entries'), ('marks_entry_history'),
    ('import_batches'), ('import_row_errors'), ('audit_logs'),
    ('login_events'), ('otp_challenges'), ('onboarding_tokens'),
    ('notification_logs'), ('notifications'), ('notification_preferences'),
    ('communication_settings'), ('rate_limits')
),
policy_counts AS (
  SELECT tablename AS table_name, count(*) AS policy_count
  FROM pg_policies
  WHERE schemaname = 'public'
  GROUP BY tablename
)
SELECT
  e.table_name,
  CASE WHEN c.oid IS NOT NULL THEN 'OK' ELSE 'MISSING' END AS table_status,
  CASE WHEN coalesce(c.relrowsecurity, false) THEN 'OK' ELSE 'RLS_DISABLED' END AS rls_status,
  coalesce(pc.policy_count, 0) AS policy_count
FROM expected e
LEFT JOIN pg_class c
  ON c.relname = e.table_name
  AND c.relnamespace = 'public'::regnamespace
  AND c.relkind = 'r'
LEFT JOIN policy_counts pc ON pc.table_name = e.table_name
ORDER BY e.table_name;

SELECT
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public') AS public_function_count,
  (SELECT count(*) FROM public.colleges) AS colleges_count,
  (SELECT count(*) FROM public.programme_levels) AS programme_levels_count,
  (SELECT count(*) FROM public.courses) AS courses_count,
  (SELECT count(*) FROM public.semesters) AS semesters_count,
  (SELECT count(*) FROM public.divisions) AS divisions_count,
  (SELECT count(*) FROM public.exam_types) AS exam_types_count,
  (SELECT count(*) FROM public.academic_years) AS academic_years_count,
  (SELECT count(*) FROM public.roles) AS roles_count,
  (SELECT count(*) FROM public.permissions) AS permissions_count,
  (SELECT count(*) FROM public.role_permissions) AS role_permissions_count,
  (SELECT count(*) FROM public.communication_settings) AS comm_settings_count,
  (SELECT count(*) FROM public.profiles) AS profiles_count_should_be_0,
  (SELECT count(*) FROM public.students) AS students_count_should_be_0,
  (SELECT count(*) FROM public.marks_entries) AS marks_count_should_be_0;
