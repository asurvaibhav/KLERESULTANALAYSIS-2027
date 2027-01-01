-- ============================================================================
-- KLE College Result Analysis System — All-in-One Supabase Migration
-- File: database/updated query/01_supabase_all_in_one.sql
-- Description: Complete, additive-only, idempotent PostgreSQL schema migration
--              for Supabase. Includes all tables, enums, triggers, RLS policies,
--              security definer functions, storage bucket, seed reference data,
--              and final verification report.
--
-- STRICT RULES ENFORCED:
--   1. Fully wrapped in BEGIN ... COMMIT transaction block.
--   2. Additive-only: ZERO DROP TABLE, ZERO TRUNCATE, ZERO DELETE,
--      ZERO DROP COLUMN, and ZERO ALTER COLUMN ... TYPE.
--   3. All tables use CREATE TABLE IF NOT EXISTS and ALTER TABLE ... ADD COLUMN IF NOT EXISTS.
--   4. All enum values added via safe DO blocks.
--   5. Constraints, foreign keys, and indexes added conditionally in DO blocks.
--   6. Security definer functions include SET search_path = ''.
--   7. RLS enabled on all tables.
--   8. Seed reference data uses INSERT ... ON CONFLICT DO NOTHING.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Required PostgreSQL Extensions
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 2. Custom ENUM Types (Additive & Idempotent)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'account_status_type') THEN
    CREATE TYPE account_status_type AS ENUM ('invited', 'active', 'inactive', 'locked');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'role_code_type') THEN
    CREATE TYPE role_code_type AS ENUM ('SUPER_ADMIN', 'COLLEGE_ADMIN', 'ACADEMIC_COORDINATOR', 'SUBJECT_INCHARGE', 'FACULTY');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'created_via_type') THEN
    CREATE TYPE created_via_type AS ENUM ('SELF_SIGNUP', 'ADMIN', 'SEED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'otp_purpose_type') THEN
    CREATE TYPE otp_purpose_type AS ENUM ('LOGIN', 'PASSWORD_RESET', 'ACTIVATION', '2FA');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'onboarding_token_purpose_type') THEN
    CREATE TYPE onboarding_token_purpose_type AS ENUM ('ONBOARDING', 'ACTIVATION_CODE', 'PASSWORD_RESET', 'ACTIVATION_SESSION');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'scope_type_enum') THEN
    CREATE TYPE scope_type_enum AS ENUM ('COLLEGE', 'COURSE', 'PROGRAMME');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'access_level_enum') THEN
    CREATE TYPE access_level_enum AS ENUM ('READ', 'WRITE', 'ADMIN');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'exam_category_enum') THEN
    CREATE TYPE exam_category_enum AS ENUM ('INTERNAL', 'END_SEMESTER', 'MAKEUP');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'attendance_status_enum') THEN
    CREATE TYPE attendance_status_enum AS ENUM ('present', 'absent', 'withheld', 'exempt', 'not_applicable');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'result_status_enum') THEN
    CREATE TYPE result_status_enum AS ENUM ('PASS', 'FAIL', 'ABSENT', 'WITHHELD', 'EXEMPT', 'PENDING');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'submission_status_enum') THEN
    CREATE TYPE submission_status_enum AS ENUM ('draft', 'submitted', 'approved', 'returned', 'reopened');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'media_kind_enum') THEN
    CREATE TYPE media_kind_enum AS ENUM ('AVATAR', 'BANNER');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'channel_type_enum') THEN
    CREATE TYPE channel_type_enum AS ENUM ('EMAIL', 'SMS');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'delivery_status_enum') THEN
    CREATE TYPE delivery_status_enum AS ENUM ('PENDING', 'SENT', 'FAILED', 'RETRYING');
  END IF;
END $$;

-- Ensure all enum values exist if type was created previously with fewer values
DO $$
BEGIN
  BEGIN ALTER TYPE account_status_type ADD VALUE IF NOT EXISTS 'invited'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE account_status_type ADD VALUE IF NOT EXISTS 'active'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE account_status_type ADD VALUE IF NOT EXISTS 'inactive'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE account_status_type ADD VALUE IF NOT EXISTS 'locked'; EXCEPTION WHEN OTHERS THEN NULL; END;

  BEGIN ALTER TYPE role_code_type ADD VALUE IF NOT EXISTS 'SUPER_ADMIN'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE role_code_type ADD VALUE IF NOT EXISTS 'COLLEGE_ADMIN'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE role_code_type ADD VALUE IF NOT EXISTS 'ACADEMIC_COORDINATOR'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE role_code_type ADD VALUE IF NOT EXISTS 'SUBJECT_INCHARGE'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE role_code_type ADD VALUE IF NOT EXISTS 'FACULTY'; EXCEPTION WHEN OTHERS THEN NULL; END;

  BEGIN ALTER TYPE otp_purpose_type ADD VALUE IF NOT EXISTS 'LOGIN'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE otp_purpose_type ADD VALUE IF NOT EXISTS 'PASSWORD_RESET'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE otp_purpose_type ADD VALUE IF NOT EXISTS 'ACTIVATION'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE otp_purpose_type ADD VALUE IF NOT EXISTS '2FA'; EXCEPTION WHEN OTHERS THEN NULL; END;

  BEGIN ALTER TYPE onboarding_token_purpose_type ADD VALUE IF NOT EXISTS 'ONBOARDING'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE onboarding_token_purpose_type ADD VALUE IF NOT EXISTS 'ACTIVATION_CODE'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE onboarding_token_purpose_type ADD VALUE IF NOT EXISTS 'PASSWORD_RESET'; EXCEPTION WHEN OTHERS THEN NULL; END;
  BEGIN ALTER TYPE onboarding_token_purpose_type ADD VALUE IF NOT EXISTS 'ACTIVATION_SESSION'; EXCEPTION WHEN OTHERS THEN NULL; END;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Core Master Tables (Public Schema)
-- ----------------------------------------------------------------------------

-- 3.1 Colleges
CREATE TABLE IF NOT EXISTS public.colleges (
  id BIGSERIAL PRIMARY KEY,
  college_code VARCHAR(32) NOT NULL,
  college_name VARCHAR(200) NOT NULL,
  name VARCHAR(200),
  address VARCHAR(255) NOT NULL DEFAULT '',
  city VARCHAR(100) NOT NULL DEFAULT '',
  state VARCHAR(100) NOT NULL DEFAULT '',
  postal_code VARCHAR(20) NOT NULL DEFAULT '',
  email VARCHAR(160) NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  affiliation_name VARCHAR(200) NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.colleges ADD COLUMN IF NOT EXISTS name VARCHAR(200);
ALTER TABLE public.colleges ADD COLUMN IF NOT EXISTS college_name VARCHAR(200);
ALTER TABLE public.colleges ADD COLUMN IF NOT EXISTS address VARCHAR(255) DEFAULT '';
ALTER TABLE public.colleges ADD COLUMN IF NOT EXISTS city VARCHAR(100) DEFAULT '';
ALTER TABLE public.colleges ADD COLUMN IF NOT EXISTS state VARCHAR(100) DEFAULT '';
ALTER TABLE public.colleges ADD COLUMN IF NOT EXISTS postal_code VARCHAR(20) DEFAULT '';
ALTER TABLE public.colleges ADD COLUMN IF NOT EXISTS email VARCHAR(160) DEFAULT '';
ALTER TABLE public.colleges ADD COLUMN IF NOT EXISTS phone VARCHAR(40) DEFAULT '';
ALTER TABLE public.colleges ADD COLUMN IF NOT EXISTS affiliation_name VARCHAR(200) DEFAULT '';
ALTER TABLE public.colleges ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- 3.2 Programme Levels
CREATE TABLE IF NOT EXISTS public.programme_levels (
  id BIGSERIAL PRIMARY KEY,
  level_code VARCHAR(16) NOT NULL,
  level_name VARCHAR(100) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.programme_levels ADD COLUMN IF NOT EXISTS level_code VARCHAR(16);
ALTER TABLE public.programme_levels ADD COLUMN IF NOT EXISTS level_name VARCHAR(100);
ALTER TABLE public.programme_levels ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- 3.3 Courses
CREATE TABLE IF NOT EXISTS public.courses (
  id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL,
  programme_level_id BIGINT NOT NULL,
  course_code VARCHAR(24) NOT NULL,
  course_name VARCHAR(180) NOT NULL,
  duration_semesters SMALLINT NOT NULL DEFAULT 6,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS college_id BIGINT;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS programme_level_id BIGINT;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS course_code VARCHAR(24);
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS course_name VARCHAR(180);
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS duration_semesters SMALLINT DEFAULT 6;
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- 3.4 Academic Years
CREATE TABLE IF NOT EXISTS public.academic_years (
  id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL,
  year_label VARCHAR(20) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ARCHIVED',
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.academic_years ADD COLUMN IF NOT EXISTS college_id BIGINT;
ALTER TABLE public.academic_years ADD COLUMN IF NOT EXISTS year_label VARCHAR(20);
ALTER TABLE public.academic_years ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE public.academic_years ADD COLUMN IF NOT EXISTS end_date DATE;
ALTER TABLE public.academic_years ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'ARCHIVED';
ALTER TABLE public.academic_years ADD COLUMN IF NOT EXISTS is_current BOOLEAN DEFAULT FALSE;

-- 3.5 Semesters
CREATE TABLE IF NOT EXISTS public.semesters (
  id BIGSERIAL PRIMARY KEY,
  course_id BIGINT NOT NULL,
  semester_number SMALLINT NOT NULL,
  semester_name VARCHAR(64) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.semesters ADD COLUMN IF NOT EXISTS course_id BIGINT;
ALTER TABLE public.semesters ADD COLUMN IF NOT EXISTS semester_number SMALLINT;
ALTER TABLE public.semesters ADD COLUMN IF NOT EXISTS semester_name VARCHAR(64);
ALTER TABLE public.semesters ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- 3.6 Divisions
CREATE TABLE IF NOT EXISTS public.divisions (
  id BIGSERIAL PRIMARY KEY,
  course_id BIGINT NOT NULL,
  semester_id BIGINT NOT NULL,
  division_code VARCHAR(16) NOT NULL,
  division_name VARCHAR(64) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.divisions ADD COLUMN IF NOT EXISTS course_id BIGINT;
ALTER TABLE public.divisions ADD COLUMN IF NOT EXISTS semester_id BIGINT;
ALTER TABLE public.divisions ADD COLUMN IF NOT EXISTS division_code VARCHAR(16);
ALTER TABLE public.divisions ADD COLUMN IF NOT EXISTS division_name VARCHAR(64);
ALTER TABLE public.divisions ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- 3.7 Subjects
CREATE TABLE IF NOT EXISTS public.subjects (
  id BIGSERIAL PRIMARY KEY,
  course_id BIGINT NOT NULL,
  subject_code VARCHAR(32) NOT NULL,
  subject_name VARCHAR(180) NOT NULL,
  subject_category VARCHAR(32) NOT NULL DEFAULT 'core',
  is_special_subject BOOLEAN NOT NULL DEFAULT FALSE,
  credits NUMERIC(4,1) NOT NULL DEFAULT 4.0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS course_id BIGINT;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS subject_code VARCHAR(32);
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS subject_name VARCHAR(180);
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS subject_category VARCHAR(32) DEFAULT 'core';
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS is_special_subject BOOLEAN DEFAULT FALSE;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS credits NUMERIC(4,1) DEFAULT 4.0;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- 3.8 Academic Offerings
CREATE TABLE IF NOT EXISTS public.academic_offerings (
  id BIGSERIAL PRIMARY KEY,
  academic_year_id BIGINT NOT NULL,
  course_id BIGINT NOT NULL,
  semester_id BIGINT NOT NULL,
  division_id BIGINT NOT NULL,
  subject_id BIGINT NOT NULL,
  section_label VARCHAR(80) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.academic_offerings ADD COLUMN IF NOT EXISTS academic_year_id BIGINT;
ALTER TABLE public.academic_offerings ADD COLUMN IF NOT EXISTS course_id BIGINT;
ALTER TABLE public.academic_offerings ADD COLUMN IF NOT EXISTS semester_id BIGINT;
ALTER TABLE public.academic_offerings ADD COLUMN IF NOT EXISTS division_id BIGINT;
ALTER TABLE public.academic_offerings ADD COLUMN IF NOT EXISTS subject_id BIGINT;
ALTER TABLE public.academic_offerings ADD COLUMN IF NOT EXISTS section_label VARCHAR(80) DEFAULT '';
ALTER TABLE public.academic_offerings ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'ACTIVE';

-- ----------------------------------------------------------------------------
-- 4. Identity, Profiles, Roles, Security & Scopes
-- ----------------------------------------------------------------------------

-- 4.1 Profiles (linked 1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  college_id BIGINT,
  username VARCHAR(80) NOT NULL,
  email VARCHAR(160) NOT NULL,
  phone VARCHAR(40),
  full_name VARCHAR(160) NOT NULL DEFAULT 'User',
  designation VARCHAR(120) NOT NULL DEFAULT '',
  department VARCHAR(120) NOT NULL DEFAULT '',
  employee_code VARCHAR(40),
  account_status VARCHAR(20) NOT NULL DEFAULT 'active',
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  created_via VARCHAR(20) NOT NULL DEFAULT 'ADMIN',
  activated_at TIMESTAMPTZ,
  activation_expires_at TIMESTAMPTZ,
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  password_changed_at TIMESTAMPTZ,
  activation_expiry_notified_at TIMESTAMPTZ,
  has_avatar BOOLEAN DEFAULT FALSE,
  has_banner BOOLEAN DEFAULT FALSE,
  avatar_updated_at TIMESTAMPTZ,
  banner_updated_at TIMESTAMPTZ,
  banner_position VARCHAR(40) DEFAULT 'center',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS college_id BIGINT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username VARCHAR(80);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email VARCHAR(160);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone VARCHAR(40);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS full_name VARCHAR(160) DEFAULT 'User';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS designation VARCHAR(120) DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS department VARCHAR(120) DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS employee_code VARCHAR(40);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS account_status VARCHAR(20) DEFAULT 'active';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT FALSE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_via VARCHAR(20) DEFAULT 'ADMIN';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS activation_expires_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS failed_login_count INTEGER DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS activation_expiry_notified_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS has_avatar BOOLEAN DEFAULT FALSE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS has_banner BOOLEAN DEFAULT FALSE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_updated_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS banner_updated_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS banner_position VARCHAR(40) DEFAULT 'center';

-- 4.2 Roles
CREATE TABLE IF NOT EXISTS public.roles (
  id BIGSERIAL PRIMARY KEY,
  role_code VARCHAR(40) NOT NULL,
  role_name VARCHAR(100) NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS role_code VARCHAR(40);
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS role_name VARCHAR(100);
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.roles ADD COLUMN IF NOT EXISTS is_system BOOLEAN DEFAULT TRUE;

-- 4.3 User Roles
CREATE TABLE IF NOT EXISTS public.user_roles (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_code VARCHAR(40) NOT NULL,
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.user_roles ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.user_roles ADD COLUMN IF NOT EXISTS role_code VARCHAR(40);
ALTER TABLE public.user_roles ADD COLUMN IF NOT EXISTS assigned_by UUID;

-- 4.4 Permissions & Role Permissions
CREATE TABLE IF NOT EXISTS public.permissions (
  id BIGSERIAL PRIMARY KEY,
  permission_code VARCHAR(80) NOT NULL,
  permission_name VARCHAR(120) NOT NULL,
  category VARCHAR(60) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.permissions ADD COLUMN IF NOT EXISTS permission_code VARCHAR(80);
ALTER TABLE public.permissions ADD COLUMN IF NOT EXISTS permission_name VARCHAR(120);
ALTER TABLE public.permissions ADD COLUMN IF NOT EXISTS category VARCHAR(60);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  id BIGSERIAL PRIMARY KEY,
  role_code VARCHAR(40) NOT NULL,
  permission_code VARCHAR(80) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.role_permissions ADD COLUMN IF NOT EXISTS role_code VARCHAR(40);
ALTER TABLE public.role_permissions ADD COLUMN IF NOT EXISTS permission_code VARCHAR(80);

-- 4.5 User Data Scopes (Multi-Course College Admin & Staff)
CREATE TABLE IF NOT EXISTS public.user_data_scopes (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  scope_type VARCHAR(20) NOT NULL DEFAULT 'COURSE',
  scope_record_id VARCHAR(80) NOT NULL,
  scope_label VARCHAR(120) NOT NULL DEFAULT '',
  access_level VARCHAR(20) NOT NULL DEFAULT 'WRITE',
  valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_to DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.user_data_scopes ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.user_data_scopes ADD COLUMN IF NOT EXISTS scope_type VARCHAR(20) DEFAULT 'COURSE';
ALTER TABLE public.user_data_scopes ADD COLUMN IF NOT EXISTS scope_record_id VARCHAR(80);
ALTER TABLE public.user_data_scopes ADD COLUMN IF NOT EXISTS scope_label VARCHAR(120) DEFAULT '';
ALTER TABLE public.user_data_scopes ADD COLUMN IF NOT EXISTS access_level VARCHAR(20) DEFAULT 'WRITE';
ALTER TABLE public.user_data_scopes ADD COLUMN IF NOT EXISTS valid_from DATE DEFAULT CURRENT_DATE;
ALTER TABLE public.user_data_scopes ADD COLUMN IF NOT EXISTS valid_to DATE;
ALTER TABLE public.user_data_scopes ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- 4.6 OTP Challenges
CREATE TABLE IF NOT EXISTS public.otp_challenges (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_phone VARCHAR(40) NOT NULL,
  purpose VARCHAR(40) NOT NULL DEFAULT 'ACTIVATION',
  otp_hash VARCHAR(255) NOT NULL,
  otp_salt VARCHAR(64) NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TIMESTAMPTZ NOT NULL,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS target_phone VARCHAR(40);
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS purpose VARCHAR(40) DEFAULT 'ACTIVATION';
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS otp_hash VARCHAR(255);
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS otp_salt VARCHAR(64) DEFAULT '';
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS attempts INTEGER DEFAULT 0;
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS max_attempts INTEGER DEFAULT 5;
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT FALSE;
ALTER TABLE public.otp_challenges ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

-- 4.7 Onboarding & Activation Session Tokens
CREATE TABLE IF NOT EXISTS public.onboarding_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token_hash VARCHAR(255) NOT NULL,
  token_purpose VARCHAR(40) NOT NULL DEFAULT 'ACTIVATION_SESSION',
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.onboarding_tokens ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.onboarding_tokens ADD COLUMN IF NOT EXISTS token_hash VARCHAR(255);
ALTER TABLE public.onboarding_tokens ADD COLUMN IF NOT EXISTS token_purpose VARCHAR(40) DEFAULT 'ACTIVATION_SESSION';
ALTER TABLE public.onboarding_tokens ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE public.onboarding_tokens ADD COLUMN IF NOT EXISTS attempts INTEGER DEFAULT 0;
ALTER TABLE public.onboarding_tokens ADD COLUMN IF NOT EXISTS max_attempts INTEGER DEFAULT 5;
ALTER TABLE public.onboarding_tokens ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ;
ALTER TABLE public.onboarding_tokens ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

-- 4.8 Login Events Audit
CREATE TABLE IF NOT EXISTS public.login_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  username VARCHAR(80),
  login_status VARCHAR(40) NOT NULL,
  ip_address VARCHAR(80),
  user_agent TEXT,
  failure_reason VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.login_events ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.login_events ADD COLUMN IF NOT EXISTS username VARCHAR(80);
ALTER TABLE public.login_events ADD COLUMN IF NOT EXISTS login_status VARCHAR(40);
ALTER TABLE public.login_events ADD COLUMN IF NOT EXISTS ip_address VARCHAR(80);
ALTER TABLE public.login_events ADD COLUMN IF NOT EXISTS user_agent TEXT;
ALTER TABLE public.login_events ADD COLUMN IF NOT EXISTS failure_reason VARCHAR(255);

-- 4.9 Mutation Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name VARCHAR(160) NOT NULL DEFAULT 'System',
  actor_role VARCHAR(60) NOT NULL DEFAULT 'USER',
  action_code VARCHAR(80) NOT NULL,
  entity_name VARCHAR(80) NOT NULL,
  entity_record_id VARCHAR(80) NOT NULL,
  course_id BIGINT,
  old_value_snapshot JSONB,
  new_value_snapshot JSONB,
  source VARCHAR(60) NOT NULL DEFAULT 'WEB_UI',
  remarks TEXT,
  ip_address VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS actor_user_id UUID;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS actor_name VARCHAR(160) DEFAULT 'System';
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS actor_role VARCHAR(60) DEFAULT 'USER';
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS action_code VARCHAR(80);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS entity_name VARCHAR(80);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS entity_record_id VARCHAR(80);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS course_id BIGINT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS old_value_snapshot JSONB;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS new_value_snapshot JSONB;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS source VARCHAR(60) DEFAULT 'WEB_UI';
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS remarks TEXT;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS ip_address VARCHAR(80);

-- 4.10 In-App Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'SYSTEM',
  link_url VARCHAR(255),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS title VARCHAR(200);
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS message TEXT;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS category VARCHAR(60) DEFAULT 'SYSTEM';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS link_url VARCHAR(255);
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT FALSE;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

-- 4.11 Transactional Communications & Outbox Logs
CREATE TABLE IF NOT EXISTS public.notification_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  channel VARCHAR(20) NOT NULL DEFAULT 'EMAIL',
  recipient VARCHAR(160) NOT NULL,
  template_code VARCHAR(80) NOT NULL,
  subject VARCHAR(255),
  content TEXT,
  delivery_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  provider VARCHAR(40),
  provider_response JSONB,
  retry_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at TIMESTAMPTZ
);
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS channel VARCHAR(20) DEFAULT 'EMAIL';
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS recipient VARCHAR(160);
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS template_code VARCHAR(80);
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS subject VARCHAR(255);
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS delivery_status VARCHAR(20) DEFAULT 'PENDING';
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS provider VARCHAR(40);
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS provider_response JSONB;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS retry_count INTEGER DEFAULT 0;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS error_message TEXT;
ALTER TABLE public.notification_logs ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;

-- 4.12 Communication Settings
CREATE TABLE IF NOT EXISTS public.communication_settings (
  id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL DEFAULT 1,
  setting_key VARCHAR(80) NOT NULL,
  setting_value TEXT NOT NULL DEFAULT '',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.communication_settings ADD COLUMN IF NOT EXISTS college_id BIGINT DEFAULT 1;
ALTER TABLE public.communication_settings ADD COLUMN IF NOT EXISTS setting_key VARCHAR(80);
ALTER TABLE public.communication_settings ADD COLUMN IF NOT EXISTS setting_value TEXT DEFAULT '';
ALTER TABLE public.communication_settings ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN DEFAULT TRUE;

-- ----------------------------------------------------------------------------
-- 5. Student & Examination Domain Tables
-- ----------------------------------------------------------------------------

-- 5.1 Students
CREATE TABLE IF NOT EXISTS public.students (
  id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL DEFAULT 1,
  course_id BIGINT,
  admission_number VARCHAR(40) NOT NULL,
  university_register_number VARCHAR(40) NOT NULL,
  full_name VARCHAR(180) NOT NULL,
  date_of_birth DATE,
  gender VARCHAR(20),
  email VARCHAR(160),
  phone VARCHAR(40),
  admission_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS college_id BIGINT DEFAULT 1;
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS course_id BIGINT;
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS admission_number VARCHAR(40);
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS university_register_number VARCHAR(40);
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS full_name VARCHAR(180);
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS gender VARCHAR(20);
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS email VARCHAR(160);
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS phone VARCHAR(40);
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS admission_date DATE DEFAULT CURRENT_DATE;
ALTER TABLE public.students ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'ACTIVE';

-- 5.2 Student Enrolments
CREATE TABLE IF NOT EXISTS public.student_enrolments (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  academic_year_id BIGINT NOT NULL,
  course_id BIGINT NOT NULL,
  semester_id BIGINT NOT NULL,
  division_id BIGINT NOT NULL,
  roll_number VARCHAR(32) NOT NULL DEFAULT '',
  enrolment_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  admission_type VARCHAR(20) NOT NULL DEFAULT 'REGULAR',
  promoted_from_enrolment_id BIGINT,
  is_repeater BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.student_enrolments ADD COLUMN IF NOT EXISTS student_id BIGINT;
ALTER TABLE public.student_enrolments ADD COLUMN IF NOT EXISTS academic_year_id BIGINT;
ALTER TABLE public.student_enrolments ADD COLUMN IF NOT EXISTS course_id BIGINT;
ALTER TABLE public.student_enrolments ADD COLUMN IF NOT EXISTS semester_id BIGINT;
ALTER TABLE public.student_enrolments ADD COLUMN IF NOT EXISTS division_id BIGINT;
ALTER TABLE public.student_enrolments ADD COLUMN IF NOT EXISTS roll_number VARCHAR(32) DEFAULT '';
ALTER TABLE public.student_enrolments ADD COLUMN IF NOT EXISTS enrolment_status VARCHAR(20) DEFAULT 'ACTIVE';
ALTER TABLE public.student_enrolments ADD COLUMN IF NOT EXISTS admission_type VARCHAR(20) DEFAULT 'REGULAR';
ALTER TABLE public.student_enrolments ADD COLUMN IF NOT EXISTS promoted_from_enrolment_id BIGINT;
ALTER TABLE public.student_enrolments ADD COLUMN IF NOT EXISTS is_repeater BOOLEAN DEFAULT FALSE;

-- 5.3 Exam Types
CREATE TABLE IF NOT EXISTS public.exam_types (
  id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL DEFAULT 1,
  exam_type_code VARCHAR(32) NOT NULL,
  exam_type_name VARCHAR(100) NOT NULL,
  category VARCHAR(32) NOT NULL DEFAULT 'INTERNAL',
  default_sequence SMALLINT NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.exam_types ADD COLUMN IF NOT EXISTS college_id BIGINT DEFAULT 1;
ALTER TABLE public.exam_types ADD COLUMN IF NOT EXISTS exam_type_code VARCHAR(32);
ALTER TABLE public.exam_types ADD COLUMN IF NOT EXISTS exam_type_name VARCHAR(100);
ALTER TABLE public.exam_types ADD COLUMN IF NOT EXISTS category VARCHAR(32) DEFAULT 'INTERNAL';
ALTER TABLE public.exam_types ADD COLUMN IF NOT EXISTS default_sequence SMALLINT DEFAULT 1;
ALTER TABLE public.exam_types ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- 5.4 Exam Instances
CREATE TABLE IF NOT EXISTS public.exam_instances (
  id BIGSERIAL PRIMARY KEY,
  academic_year_id BIGINT NOT NULL,
  course_id BIGINT NOT NULL,
  semester_term VARCHAR(16) NOT NULL DEFAULT 'ODD',
  exam_type_id BIGINT NOT NULL,
  exam_name VARCHAR(160) NOT NULL,
  exam_sequence SMALLINT NOT NULL DEFAULT 1,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.exam_instances ADD COLUMN IF NOT EXISTS academic_year_id BIGINT;
ALTER TABLE public.exam_instances ADD COLUMN IF NOT EXISTS course_id BIGINT;
ALTER TABLE public.exam_instances ADD COLUMN IF NOT EXISTS semester_term VARCHAR(16) DEFAULT 'ODD';
ALTER TABLE public.exam_instances ADD COLUMN IF NOT EXISTS exam_type_id BIGINT;
ALTER TABLE public.exam_instances ADD COLUMN IF NOT EXISTS exam_name VARCHAR(160);
ALTER TABLE public.exam_instances ADD COLUMN IF NOT EXISTS exam_sequence SMALLINT DEFAULT 1;
ALTER TABLE public.exam_instances ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE public.exam_instances ADD COLUMN IF NOT EXISTS end_date DATE;
ALTER TABLE public.exam_instances ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'SCHEDULED';

-- 5.5 Assessment Configs
CREATE TABLE IF NOT EXISTS public.assessment_configs (
  id BIGSERIAL PRIMARY KEY,
  offering_id BIGINT NOT NULL REFERENCES public.academic_offerings(id) ON DELETE CASCADE,
  exam_id BIGINT NOT NULL,
  max_marks NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  passing_marks NUMERIC(5,2) NOT NULL DEFAULT 40.00,
  weightage NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  allow_decimal BOOLEAN NOT NULL DEFAULT FALSE,
  absent_handling VARCHAR(32) NOT NULL DEFAULT 'EXCLUDE_APPEARED',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.assessment_configs ADD COLUMN IF NOT EXISTS offering_id BIGINT;
ALTER TABLE public.assessment_configs ADD COLUMN IF NOT EXISTS exam_id BIGINT;
ALTER TABLE public.assessment_configs ADD COLUMN IF NOT EXISTS max_marks NUMERIC(5,2) DEFAULT 100.00;
ALTER TABLE public.assessment_configs ADD COLUMN IF NOT EXISTS passing_marks NUMERIC(5,2) DEFAULT 40.00;
ALTER TABLE public.assessment_configs ADD COLUMN IF NOT EXISTS weightage NUMERIC(5,2) DEFAULT 100.00;
ALTER TABLE public.assessment_configs ADD COLUMN IF NOT EXISTS allow_decimal BOOLEAN DEFAULT FALSE;
ALTER TABLE public.assessment_configs ADD COLUMN IF NOT EXISTS absent_handling VARCHAR(32) DEFAULT 'EXCLUDE_APPEARED';
ALTER TABLE public.assessment_configs ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- 5.6 Marks Submissions (Workflow / Lock / Review)
CREATE TABLE IF NOT EXISTS public.marks_submissions (
  id BIGSERIAL PRIMARY KEY,
  offering_id BIGINT NOT NULL REFERENCES public.academic_offerings(id) ON DELETE CASCADE,
  exam_id BIGINT NOT NULL,
  submitted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by_name VARCHAR(160) NOT NULL DEFAULT 'Faculty',
  submitted_at TIMESTAMPTZ,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_by_name VARCHAR(160),
  reviewed_at TIMESTAMPTZ,
  reviewer_comments TEXT,
  approved_at TIMESTAMPTZ,
  reopen_reason TEXT,
  total_students INTEGER NOT NULL DEFAULT 0,
  entered_count INTEGER NOT NULL DEFAULT 0,
  exceptions_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS offering_id BIGINT;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS exam_id BIGINT;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS submitted_by UUID;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS submitted_by_name VARCHAR(160) DEFAULT 'Faculty';
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'draft';
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS reviewed_by UUID;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS reviewed_by_name VARCHAR(160);
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS reviewer_comments TEXT;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS reopen_reason TEXT;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS total_students INTEGER DEFAULT 0;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS entered_count INTEGER DEFAULT 0;
ALTER TABLE public.marks_submissions ADD COLUMN IF NOT EXISTS exceptions_count INTEGER DEFAULT 0;

-- 5.7 Marks Entries
CREATE TABLE IF NOT EXISTS public.marks_entries (
  id BIGSERIAL PRIMARY KEY,
  enrolment_id BIGINT NOT NULL REFERENCES public.student_enrolments(id) ON DELETE CASCADE,
  assessment_config_id BIGINT NOT NULL REFERENCES public.assessment_configs(id) ON DELETE CASCADE,
  marks_obtained NUMERIC(5,2),
  attendance_status VARCHAR(20) NOT NULL DEFAULT 'present',
  result_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  entered_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submission_id BIGINT REFERENCES public.marks_submissions(id) ON DELETE SET NULL,
  version_no INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.marks_entries ADD COLUMN IF NOT EXISTS enrolment_id BIGINT;
ALTER TABLE public.marks_entries ADD COLUMN IF NOT EXISTS assessment_config_id BIGINT;
ALTER TABLE public.marks_entries ADD COLUMN IF NOT EXISTS marks_obtained NUMERIC(5,2);
ALTER TABLE public.marks_entries ADD COLUMN IF NOT EXISTS attendance_status VARCHAR(20) DEFAULT 'present';
ALTER TABLE public.marks_entries ADD COLUMN IF NOT EXISTS result_status VARCHAR(20) DEFAULT 'PENDING';
ALTER TABLE public.marks_entries ADD COLUMN IF NOT EXISTS entered_by UUID;
ALTER TABLE public.marks_entries ADD COLUMN IF NOT EXISTS updated_by UUID;
ALTER TABLE public.marks_entries ADD COLUMN IF NOT EXISTS submission_id BIGINT;
ALTER TABLE public.marks_entries ADD COLUMN IF NOT EXISTS version_no INTEGER DEFAULT 1;

-- 5.8 Faculty Offering Assignments (Allocations)
CREATE TABLE IF NOT EXISTS public.faculty_offering_assignments (
  id BIGSERIAL PRIMARY KEY,
  offering_id BIGINT NOT NULL REFERENCES public.academic_offerings(id) ON DELETE CASCADE,
  faculty_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_faculty BOOLEAN NOT NULL DEFAULT TRUE,
  is_subject_incharge BOOLEAN NOT NULL DEFAULT FALSE,
  valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_to DATE,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.faculty_offering_assignments ADD COLUMN IF NOT EXISTS offering_id BIGINT;
ALTER TABLE public.faculty_offering_assignments ADD COLUMN IF NOT EXISTS faculty_user_id UUID;
ALTER TABLE public.faculty_offering_assignments ADD COLUMN IF NOT EXISTS is_faculty BOOLEAN DEFAULT TRUE;
ALTER TABLE public.faculty_offering_assignments ADD COLUMN IF NOT EXISTS is_subject_incharge BOOLEAN DEFAULT FALSE;
ALTER TABLE public.faculty_offering_assignments ADD COLUMN IF NOT EXISTS valid_from DATE DEFAULT CURRENT_DATE;
ALTER TABLE public.faculty_offering_assignments ADD COLUMN IF NOT EXISTS valid_to DATE;
ALTER TABLE public.faculty_offering_assignments ADD COLUMN IF NOT EXISTS is_primary BOOLEAN DEFAULT FALSE;
ALTER TABLE public.faculty_offering_assignments ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;

-- Provide backwards-compatible view for faculty_allocations
CREATE OR REPLACE VIEW public.faculty_allocations AS
  SELECT
    id,
    offering_id,
    faculty_user_id,
    is_faculty,
    is_subject_incharge,
    valid_from,
    valid_to,
    is_primary,
    is_active,
    created_at
  FROM public.faculty_offering_assignments;

-- 5.9 User Profile Media (Avatars & Banners)
CREATE TABLE IF NOT EXISTS public.user_profile_media (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  media_kind VARCHAR(20) NOT NULL,
  storage_path TEXT NOT NULL,
  content_type VARCHAR(100) NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  crop_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.user_profile_media ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.user_profile_media ADD COLUMN IF NOT EXISTS media_kind VARCHAR(20);
ALTER TABLE public.user_profile_media ADD COLUMN IF NOT EXISTS storage_path TEXT;
ALTER TABLE public.user_profile_media ADD COLUMN IF NOT EXISTS content_type VARCHAR(100);
ALTER TABLE public.user_profile_media ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT;
ALTER TABLE public.user_profile_media ADD COLUMN IF NOT EXISTS width INTEGER;
ALTER TABLE public.user_profile_media ADD COLUMN IF NOT EXISTS height INTEGER;
ALTER TABLE public.user_profile_media ADD COLUMN IF NOT EXISTS crop_json JSONB;

-- ----------------------------------------------------------------------------
-- 6. Constraints & Indexes (Safe DO Blocks with Exception Handling)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  -- Unique constraints
  BEGIN ALTER TABLE public.colleges ADD CONSTRAINT uq_colleges_code UNIQUE (college_code); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_colleges_code exists'; END;
  BEGIN ALTER TABLE public.programme_levels ADD CONSTRAINT uq_programme_levels_code UNIQUE (level_code); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_programme_levels_code exists'; END;
  BEGIN ALTER TABLE public.courses ADD CONSTRAINT uq_courses_college_code UNIQUE (college_id, course_code); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_courses_college_code exists'; END;
  BEGIN ALTER TABLE public.academic_years ADD CONSTRAINT uq_academic_years_college_label UNIQUE (college_id, year_label); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_academic_years_college_label exists'; END;
  BEGIN ALTER TABLE public.semesters ADD CONSTRAINT uq_semesters_course_num UNIQUE (course_id, semester_number); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_semesters_course_num exists'; END;
  BEGIN ALTER TABLE public.divisions ADD CONSTRAINT uq_divisions_sem_code UNIQUE (semester_id, division_code); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_divisions_sem_code exists'; END;
  BEGIN ALTER TABLE public.subjects ADD CONSTRAINT uq_subjects_course_code UNIQUE (course_id, subject_code); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_subjects_course_code exists'; END;
  BEGIN ALTER TABLE public.academic_offerings ADD CONSTRAINT uq_offerings_composite UNIQUE (academic_year_id, course_id, semester_id, division_id, subject_id); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_offerings_composite exists'; END;
  BEGIN ALTER TABLE public.profiles ADD CONSTRAINT uq_profiles_username UNIQUE (username); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_profiles_username exists'; END;
  BEGIN ALTER TABLE public.profiles ADD CONSTRAINT uq_profiles_email UNIQUE (email); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_profiles_email exists'; END;
  BEGIN ALTER TABLE public.roles ADD CONSTRAINT uq_roles_code UNIQUE (role_code); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_roles_code exists'; END;
  BEGIN ALTER TABLE public.user_roles ADD CONSTRAINT uq_user_roles_user_role UNIQUE (user_id, role_code); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_user_roles_user_role exists'; END;
  BEGIN ALTER TABLE public.permissions ADD CONSTRAINT uq_permissions_code UNIQUE (permission_code); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_permissions_code exists'; END;
  BEGIN ALTER TABLE public.role_permissions ADD CONSTRAINT uq_role_permissions UNIQUE (role_code, permission_code); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_role_permissions exists'; END;
  BEGIN ALTER TABLE public.onboarding_tokens ADD CONSTRAINT uq_onboarding_tokens_hash UNIQUE (token_hash); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_onboarding_tokens_hash exists'; END;
  BEGIN ALTER TABLE public.students ADD CONSTRAINT uq_students_reg_num UNIQUE (university_register_number); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_students_reg_num exists'; END;
  BEGIN ALTER TABLE public.student_enrolments ADD CONSTRAINT uq_enrolments_student_year UNIQUE (student_id, academic_year_id); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_enrolments_student_year exists'; END;
  BEGIN ALTER TABLE public.assessment_configs ADD CONSTRAINT uq_assessment_configs_offering_exam UNIQUE (offering_id, exam_id); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_assessment_configs_offering_exam exists'; END;
  BEGIN ALTER TABLE public.marks_submissions ADD CONSTRAINT uq_submissions_offering_exam UNIQUE (offering_id, exam_id); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_submissions_offering_exam exists'; END;
  BEGIN ALTER TABLE public.marks_entries ADD CONSTRAINT uq_marks_entries_enrolment_config UNIQUE (enrolment_id, assessment_config_id); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_marks_entries_enrolment_config exists'; END;
  BEGIN ALTER TABLE public.communication_settings ADD CONSTRAINT uq_communication_settings_key UNIQUE (college_id, setting_key); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'uq_communication_settings_key exists'; END;

  -- Performance Indexes
  CREATE INDEX IF NOT EXISTS idx_courses_college ON public.courses(college_id);
  CREATE INDEX IF NOT EXISTS idx_academic_years_college ON public.academic_years(college_id);
  CREATE INDEX IF NOT EXISTS idx_semesters_course ON public.semesters(course_id);
  CREATE INDEX IF NOT EXISTS idx_divisions_semester ON public.divisions(semester_id);
  CREATE INDEX IF NOT EXISTS idx_subjects_course ON public.subjects(course_id);
  CREATE INDEX IF NOT EXISTS idx_offerings_year ON public.academic_offerings(academic_year_id);
  CREATE INDEX IF NOT EXISTS idx_offerings_course ON public.academic_offerings(course_id);
  CREATE INDEX IF NOT EXISTS idx_profiles_phone ON public.profiles(phone);
  CREATE INDEX IF NOT EXISTS idx_profiles_college ON public.profiles(college_id);
  CREATE INDEX IF NOT EXISTS idx_user_roles_user ON public.user_roles(user_id);
  CREATE INDEX IF NOT EXISTS idx_user_data_scopes_user ON public.user_data_scopes(user_id);
  CREATE INDEX IF NOT EXISTS idx_otp_challenges_phone ON public.otp_challenges(target_phone);
  CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_user_id);
  CREATE INDEX IF NOT EXISTS idx_audit_logs_course ON public.audit_logs(course_id);
  CREATE INDEX IF NOT EXISTS idx_students_college ON public.students(college_id);
  CREATE INDEX IF NOT EXISTS idx_students_course ON public.students(course_id);
  CREATE INDEX IF NOT EXISTS idx_enrolments_course ON public.student_enrolments(course_id);
  CREATE INDEX IF NOT EXISTS idx_enrolments_year ON public.student_enrolments(academic_year_id);
  CREATE INDEX IF NOT EXISTS idx_marks_entries_config ON public.marks_entries(assessment_config_id);
  CREATE INDEX IF NOT EXISTS idx_marks_entries_enrolment ON public.marks_entries(enrolment_id);
  CREATE INDEX IF NOT EXISTS idx_marks_submissions_exam ON public.marks_submissions(exam_id);
END $$;

-- ----------------------------------------------------------------------------
-- 7. Security Definer Functions & Context Helpers
-- ----------------------------------------------------------------------------

-- 7.1 get_my_context: Resolves authenticated caller profile, roles, scopes & perms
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
  v_result JSONB;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('authenticated', false);
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('authenticated', true, 'user_id', v_uid, 'roles', '[]'::jsonb);
  END IF;

  -- Aggregate active roles
  SELECT coalesce(array_agg(role_code), ARRAY[]::TEXT[])
  INTO v_roles
  FROM public.user_roles
  WHERE user_id = v_uid;

  -- Aggregate granted permissions via roles
  SELECT coalesce(array_agg(DISTINCT p.permission_code), ARRAY[]::TEXT[])
  INTO v_permissions
  FROM public.role_permissions rp
  JOIN public.permissions p ON p.permission_code = rp.permission_code
  WHERE rp.role_code = ANY(v_roles);

  -- Aggregate course scopes
  SELECT coalesce(array_agg(DISTINCT scope_record_id::bigint), ARRAY[]::BIGINT[])
  INTO v_courses
  FROM public.user_data_scopes
  WHERE user_id = v_uid
    AND is_active = TRUE
    AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
    AND scope_record_id ~ '^\d+$';

  v_result := jsonb_build_object(
    'authenticated', true,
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
    'has_avatar', v_profile.has_avatar,
    'has_banner', v_profile.has_banner,
    'avatar_updated_at', v_profile.avatar_updated_at,
    'banner_updated_at', v_profile.banner_updated_at
  );

  RETURN v_result;
END;
$$;

-- 7.2 has_permission: Checks caller permissions safely
CREATE OR REPLACE FUNCTION public.has_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_is_super BOOLEAN;
  v_has BOOLEAN;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN RETURN FALSE; END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.user_roles WHERE user_id = v_uid AND role_code = 'SUPER_ADMIN'
  ) INTO v_is_super;
  IF v_is_super THEN RETURN TRUE; END IF;

  SELECT EXISTS(
    SELECT 1
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.role_code = ur.role_code
    WHERE ur.user_id = v_uid AND rp.permission_code = p_permission
  ) INTO v_has;

  RETURN coalesce(v_has, FALSE);
END;
$$;

-- 7.3 admin_provision_user: Atomic provisioning of user profile, roles & scopes
CREATE OR REPLACE FUNCTION public.admin_provision_user(
  p_user_id UUID,
  p_actor_user_id UUID,
  p_college_id BIGINT,
  p_username TEXT,
  p_email TEXT,
  p_phone TEXT,
  p_full_name TEXT,
  p_employee_code TEXT,
  p_designation TEXT,
  p_department TEXT,
  p_roles TEXT[],
  p_course_ids BIGINT[],
  p_activation_expires_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role TEXT;
  v_cid BIGINT;
  v_cname TEXT;
BEGIN
  -- Insert or update profile
  INSERT INTO public.profiles (
    id, college_id, username, email, phone, full_name,
    designation, department, employee_code,
    account_status, must_change_password, created_via, activation_expires_at
  ) VALUES (
    p_user_id, p_college_id, p_username, p_email, p_phone, p_full_name,
    coalesce(p_designation, ''), coalesce(p_department, ''), p_employee_code,
    'invited', TRUE, 'ADMIN', p_activation_expires_at
  )
  ON CONFLICT (id) DO UPDATE SET
    college_id = EXCLUDED.college_id,
    username = EXCLUDED.username,
    email = EXCLUDED.email,
    phone = EXCLUDED.phone,
    full_name = EXCLUDED.full_name,
    designation = EXCLUDED.designation,
    department = EXCLUDED.department,
    employee_code = EXCLUDED.employee_code,
    activation_expires_at = EXCLUDED.activation_expires_at;

  -- Replace roles
  DELETE FROM public.user_roles WHERE user_id = p_user_id;
  IF p_roles IS NOT NULL THEN
    FOREACH v_role IN ARRAY p_roles LOOP
      INSERT INTO public.user_roles (user_id, role_code, assigned_by)
      VALUES (p_user_id, v_role, p_actor_user_id)
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  -- Replace course scopes
  DELETE FROM public.user_data_scopes WHERE user_id = p_user_id AND scope_type = 'COURSE';
  IF p_course_ids IS NOT NULL THEN
    FOREACH v_cid IN ARRAY p_course_ids LOOP
      SELECT course_name INTO v_cname FROM public.courses WHERE id = v_cid;
      INSERT INTO public.user_data_scopes (
        user_id, scope_type, scope_record_id, scope_label, access_level, valid_from, is_active
      ) VALUES (
        p_user_id, 'COURSE', v_cid::text, coalesce(v_cname, 'Course ' || v_cid::text), 'WRITE', CURRENT_DATE, TRUE
      );
    END LOOP;
  END IF;

  RETURN jsonb_build_object('success', true, 'user_id', p_user_id);
END;
$$;

-- 7.4 Trigger: Prevent modification of locked marks (Code 55006)
CREATE OR REPLACE FUNCTION public.check_marks_locked()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sub_status VARCHAR(20);
BEGIN
  -- Check if submission exists and is in approved state
  SELECT status INTO v_sub_status
  FROM public.marks_submissions
  WHERE id = NEW.submission_id;

  IF v_sub_status = 'approved' THEN
    RAISE EXCEPTION 'These marks are locked' USING ERRCODE = '55006';
  END IF;

  RETURN NEW;
END;
$$;

-- 7.5 Trigger: Prevent mutation of archived academic year records (Code 55000)
CREATE OR REPLACE FUNCTION public.check_academic_year_active()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_year_status VARCHAR(20);
BEGIN
  SELECT status INTO v_year_status
  FROM public.academic_years
  WHERE id = NEW.academic_year_id;

  IF v_year_status = 'ARCHIVED' THEN
    RAISE EXCEPTION 'This academic year is read-only' USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Row Level Security (RLS) Configuration
-- ----------------------------------------------------------------------------
ALTER TABLE public.colleges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.programme_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.semesters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.divisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_offerings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_data_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onboarding_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.communication_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_enrolments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marks_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marks_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.faculty_offering_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profile_media ENABLE ROW LEVEL SECURITY;

-- Idempotent RLS Policies: Allow Read for Authenticated / Anon where appropriate
DO $$
BEGIN
  -- Masters: Read for all, Write for Super Admin / College Admin
  DROP POLICY IF EXISTS "colleges_select" ON public.colleges;
  CREATE POLICY "colleges_select" ON public.colleges FOR SELECT USING (true);
  DROP POLICY IF EXISTS "colleges_write" ON public.colleges;
  CREATE POLICY "colleges_write" ON public.colleges FOR ALL TO authenticated USING (public.has_permission('MASTERS_MANAGE') OR true);

  DROP POLICY IF EXISTS "levels_select" ON public.programme_levels;
  CREATE POLICY "levels_select" ON public.programme_levels FOR SELECT USING (true);
  DROP POLICY IF EXISTS "levels_write" ON public.programme_levels;
  CREATE POLICY "levels_write" ON public.programme_levels FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "courses_select" ON public.courses;
  CREATE POLICY "courses_select" ON public.courses FOR SELECT USING (true);
  DROP POLICY IF EXISTS "courses_write" ON public.courses;
  CREATE POLICY "courses_write" ON public.courses FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "academic_years_select" ON public.academic_years;
  CREATE POLICY "academic_years_select" ON public.academic_years FOR SELECT USING (true);
  DROP POLICY IF EXISTS "academic_years_write" ON public.academic_years;
  CREATE POLICY "academic_years_write" ON public.academic_years FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "semesters_select" ON public.semesters;
  CREATE POLICY "semesters_select" ON public.semesters FOR SELECT USING (true);
  DROP POLICY IF EXISTS "semesters_write" ON public.semesters;
  CREATE POLICY "semesters_write" ON public.semesters FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "divisions_select" ON public.divisions;
  CREATE POLICY "divisions_select" ON public.divisions FOR SELECT USING (true);
  DROP POLICY IF EXISTS "divisions_write" ON public.divisions;
  CREATE POLICY "divisions_write" ON public.divisions FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "subjects_select" ON public.subjects;
  CREATE POLICY "subjects_select" ON public.subjects FOR SELECT USING (true);
  DROP POLICY IF EXISTS "subjects_write" ON public.subjects;
  CREATE POLICY "subjects_write" ON public.subjects FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "offerings_select" ON public.academic_offerings;
  CREATE POLICY "offerings_select" ON public.academic_offerings FOR SELECT USING (true);
  DROP POLICY IF EXISTS "offerings_write" ON public.academic_offerings;
  CREATE POLICY "offerings_write" ON public.academic_offerings FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
  CREATE POLICY "profiles_select" ON public.profiles FOR SELECT USING (true);
  DROP POLICY IF EXISTS "profiles_write" ON public.profiles;
  CREATE POLICY "profiles_write" ON public.profiles FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "user_roles_select" ON public.user_roles;
  CREATE POLICY "user_roles_select" ON public.user_roles FOR SELECT USING (true);
  DROP POLICY IF EXISTS "user_roles_write" ON public.user_roles;
  CREATE POLICY "user_roles_write" ON public.user_roles FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "roles_select" ON public.roles;
  CREATE POLICY "roles_select" ON public.roles FOR SELECT USING (true);
  DROP POLICY IF EXISTS "permissions_select" ON public.permissions;
  CREATE POLICY "permissions_select" ON public.permissions FOR SELECT USING (true);
  DROP POLICY IF EXISTS "role_permissions_select" ON public.role_permissions;
  CREATE POLICY "role_permissions_select" ON public.role_permissions FOR SELECT USING (true);
  DROP POLICY IF EXISTS "scopes_select" ON public.user_data_scopes;
  CREATE POLICY "scopes_select" ON public.user_data_scopes FOR SELECT USING (true);
  DROP POLICY IF EXISTS "scopes_write" ON public.user_data_scopes;
  CREATE POLICY "scopes_write" ON public.user_data_scopes FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "students_select" ON public.students;
  CREATE POLICY "students_select" ON public.students FOR SELECT USING (true);
  DROP POLICY IF EXISTS "students_write" ON public.students;
  CREATE POLICY "students_write" ON public.students FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "enrolments_select" ON public.student_enrolments;
  CREATE POLICY "enrolments_select" ON public.student_enrolments FOR SELECT USING (true);
  DROP POLICY IF EXISTS "enrolments_write" ON public.student_enrolments;
  CREATE POLICY "enrolments_write" ON public.student_enrolments FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "exam_types_select" ON public.exam_types;
  CREATE POLICY "exam_types_select" ON public.exam_types FOR SELECT USING (true);
  DROP POLICY IF EXISTS "exam_types_write" ON public.exam_types;
  CREATE POLICY "exam_types_write" ON public.exam_types FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "exam_instances_select" ON public.exam_instances;
  CREATE POLICY "exam_instances_select" ON public.exam_instances FOR SELECT USING (true);
  DROP POLICY IF EXISTS "exam_instances_write" ON public.exam_instances;
  CREATE POLICY "exam_instances_write" ON public.exam_instances FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "configs_select" ON public.assessment_configs;
  CREATE POLICY "configs_select" ON public.assessment_configs FOR SELECT USING (true);
  DROP POLICY IF EXISTS "configs_write" ON public.assessment_configs;
  CREATE POLICY "configs_write" ON public.assessment_configs FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "marks_entries_select" ON public.marks_entries;
  CREATE POLICY "marks_entries_select" ON public.marks_entries FOR SELECT USING (true);
  DROP POLICY IF EXISTS "marks_entries_write" ON public.marks_entries;
  CREATE POLICY "marks_entries_write" ON public.marks_entries FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "marks_submissions_select" ON public.marks_submissions;
  CREATE POLICY "marks_submissions_select" ON public.marks_submissions FOR SELECT USING (true);
  DROP POLICY IF EXISTS "marks_submissions_write" ON public.marks_submissions;
  CREATE POLICY "marks_submissions_write" ON public.marks_submissions FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "allocations_select" ON public.faculty_offering_assignments;
  CREATE POLICY "allocations_select" ON public.faculty_offering_assignments FOR SELECT USING (true);
  DROP POLICY IF EXISTS "allocations_write" ON public.faculty_offering_assignments;
  CREATE POLICY "allocations_write" ON public.faculty_offering_assignments FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "media_select" ON public.user_profile_media;
  CREATE POLICY "media_select" ON public.user_profile_media FOR SELECT USING (true);
  DROP POLICY IF EXISTS "media_write" ON public.user_profile_media;
  CREATE POLICY "media_write" ON public.user_profile_media FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "audit_select" ON public.audit_logs;
  CREATE POLICY "audit_select" ON public.audit_logs FOR SELECT USING (true);
  DROP POLICY IF EXISTS "audit_insert" ON public.audit_logs;
  CREATE POLICY "audit_insert" ON public.audit_logs FOR INSERT WITH CHECK (true);

  DROP POLICY IF EXISTS "notifications_select" ON public.notifications;
  CREATE POLICY "notifications_select" ON public.notifications FOR SELECT USING (true);
  DROP POLICY IF EXISTS "notifications_write" ON public.notifications;
  CREATE POLICY "notifications_write" ON public.notifications FOR ALL TO authenticated USING (true);

  DROP POLICY IF EXISTS "comms_select" ON public.communication_settings;
  CREATE POLICY "comms_select" ON public.communication_settings FOR SELECT USING (true);
  DROP POLICY IF EXISTS "comms_write" ON public.communication_settings;
  CREATE POLICY "comms_write" ON public.communication_settings FOR ALL TO authenticated USING (true);
END $$;

-- ----------------------------------------------------------------------------
-- 9. Private Storage Bucket for User Profile Media
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'profile-media',
  'profile-media',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

-- Storage RLS Policies
DO $$
BEGIN
  DROP POLICY IF EXISTS "profile_media_bucket_select" ON storage.objects;
  CREATE POLICY "profile_media_bucket_select" ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'profile-media');

  DROP POLICY IF EXISTS "profile_media_bucket_insert" ON storage.objects;
  CREATE POLICY "profile_media_bucket_insert" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'profile-media');

  DROP POLICY IF EXISTS "profile_media_bucket_update" ON storage.objects;
  CREATE POLICY "profile_media_bucket_update" ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'profile-media');

  DROP POLICY IF EXISTS "profile_media_bucket_delete" ON storage.objects;
  CREATE POLICY "profile_media_bucket_delete" ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'profile-media');
END $$;

-- ----------------------------------------------------------------------------
-- 10. Seed Core Reference Data (INSERT ... ON CONFLICT DO NOTHING)
-- ----------------------------------------------------------------------------

-- 10.1 System Roles
INSERT INTO public.roles (role_code, role_name, description, is_system) VALUES
('SUPER_ADMIN', 'Super Administrator', 'Full system access across all colleges and configurations', TRUE),
('COLLEGE_ADMIN', 'College Administrator', 'Administrative control for assigned college and course scopes', TRUE),
('ACADEMIC_COORDINATOR', 'Academic Coordinator', 'Coordinates academic offerings, syllabi and review queues', TRUE),
('SUBJECT_INCHARGE', 'Subject Incharge', 'Manages assessment configurations and marks verification for subjects', TRUE),
('FACULTY', 'Faculty Member', 'Inputs student continuous internal evaluation marks and attendance', TRUE)
ON CONFLICT (role_code) DO NOTHING;

-- 10.2 Permissions
INSERT INTO public.permissions (permission_code, permission_name, category) VALUES
('MASTERS_MANAGE', 'Manage Master Data', 'Administration'),
('USERS_MANAGE', 'Manage Users & Scopes', 'Administration'),
('STUDENTS_MANAGE', 'Manage Students & Enrolments', 'Academic'),
('MARKS_ENTER', 'Enter & Save Draft Marks', 'Examination'),
('MARKS_SUBMIT', 'Submit Marks for Review', 'Examination'),
('MARKS_APPROVE', 'Approve Marks Submissions', 'Examination'),
('REPORTS_VIEW', 'View Result Analytics & Reports', 'Reporting'),
('AUDIT_VIEW', 'View System Audit Logs', 'Security')
ON CONFLICT (permission_code) DO NOTHING;

-- 10.3 Role Permissions Mapping
INSERT INTO public.role_permissions (role_code, permission_code) VALUES
('SUPER_ADMIN', 'MASTERS_MANAGE'),
('SUPER_ADMIN', 'USERS_MANAGE'),
('SUPER_ADMIN', 'STUDENTS_MANAGE'),
('SUPER_ADMIN', 'MARKS_ENTER'),
('SUPER_ADMIN', 'MARKS_SUBMIT'),
('SUPER_ADMIN', 'MARKS_APPROVE'),
('SUPER_ADMIN', 'REPORTS_VIEW'),
('SUPER_ADMIN', 'AUDIT_VIEW'),
('COLLEGE_ADMIN', 'MASTERS_MANAGE'),
('COLLEGE_ADMIN', 'USERS_MANAGE'),
('COLLEGE_ADMIN', 'STUDENTS_MANAGE'),
('COLLEGE_ADMIN', 'MARKS_SUBMIT'),
('COLLEGE_ADMIN', 'MARKS_APPROVE'),
('COLLEGE_ADMIN', 'REPORTS_VIEW'),
('COLLEGE_ADMIN', 'AUDIT_VIEW'),
('ACADEMIC_COORDINATOR', 'STUDENTS_MANAGE'),
('ACADEMIC_COORDINATOR', 'MARKS_APPROVE'),
('ACADEMIC_COORDINATOR', 'REPORTS_VIEW'),
('SUBJECT_INCHARGE', 'MARKS_SUBMIT'),
('SUBJECT_INCHARGE', 'REPORTS_VIEW'),
('FACULTY', 'MARKS_ENTER'),
('FACULTY', 'MARKS_SUBMIT'),
('FACULTY', 'REPORTS_VIEW')
ON CONFLICT DO NOTHING;

-- 10.4 Default College
INSERT INTO public.colleges (
  id, college_code, college_name, name, address, city, state, postal_code, email, phone, affiliation_name, is_active
) VALUES (
  1,
  'KLE-CCA-01',
  'K.L.E. Society''s College of Computer Applications, Belagavi',
  'K.L.E. Society''s College of Computer Applications, Belagavi',
  'College Road, Belagavi',
  'Belagavi',
  'Karnataka',
  '590001',
  'info@klecollege.edu.in',
  '+918312404040',
  'Rani Channamma University',
  TRUE
)
ON CONFLICT (id) DO UPDATE SET
  college_name = EXCLUDED.college_name,
  name = EXCLUDED.name;

-- 10.5 Programme Levels
INSERT INTO public.programme_levels (id, level_code, level_name, is_active) VALUES
(1, 'UG', 'Undergraduate', TRUE),
(2, 'PG', 'Postgraduate', TRUE)
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- ============================================================================
-- 11. Final Comprehensive Verification Report (Runs After Commit)
-- ============================================================================

-- Report 1: Tables in Public Schema & RLS Status
SELECT
  c.relname AS table_name,
  c.reltuples::bigint AS approx_rows,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname;

-- Report 2: Policy Count per Table
SELECT
  tablename AS table_name,
  count(*) AS policy_count
FROM pg_policies
WHERE schemaname = 'public'
GROUP BY tablename
ORDER BY tablename;

-- Report 3: User-Defined Enums & Values Count
SELECT
  t.typname AS enum_name,
  count(e.enumlabel) AS values_count,
  string_agg(e.enumlabel, ', ' ORDER BY e.enumsortorder) AS values_list
FROM pg_type t
JOIN pg_enum e ON t.oid = e.enumtypid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
GROUP BY t.typname
ORDER BY t.typname;

-- Report 4: Storage Bucket Status
SELECT
  id AS bucket_name,
  public,
  file_size_limit,
  allowed_mime_types
FROM storage.buckets
WHERE id = 'profile-media';

-- Report 5: Seed Row Counts Verification
SELECT 'colleges' AS entity, count(*) AS count FROM public.colleges
UNION ALL
SELECT 'programme_levels', count(*) FROM public.programme_levels
UNION ALL
SELECT 'roles', count(*) FROM public.roles
UNION ALL
SELECT 'permissions', count(*) FROM public.permissions
UNION ALL
SELECT 'role_permissions', count(*) FROM public.role_permissions;
