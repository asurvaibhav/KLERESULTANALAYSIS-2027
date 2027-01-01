-- ============================================================================
-- KLE College, Belagavi — College Result Analysis System
-- MySQL 8.0+ Relational Schema (26+ normalized tables & reporting views)
-- ============================================================================

CREATE DATABASE IF NOT EXISTS college_result_analysis
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE college_result_analysis;

-- 1. Colleges
CREATE TABLE IF NOT EXISTS colleges (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_code VARCHAR(32) NOT NULL,
  name VARCHAR(200) NOT NULL,
  address VARCHAR(255) NOT NULL,
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL,
  postal_code VARCHAR(20) NOT NULL,
  email VARCHAR(160) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  affiliation_name VARCHAR(200) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_colleges_code (college_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Programme Levels
CREATE TABLE IF NOT EXISTS programme_levels (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  level_code VARCHAR(16) NOT NULL,
  level_name VARCHAR(100) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_programme_level_code (level_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Courses
CREATE TABLE IF NOT EXISTS courses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id BIGINT UNSIGNED NOT NULL,
  programme_level_id BIGINT UNSIGNED NOT NULL,
  course_code VARCHAR(24) NOT NULL,
  course_name VARCHAR(180) NOT NULL,
  duration_semesters TINYINT UNSIGNED NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_courses_college_code (college_id, course_code),
  CONSTRAINT fk_courses_college FOREIGN KEY (college_id) REFERENCES colleges(id),
  CONSTRAINT fk_courses_level FOREIGN KEY (programme_level_id) REFERENCES programme_levels(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Academic Years (enforces single CURRENT year per college via generated column)
CREATE TABLE IF NOT EXISTS academic_years (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id BIGINT UNSIGNED NOT NULL,
  year_label VARCHAR(20) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status ENUM('CURRENT', 'ARCHIVED') NOT NULL DEFAULT 'ARCHIVED',
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  current_flag TINYINT GENERATED ALWAYS AS (IF(is_current = 1, 1, NULL)) STORED,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_academic_years_college_label (college_id, year_label),
  UNIQUE KEY uq_academic_years_single_current (college_id, current_flag),
  CONSTRAINT chk_academic_years_dates CHECK (end_date > start_date),
  CONSTRAINT fk_academic_years_college FOREIGN KEY (college_id) REFERENCES colleges(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Semesters
CREATE TABLE IF NOT EXISTS semesters (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id BIGINT UNSIGNED NOT NULL,
  semester_number TINYINT UNSIGNED NOT NULL,
  semester_name VARCHAR(64) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_semesters_course_num (course_id, semester_number),
  KEY idx_semesters_course (course_id),
  CONSTRAINT fk_semesters_course FOREIGN KEY (course_id) REFERENCES courses(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Divisions
CREATE TABLE IF NOT EXISTS divisions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id BIGINT UNSIGNED NOT NULL,
  semester_id BIGINT UNSIGNED NOT NULL,
  division_code VARCHAR(16) NOT NULL,
  division_name VARCHAR(64) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_divisions_sem_code (semester_id, division_code),
  KEY idx_divisions_course (course_id),
  CONSTRAINT fk_divisions_course FOREIGN KEY (course_id) REFERENCES courses(id),
  CONSTRAINT fk_divisions_semester FOREIGN KEY (semester_id) REFERENCES semesters(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Subjects
CREATE TABLE IF NOT EXISTS subjects (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id BIGINT UNSIGNED NOT NULL,
  subject_code VARCHAR(32) NOT NULL,
  subject_name VARCHAR(180) NOT NULL,
  subject_category ENUM('core', 'elective', 'special') NOT NULL DEFAULT 'core',
  is_special_subject BOOLEAN NOT NULL DEFAULT FALSE,
  credits DECIMAL(4,1) NOT NULL DEFAULT 4.0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subjects_course_code (course_id, subject_code),
  KEY idx_subjects_course (course_id),
  CONSTRAINT fk_subjects_course FOREIGN KEY (course_id) REFERENCES courses(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Academic Offerings
CREATE TABLE IF NOT EXISTS academic_offerings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  academic_year_id BIGINT UNSIGNED NOT NULL,
  course_id BIGINT UNSIGNED NOT NULL,
  semester_id BIGINT UNSIGNED NOT NULL,
  division_id BIGINT UNSIGNED NOT NULL,
  subject_id BIGINT UNSIGNED NOT NULL,
  section_label VARCHAR(80) NOT NULL,
  status ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_offerings_composite (academic_year_id, course_id, semester_id, division_id, subject_id),
  KEY idx_offerings_course (course_id),
  CONSTRAINT fk_offerings_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(id),
  CONSTRAINT fk_offerings_course FOREIGN KEY (course_id) REFERENCES courses(id),
  CONSTRAINT fk_offerings_semester FOREIGN KEY (semester_id) REFERENCES semesters(id),
  CONSTRAINT fk_offerings_division FOREIGN KEY (division_id) REFERENCES divisions(id),
  CONSTRAINT fk_offerings_subject FOREIGN KEY (subject_id) REFERENCES subjects(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Users
CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id BIGINT UNSIGNED NULL,
  username VARCHAR(80) NOT NULL,
  email VARCHAR(160) NOT NULL,
  phone VARCHAR(20) NULL,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  designation VARCHAR(120) NOT NULL,
  department VARCHAR(120) NOT NULL,
  employee_code VARCHAR(40) NULL,
  account_status ENUM('invited', 'active', 'inactive', 'locked') NOT NULL DEFAULT 'invited',
  activation_expires_at DATETIME NULL,
  must_change_password TINYINT(1) NOT NULL DEFAULT 0,
  created_via ENUM('SELF_SIGNUP', 'ADMIN', 'SEED') NOT NULL DEFAULT 'ADMIN',
  activated_at DATETIME NULL,
  failed_login_count INT UNSIGNED NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  password_changed_at DATETIME NULL,
  activation_expiry_notified_at DATETIME NULL,
  last_login_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_employee_code (employee_code),
  UNIQUE KEY uq_users_college_phone (college_id, phone),
  KEY idx_users_phone (phone),
  CONSTRAINT fk_users_college FOREIGN KEY (college_id) REFERENCES colleges(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Faculty Profiles
CREATE TABLE IF NOT EXISTS faculty_profiles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  qualification VARCHAR(160) NULL,
  specialization VARCHAR(160) NULL,
  joined_date DATE NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_faculty_profiles_user (user_id),
  CONSTRAINT fk_faculty_profiles_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10b. User Profile Media (Processed WebP avatars & banners; no raw uploads stored)
CREATE TABLE IF NOT EXISTS user_profile_media (
  user_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('AVATAR', 'BANNER') NOT NULL,
  storage_key VARCHAR(255) NOT NULL,
  mime_type VARCHAR(40) NOT NULL,
  width SMALLINT UNSIGNED NOT NULL,
  height SMALLINT UNSIGNED NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  content_hash CHAR(64) NOT NULL,
  crop_json JSON NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, kind),
  CONSTRAINT fk_upm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. Faculty Offering Assignments
CREATE TABLE IF NOT EXISTS faculty_offering_assignments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  faculty_user_id BIGINT UNSIGNED NOT NULL,
  offering_id BIGINT UNSIGNED NOT NULL,
  is_faculty TINYINT(1) NOT NULL DEFAULT 1,
  is_subject_incharge TINYINT(1) NOT NULL DEFAULT 0,
  valid_from DATE NOT NULL,
  valid_to DATE NULL,
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  active_flag TINYINT GENERATED ALWAYS AS (IF(is_active = 1, 1, NULL)) STORED,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_active_faculty_offering (faculty_user_id, offering_id, active_flag),
  CONSTRAINT chk_assignment_responsibility CHECK (is_faculty = 1 OR is_subject_incharge = 1),
  CONSTRAINT fk_foa_user FOREIGN KEY (faculty_user_id) REFERENCES users(id),
  CONSTRAINT fk_foa_offering FOREIGN KEY (offering_id) REFERENCES academic_offerings(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. Roles
CREATE TABLE IF NOT EXISTS roles (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  role_code VARCHAR(48) NOT NULL,
  role_name VARCHAR(120) NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_code (role_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. User Roles
CREATE TABLE IF NOT EXISTS user_roles (
  user_id BIGINT UNSIGNED NOT NULL,
  role_id BIGINT UNSIGNED NOT NULL,
  assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, role_id),
  CONSTRAINT fk_ur_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_ur_role FOREIGN KEY (role_id) REFERENCES roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 14. Permissions
CREATE TABLE IF NOT EXISTS permissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  permission_code VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_permissions_code (permission_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 15. Role Permissions
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id BIGINT UNSIGNED NOT NULL,
  permission_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(id),
  CONSTRAINT fk_rp_perm FOREIGN KEY (permission_id) REFERENCES permissions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 16. User Data Scopes
CREATE TABLE IF NOT EXISTS user_data_scopes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  scope_type ENUM('course', 'year', 'semester', 'division', 'subject', 'offering') NOT NULL,
  scope_record_id BIGINT UNSIGNED NOT NULL,
  scope_label VARCHAR(160) NOT NULL,
  access_level ENUM('READ', 'WRITE') NOT NULL DEFAULT 'READ',
  valid_from DATE NOT NULL,
  valid_to DATE NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_scope (user_id, scope_type, scope_record_id),
  KEY idx_uds_user_active (user_id, is_active),
  CONSTRAINT fk_uds_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 17. Onboarding & Reset Tokens (hashed single-use tokens)
CREATE TABLE IF NOT EXISTS onboarding_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  token_purpose ENUM('ONBOARDING', 'ACTIVATION_CODE', 'PASSWORD_RESET', 'ACTIVATION_SESSION') NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 5,
  revoked_at DATETIME NULL,
  used_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_onboarding_token_hash (token_hash),
  KEY idx_ot_user_purpose (user_id, token_purpose),
  CONSTRAINT fk_ot_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 17b. Refresh Tokens (hashed rotating session tokens)
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  replaced_by_token_hash CHAR(64) NULL,
  request_ip VARCHAR(45) NULL,
  user_agent VARCHAR(400) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_rt_token_hash (token_hash),
  KEY ix_rt_user_revoked (user_id, revoked_at),
  CONSTRAINT fk_rt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 17c. OTP Challenges (HMAC-SHA256 hashed 6-digit codes)
CREATE TABLE IF NOT EXISTS otp_challenges (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  purpose ENUM('LOGIN', 'PASSWORD_RESET', 'ACTIVATION') NOT NULL,
  channel ENUM('EMAIL', 'SMS') NOT NULL,
  destination_masked VARCHAR(120) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 5,
  resend_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_sent_at DATETIME NOT NULL,
  verified_at DATETIME NULL,
  consumed_at DATETIME NULL,
  request_ip VARCHAR(45) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_otp_user (user_id, purpose),
  KEY ix_otp_expires (expires_at),
  CONSTRAINT fk_otp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 17d. Login Events (append-only sign-in audit trail)
CREATE TABLE IF NOT EXISTS login_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NULL,
  identifier_attempted VARCHAR(190) NOT NULL,
  event_type ENUM('LOGIN_SUCCESS','LOGIN_FAILURE','LOGOUT','ACCOUNT_LOCKED','ACCOUNT_UNLOCKED','OTP_SENT','OTP_VERIFIED','OTP_FAILED','PASSWORD_RESET_REQUESTED','PASSWORD_RESET_COMPLETED','PASSWORD_CHANGED','ACTIVATION_COMPLETED','ACTIVATION_FAILED') NOT NULL,
  method ENUM('PASSWORD','ACTIVATION_CODE','OTP_EMAIL','OTP_SMS','SYSTEM') NOT NULL,
  failure_reason ENUM('UNKNOWN_USER','WRONG_PASSWORD','ACCOUNT_INACTIVE','ACCOUNT_LOCKED','OTP_EXPIRED','OTP_INVALID','CODE_EXPIRED','CODE_INVALID','TOO_MANY_ATTEMPTS') NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(400) NULL,
  device_label VARCHAR(120) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_le_college_time (college_id, created_at),
  KEY ix_le_user_time (user_id, created_at),
  KEY ix_le_type_time (event_type, created_at),
  CONSTRAINT fk_le_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 17e. Communication & Security Settings per College
CREATE TABLE IF NOT EXISTS communication_settings (
  college_id BIGINT UNSIGNED PRIMARY KEY,
  require_login_otp TINYINT(1) NOT NULL DEFAULT 0,
  updated_by BIGINT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_cs_college FOREIGN KEY (college_id) REFERENCES colleges(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 17f. In-App Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  notification_type VARCHAR(64) NOT NULL,
  severity ENUM('success', 'info', 'warning', 'error') NOT NULL DEFAULT 'info',
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  actor_name VARCHAR(160) NOT NULL DEFAULT 'System',
  actor_role VARCHAR(48) NOT NULL DEFAULT 'SYSTEM',
  entity_type VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64) NOT NULL,
  route VARCHAR(255) NOT NULL,
  actionable TINYINT(1) NOT NULL DEFAULT 0,
  action_status VARCHAR(40) NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_notif_user_created (user_id, created_at),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 18. Notification Delivery Outbox Logs (no plaintext secrets or message bodies stored)
CREATE TABLE IF NOT EXISTS notification_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NULL,
  recipient_email VARCHAR(160) NULL,
  channel ENUM('EMAIL', 'SMS', 'IN_APP') NOT NULL DEFAULT 'EMAIL',
  template_code VARCHAR(60) NULL,
  notification_type VARCHAR(64) NOT NULL DEFAULT 'SUBMISSION_ALERT',
  subject VARCHAR(255) NOT NULL,
  delivery_status ENUM('QUEUED', 'SENT', 'RETRYING', 'FAILED') NOT NULL DEFAULT 'QUEUED',
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_error VARCHAR(500) NULL,
  next_retry_at DATETIME NULL,
  sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  failure_reason TEXT NULL,
  PRIMARY KEY (id),
  KEY ix_nl_college_status (college_id, delivery_status, sent_at),
  KEY ix_nl_user (user_id),
  CONSTRAINT fk_nl_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 19. Students
CREATE TABLE IF NOT EXISTS students (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id BIGINT UNSIGNED NOT NULL,
  admission_number VARCHAR(48) NOT NULL,
  university_register_number VARCHAR(48) NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  date_of_birth DATE NULL,
  gender ENUM('Male', 'Female', 'Other') NULL,
  email VARCHAR(160) NULL,
  phone VARCHAR(24) NULL,
  admission_date DATE NOT NULL,
  status ENUM('ACTIVE', 'INACTIVE', 'GRADUATED') NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_students_college_adm (college_id, admission_number),
  UNIQUE KEY uq_students_college_reg (college_id, university_register_number),
  CONSTRAINT fk_students_college FOREIGN KEY (college_id) REFERENCES colleges(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 20. Student Enrolments
CREATE TABLE IF NOT EXISTS student_enrolments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id BIGINT UNSIGNED NOT NULL,
  academic_year_id BIGINT UNSIGNED NOT NULL,
  course_id BIGINT UNSIGNED NOT NULL,
  semester_id BIGINT UNSIGNED NOT NULL,
  division_id BIGINT UNSIGNED NOT NULL,
  roll_number VARCHAR(32) NOT NULL,
  enrolment_status ENUM('ACTIVE', 'PROMOTED', 'DROPPED') NOT NULL DEFAULT 'ACTIVE',
  admission_type ENUM('REGULAR', 'LATERAL') NOT NULL DEFAULT 'REGULAR',
  promoted_from_enrolment_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_enrolments_stu_year_sem (student_id, academic_year_id, semester_id),
  KEY idx_enrolments_course (course_id),
  CONSTRAINT fk_enr_student FOREIGN KEY (student_id) REFERENCES students(id),
  CONSTRAINT fk_enr_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(id),
  CONSTRAINT fk_enr_course FOREIGN KEY (course_id) REFERENCES courses(id),
  CONSTRAINT fk_enr_semester FOREIGN KEY (semester_id) REFERENCES semesters(id),
  CONSTRAINT fk_enr_division FOREIGN KEY (division_id) REFERENCES divisions(id),
  CONSTRAINT fk_enr_prev FOREIGN KEY (promoted_from_enrolment_id) REFERENCES student_enrolments(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 21. Exam Types
CREATE TABLE IF NOT EXISTS exam_types (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id BIGINT UNSIGNED NOT NULL,
  exam_type_code VARCHAR(24) NOT NULL,
  exam_type_name VARCHAR(100) NOT NULL,
  category ENUM('INTERNAL', 'END_SEMESTER', 'MAKEUP') NOT NULL,
  default_sequence TINYINT UNSIGNED NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_exam_types_code (college_id, exam_type_code),
  CONSTRAINT fk_et_college FOREIGN KEY (college_id) REFERENCES colleges(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 22. Exam Instances (semester_term replaces single semester_id)
CREATE TABLE IF NOT EXISTS exam_instances (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  academic_year_id BIGINT UNSIGNED NOT NULL,
  course_id BIGINT UNSIGNED NOT NULL,
  semester_term ENUM('ODD', 'EVEN') NOT NULL,
  exam_type_id BIGINT UNSIGNED NOT NULL,
  exam_name VARCHAR(120) NOT NULL,
  exam_sequence TINYINT UNSIGNED NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status ENUM('SCHEDULED', 'OPEN', 'COMPLETED') NOT NULL DEFAULT 'SCHEDULED',
  PRIMARY KEY (id),
  UNIQUE KEY uq_exam_term (academic_year_id, course_id, semester_term, exam_type_id, exam_sequence),
  KEY idx_exams_course (course_id),
  CONSTRAINT chk_exam_dates CHECK (end_date >= start_date),
  CONSTRAINT fk_ei_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(id),
  CONSTRAINT fk_ei_course FOREIGN KEY (course_id) REFERENCES courses(id),
  CONSTRAINT fk_ei_type FOREIGN KEY (exam_type_id) REFERENCES exam_types(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 23. Grade Schemes & Grade Bands (kept configurable; SGPA/CGPA disabled until rules configured)
CREATE TABLE IF NOT EXISTS grade_schemes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id BIGINT UNSIGNED NOT NULL,
  scheme_name VARCHAR(120) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (id),
  CONSTRAINT fk_gs_college FOREIGN KEY (college_id) REFERENCES colleges(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS grade_bands (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  grade_scheme_id BIGINT UNSIGNED NOT NULL,
  grade_letter VARCHAR(8) NOT NULL,
  min_pct DECIMAL(5,2) NOT NULL,
  max_pct DECIMAL(5,2) NOT NULL,
  grade_point DECIMAL(4,2) NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_gb_scheme FOREIGN KEY (grade_scheme_id) REFERENCES grade_schemes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 24. Assessment Configs
CREATE TABLE IF NOT EXISTS assessment_configs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  offering_id BIGINT UNSIGNED NOT NULL,
  exam_id BIGINT UNSIGNED NOT NULL,
  max_marks DECIMAL(6,2) NOT NULL,
  passing_marks DECIMAL(6,2) NOT NULL,
  weightage DECIMAL(5,2) NOT NULL DEFAULT 100.00,
  allow_decimal BOOLEAN NOT NULL DEFAULT FALSE,
  absent_handling ENUM('MARK_ABSENT', 'EXCLUDE_APPEARED') NOT NULL DEFAULT 'EXCLUDE_APPEARED',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ac_offering_exam (offering_id, exam_id),
  CONSTRAINT chk_ac_marks CHECK (max_marks > 0 AND passing_marks >= 0 AND passing_marks <= max_marks),
  CONSTRAINT fk_ac_offering FOREIGN KEY (offering_id) REFERENCES academic_offerings(id),
  CONSTRAINT fk_ac_exam FOREIGN KEY (exam_id) REFERENCES exam_instances(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 25. Marks Submissions
CREATE TABLE IF NOT EXISTS marks_submissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  offering_id BIGINT UNSIGNED NOT NULL,
  exam_id BIGINT UNSIGNED NOT NULL,
  submitted_by BIGINT UNSIGNED NOT NULL,
  submitted_at TIMESTAMP NULL,
  status ENUM('draft', 'submitted', 'approved', 'returned', 'reopened') NOT NULL DEFAULT 'draft',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at TIMESTAMP NULL,
  reviewer_comments TEXT NULL,
  approved_at TIMESTAMP NULL,
  reopen_reason TEXT NULL,
  total_students INT UNSIGNED NOT NULL DEFAULT 0,
  entered_count INT UNSIGNED NOT NULL DEFAULT 0,
  exceptions_count INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ms_offering_exam (offering_id, exam_id),
  CONSTRAINT fk_ms_offering FOREIGN KEY (offering_id) REFERENCES academic_offerings(id),
  CONSTRAINT fk_ms_exam FOREIGN KEY (exam_id) REFERENCES exam_instances(id),
  CONSTRAINT fk_ms_sub_user FOREIGN KEY (submitted_by) REFERENCES users(id),
  CONSTRAINT fk_ms_rev_user FOREIGN KEY (reviewed_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 26. Marks Entries (marks_obtained MUST allow NULL so missing marks never default to 0)
CREATE TABLE IF NOT EXISTS marks_entries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrolment_id BIGINT UNSIGNED NOT NULL,
  assessment_config_id BIGINT UNSIGNED NOT NULL,
  marks_obtained DECIMAL(6,2) NULL,
  attendance_status ENUM('present', 'absent', 'withheld', 'exempt', 'not_applicable') NOT NULL DEFAULT 'present',
  result_status ENUM('PASS', 'FAIL', 'ABSENT', 'WITHHELD', 'EXEMPT', 'PENDING') NOT NULL DEFAULT 'PENDING',
  entered_by BIGINT UNSIGNED NOT NULL,
  updated_by BIGINT UNSIGNED NOT NULL,
  submission_id BIGINT UNSIGNED NULL,
  version_no INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_me_enrolment_config (enrolment_id, assessment_config_id),
  CONSTRAINT chk_me_non_negative CHECK (marks_obtained IS NULL OR marks_obtained >= 0),
  CONSTRAINT fk_me_enrolment FOREIGN KEY (enrolment_id) REFERENCES student_enrolments(id),
  CONSTRAINT fk_me_config FOREIGN KEY (assessment_config_id) REFERENCES assessment_configs(id),
  CONSTRAINT fk_me_entered_by FOREIGN KEY (entered_by) REFERENCES users(id),
  CONSTRAINT fk_me_updated_by FOREIGN KEY (updated_by) REFERENCES users(id),
  CONSTRAINT fk_me_submission FOREIGN KEY (submission_id) REFERENCES marks_submissions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 27. Marks Entry History
CREATE TABLE IF NOT EXISTS marks_entry_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  marks_entry_id BIGINT UNSIGNED NOT NULL,
  version_no INT UNSIGNED NOT NULL,
  old_marks DECIMAL(6,2) NULL,
  new_marks DECIMAL(6,2) NULL,
  old_attendance_status ENUM('present', 'absent', 'withheld', 'exempt', 'not_applicable') NULL,
  new_attendance_status ENUM('present', 'absent', 'withheld', 'exempt', 'not_applicable') NOT NULL,
  changed_by BIGINT UNSIGNED NOT NULL,
  changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reason VARCHAR(255) NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_meh_entry FOREIGN KEY (marks_entry_id) REFERENCES marks_entries(id),
  CONSTRAINT fk_meh_user FOREIGN KEY (changed_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 28. Import Batches & Row Errors
CREATE TABLE IF NOT EXISTS import_batches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  college_id BIGINT UNSIGNED NOT NULL,
  academic_year_id BIGINT UNSIGNED NOT NULL,
  course_id BIGINT UNSIGNED NULL,
  import_type ENUM('STUDENTS', 'MARKS') NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  total_rows INT UNSIGNED NOT NULL,
  valid_rows INT UNSIGNED NOT NULL,
  rejected_rows INT UNSIGNED NOT NULL,
  status ENUM('VALIDATED', 'COMMITTED', 'FAILED') NOT NULL,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ib_course (course_id),
  CONSTRAINT fk_ib_college FOREIGN KEY (college_id) REFERENCES colleges(id),
  CONSTRAINT fk_ib_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(id),
  CONSTRAINT fk_ib_course FOREIGN KEY (course_id) REFERENCES courses(id),
  CONSTRAINT fk_ib_user FOREIGN KEY (uploaded_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS import_row_errors (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  import_batch_id BIGINT UNSIGNED NOT NULL,
  row_number INT UNSIGNED NOT NULL,
  field_name VARCHAR(80) NOT NULL,
  raw_value VARCHAR(255) NULL,
  error_message VARCHAR(255) NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_ire_batch FOREIGN KEY (import_batch_id) REFERENCES import_batches(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 29. Immutable Audit Logs (App DB user should only hold INSERT + SELECT)
-- Action codes include: USER_LOGIN, USER_SIGNUP, USER_CREATE, USER_UPDATE, USER_STATUS_CHANGE,
-- USER_LOCK_RESET, CREDENTIALS_REVEALED, CREDENTIALS_RESEND, ACCOUNT_ACTIVATE, PASSWORD_CHANGE,
-- PASSWORD_RESET, PASSWORD_RESET_REQUEST, INITIAL_PASSWORD_SET, PROFILE_UPDATE,
-- PROFILE_PICTURE_UPDATED, PROFILE_PICTURE_REMOVED, PROFILE_BANNER_UPDATED, PROFILE_BANNER_REMOVED
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_user_id BIGINT UNSIGNED NOT NULL,
  actor_name VARCHAR(160) NOT NULL,
  actor_role VARCHAR(48) NOT NULL,
  action_code VARCHAR(64) NOT NULL,
  entity_name VARCHAR(64) NOT NULL,
  entity_record_id VARCHAR(64) NOT NULL,
  course_id BIGINT UNSIGNED NULL,
  old_value_snapshot JSON NULL,
  new_value_snapshot JSON NULL,
  action_timestamp TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  source ENUM('WEB_UI', 'IMPORT', 'API', 'SUPER_ADMIN_OVERRIDE') NOT NULL DEFAULT 'API',
  remarks TEXT NOT NULL,
  PRIMARY KEY (id),
  KEY idx_audit_timestamp (action_timestamp),
  KEY idx_audit_actor (actor_user_id),
  KEY idx_audit_course (course_id),
  KEY idx_audit_entity (entity_name, action_code),
  CONSTRAINT fk_audit_course FOREIGN KEY (course_id) REFERENCES courses(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- Reporting Views (Strict Section 12 Aggregation Rules)
-- - Appeared excludes withheld, exempt, not_applicable, and NULL marks
-- - Pass % is NULL when Appeared = 0
-- ============================================================================

CREATE OR REPLACE VIEW v_subject_result_summary AS
SELECT
  ao.academic_year_id,
  ao.course_id,
  ao.semester_id,
  ao.subject_id,
  s.subject_code,
  s.subject_name,
  COUNT(me.id) AS total_records,
  SUM(CASE
    WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN 1
    WHEN me.attendance_status = 'absent' AND ac.absent_handling = 'MARK_ABSENT' THEN 1
    ELSE 0
  END) AS appeared_count,
  SUM(CASE
    WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL AND me.marks_obtained >= ac.passing_marks THEN 1
    ELSE 0
  END) AS passed_count,
  SUM(CASE
    WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL AND me.marks_obtained < ac.passing_marks THEN 1
    WHEN me.attendance_status = 'absent' AND ac.absent_handling = 'MARK_ABSENT' THEN 1
    ELSE 0
  END) AS failed_count,
  SUM(CASE WHEN me.attendance_status = 'absent' THEN 1 ELSE 0 END) AS absent_count,
  SUM(CASE WHEN me.attendance_status = 'withheld' THEN 1 ELSE 0 END) AS withheld_count,
  SUM(CASE WHEN me.attendance_status IN ('exempt', 'not_applicable') THEN 1 ELSE 0 END) AS exempt_count,
  CASE
    WHEN SUM(CASE
      WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN 1
      WHEN me.attendance_status = 'absent' AND ac.absent_handling = 'MARK_ABSENT' THEN 1
      ELSE 0
    END) = 0 THEN NULL
    ELSE ROUND(
      (SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL AND me.marks_obtained >= ac.passing_marks THEN 1 ELSE 0 END) * 100.0) /
      SUM(CASE
        WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN 1
        WHEN me.attendance_status = 'absent' AND ac.absent_handling = 'MARK_ABSENT' THEN 1
        ELSE 0
      END), 1
    )
  END AS pass_pct,
  ROUND(AVG(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN me.marks_obtained END), 1) AS avg_marks
FROM academic_offerings ao
JOIN subjects s ON s.id = ao.subject_id
JOIN assessment_configs ac ON ac.offering_id = ao.id
LEFT JOIN marks_entries me ON me.assessment_config_id = ac.id
GROUP BY ao.academic_year_id, ao.course_id, ao.semester_id, ao.subject_id, s.subject_code, s.subject_name;

CREATE OR REPLACE VIEW v_exam_result_summary AS
SELECT
  ei.academic_year_id,
  ei.course_id,
  ei.semester_term,
  ei.exam_type_id,
  et.exam_type_code,
  et.exam_type_name,
  et.category,
  COUNT(me.id) AS total_records,
  SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN 1 ELSE 0 END) AS appeared_count,
  SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL AND me.marks_obtained >= ac.passing_marks THEN 1 ELSE 0 END) AS passed_count,
  CASE
    WHEN SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN 1 ELSE 0 END) = 0 THEN NULL
    ELSE ROUND(
      (SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL AND me.marks_obtained >= ac.passing_marks THEN 1 ELSE 0 END) * 100.0) /
      SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN 1 ELSE 0 END), 1
    )
  END AS pass_pct,
  ROUND(AVG(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN me.marks_obtained END), 1) AS avg_marks
FROM exam_instances ei
JOIN exam_types et ON et.id = ei.exam_type_id
JOIN assessment_configs ac ON ac.exam_id = ei.id
LEFT JOIN marks_entries me ON me.assessment_config_id = ac.id
GROUP BY ei.academic_year_id, ei.course_id, ei.semester_term, ei.exam_type_id, et.exam_type_code, et.exam_type_name, et.category;

CREATE OR REPLACE VIEW v_division_result_summary AS
SELECT
  ao.academic_year_id,
  ao.course_id,
  ao.semester_id,
  ao.division_id,
  d.division_name,
  COUNT(me.id) AS total_records,
  SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN 1 ELSE 0 END) AS appeared_count,
  SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL AND me.marks_obtained >= ac.passing_marks THEN 1 ELSE 0 END) AS passed_count,
  CASE
    WHEN SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN 1 ELSE 0 END) = 0 THEN NULL
    ELSE ROUND(
      (SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL AND me.marks_obtained >= ac.passing_marks THEN 1 ELSE 0 END) * 100.0) /
      SUM(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN 1 ELSE 0 END), 1
    )
  END AS pass_pct,
  ROUND(AVG(CASE WHEN me.attendance_status = 'present' AND me.marks_obtained IS NOT NULL THEN me.marks_obtained END), 1) AS avg_marks
FROM academic_offerings ao
JOIN divisions d ON d.id = ao.division_id
JOIN assessment_configs ac ON ac.offering_id = ao.id
LEFT JOIN marks_entries me ON me.assessment_config_id = ac.id
GROUP BY ao.academic_year_id, ao.course_id, ao.semester_id, ao.division_id, d.division_name;
