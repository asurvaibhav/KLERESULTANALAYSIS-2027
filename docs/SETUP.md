# KLE College Result Analysis System — Local Setup Guide

This guide walks through setting up, verifying, and deploying the application from VS Code.

## 1. Prerequisites

- Node.js 20+ and npm (use `package-lock.json` / `npm install`)
- Git
- Supabase project (for PostgreSQL, Auth, Storage, and Edge Functions)
- Supabase CLI (only needed when deploying Edge Functions)
- Optional: Gmail App Password for the local Express faculty-invite email route (`/api/email/faculty-invite`)

## 2. Clone and Install (VS Code)

1. Open a terminal in VS Code.
2. Clone the repository and open the folder:
   ```bash
   git clone <YOUR_REPO_URL>
   cd <REPO_FOLDER>
   code .
   ```
3. Install dependencies:
   ```bash
   npm install
   ```

## 3. Configure Environment Files

Copy the example templates and fill in real values locally. Never commit `.env` or `supabase/functions/.env`.

```bash
cp .env.example .env
cp supabase/functions/.env.example supabase/functions/.env
```

- In `.env`, set:
  - `VITE_SUPABASE_URL` (`https://YOUR-PROJECT-REF.supabase.co`)
  - `VITE_SUPABASE_ANON_KEY` (your publishable/anon key, never a service role key)
  - `VITE_ALLOW_DIRECT_LOGIN=false` (recommended)
  - `APP_PUBLIC_URL` (for example `http://localhost:3000` in dev)
  - Optional Express email settings: `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_REPLY_TO`
- In `supabase/functions/.env`, set:
  - `SUPABASE_URL`
  - `SUPABASE_SERVICE_ROLE_KEY` (server-only)
  - `SETUP_CODE` (one-time secret used by `/setup` to create the first Super Admin)
  - `SMS_DRIVER=demo` and `DEMO_SHOW_OTP=true` (development demo OTP mode; no Twilio or DLT required)
  - `APP_ENV=development` (never enable `DEMO_SHOW_OTP` in production)

## 4. Run the App Locally

```bash
npm run dev
```

Open `http://localhost:3000`. The Express server mounts Vite middleware on port 3000 and serves `/api/email/*`.

## 5. Run Verification Checks

```bash
npm run verify
```

This runs, in order:
1. `npm run typecheck` (`tsc --noEmit`)
2. `npm run lint` (`tsc --noEmit`)
3. `npm test` (`vitest run --dir src`)
4. `npm run build` (`check:ui`, `check:secrets`, `vite build`)
5. `npm run check:secrets`
6. `npm run check:ui`

Note: `/legacy-mysql` is archived and excluded from `tsconfig.json`, tests, build, and checks.

## 6. Database SQL Run Order (`database/updated query/`)

Run scripts in Supabase Dashboard -> SQL Editor. On a fresh database, follow the **Clean Rebuild** order (`10` through `18`). Older/utility scripts are also listed for reference.

| File | Purpose | Safe to Re-run | Dangerous |
| :--- | :--- | :--- | :--- |
| `00_inspect_existing.sql` | Read-only inspection of tables, policies, grants, and functions | Yes | No |
| `01_supabase_all_in_one.sql` | Legacy monolithic schema + seed setup | Partially | Yes (legacy full setup; do not mix with `10_clean_rebuild.sql`) |
| `03_bootstrap_super_admin.sql` | Legacy Super Admin bootstrap helper | Yes | No |
| `04_clear_demo_data.sql` | Deletes demo/sample records from tables | No | **Yes (deletes data)** |
| `05_fix_access.sql` | Legacy access/grant patch | Yes | No |
| `10_clean_rebuild.sql` | Part A (optional destructive reset) and Part B (creates schema, tables, RLS, seeds) | Part B: Yes; Part A: No | **Yes (Part A drops schema objects and deletes data)** |
| `11_bootstrap_super_admin.sql` | Manual SQL alternative to promote an existing Auth user to `SUPER_ADMIN` | Yes | No |
| `13_add_missing_functions.sql` | Adds RPC helper functions (`admin_provision_user`, `admin_set_user_status`, etc.) | Yes | No |
| `14_triggers_and_integrity.sql` | Adds audit and data integrity triggers | Yes | No |
| `15_lock_down_and_scope.sql` | Locks down grants, tightens RLS, and scopes access | Yes | No |
| `16_verify_security.sql` | Read-only security verification checks | Yes | No |
| `17_bootstrap_first_super_admin_rpc.sql` | Adds `bootstrap_first_super_admin` RPC used by `/setup` | Yes | No |
| `18_restrict_super_admin_create_matrix.sql` | Updates `admin_provision_user` so `SUPER_ADMIN` creates only `COLLEGE_ADMIN` (1 course) and `COLLEGE_ADMIN` creates only `ACADEMIC_COORDINATOR`, `SUBJECT_INCHARGE`, `FACULTY` in own courses | Yes | No |
| `19_add_attendance_enum_values.sql` | Adds `not_eligible` and `malpractice` to `attendance_status_enum` and `NOT_ELIGIBLE`, `MALPRACTICE`, `NOT_APPLICABLE` to `result_status_enum` (**must run ALONE first**) | Yes | No |
| `20_result_schema_and_staging.sql` | Creates `result_rules`, `specialisations`, `specialisation_electives`, `subject_aliases`, staging columns, `marks_import_rows`, and permissions `MARKS_IMPORT_APPROVE`, `MARKS_IMPORT`, `RESULTS_VIEW` | Yes | No |
| `21_result_calculation_and_import.sql` | Adds calculation helpers, views (`security_invoker = true`), analytics RPCs (`get_exam_sheet`, `get_exam_summary`, `get_subject_exam_summary`, `get_at_risk_students`, `get_student_progress`, `get_division_comparison`), and staging/preview/commit RPCs | Yes | No |
| `22_update_triggers_and_submit.sql` | Updates marks validation trigger, assessment config trigger, and `submit_marks` | Yes | No |
| `23_verify_results.sql` | 27-check rollback self-test suite for result calculations and import logic | Yes | No |

### Recommended Fresh Database Order

1. `10_clean_rebuild.sql` (run Part B only unless intentionally resetting)
2. `13_add_missing_functions.sql`
3. `14_triggers_and_integrity.sql`
4. `15_lock_down_and_scope.sql`
5. `17_bootstrap_first_super_admin_rpc.sql`
6. `18_restrict_super_admin_create_matrix.sql`
7. `19_add_attendance_enum_values.sql` (**run alone and commit first** — PostgreSQL requires new enum values to be committed before use)
8. `20_result_schema_and_staging.sql`
9. `21_result_calculation_and_import.sql`
10. `22_update_triggers_and_submit.sql`
11. `23_verify_results.sql` (verify all 27 rollback checks pass)
12. `16_verify_security.sql` (verify 0 security findings)

On an already running database built with `10` through `18`, run `19_add_attendance_enum_values.sql` alone first, then `20` through `23`, and finally `16_verify_security.sql`.

## 7. Deploy Supabase Edge Functions

Log in and link your project once:

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
```

Set Edge Function secrets (do not pass `SUPABASE_SERVICE_ROLE_KEY` manually if Supabase provides it automatically; verify in Dashboard -> Edge Functions -> Secrets):

```bash
npx supabase secrets set --env-file supabase/functions/.env
```

All 21 functions use `verify_jwt = false` in `supabase/config.toml` and validate auth internally where required. Deploy all functions:

```bash
for fn in \
  public-config \
  bootstrap-super-admin \
  auth-login \
  auth-logout \
  auth-change-password \
  activate-request-otp \
  activate-verify-otp \
  activate-complete \
  forgot-password-request \
  forgot-password-verify \
  forgot-password-reset \
  admin-create-user \
  admin-user-action \
  communications-status \
  send-test-message \
  retry-delivery \
  process-outbox \
  activation-expiry \
  maintenance \
  marks-import-validate \
  marks-import-commit
do
  npx supabase functions deploy "$fn" --no-verify-jwt
done
```

For PowerShell on Windows:

```powershell
$fns = @(
  "public-config", "bootstrap-super-admin", "auth-login", "auth-logout",
  "auth-change-password", "activate-request-otp", "activate-verify-otp",
  "activate-complete", "forgot-password-request", "forgot-password-verify",
  "forgot-password-reset", "admin-create-user", "admin-user-action",
  "communications-status", "send-test-message", "retry-delivery",
  "process-outbox", "activation-expiry", "maintenance",
  "marks-import-validate", "marks-import-commit"
)
foreach ($fn in $fns) {
  npx supabase functions deploy $fn --no-verify-jwt
}
```

## 8. Create the First Super Admin

Use one of these two methods (only works when no `SUPER_ADMIN` exists yet for `/setup`):

### Option A: One-Time `/setup` Page (Recommended)
1. Ensure `17_bootstrap_first_super_admin_rpc.sql` has been run and `SETUP_CODE` is set in Edge Function secrets.
2. Deploy `public-config` and `bootstrap-super-admin`.
3. Open `http://localhost:3000/#/setup`.
4. Enter the `SETUP_CODE`, full name, email, mobile number (`+91` + 10 digits), and password.
5. After success, sign in at `/#/login`. `/setup` automatically disables itself once a `SUPER_ADMIN` exists.

### Option B: Manual SQL (`11_bootstrap_super_admin.sql`)
1. In Supabase Dashboard -> Authentication -> Users, add the user with **Auto Confirm User** checked.
2. Edit `v_email` and `v_full_name` in `database/updated query/11_bootstrap_super_admin.sql` (and the verification `WHERE` clause at the bottom).
3. Run the script in SQL Editor.

## 9. User Creation Rules

- **Super Admin** can create only **College Admin** accounts (each assigned to exactly one course). Super Admin still retains view, edit, deactivate, unlock, resend credentials, and reactivate (for previously activated accounts) actions on every account.
- **College Admin** can create only **Academic Coordinator**, **Subject In-charge**, and **Faculty** accounts inside their own course.
- **OTP mode**: Activation uses the Edge Function demo OTP mode (`SMS_DRIVER=demo`, `DEMO_SHOW_OTP=true` in development). The app does not use Supabase Phone Auth or Twilio.
- **Private sample files**: Real college mark sheets belong in `samples/private/`, which is git-ignored except for its `README.md`.
