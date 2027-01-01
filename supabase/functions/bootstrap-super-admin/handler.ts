import { z } from 'npm:zod@3.24.2';
import { timingSafeEqualStrings } from '../_shared/crypto.ts';
import { extractRequestMeta, recordAuditLog } from '../_shared/log.ts';
import { normalizeIndianPhone } from '../_shared/phone.ts';
import { consumeRateLimit } from '../_shared/rateLimit.ts';
import {
  assertMethod,
  EdgeAppError,
  ensureMinElapsed,
  jsonOk,
  parseJsonBody,
} from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';

const SETUP_FORBIDDEN_MESSAGE = 'Setup is not available.';
const SETUP_RATE_LIMIT_MAX = 5;
const SETUP_RATE_LIMIT_WINDOW_SECONDS = 3600;

const bootstrapSchema = z.object({
  setupCode: z.string().trim().min(1, 'Setup code is required.').max(256),
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(160, 'Full name must be 160 characters or fewer.'),
  email: z
    .string()
    .trim()
    .email('Valid institutional email is required.')
    .max(160, 'Email must be 160 characters or fewer.'),
  phone: z
    .string()
    .trim()
    .min(10, 'Valid 10-digit Indian mobile number is required.')
    .max(25, 'Mobile number is too long.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password must be 128 characters or fewer.')
    .refine((p) => /[A-Z]/.test(p), 'Password must contain at least one uppercase letter.')
    .refine((p) => /[a-z]/.test(p), 'Password must contain at least one lowercase letter.')
    .refine((p) => /\d/.test(p), 'Password must contain at least one number.')
    .refine(
      (p) => /[^A-Za-z0-9]/.test(p),
      'Password must contain at least one special character.'
    ),
});

interface BootstrapRpcRow {
  user_id?: string;
  college_id?: string | number | null;
  username?: string;
}

function buildUsernameBase(email: string): string {
  const local = email.split('@')[0] ?? 'superadmin';
  const cleaned = local.toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return (cleaned || 'superadmin').slice(0, 70);
}

export const handleBootstrapSuperAdmin = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    const startedAt = Date.now();
    assertMethod(req, ['POST']);

    const admin = deps.clients.admin();
    const meta = extractRequestMeta(req);
    const rateBucket = `bootstrap-super-admin:${meta.ipAddress ?? 'unknown'}`;

    // 1. Rate limit first (5 attempts per hour per IP); refuse with generic 403
    let rateResult;
    try {
      rateResult = await consumeRateLimit(
        admin,
        rateBucket,
        SETUP_RATE_LIMIT_MAX,
        SETUP_RATE_LIMIT_WINDOW_SECONDS
      );
    } catch {
      await ensureMinElapsed(startedAt, 150);
      throw new EdgeAppError(403, 'SETUP_FORBIDDEN', SETUP_FORBIDDEN_MESSAGE);
    }

    if (!rateResult.allowed) {
      await ensureMinElapsed(startedAt, 150);
      throw new EdgeAppError(403, 'SETUP_FORBIDDEN', SETUP_FORBIDDEN_MESSAGE);
    }

    // 2. Validate request body with Zod
    const body = await parseJsonBody(req, bootstrapSchema);
    const normalizedPhone = normalizeIndianPhone(body.phone);
    if (!normalizedPhone) {
      throw new EdgeAppError(
        400,
        'VALIDATION_ERROR',
        'Valid 10-digit Indian mobile number (+91XXXXXXXXXX) is required.'
      );
    }

    // 3. Check SETUP_CODE secret using constant-time comparison
    const expectedCode = deps.config.setupCode;
    if (!expectedCode || !timingSafeEqualStrings(body.setupCode, expectedCode)) {
      await ensureMinElapsed(startedAt, 150);
      throw new EdgeAppError(403, 'SETUP_FORBIDDEN', SETUP_FORBIDDEN_MESSAGE);
    }

    // 4. Refuse if ANY profile already holds the SUPER_ADMIN role
    const { data: existingSuperRows, error: checkErr } = await admin
      .from('user_roles')
      .select('user_id')
      .eq('role_code', 'SUPER_ADMIN')
      .limit(1);

    if (checkErr || (Array.isArray(existingSuperRows) && existingSuperRows.length > 0)) {
      await ensureMinElapsed(startedAt, 150);
      throw new EdgeAppError(403, 'SETUP_FORBIDDEN', SETUP_FORBIDDEN_MESSAGE);
    }

    const emailLower = body.email.trim().toLowerCase();
    const usernameBase = buildUsernameBase(emailLower);

    // 5. Create auth user via admin API (email pre-confirmed)
    const { data: authCreated, error: authErr } = await admin.auth.admin.createUser({
      email: emailLower,
      password: body.password,
      email_confirm: true,
      user_metadata: {
        full_name: body.fullName,
        username: usernameBase,
      },
    });

    if (authErr || !authCreated?.user?.id) {
      await ensureMinElapsed(startedAt, 150);
      throw new EdgeAppError(
        409,
        'USER_CREATE_FAILED',
        'Unable to create account. The email may already be registered.'
      );
    }

    const createdUserId = authCreated.user.id;

    // 6. Atomically insert profile, SUPER_ADMIN role, and college link in ONE DB transaction
    const { data: rpcData, error: rpcErr } = await admin.rpc<
      BootstrapRpcRow | BootstrapRpcRow[]
    >('bootstrap_first_super_admin', {
      p_user_id: createdUserId,
      p_username: usernameBase,
      p_email: emailLower,
      p_phone: normalizedPhone,
      p_full_name: body.fullName,
    });

    if (rpcErr) {
      // Roll back the auth user if profile/role/college insert fails
      await admin.auth.admin.deleteUser(createdUserId).catch(() => null);
      const errMsg = String(rpcErr.message ?? '').toLowerCase();
      if (errMsg.includes('setup is not available')) {
        await ensureMinElapsed(startedAt, 150);
        throw new EdgeAppError(403, 'SETUP_FORBIDDEN', SETUP_FORBIDDEN_MESSAGE);
      }
      throw new EdgeAppError(
        409,
        'BOOTSTRAP_FAILED',
        'Unable to complete first-run setup.'
      );
    }

    const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    const assignedUsername = row?.username ?? usernameBase;
    const assignedCollegeId = row?.college_id ?? null;

    // 7. Record audit event (never log setupCode or password)
    await recordAuditLog(admin, {
      actorUserId: createdUserId,
      actorName: body.fullName,
      actorRole: 'SUPER_ADMIN',
      actionCode: 'SUPER_ADMIN_BOOTSTRAP',
      entityName: 'profiles',
      entityRecordId: createdUserId,
      newValueSnapshot: {
        username: assignedUsername,
        email: emailLower,
        collegeId: assignedCollegeId,
        role: 'SUPER_ADMIN',
        accountStatus: 'active',
        createdVia: 'SEED',
      },
      source: 'API',
      remarks: 'Created initial Super Admin account via one-time first-run setup',
    });

    // 8. Return success without issuing any session tokens
    return jsonOk(
      req,
      deps.config,
      {
        created: true,
        user: {
          id: createdUserId,
          username: assignedUsername,
          email: emailLower,
          fullName: body.fullName,
        },
      },
      201
    );
  }
);
