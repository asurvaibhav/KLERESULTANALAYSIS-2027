# Supabase Edge Functions — KLE College Result Analysis System

This directory contains Deno TypeScript Edge Functions and shared utilities for authentication, onboarding activation via mobile OTP, self-service password reset, administrative user management, transactional messaging, outbox delivery retries, and scheduled maintenance.

Target Supabase Project Ref: `YOUR-PROJECT-REF`  
Target Project URL: `https://YOUR-PROJECT-REF.supabase.co`

---

## 1. Important Runtime Architecture & Limits

### A. Outbound SMTP Limits in Edge Functions (Gmail SMTP Will Not Work)
- **Supabase Edge Functions execute in isolated Deno runtime containers where outbound TCP connections on ports 25, 465, and 587 are blocked at the firewall level.**
- A traditional SMTP login such as **Gmail SMTP (`smtp.gmail.com:587` or `:465`) will fail immediately with connection refused or timeout errors**.
- **Solution & Drivers**:
  1. **`resend` (Recommended HTTPS API)**: Sends via `POST https://api.resend.com/emails` with HTTP Authorization header and JSON body.
  2. **`brevo` (Recommended HTTPS API)**: Sends via `POST https://api.brevo.com/v3/smtp/email` with `api-key` header and JSON body.
  3. **`smtp` (Custom Non-Blocked Ports)**: For providers supporting non-standard ports (such as Amazon SES on port **2587** or SendGrid/Mailgun on port **2525**). Includes implicit TLS, STARTTLS, connect timeout handling, and rejects blocked ports (25, 465, 587).
  4. **`console` (Development Only)**: Formats and logs masked email payloads to stdout without sending. Strictly forbidden when `APP_ENV=production`.

### B. Supabase Dashboard "Authentication > Emails > SMTP Settings"
- In the Supabase Dashboard under **Project Settings → Authentication → Emails → SMTP Settings**, you can configure custom SMTP credentials for Supabase's built-in auth system (such as Supabase default magic links or native signup confirmations).
- **Our application's transactional emails** (account creation credentials, temporary passwords, activation links, password reset OTPs, password change notices, account lock alerts, and admin test messages) **are dispatched directly by our Edge Functions** via `EMAIL_DRIVER`.
- This ensures full auditability in `notification_logs`, outbox exponential backoff retries, and Indian DLT compliance without relying on external SMTP ports.

### C. Publishable & Secret Keys + `verify_jwt = false`
- Edge Functions read `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (fallback: `SUPABASE_ANON_KEY`), and `SUPABASE_SECRET_KEY` (fallback: `SUPABASE_SERVICE_ROLE_KEY`).
- Legacy gateway JWT verification does not work with new `sb_publishable_*` and `sb_secret_*` keys. Every function is configured with `verify_jwt = false` in `supabase/config.toml` and deployed with `--no-verify-jwt`.
- Caller identity is verified inside `_shared/auth.ts` via `adminClient.auth.getUser(accessToken)` with database profile status checks and role-based permissions (`get_my_context`, `has_permission`).

---

## 2. Email & SMS Setup (Copy-Ready CLI Commands)

### A. Generate Cryptographic Secret
Before setting secrets, generate a secure 64-character hex secret for OTP and token HMAC hashing:
```bash
openssl rand -hex 32
```

### B. Configure Project Secrets (Project Ref: `YOUR-PROJECT-REF`)

#### Option 1: Using Resend (Recommended HTTPS API)
```bash
supabase secrets set --project-ref YOUR-PROJECT-REF \
  APP_PUBLIC_URL="https://results.klecollege.edu.in" \
  ALLOWED_ORIGINS="https://results.klecollege.edu.in,http://localhost:3000" \
  APP_ENV="production" \
  OTP_HMAC_SECRET="<PASTE_32_BYTE_HEX_FROM_OPENSSL>" \
  OTP_LENGTH="6" \
  OTP_TTL_MIN="10" \
  OTP_MAX_ATTEMPTS="5" \
  OTP_RESEND_COOLDOWN_SEC="60" \
  OTP_MAX_SENDS_PER_HOUR="5" \
  ACTIVATION_TTL_HOURS="72" \
  LOGIN_MAX_FAILURES="5" \
  LOGIN_LOCK_MINUTES="15" \
  EMAIL_DRIVER="resend" \
  MAIL_FROM="KLE Result Portal <onboarding@yourverifieddomain.com>" \
  MAIL_REPLY_TO="examcell@klecollege.edu.in" \
  RESEND_API_KEY="YOUR_RESEND_API_KEY" \
  SMS_DRIVER="msg91" \
  MSG91_AUTH_KEY="your_msg91_auth_key" \
  MSG91_OTP_TEMPLATE_ID="your_dlt_template_id" \
  MSG91_OTP_VAR="OTP" \
  MSG91_SENDER_ID="KLECOL" \
  DEMO_SHOW_OTP="false" \
  CRON_SECRET="<PASTE_ANOTHER_32_BYTE_HEX>"
```

#### Option 2: Using Brevo (Recommended HTTPS API)
```bash
supabase secrets set --project-ref YOUR-PROJECT-REF \
  EMAIL_DRIVER="brevo" \
  MAIL_FROM="KLE Result Portal <onboarding@yourverifieddomain.com>" \
  MAIL_REPLY_TO="examcell@klecollege.edu.in" \
  BREVO_API_KEY="xkeysib-your_brevo_api_key"
```

#### Option 3: Using Amazon SES (Custom SMTP Port 2587)
```bash
supabase secrets set --project-ref YOUR-PROJECT-REF \
  EMAIL_DRIVER="smtp" \
  MAIL_FROM="KLE Result Portal <onboarding@yourverifieddomain.com>" \
  MAIL_REPLY_TO="examcell@klecollege.edu.in" \
  SMTP_HOST="email-smtp.us-east-1.amazonaws.com" \
  SMTP_PORT="2587" \
  SMTP_SECURE="false" \
  SMTP_USER="YOUR_SMTP_USER" \
  SMTP_PASS="YOUR_SMTP_PASS" \
  SMTP_TIMEOUT_MS="10000"
```

---

## 3. Deploy All Edge Functions

Deploy all functions with `--no-verify-jwt` to project `YOUR-PROJECT-REF`:

```bash
# 1. Login and link project
supabase login
supabase link --project-ref YOUR-PROJECT-REF

# 2. Deploy all Edge Functions in one batch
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
  maintenance
do
  supabase functions deploy "$fn" --project-ref YOUR-PROJECT-REF --no-verify-jwt
done
```

### One-Time First-Run Setup (`/setup`)
Before visiting `/setup` on a fresh database (with `database/updated query/17_bootstrap_first_super_admin_rpc.sql` applied), set a long random setup code secret and deploy both `public-config` and `bootstrap-super-admin`:

```bash
npx supabase secrets set SETUP_CODE=<long random text>
npx supabase functions deploy public-config --no-verify-jwt
npx supabase functions deploy bootstrap-super-admin --no-verify-jwt
```

The `/setup` page and the login page's **First-time setup** link appear only while no `SUPER_ADMIN` profile exists. After the first Super Admin is created, both disappear automatically and `bootstrap-super-admin` permanently returns HTTP `403`.

---

## 4. Testing Communications & Curl Examples

### A. Super Admin Test Email to `admin@example.edu.in`
First sign in with Super Admin credentials to obtain an access token:

```bash
export SUPABASE_URL="https://YOUR-PROJECT-REF.supabase.co"

# 1. Login as Super Admin
LOGIN_RESP=$(curl -s -X POST "$SUPABASE_URL/functions/v1/auth-login" \
  -H "Content-Type: application/json" \
  -d '{"identifier":"superadmin@klecollege.edu.in","password":"ChangeMe@2026!"}')

ACCESS_TOKEN=$(echo $LOGIN_RESP | grep -o '"accessToken":"[^"]*' | cut -d'"' -f4)

# 2. Send real test email
curl -s -X POST "$SUPABASE_URL/functions/v1/send-test-message" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "EMAIL",
    "to": "admin@example.edu.in"
  }'

# 3. Check delivery status & masked telemetry
curl -s "$SUPABASE_URL/functions/v1/communications-status" \
  -H "Authorization: Bearer $ACCESS_TOKEN"
```

### B. Run Deno Unit Tests Locally
```bash
deno test --allow-env supabase/functions/_tests/edgeFunctions.test.ts
```

---

## 5. Troubleshooting Matrix

| Issue / Error Message | Root Cause | Fix / Corrective Action |
| :--- | :--- | :--- |
| **Connection refused / Connection timed out on port 25, 465, or 587** | Attempted to use traditional SMTP (e.g., Gmail SMTP or SES on port 587/465). Edge Functions block these ports. | Switch to `EMAIL_DRIVER=resend` or `EMAIL_DRIVER=brevo`. If using SES, set `SMTP_PORT=2587` and `EMAIL_DRIVER=smtp`. |
| **`401 UNAUTHORIZED` / `INVALID_CREDENTIALS`** | Expired access token or invalid temporary/current password. | Sign in again via `/functions/v1/auth-login` or re-request onboarding credentials. |
| **`403 FORBIDDEN` / `PERMISSION_DENIED`** | The endpoint requires `SUPER_ADMIN` (e.g. `send-test-message`) or caller lacks permission. | Verify the caller's role in `user_roles`. Only Super Admins can dispatch test communications. |
| **CORS Error in Browser** | Request origin is not listed in `ALLOWED_ORIGINS`. | Add your client origin (e.g. `http://localhost:3000` or production domain) to `ALLOWED_ORIGINS` secret and redeploy or restart function. |
| **Emails landing in SPAM / Quarantine** | Missing domain authentication (SPF, DKIM, DMARC records). | In your DNS provider (e.g., Cloudflare/GoDaddy), add the MX, TXT (SPF), and CNAME (DKIM) records supplied by Resend or Brevo for your sender domain. |
| **Resend error: `can only send to your own email address`** | Account is in Free/Sandbox mode without a verified domain. | Verify your custom domain in the Resend dashboard, or send test emails only to the email address registered with your Resend account. |
| **Brevo error: `Sender email not allowed`** | Sender email in `MAIL_FROM` is not added or verified as an authenticated sender in Brevo. | In the Brevo dashboard, add and verify your sender email under "Senders & IP". |
| **`Outbox retry: One-time credentials never stored for replay`** | Onboarding temporary passwords and live OTPs are never stored in plaintext in `notification_logs`. | Re-dispatch onboarding email via `admin-user-action` (`action: "RESEND_CREDENTIALS"`). |

---

## 6. Scheduled Cron Automation (`pg_cron` + `pg_net`)

Run this SQL once in the Supabase SQL Editor for project `YOUR-PROJECT-REF`:

```sql
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 1. Sweep outbox retries every 1 minute
SELECT cron.schedule(
  'process-outbox-every-minute',
  '* * * * *',
  $$
  SELECT net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/process-outbox',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);

-- 2. Activation expiry check hourly at :05
SELECT cron.schedule(
  'activation-expiry-hourly',
  '5 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/activation-expiry',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);

-- 3. Security logs maintenance purge daily at 02:15 UTC
SELECT cron.schedule(
  'security-maintenance-daily',
  '15 2 * * *',
  $$
  SELECT net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/maintenance',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
```
