-- ============================================================================
-- KLE College, Belagavi — Seed Data
-- Note: Demo password hashes represent bcrypt rounds=10 for institutional onboarding;
-- use /api/v1/auth/activate or password reset in production.
-- ============================================================================

USE college_result_analysis;

INSERT INTO colleges (id, college_code, name, address, city, state, postal_code, email, phone, affiliation_name, is_active)
VALUES
  (1, 'KLE-BGV', 'KLE College, Belagavi', 'Lingaraj College Campus, College Road', 'Belagavi', 'Karnataka', '590001', 'office@klebelagavi.edu.in', '+91-831-2420027', 'Rani Channamma University, Belagavi', TRUE)
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO programme_levels (id, level_code, level_name, is_active) VALUES
  (1, 'UG', 'Undergraduate', TRUE),
  (2, 'PG', 'Postgraduate', TRUE)
ON DUPLICATE KEY UPDATE level_name = VALUES(level_name);

INSERT INTO courses (id, college_id, programme_level_id, course_code, course_name, duration_semesters, is_active) VALUES
  (1, 1, 1, 'BCA', 'Bachelor of Computer Applications', 6, TRUE),
  (2, 1, 2, 'MCA', 'Master of Computer Applications', 4, TRUE),
  (3, 1, 1, 'BBA', 'Bachelor of Business Administration', 6, TRUE),
  (4, 1, 2, 'MBA', 'Master of Business Administration', 4, TRUE)
ON DUPLICATE KEY UPDATE course_name = VALUES(course_name);

INSERT INTO academic_years (id, college_id, year_label, start_date, end_date, status, is_current) VALUES
  (1, 1, '2026-27', '2026-06-01', '2027-05-31', 'CURRENT', TRUE),
  (2, 1, '2025-26', '2025-06-01', '2026-05-31', 'ARCHIVED', FALSE),
  (3, 1, '2024-25', '2024-06-01', '2025-05-31', 'ARCHIVED', FALSE)
ON DUPLICATE KEY UPDATE year_label = VALUES(year_label);

INSERT INTO semesters (id, course_id, semester_number, semester_name, is_active) VALUES
  (1, 1, 1, 'Semester 1', TRUE),
  (2, 1, 3, 'Semester 3', TRUE),
  (3, 2, 1, 'Semester 1', TRUE),
  (4, 3, 1, 'Semester 1', TRUE),
  (5, 4, 1, 'Semester 1', TRUE)
ON DUPLICATE KEY UPDATE semester_name = VALUES(semester_name);

INSERT INTO divisions (id, course_id, semester_id, division_code, division_name, is_active) VALUES
  (1, 1, 1, 'A', 'Division A', TRUE),
  (2, 1, 1, 'B', 'Division B', TRUE),
  (3, 1, 2, 'A', 'Division A', TRUE),
  (4, 2, 3, 'A', 'Division A', TRUE),
  (5, 3, 4, 'A', 'Division A', TRUE),
  (6, 4, 5, 'A', 'Division A', TRUE)
ON DUPLICATE KEY UPDATE division_name = VALUES(division_name);

INSERT INTO subjects (id, course_id, subject_code, subject_name, subject_category, is_special_subject, credits, is_active) VALUES
  (1, 1, 'BCA101', 'Problem Solving in C', 'core', FALSE, 4.0, TRUE),
  (2, 1, 'BCA102', 'Discrete Mathematics', 'core', FALSE, 4.0, TRUE),
  (3, 1, 'BCA301', 'Data Structures & Algorithms', 'core', FALSE, 4.0, TRUE),
  (4, 1, 'BCA302', 'Database Management Systems', 'core', FALSE, 4.0, TRUE),
  (5, 1, 'BCA305', 'Cloud Computing Fundamentals', 'elective', FALSE, 3.0, TRUE),
  (6, 1, 'BCA308', 'Open Source Lab (Special)', 'special', TRUE, 2.0, TRUE),
  (7, 2, 'MCA101', 'Advanced Algorithms', 'core', FALSE, 4.0, TRUE),
  (8, 2, 'MCA102', 'Enterprise Java', 'core', FALSE, 4.0, TRUE),
  (9, 3, 'BBA101', 'Principles of Management', 'core', FALSE, 4.0, TRUE),
  (10, 4, 'MBA101', 'Managerial Economics', 'core', FALSE, 4.0, TRUE)
ON DUPLICATE KEY UPDATE subject_name = VALUES(subject_name);

INSERT INTO exam_types (id, college_id, exam_type_code, exam_type_name, category, default_sequence, is_active) VALUES
  (1, 1, 'IA1', 'Internal Assessment 1', 'INTERNAL', 1, TRUE),
  (2, 1, 'IA2', 'Internal Assessment 2', 'INTERNAL', 2, TRUE),
  (3, 1, 'IA3', 'Internal Assessment 3', 'INTERNAL', 3, TRUE),
  (4, 1, 'ENDSEM', 'End Semester Examination', 'END_SEMESTER', 4, TRUE),
  (5, 1, 'MAKEUP', 'Makeup Exam', 'MAKEUP', 5, TRUE)
ON DUPLICATE KEY UPDATE exam_type_name = VALUES(exam_type_name), category = VALUES(category);

INSERT INTO roles (id, role_code, role_name, is_system) VALUES
  (1, 'SUPER_ADMIN', 'Super Admin', TRUE),
  (2, 'COLLEGE_ADMIN', 'College Admin', TRUE),
  (3, 'ACADEMIC_COORDINATOR', 'Academic Coordinator', TRUE),
  (4, 'SUBJECT_INCHARGE', 'Subject In-charge', TRUE),
  (5, 'FACULTY', 'Faculty', TRUE)
ON DUPLICATE KEY UPDATE role_name = VALUES(role_name);

INSERT INTO permissions (id, permission_code, description) VALUES
  (1, 'COLLEGE_VIEW', 'View college master profile'),
  (2, 'COLLEGE_EDIT', 'Edit college master profile'),
  (3, 'MASTERS_VIEW', 'View master reference data'),
  (4, 'MASTERS_CREATE', 'Create master reference records'),
  (5, 'MASTERS_EDIT', 'Edit master reference records'),
  (6, 'MASTERS_DELETE', 'Deactivate master reference records'),
  (7, 'USERS_VIEW', 'View user directory'),
  (8, 'USERS_CREATE', 'Create user accounts'),
  (9, 'USERS_EDIT', 'Edit user roles and scopes'),
  (10, 'USERS_DELETE', 'Deactivate user accounts'),
  (11, 'ACADEMIC_YEAR_VIEW', 'View academic years and offerings'),
  (12, 'ACADEMIC_YEAR_CREATE', 'Create current academic year'),
  (13, 'ACADEMIC_YEAR_EDIT', 'Manage offerings in current year'),
  (14, 'ALLOCATION_VIEW', 'View faculty allocations'),
  (15, 'ALLOCATION_CREATE', 'Assign faculty to offerings'),
  (16, 'ALLOCATION_EDIT', 'Edit faculty allocations'),
  (17, 'ALLOCATION_DELETE', 'Deactivate faculty allocations'),
  (18, 'STUDENT_VIEW', 'View student directory'),
  (19, 'STUDENT_CREATE', 'Create student records'),
  (20, 'STUDENT_EDIT', 'Edit student records'),
  (21, 'STUDENT_IMPORT', 'Bulk import students via Excel'),
  (22, 'STUDENT_PROMOTE', 'Promote students across semesters'),
  (23, 'EXAM_VIEW', 'View exams and assessment configs'),
  (24, 'EXAM_CREATE', 'Create exam schedules'),
  (25, 'EXAM_EDIT', 'Configure max and passing marks'),
  (26, 'MARKS_VIEW', 'View student marks'),
  (27, 'MARKS_EDIT', 'Enter and edit student marks'),
  (28, 'MARKS_IMPORT', 'Import marks via Excel'),
  (29, 'MARKS_SUBMIT', 'Submit marks batch for verification'),
  (30, 'MARKS_APPROVE', 'Approve or return submitted marks'),
  (31, 'MARKS_REOPEN', 'Reopen approved marks batches'),
  (32, 'RESULTS_VIEW', 'View institutional result analytics'),
  (33, 'REPORTS_VIEW', 'View student and faculty reports'),
  (34, 'REPORT_EXPORT', 'Export PDF and Excel reports'),
  (35, 'AUDIT_VIEW', 'View immutable audit logs'),
  (36, 'LOGIN_AUDIT_VIEW', 'View sign-in audit trail'),
  (37, 'LOGIN_AUDIT_EXPORT', 'Export sign-in audit trail'),
  (38, 'COMMS_VIEW', 'View communication channel settings and delivery logs'),
  (39, 'COMMS_TEST', 'Send test email and SMS messages'),
  (40, 'COMMS_RETRY', 'Retry failed communication deliveries'),
  (41, 'SECURITY_SETTINGS_EDIT', 'Update college sign-in security settings'),
  (42, 'CREDENTIALS_RESEND', 'Resend onboarding credentials and reveal once'),
  (43, 'COLLEGE_PERFORMANCE_VIEW', 'View college-wide performance overview')
ON DUPLICATE KEY UPDATE description = VALUES(description);

-- SUPER_ADMIN: all permissions (1..43)
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 1, id FROM permissions;

-- COLLEGE_ADMIN: course-scoped administration (no college-wide security/comms test or faculty marks entry)
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 2, id FROM permissions
WHERE permission_code NOT IN (
  'MARKS_EDIT', 'MARKS_IMPORT', 'MARKS_SUBMIT',
  'COMMS_TEST', 'SECURITY_SETTINGS_EDIT'
);

-- ACADEMIC_COORDINATOR
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 3, id FROM permissions
WHERE permission_code IN (
  'ACADEMIC_YEAR_VIEW', 'ACADEMIC_YEAR_EDIT',
  'ALLOCATION_VIEW', 'ALLOCATION_CREATE', 'ALLOCATION_EDIT',
  'STUDENT_VIEW', 'STUDENT_CREATE', 'STUDENT_EDIT', 'STUDENT_IMPORT', 'STUDENT_PROMOTE',
  'EXAM_VIEW', 'EXAM_CREATE', 'EXAM_EDIT',
  'MARKS_VIEW', 'MARKS_APPROVE',
  'RESULTS_VIEW', 'REPORTS_VIEW', 'REPORT_EXPORT'
);

-- SUBJECT_INCHARGE
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 4, id FROM permissions
WHERE permission_code IN (
  'ACADEMIC_YEAR_VIEW',
  'MARKS_VIEW', 'MARKS_EDIT', 'MARKS_IMPORT', 'MARKS_SUBMIT', 'MARKS_APPROVE',
  'RESULTS_VIEW', 'REPORTS_VIEW', 'REPORT_EXPORT'
);

-- FACULTY
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 5, id FROM permissions
WHERE permission_code IN (
  'STUDENT_VIEW',
  'MARKS_VIEW', 'MARKS_EDIT', 'MARKS_IMPORT', 'MARKS_SUBMIT',
  'RESULTS_VIEW', 'REPORTS_VIEW', 'REPORT_EXPORT'
);

INSERT INTO communication_settings (college_id, require_login_otp)
VALUES (1, 0)
ON DUPLICATE KEY UPDATE college_id = VALUES(college_id);

-- Seed system users (bcrypt hash for 'KleCollege@2026' — change immediately via activation/reset in live environments)
INSERT INTO users (id, college_id, username, email, phone, password_hash, full_name, designation, department, employee_code, account_status, must_change_password, created_via) VALUES
  (1, 1, 'superadmin', 'superadmin@klebelagavi.edu.in', '+919845000001', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Dr. Vishwanath Patil', 'Trust Director', 'Administration', 'KLE-EMP-001', 'active', 0, 'SEED'),
  (2, 1, 'admin', 'admin@kle.edu', '+919845000002', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Dr. Sunita Kulkarni', 'College Admin (BCA)', 'Computer Applications (BCA)', 'KLE-EMP-002', 'active', 0, 'SEED'),
  (3, 1, 'coord.bca', 'coord.bca@klebelagavi.edu.in', '+919845000003', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Prof. Rajeshwari Deshpande', 'Academic Coordinator (BCA)', 'Computer Applications', 'KLE-EMP-011', 'active', 0, 'SEED'),
  (4, 1, 'incharge.ds', 'incharge.ds@klebelagavi.edu.in', '+919845000004', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Prof. Basavaraj Angadi', 'Subject In-charge', 'Computer Applications', 'KLE-EMP-018', 'active', 0, 'SEED'),
  (5, 1, 'faculty.dsa', 'ravi.joshi@klebelagavi.edu.in', '+919845000005', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Prof. Ravi Joshi', 'Assistant Professor', 'Computer Applications', 'KLE-EMP-024', 'active', 0, 'SEED'),
  (6, 1, 'faculty.dbms', 'sneha.nadkarni@klebelagavi.edu.in', '+919845000006', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Prof. Sneha Nadkarni', 'Assistant Professor', 'Computer Applications', 'KLE-EMP-029', 'active', 0, 'SEED'),
  (7, 1, 'faculty.mba', 'kavita.hegde@klebelagavi.edu.in', '+919845000007', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Dr. Kavita Hegde', 'Associate Professor', 'Management Studies', 'KLE-EMP-035', 'active', 0, 'SEED'),
  (8, 1, 'faculty.new', 'mahesh.kamat@klebelagavi.edu.in', '+919845000008', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Prof. Mahesh Kamat', 'Lecturer', 'Computer Applications', 'KLE-EMP-042', 'invited', 1, 'ADMIN'),
  (9, 1, 'admin.mca', 'admin.mca@kle.edu', '+919845000009', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Dr. Prakash Joshi', 'College Admin (MCA)', 'Postgraduate Studies (MCA)', 'KLE-EMP-009', 'active', 0, 'SEED'),
  (10, 1, 'admin.bba', 'admin.bba@kle.edu', '+919845000010', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Dr. Neha Kamat', 'College Admin (BBA)', 'Business Administration (BBA)', 'KLE-EMP-010', 'active', 0, 'SEED'),
  (11, 1, 'admin.mba', 'admin.mba@kle.edu', '+919845000011', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy', 'Dr. Arun Shetty', 'College Admin (MBA)', 'Management Studies (MBA)', 'KLE-EMP-012', 'active', 0, 'SEED')
ON DUPLICATE KEY UPDATE full_name = VALUES(full_name), phone = COALESCE(users.phone, VALUES(phone));

INSERT IGNORE INTO user_roles (user_id, role_id) VALUES
  (1, 1),
  (2, 2),
  (3, 3),
  (4, 4),
  (5, 5),
  (6, 5),
  (6, 4),
  (7, 5),
  (8, 5),
  (9, 2),
  (10, 2),
  (11, 2);

INSERT INTO user_data_scopes (user_id, scope_type, scope_record_id, scope_label, access_level, valid_from, valid_to, is_active) VALUES
  (2, 'course', 1, 'BCA — Bachelor of Computer Applications', 'WRITE', '2026-06-01', NULL, TRUE),
  (9, 'course', 2, 'MCA — Master of Computer Applications', 'WRITE', '2026-06-01', NULL, TRUE),
  (10, 'course', 3, 'BBA — Bachelor of Business Administration', 'WRITE', '2026-06-01', NULL, TRUE),
  (11, 'course', 4, 'MBA — Master of Business Administration', 'WRITE', '2026-06-01', NULL, TRUE),
  (3, 'course', 1, 'BCA — Bachelor of Computer Applications', 'WRITE', '2026-06-01', '2027-05-31', TRUE),
  (4, 'subject', 3, 'BCA301 — Data Structures & Algorithms', 'WRITE', '2026-06-01', '2027-05-31', TRUE),
  (4, 'subject', 7, 'MCA101 — Advanced Algorithms', 'WRITE', '2026-06-01', '2027-05-31', TRUE),
  (7, 'course', 4, 'MBA — Master of Business Administration', 'WRITE', '2026-06-01', '2027-05-31', TRUE)
ON DUPLICATE KEY UPDATE scope_label = VALUES(scope_label), access_level = VALUES(access_level), is_active = TRUE;

