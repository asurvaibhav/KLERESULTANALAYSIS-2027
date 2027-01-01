-- ============================================================================
-- Migration 002: Roles, Comms, Security, Responsibility Flags & Odd/Even Exams
-- Safe/idempotent upgrade from the 001 schema to match /database/schema.sql.
-- ============================================================================

USE college_result_analysis;

DROP PROCEDURE IF EXISTS sp_migrate_002;
DELIMITER $$
CREATE PROCEDURE sp_migrate_002()
BEGIN
  -- 1. users columns & nullable employee_code
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'phone') THEN
    ALTER TABLE users ADD COLUMN phone VARCHAR(20) NULL AFTER email;
  END IF;

  ALTER TABLE users MODIFY COLUMN employee_code VARCHAR(40) NULL;

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'must_change_password') THEN
    ALTER TABLE users ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0 AFTER account_status;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'created_via') THEN
    ALTER TABLE users ADD COLUMN created_via ENUM('SELF_SIGNUP', 'ADMIN', 'SEED') NOT NULL DEFAULT 'ADMIN' AFTER must_change_password;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'activated_at') THEN
    ALTER TABLE users ADD COLUMN activated_at DATETIME NULL AFTER created_via;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'failed_login_count') THEN
    ALTER TABLE users ADD COLUMN failed_login_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER activated_at;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'locked_until') THEN
    ALTER TABLE users ADD COLUMN locked_until DATETIME NULL AFTER failed_login_count;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'password_changed_at') THEN
    ALTER TABLE users ADD COLUMN password_changed_at DATETIME NULL AFTER locked_until;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'activation_expiry_notified_at') THEN
    ALTER TABLE users ADD COLUMN activation_expiry_notified_at DATETIME NULL AFTER password_changed_at;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'uq_users_college_phone') THEN
    ALTER TABLE users ADD UNIQUE KEY uq_users_college_phone (college_id, phone);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'idx_users_phone') THEN
    ALTER TABLE users ADD KEY idx_users_phone (phone);
  END IF;

  -- 2. onboarding_tokens
  ALTER TABLE onboarding_tokens
    MODIFY COLUMN token_purpose ENUM('ONBOARDING', 'ACTIVATION_CODE', 'PASSWORD_RESET') NOT NULL;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'onboarding_tokens' AND COLUMN_NAME = 'attempts') THEN
    ALTER TABLE onboarding_tokens ADD COLUMN attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER expires_at;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'onboarding_tokens' AND COLUMN_NAME = 'max_attempts') THEN
    ALTER TABLE onboarding_tokens ADD COLUMN max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 5 AFTER attempts;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'onboarding_tokens' AND COLUMN_NAME = 'revoked_at') THEN
    ALTER TABLE onboarding_tokens ADD COLUMN revoked_at DATETIME NULL AFTER max_attempts;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'onboarding_tokens' AND INDEX_NAME = 'idx_ot_user_purpose') THEN
    ALTER TABLE onboarding_tokens ADD KEY idx_ot_user_purpose (user_id, token_purpose);
  END IF;

  -- 3. New auth/audit/comms tables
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

  CREATE TABLE IF NOT EXISTS otp_challenges (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NULL,
    purpose ENUM('LOGIN', 'PASSWORD_RESET') NOT NULL,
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

  CREATE TABLE IF NOT EXISTS communication_settings (
    college_id BIGINT UNSIGNED PRIMARY KEY,
    require_login_otp TINYINT(1) NOT NULL DEFAULT 0,
    updated_by BIGINT UNSIGNED NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_cs_college FOREIGN KEY (college_id) REFERENCES colleges(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

  INSERT INTO communication_settings (college_id, require_login_otp)
  SELECT id, 0 FROM colleges
  WHERE NOT EXISTS (SELECT 1 FROM communication_settings cs WHERE cs.college_id = colleges.id);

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

  -- 4. notification_logs updates (drop & recreate fk_nl_user cleanly so user_id can be NULL)
  IF EXISTS (SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'notification_logs' AND CONSTRAINT_NAME = 'fk_nl_user') THEN
    ALTER TABLE notification_logs DROP FOREIGN KEY fk_nl_user;
  END IF;
  ALTER TABLE notification_logs
    MODIFY COLUMN user_id BIGINT UNSIGNED NULL,
    MODIFY COLUMN recipient_email VARCHAR(160) NULL,
    MODIFY COLUMN notification_type VARCHAR(64) NOT NULL DEFAULT 'SUBMISSION_ALERT',
    MODIFY COLUMN delivery_status ENUM('QUEUED', 'SENT', 'RETRYING', 'FAILED') NOT NULL DEFAULT 'QUEUED';
  ALTER TABLE notification_logs
    ADD CONSTRAINT fk_nl_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;

  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notification_logs' AND COLUMN_NAME = 'college_id') THEN
    ALTER TABLE notification_logs ADD COLUMN college_id BIGINT UNSIGNED NULL AFTER id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notification_logs' AND COLUMN_NAME = 'channel') THEN
    ALTER TABLE notification_logs ADD COLUMN channel ENUM('EMAIL', 'SMS', 'IN_APP') NOT NULL DEFAULT 'EMAIL' AFTER recipient_email;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notification_logs' AND COLUMN_NAME = 'template_code') THEN
    ALTER TABLE notification_logs ADD COLUMN template_code VARCHAR(60) NULL AFTER channel;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notification_logs' AND COLUMN_NAME = 'attempts') THEN
    ALTER TABLE notification_logs ADD COLUMN attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER delivery_status;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notification_logs' AND COLUMN_NAME = 'last_error') THEN
    ALTER TABLE notification_logs ADD COLUMN last_error VARCHAR(500) NULL AFTER attempts;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notification_logs' AND COLUMN_NAME = 'next_retry_at') THEN
    ALTER TABLE notification_logs ADD COLUMN next_retry_at DATETIME NULL AFTER last_error;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notification_logs' AND INDEX_NAME = 'ix_nl_college_status') THEN
    ALTER TABLE notification_logs ADD KEY ix_nl_college_status (college_id, delivery_status, sent_at);
  END IF;

  -- 5. faculty_offering_assignments: responsibility_type -> (is_faculty, is_subject_incharge)
  IF EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'faculty_offering_assignments' AND COLUMN_NAME = 'responsibility_type') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'faculty_offering_assignments' AND COLUMN_NAME = 'is_faculty') THEN
      ALTER TABLE faculty_offering_assignments ADD COLUMN is_faculty TINYINT(1) NOT NULL DEFAULT 1 AFTER offering_id;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'faculty_offering_assignments' AND COLUMN_NAME = 'is_subject_incharge') THEN
      ALTER TABLE faculty_offering_assignments ADD COLUMN is_subject_incharge TINYINT(1) NOT NULL DEFAULT 0 AFTER is_faculty;
    END IF;

    UPDATE faculty_offering_assignments
    SET is_faculty = (responsibility_type = 'FACULTY'),
        is_subject_incharge = (responsibility_type = 'SUBJECT_INCHARGE');

    -- Merge duplicate active assignments for the same (faculty_user_id, offering_id)
    UPDATE faculty_offering_assignments keep_row
    JOIN (
      SELECT faculty_user_id, offering_id,
             MIN(id) AS keep_id,
             MAX(is_faculty) AS combined_faculty,
             MAX(is_subject_incharge) AS combined_incharge,
             MAX(is_primary) AS combined_primary
      FROM faculty_offering_assignments
      WHERE is_active = 1
      GROUP BY faculty_user_id, offering_id
      HAVING COUNT(*) > 1
    ) merged ON merged.keep_id = keep_row.id
    SET keep_row.is_faculty = merged.combined_faculty,
        keep_row.is_subject_incharge = merged.combined_incharge,
        keep_row.is_primary = merged.combined_primary;

    UPDATE faculty_offering_assignments dup
    JOIN (
      SELECT faculty_user_id, offering_id, MIN(id) AS keep_id
      FROM faculty_offering_assignments
      WHERE is_active = 1
      GROUP BY faculty_user_id, offering_id
      HAVING COUNT(*) > 1
    ) merged ON merged.faculty_user_id = dup.faculty_user_id AND merged.offering_id = dup.offering_id
    SET dup.is_active = 0, dup.valid_to = COALESCE(dup.valid_to, CURDATE())
    WHERE dup.is_active = 1 AND dup.id <> merged.keep_id;

    -- Must temporarily drop FKs referencing uq_faculty_assignment if InnoDB bound the index to FK
    IF EXISTS (SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'faculty_offering_assignments' AND CONSTRAINT_NAME = 'fk_foa_user') THEN
      ALTER TABLE faculty_offering_assignments DROP FOREIGN KEY fk_foa_user;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'faculty_offering_assignments' AND CONSTRAINT_NAME = 'fk_foa_offering') THEN
      ALTER TABLE faculty_offering_assignments DROP FOREIGN KEY fk_foa_offering;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'faculty_offering_assignments' AND INDEX_NAME = 'uq_faculty_assignment') THEN
      ALTER TABLE faculty_offering_assignments DROP INDEX uq_faculty_assignment;
    END IF;

    ALTER TABLE faculty_offering_assignments
      DROP COLUMN responsibility_type,
      ADD COLUMN active_flag TINYINT GENERATED ALWAYS AS (IF(is_active = 1, 1, NULL)) STORED,
      ADD UNIQUE KEY uq_active_faculty_offering (faculty_user_id, offering_id, active_flag),
      ADD CONSTRAINT chk_assignment_responsibility CHECK (is_faculty = 1 OR is_subject_incharge = 1),
      ADD CONSTRAINT fk_foa_user FOREIGN KEY (faculty_user_id) REFERENCES users(id),
      ADD CONSTRAINT fk_foa_offering FOREIGN KEY (offering_id) REFERENCES academic_offerings(id);
  END IF;

  -- 6. exam_types: add MAKEUP category & seed MAKEUP exam type
  ALTER TABLE exam_types
    MODIFY COLUMN category ENUM('INTERNAL', 'END_SEMESTER', 'MAKEUP') NOT NULL;

  INSERT INTO exam_types (college_id, exam_type_code, exam_type_name, category, default_sequence, is_active)
  SELECT id, 'MAKEUP', 'Makeup Exam', 'MAKEUP', 5, TRUE
  FROM colleges
  WHERE NOT EXISTS (
    SELECT 1 FROM exam_types t WHERE t.college_id = colleges.id AND t.exam_type_code = 'MAKEUP'
  );

  -- 7. exam_instances: semester_id -> semester_term ('ODD' | 'EVEN')
  IF EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'exam_instances' AND COLUMN_NAME = 'semester_id') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'exam_instances' AND COLUMN_NAME = 'semester_term') THEN
      ALTER TABLE exam_instances ADD COLUMN semester_term ENUM('ODD', 'EVEN') NULL AFTER course_id;
    END IF;

    UPDATE exam_instances e
    JOIN semesters s ON s.id = e.semester_id
    SET e.semester_term = IF(MOD(s.semester_number, 2) = 1, 'ODD', 'EVEN');

    UPDATE exam_instances SET semester_term = 'ODD' WHERE semester_term IS NULL;
    ALTER TABLE exam_instances MODIFY COLUMN semester_term ENUM('ODD', 'EVEN') NOT NULL;

    IF EXISTS (SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'exam_instances' AND CONSTRAINT_NAME = 'fk_ei_semester') THEN
      ALTER TABLE exam_instances DROP FOREIGN KEY fk_ei_semester;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'exam_instances' AND CONSTRAINT_NAME = 'fk_ei_year') THEN
      ALTER TABLE exam_instances DROP FOREIGN KEY fk_ei_year;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'exam_instances' AND INDEX_NAME = 'uq_exam_instance') THEN
      ALTER TABLE exam_instances DROP INDEX uq_exam_instance;
    END IF;

    ALTER TABLE exam_instances
      DROP COLUMN semester_id,
      ADD UNIQUE KEY uq_exam_term (academic_year_id, course_id, semester_term, exam_type_id, exam_sequence),
      ADD CONSTRAINT fk_ei_year FOREIGN KEY (academic_year_id) REFERENCES academic_years(id);
  END IF;

  -- 8. audit_logs.source enum
  ALTER TABLE audit_logs
    MODIFY COLUMN source ENUM('WEB_UI', 'IMPORT', 'API', 'SUPER_ADMIN_OVERRIDE') NOT NULL DEFAULT 'API';

  -- 9. New permissions & role_permissions
  INSERT INTO permissions (permission_code, description) VALUES
    ('LOGIN_AUDIT_VIEW', 'View sign-in audit trail'),
    ('LOGIN_AUDIT_EXPORT', 'Export sign-in audit trail'),
    ('COMMS_VIEW', 'View communication channel settings and delivery logs'),
    ('COMMS_TEST', 'Send test email and SMS messages'),
    ('COMMS_RETRY', 'Retry failed communication deliveries'),
    ('SECURITY_SETTINGS_EDIT', 'Update college sign-in security settings'),
    ('CREDENTIALS_RESEND', 'Resend onboarding credentials and reveal once'),
    ('COLLEGE_PERFORMANCE_VIEW', 'View college-wide performance overview')
  ON DUPLICATE KEY UPDATE description = VALUES(description);

  INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.role_code = 'SUPER_ADMIN';

  INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r JOIN permissions p ON p.permission_code NOT IN ('MARKS_EDIT', 'MARKS_IMPORT', 'MARKS_SUBMIT') WHERE r.role_code = 'COLLEGE_ADMIN';
END$$
DELIMITER ;

CALL sp_migrate_002();
DROP PROCEDURE IF EXISTS sp_migrate_002;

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
