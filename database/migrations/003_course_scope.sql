-- ============================================================================
-- Migration 003: Single-Course Scope Enforcement for COLLEGE_ADMIN
-- Safe/idempotent upgrade to match /database/schema.sql.
-- ============================================================================

USE college_result_analysis;

DROP PROCEDURE IF EXISTS sp_migrate_003;
DELIMITER $$
CREATE PROCEDURE sp_migrate_003()
BEGIN
  DECLARE v_default_course_id BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_default_course_label VARCHAR(160) DEFAULT 'BCA (Undergraduate)';

  -- 1. audit_logs.course_id + index + FK
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_logs' AND COLUMN_NAME = 'course_id'
  ) THEN
    ALTER TABLE audit_logs ADD COLUMN course_id BIGINT UNSIGNED NULL AFTER entity_record_id;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_logs' AND INDEX_NAME = 'idx_audit_course'
  ) THEN
    ALTER TABLE audit_logs ADD KEY idx_audit_course (course_id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_logs' AND CONSTRAINT_NAME = 'fk_audit_course'
  ) THEN
    ALTER TABLE audit_logs
      ADD CONSTRAINT fk_audit_course FOREIGN KEY (course_id) REFERENCES courses(id);
  END IF;

  -- 2. import_batches.course_id + index + FK
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'import_batches' AND COLUMN_NAME = 'course_id'
  ) THEN
    ALTER TABLE import_batches ADD COLUMN course_id BIGINT UNSIGNED NULL AFTER academic_year_id;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'import_batches' AND INDEX_NAME = 'idx_ib_course'
  ) THEN
    ALTER TABLE import_batches ADD KEY idx_ib_course (course_id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'import_batches' AND CONSTRAINT_NAME = 'fk_ib_course'
  ) THEN
    ALTER TABLE import_batches
      ADD CONSTRAINT fk_ib_course FOREIGN KEY (course_id) REFERENCES courses(id);
  END IF;

  -- 3. Deduplicate user_data_scopes and add uq_scope
  DELETE dup FROM user_data_scopes dup
  INNER JOIN user_data_scopes keep_row
    ON keep_row.user_id = dup.user_id
   AND keep_row.scope_type = dup.scope_type
   AND keep_row.scope_record_id = dup.scope_record_id
   AND keep_row.id < dup.id;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_data_scopes' AND INDEX_NAME = 'uq_scope'
  ) THEN
    ALTER TABLE user_data_scopes
      ADD UNIQUE KEY uq_scope (user_id, scope_type, scope_record_id);
  END IF;

  -- 4. course_id indexes on course-owned tables
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'semesters' AND INDEX_NAME = 'idx_semesters_course') THEN
    ALTER TABLE semesters ADD KEY idx_semesters_course (course_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'divisions' AND INDEX_NAME = 'idx_divisions_course') THEN
    ALTER TABLE divisions ADD KEY idx_divisions_course (course_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'subjects' AND INDEX_NAME = 'idx_subjects_course') THEN
    ALTER TABLE subjects ADD KEY idx_subjects_course (course_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'academic_offerings' AND INDEX_NAME = 'idx_offerings_course') THEN
    ALTER TABLE academic_offerings ADD KEY idx_offerings_course (course_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'student_enrolments' AND INDEX_NAME = 'idx_enrolments_course') THEN
    ALTER TABLE student_enrolments ADD KEY idx_enrolments_course (course_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'exam_instances' AND INDEX_NAME = 'idx_exams_course') THEN
    ALTER TABLE exam_instances ADD KEY idx_exams_course (course_id);
  END IF;

  -- 5. Backfill audit_logs.course_id from linked entities where unambiguous
  UPDATE audit_logs al
  JOIN academic_offerings ao
    ON al.entity_name = 'academic_offerings'
   AND al.entity_record_id REGEXP '^(OFF-)?[0-9]+$'
   AND ao.id = CAST(REPLACE(al.entity_record_id, 'OFF-', '') AS UNSIGNED)
  SET al.course_id = ao.course_id
  WHERE al.course_id IS NULL;

  UPDATE audit_logs al
  JOIN exam_instances ei
    ON al.entity_name = 'exam_instances'
   AND al.entity_record_id REGEXP '^(EXM-)?[0-9]+$'
   AND ei.id = CAST(REPLACE(al.entity_record_id, 'EXM-', '') AS UNSIGNED)
  SET al.course_id = ei.course_id
  WHERE al.course_id IS NULL;

  UPDATE audit_logs al
  JOIN marks_submissions ms
    ON al.entity_name = 'marks_submissions'
   AND al.entity_record_id REGEXP '^(SUB-)?[0-9]+$'
   AND ms.id = CAST(REPLACE(al.entity_record_id, 'SUB-', '') AS UNSIGNED)
  JOIN academic_offerings ao ON ao.id = ms.offering_id
  SET al.course_id = ao.course_id
  WHERE al.course_id IS NULL;

  UPDATE audit_logs al
  JOIN subjects s
    ON al.entity_name = 'subjects'
   AND al.entity_record_id REGEXP '^(SUBJ-)?[0-9]+$'
   AND s.id = CAST(REPLACE(al.entity_record_id, 'SUBJ-', '') AS UNSIGNED)
  SET al.course_id = s.course_id
  WHERE al.course_id IS NULL;

  UPDATE audit_logs al
  JOIN semesters sem
    ON al.entity_name = 'semesters'
   AND al.entity_record_id REGEXP '^(SEM-)?[0-9]+$'
   AND sem.id = CAST(REPLACE(al.entity_record_id, 'SEM-', '') AS UNSIGNED)
  SET al.course_id = sem.course_id
  WHERE al.course_id IS NULL;

  UPDATE audit_logs al
  JOIN divisions d
    ON al.entity_name = 'divisions'
   AND al.entity_record_id REGEXP '^(DIV-)?[0-9]+$'
   AND d.id = CAST(REPLACE(al.entity_record_id, 'DIV-', '') AS UNSIGNED)
  SET al.course_id = d.course_id
  WHERE al.course_id IS NULL;

  UPDATE audit_logs al
  JOIN import_batches ib
    ON al.entity_name = 'import_batches'
   AND al.entity_record_id REGEXP '^(IMP-)?[0-9]+$'
   AND ib.id = CAST(REPLACE(al.entity_record_id, 'IMP-', '') AS UNSIGNED)
  SET al.course_id = ib.course_id
  WHERE al.course_id IS NULL AND ib.course_id IS NOT NULL;

  -- 6. Remove SUPER_ADMIN-only permissions from COLLEGE_ADMIN
  DELETE rp FROM role_permissions rp
  INNER JOIN roles r ON r.id = rp.role_id
  INNER JOIN permissions p ON p.id = rp.permission_id
  WHERE r.role_code = 'COLLEGE_ADMIN'
    AND p.permission_code IN ('COMMS_TEST', 'SECURITY_SETTINGS_EDIT');

  -- 7. Backfill existing COLLEGE_ADMIN users lacking an active course scope to BCA (or first active course)
  SELECT c.id, CONCAT(c.course_code, ' — ', c.course_name)
    INTO v_default_course_id, v_default_course_label
  FROM courses c
  WHERE c.is_active = 1
  ORDER BY CASE WHEN c.course_code = 'BCA' THEN 0 ELSE 1 END, c.id ASC
  LIMIT 1;

  IF v_default_course_id IS NOT NULL THEN
    INSERT INTO user_data_scopes
      (user_id, scope_type, scope_record_id, scope_label, access_level, valid_from, valid_to, is_active)
    SELECT
      u.id,
      'course',
      v_default_course_id,
      v_default_course_label,
      'WRITE',
      CURDATE(),
      NULL,
      1
    FROM users u
    INNER JOIN user_roles ur ON ur.user_id = u.id
    INNER JOIN roles r ON r.id = ur.role_id AND r.role_code = 'COLLEGE_ADMIN'
    WHERE NOT EXISTS (
      SELECT 1 FROM user_data_scopes uds
      WHERE uds.user_id = u.id
        AND uds.scope_type = 'course'
        AND uds.is_active = 1
    )
    ON DUPLICATE KEY UPDATE
      is_active = 1,
      access_level = 'WRITE';
  END IF;
END$$
DELIMITER ;

CALL sp_migrate_003();
DROP PROCEDURE IF EXISTS sp_migrate_003;

-- Report migrated COLLEGE_ADMIN course scopes
SELECT
  u.id AS user_id,
  u.email,
  u.full_name,
  uds.scope_record_id AS course_id,
  c.course_code,
  c.course_name
FROM users u
INNER JOIN user_roles ur ON ur.user_id = u.id
INNER JOIN roles r ON r.id = ur.role_id AND r.role_code = 'COLLEGE_ADMIN'
LEFT JOIN user_data_scopes uds
  ON uds.user_id = u.id AND uds.scope_type = 'course' AND uds.is_active = 1
LEFT JOIN courses c ON c.id = uds.scope_record_id
ORDER BY u.id;
