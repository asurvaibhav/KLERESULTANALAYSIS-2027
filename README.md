# KLE College, Belagavi — College Result Analysis System

A production academic result analysis, marks entry, verification workflow, and reporting platform for **KLE College, Belagavi**, backed directly by **Supabase** (PostgreSQL, Row Level Security, Storage, Auth, and Edge Functions).

---

## First-Time Setup Guide (Supabase-Only)

This application has **no mock mode and no demo data**. Every read and write persists directly to your Supabase project (`https://YOUR-PROJECT-REF.supabase.co`, project ref `YOUR-PROJECT-REF`).

See [`docs/SETUP.md`](docs/SETUP.md) for the complete VS Code setup guide, SQL run order table, and Edge Function deploy commands.

### 1. Configure Client Environment Variables

Copy `.env.example` to `.env` (or configure the same keys in your hosting provider's Secrets panel):

```env
VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLISHABLE_KEY
# Alternatively:
# VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
# Optional overrides:
# VITE_API_BASE_URL=https://YOUR-PROJECT-REF.supabase.co/functions/v1
# VITE_ALLOW_DIRECT_LOGIN=false
# VITE_SHOW_DIAGNOSTICS=false
```

Never place secret/service-role keys (`sb_secret_*`, `SUPABASE_SERVICE_ROLE_KEY`) in any `VITE_` variable. The build runs `scripts/check-no-secrets.mjs` to enforce this.

If `VITE_SUPABASE_URL` or the public key is missing at runtime, the app renders a full-page setup screen naming the missing variable.

### 2. Run Database SQL Scripts (in Exact Order)

Open **Supabase Dashboard -> SQL Editor** and run scripts from `/database/updated query/`:

1. `00_inspect_existing.sql` — optional read-only inspection.
2. `01_supabase_all_in_one.sql` — core schema, enums, RLS, functions, `profile-media` private bucket, and base role/permission seeds.
3. `05_fix_access.sql` — missing tables (`notification_preferences`, `import_batches`, `import_row_errors`, `marks_entry_history`, `rate_limits`), additive compatibility columns, RLS policies, sequence grants, storage policies, and transactional RPCs (`get_my_context`, `create_current_academic_year`, `save_marks_batch`, `submit_marks`, `review_submission`).
4. `04_clear_demo_data.sql` — optional cleanup (run Part A preview first; Part B requires editing `confirm_text := 'DELETE DEMO DATA'`).
5. `17_bootstrap_first_super_admin_rpc.sql` — adds the `service_role`-only atomic `bootstrap_first_super_admin` RPC used by the one-time `/setup` page.
6. `18_restrict_super_admin_create_matrix.sql` — restricts `admin_provision_user` so Super Admin can create only single-course `COLLEGE_ADMIN` accounts (College Admin creates `ACADEMIC_COORDINATOR`, `SUBJECT_INCHARGE`, and `FACULTY` inside their own course).
7. `03_bootstrap_super_admin.sql` — alternative manual SQL path to activate an existing Supabase Auth account as `SUPER_ADMIN`.

See `/database/updated query/README.md` for what each script prints.

### 3. Delete Old Demo Auth Users (Local Only)

To remove old demo accounts from Supabase Auth while preserving your real admin email (pass it via `KEEP_EMAILS`):

```bash
SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co \
SUPABASE_SECRET_KEY=<your-service-role-or-secret-key> \
KEEP_EMAILS=admin@example.edu.in \
node scripts/delete-demo-users.mjs
```

The script lists candidates, skips every email in `KEEP_EMAILS`, and requires typing `DELETE` before removing any user.

### 4. Deploy Supabase Edge Functions & Configure Email/SMS Secrets

Edge Functions live in `/supabase/functions` and cannot open outbound SMTP connections on ports 25, 465, or 587 (Gmail SMTP will not work). Use an HTTPS email API (`resend` or `brevo`) or `console` for local development only:

```bash
supabase secrets set \
  APP_ENV=production \
  APP_PUBLIC_URL=https://<your-app-domain> \
  ALLOWED_ORIGINS=https://<your-app-domain> \
  EMAIL_DRIVER=resend \
  MAIL_FROM="KLE College Results <no-reply@your-domain.edu.in>" \
  RESEND_API_KEY=<your-resend-api-key>
```

Deploy all Edge Functions with the Supabase CLI (`verify_jwt = false` is set in `config.toml`; functions validate caller JWTs directly).

SMS uses the Edge Function SMS driver; the Twilio and Supabase Phone provider settings are not used.

#### One-Time First-Run Super Admin Setup (`/setup`)

When no `SUPER_ADMIN` profile exists yet, set a long random `SETUP_CODE` secret and deploy `bootstrap-super-admin` and `public-config`:

```bash
npx supabase secrets set SETUP_CODE=<long random text>
npx supabase functions deploy public-config --no-verify-jwt
npx supabase functions deploy bootstrap-super-admin --no-verify-jwt
```

While no Super Admin exists, the login page shows a **First-time setup** link to `/setup`. Once the first Super Admin is created, `/setup` and the link disappear automatically and `bootstrap-super-admin` permanently refuses further requests. No general sign-up is enabled.

### 5. Verify with `/diagnostics`

Run the app and visit `/diagnostics`:
- When **signed out**, it verifies Environment configuration, Mode, Auth health connectivity, and Edge Function reachability (no database table queries).
- When **signed in as Super Admin or College Admin**, it runs all checks including `get_my_context` RPC, Read access across core tables, Write path roundtrip on `notification_preferences`, and Most Likely Cause summary.

---

## Screen-Action Persistence Matrix

| Screen / Route | Action | Table(s) Written | Service Method | RPC / Edge Function |
| :--- | :--- | :--- | :--- | :--- |
| `/login` | Sign in with email/username/mobile + password | `login_events` | `authService.login` | Edge `auth-login` (optional `VITE_ALLOW_DIRECT_LOGIN` email fallback) |
| `/setup` | One-time creation of the first Super Admin (closed after first use) | `profiles`, `user_roles`, `audit_logs` | `authService.bootstrapSuperAdmin` | Edge `bootstrap-super-admin` + RPC `bootstrap_first_super_admin` |
| `/login/verify` | Verify login OTP / Resend OTP | `login_events` | `authService.verifyLoginOtp`, `resendOtp` | Edge `auth-verify-otp`, `forgot-password-request` |
| `/activate` | Request OTP, verify OTP, complete activation | `profiles`, `login_events` | `authService.activateRequestOtp`, `activateVerifyOtp`, `activateComplete` | Edge `activate-request-otp`, `activate-verify-otp`, `activate-complete` |
| `/forgot-password`, `/reset-password` | Request reset OTP, verify, reset password | `profiles`, `login_events` | `authService.forgotPassword`, `verifyForgotPasswordOtp`, `resetPassword` | Edge `forgot-password-request`, `forgot-password-verify`, `forgot-password-reset` |
| `/set-password` | Mandatory initial password change | `profiles` | `authService.setInitialPassword` | Edge `auth-change-password` |
| `/profile` | Update profile details & banner position | `profiles` | `authService.updateProfile` | Direct `.from('profiles').update().select()` |
| `/profile` | Upload/remove avatar or banner image | `user_profile_media`, `profiles`, Storage `profile-media` | `profileMediaService.upload`, `remove` | Direct Storage + `.select()` checks |
| `/profile` | Change password | `profiles` | `authService.changePassword` | Edge `auth-change-password` |
| Header / Notification Modal | Mark read/unread/delete notifications & save preferences | `notifications`, `notification_preferences` | `notificationService.markRead`, `markUnread`, `markAllRead`, `markManyRead`, `deleteMany`, `savePreferences` | Direct table writes with `.select()` |
| `/masters` | Save/toggle College, Programme Level, Course, Semester, Division, Subject, Exam Type | `colleges`, `programme_levels`, `courses`, `semesters`, `divisions`, `subjects`, `exam_types` | `api.saveCollege`, `saveProgrammeLevel`, `saveCourse`, `saveSemester`, `saveDivision`, `saveSubject`, `saveExamType`, `toggleMasterStatus` | Direct writes with `.select()` zero-row check |
| `/academic-year` | Create/switch current academic year | `academic_years` | `api.createCurrentAcademicYear` | RPC `create_current_academic_year` |
| `/offerings` | Create, toggle, remove academic offerings | `academic_offerings` | `api.createOffering`, `toggleOfferingStatus`, `removeOffering` | Direct writes with `.select()` |
| `/allocations` | Assign, toggle, end faculty offering allocations | `faculty_offering_assignments` | `api.saveAllocation`, `toggleAllocationStatus`, `endAllocation` | Direct writes with `.select()` |
| `/students` | Create/edit/toggle student & enrolment | `students`, `student_enrolments` | `api.saveStudent`, `toggleStudentStatus` | Direct writes with `.select()` |
| `/students` | Bulk import Excel students | `students`, `student_enrolments`, `import_batches`, `import_row_errors` | `api.confirmStudentImport` | Direct writes with `.select()` |
| `/students` | Promote students to next semester/year | `student_enrolments` | `api.promoteStudents` | Direct writes with `.select()` |
| `/exams` | Create/edit exam, update status, save assessment config | `exams`, `assessment_configs` | `api.saveExam`, `updateExamStatus`, `saveAssessmentConfig` | Direct writes with `.select()` |
| `/marks` | Save draft marks batch | `marks_entries`, `marks_entry_history` | `api.saveMarksDraft` | RPC `save_marks_batch` |
| `/marks` | Submit marks batch for review | `marks_entries`, `marks_submissions`, `marks_entry_history` | `api.submitMarksBatch` | RPC `submit_marks` |
| `/review-queue` | Approve / return / reopen marks submission | `marks_submissions`, `marks_entries`, `marks_entry_history` | `api.reviewSubmission` | RPC `review_submission` |
| `/users` | Create invited user & send credentials (Super Admin creates `COLLEGE_ADMIN` only; College Admin creates staff in own course) | `profiles`, `user_roles`, `user_data_scopes`, `notification_logs` | `api.saveUser` | Edge `admin-create-user` |
| `/users` | Edit user profile, roles, scopes (Super Admin can manage all accounts) | `profiles`, `user_roles`, `user_data_scopes` | `api.saveUser` | Direct writes with `.select()` |
| `/users` | Resend credentials, lock/unlock, activate/deactivate | `profiles`, `notification_logs` | `api.resendCredentials`, `adminUserAction` | Edge `admin-user-action` |
| `/settings/communications` | Update email/SMS settings | `communication_settings` | `communicationService.saveSettings` | Direct upsert (`onConflict: 'college_id,setting_key'`) with `.select()` |
| `/settings/communications` | Send test email/SMS & retry delivery log | `notification_logs` | `communicationService.sendTestEmail`, `sendTestSms`, `retryLog` | Edge `send-test-message`, `retry-delivery` |
| `/audit` | Record sign-in audit export | `audit_logs` | `loginEventService.recordExport` | Direct insert |
| `/diagnostics` | Write-path roundtrip check (admin only) | `notification_preferences` | `diagnosticsService.runWriteRoundtripCheck` | Direct upsert + restore/read |

---

## Development & Verification Scripts

```bash
npm run typecheck      # tsc --noEmit
npm run lint           # tsc --noEmit
npm test               # vitest run --dir src
npm run check:ui       # verify clean UI rules
npm run check:secrets  # verify no secrets, JWTs, Twilio SIDs, or college emails in tracked files
npm run build          # check:ui && check:secrets && vite build
npm run verify         # typecheck && lint && test && build && check:secrets && check:ui
```
