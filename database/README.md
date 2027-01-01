# Database Setup (MySQL 8)

## Provisioning Schema and Seed Data

```bash
mysql -u root -p < database/schema.sql
mysql -u root -p < database/seed.sql
```

## Immutable Audit Log Privilege Hardening

In production, grant the API application database user `SELECT` and `INSERT` only on `audit_logs` (revoke `UPDATE` and `DELETE`) so audit records remain tamper-evident:

```sql
REVOKE UPDATE, DELETE ON college_result_analysis.audit_logs FROM 'kle_api_user'@'%';
GRANT SELECT, INSERT ON college_result_analysis.audit_logs TO 'kle_api_user'@'%';
FLUSH PRIVILEGES;
```

## Key Integrity Guarantees

- `academic_years` enforces at most one `is_current = TRUE` row per college using the generated unique index `uq_academic_years_single_current`.
- `assessment_configs` enforces `max_marks > 0` and `0 <= passing_marks <= max_marks` via `CHECK (chk_ac_marks)`.
- `marks_entries.marks_obtained` permits `NULL` so unentered marks are never defaulted to `0`.
- Reporting views (`v_subject_result_summary`, `v_exam_result_summary`, `v_division_result_summary`) exclude `withheld`, `exempt`, `not_applicable`, and `NULL` rows from `appeared_count`, returning `NULL` for `pass_pct` when `appeared_count = 0`.
