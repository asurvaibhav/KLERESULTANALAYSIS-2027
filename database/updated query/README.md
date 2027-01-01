# Supabase Database Migrations — KLE College Result Analysis System

This directory contains the production-grade, additive-only SQL migration scripts designed specifically for the Supabase PostgreSQL platform (Project Ref: `YOUR-PROJECT-REF`).

---

## Current Clean Rebuild Path (Empty Legacy Database)

Use these scripts when replacing an empty legacy MySQL-style schema (`faculty_profiles`, `user_profile_media`, `scope_record_id`, etc.) with the unified UUID schema:

| File | Type | Purpose |
| :--- | :--- | :--- |
| `10_clean_rebuild.sql` | **Guarded Clean Rebuild** | **Part A** (read-only) uses exact `SELECT count(*)` per table and prints reference tables to drop/re-seed, protected tables, and `safe_to_rebuild` (`yes`/`no`). **Part B** (single transaction, guarded by `confirm_text := ''` requiring `'REBUILD EMPTY DATABASE'` and `allow_non_empty := false`) allows leftover reference tables (and `subjects` only when zero dependent rows exist), aborts if any protected table has rows, and rebuilds 34 UUID tables, 20 enums, 18 functions/RPCs, 1 `security_invoker` view, RLS policies, explicit GRANTs (nothing to `anon`), private `profile-media` and `import-reports` buckets, and complete reference seeds (zero demo students/marks/users). |
| `11_bootstrap_super_admin.sql` | **Idempotent Super Admin Bootstrap** | Locates the configured admin email in `auth.users`, upserts active `profiles` row (`created_via = 'SEED'`, `must_change_password = false`), assigns `SUPER_ADMIN`, removes narrow scopes, and prints verification `SELECT` (profile, roles, permission count). |
| `17_bootstrap_first_super_admin_rpc.sql` | **Idempotent RPC** | Adds the `service_role`-only `bootstrap_first_super_admin` RPC used by `/setup`. |
| `18_restrict_super_admin_create_matrix.sql` | **Idempotent RPC Update** | Re-creates `admin_provision_user` so `SUPER_ADMIN` creates only single-course `COLLEGE_ADMIN` accounts, while `COLLEGE_ADMIN` creates only `ACADEMIC_COORDINATOR`, `SUBJECT_INCHARGE`, and `FACULTY` inside their own course. |

### Clean Rebuild Run Order
1. In **Supabase Dashboard -> Authentication -> Users**, create your admin email (e.g., `admin@example.edu.in`) with **Auto Confirm User** checked.
2. Run **Part A** of `10_clean_rebuild.sql` (read-only): check A1 (reference tables to drop & re-seed), A2 (protected tables), and A3 (`safe_to_rebuild` must be `yes`).
3. In **Part B** of `10_clean_rebuild.sql`, set `confirm_text := 'REBUILD EMPTY DATABASE'` (keep `allow_non_empty := false`) and run (single transaction).
4. Run `11_bootstrap_super_admin.sql` (after setting `v_email` to your real Auth email).
5. Run `17_bootstrap_first_super_admin_rpc.sql` and `18_restrict_super_admin_create_matrix.sql`.

---

## Previous Migration Files (Historical Reference)

| File | Type | Purpose |
| :--- | :--- | :--- |
| `00_inspect_existing.sql` | Read-Only | Inspects current database schema, tables, columns, constraints, foreign keys, indexes, enums, triggers, and functions. |
| `01_supabase_all_in_one.sql` | Legacy Migration | Older additive migration superseded by `10_clean_rebuild.sql` for empty legacy rebuilds. |
| `05_fix_access.sql` | Legacy Patch | Older access/RPC patch folded into `10_clean_rebuild.sql`. |
| `04_clear_demo_data.sql` | Cleanup Utility | Part A read-only row count preview; Part B guarded wipe (`confirm_text := ''`, must be set to `'DELETE DEMO DATA'`) emptying 17 demo/business tables while preserving reference/auth/audit tables; Part C verification counts. |
| `03_bootstrap_super_admin.sql` | Legacy Setup Utility | Superseded by `11_bootstrap_super_admin.sql`. |

> `02_optional_demo_data.sql` has been removed. All application data must be created through the UI and persisted directly in Supabase.

---

## Legacy Execution Order (Only If Keeping Existing Additive Schema)

Follow these exact steps in your **Supabase Dashboard -> SQL Editor**:

### Step 1: Run `00_inspect_existing.sql` (Optional, Read-Only)
- Paste the contents of `00_inspect_existing.sql` and click **Run**.
- **What it prints**: Table names, row count estimates, column types, existing RLS status, and registered enums. Makes zero modifications.

### Step 2: Run `01_supabase_all_in_one.sql` (Required)
- Paste the contents of `01_supabase_all_in_one.sql` and click **Run**.
- **What it prints**: `NOTICE` lines confirming pre-existing constraints/enums were preserved, followed by the 5-part Verification Report (table list with `rls_enabled = true`, policy counts, enum values, `profile-media` private storage bucket configuration, and seed counts for roles/permissions/mappings).

### Step 3: Run `05_fix_access.sql` (Required)
- Paste the contents of `05_fix_access.sql` and click **Run**.
- **What it prints**: Verification notices confirming missing tables/columns, RLS policies, sequence grants, storage bucket policies, and RPC functions (`get_my_context`, `create_current_academic_year`, `save_marks_batch`, `submit_marks`, `review_submission`) were created or updated cleanly.

### Step 4: Run `04_clear_demo_data.sql` (Only when removing previously loaded demo data)
- First run **Part A** as-is to preview row counts across the 17 business/demo tables.
- Only if you want to erase those rows, set `confirm_text := 'DELETE DEMO DATA'` in **Part B** and run inside a single transaction. User triggers are disabled during cleanup and re-enabled before commit.
- Run **Part C** to confirm zero rows remain in the cleared tables while `roles`, `permissions`, `role_permissions`, `colleges`, `profiles`, `user_roles`, and `audit_logs` remain intact.

### Step 5: Run `03_bootstrap_super_admin.sql` (Required for Sign-in)
1. In the Supabase Dashboard, go to **Authentication -> Users**.
2. Ensure your real admin user exists (e.g., `admin@example.edu.in`) with **Auto Confirm User** enabled.
3. Open `03_bootstrap_super_admin.sql` and set `v_email` to your exact Auth email.
4. Click **Run**.
5. **What it prints**: Confirmation row showing user UUID, active `profiles` row, and `SUPER_ADMIN` assignment in `user_roles`.

---

## Error Code Mappings in the Frontend

The web application maps PostgreSQL error codes to plain-language messages:
- **`42501`**: *"You do not have access to this"* (RLS policy violation or insufficient role.)
- **`23505`**: *"This record already exists."* (Unique constraint violation.)
- **`23503`**: *"This record is referenced by another record or references a missing item."*
- **`23514`**: *"The submitted value violates a validation rule."*
- **`55006`**: *"These marks are locked."* (Trigger prevented editing approved marks.)
- **`55000`**: *"This academic year is read-only."* (Trigger prevented mutating records in an archived year.)
- **`42P01`**: *"A required database table is missing. Run database migrations (01_supabase_all_in_one.sql and 05_fix_access.sql)."*
- **Zero rows returned from `.update(...).select()` / `.delete(...).select()`**: *"You do not have access to this, or the record no longer exists."*
