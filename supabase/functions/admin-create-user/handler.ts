import { z } from 'npm:zod@3.24.2';
import { requireActive, requirePermission, requireUser } from '../_shared/auth.ts';
import { generateTemporaryPassword } from '../_shared/crypto.ts';
import { recordAuditLog } from '../_shared/log.ts';
import { dispatchEmailWithOutbox } from '../_shared/outbox.ts';
import { normalizeIndianPhone } from '../_shared/phone.ts';
import {
  assertMethod,
  EdgeAppError,
  jsonOk,
  parseJsonBody,
} from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';
import { renderOnboardingEmail } from '../_shared/templates/onboarding.ts';

const VALID_ROLES = [
  'SUPER_ADMIN',
  'COLLEGE_ADMIN',
  'ACADEMIC_COORDINATOR',
  'SUBJECT_INCHARGE',
  'FACULTY',
] as const;

const SUPER_ADMIN_CREATABLE = new Set<string>(['COLLEGE_ADMIN']);

const COLLEGE_ADMIN_CREATABLE = new Set<string>([
  'ACADEMIC_COORDINATOR',
  'SUBJECT_INCHARGE',
  'FACULTY',
]);

const FORBIDDEN_ROLE_MESSAGE =
  'You do not have permission to create an account with the requested role.';

const createUserSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required.').max(160),
  email: z.string().trim().email('Valid institutional email is required.').max(160),
  phone: z.string().trim().min(10, 'Valid 10-digit Indian mobile number is required.').max(25),
  employeeCode: z.string().trim().max(40).optional().nullable(),
  designation: z.string().trim().min(2, 'Designation is required.').max(120),
  department: z.string().trim().min(2, 'Department is required.').max(120),
  roles: z.array(z.enum(VALID_ROLES)).min(1, 'Select at least one role.'),
  courseIds: z
    .array(z.union([z.number().int().positive(), z.string().trim().min(1)]))
    .default([]),
});

function buildUsernameBase(email: string): string {
  const local = email.split('@')[0] ?? 'user';
  const cleaned = local.toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return (cleaned || 'user').slice(0, 30);
}

export const handleAdminCreateUser = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const ctx = await requireUser(req, deps.clients);
    await requirePermission(ctx, 'USERS_CREATE');
    requireActive(ctx);

    const body = await parseJsonBody(req, createUserSchema);
    const normalizedPhone = normalizeIndianPhone(body.phone);
    if (!normalizedPhone) {
      throw new EdgeAppError(
        400,
        'VALIDATION_ERROR',
        'Valid 10-digit Indian mobile number (+91XXXXXXXXXX) is required.'
      );
    }

    const emailLower = body.email.trim().toLowerCase();
    const callerIsSuper = ctx.roles.includes('SUPER_ADMIN');
    const callerIsCollegeAdmin = ctx.roles.includes('COLLEGE_ADMIN');

    if (!callerIsSuper && !callerIsCollegeAdmin) {
      throw new EdgeAppError(403, 'FORBIDDEN', 'Only administrators can create user accounts.');
    }

    const uniqueRoles = Array.from(new Set(body.roles));

    // Creation matrix enforcement in code (also enforced in admin_provision_user RPC)
    if (callerIsSuper) {
      const invalidRole = uniqueRoles.find((r) => !SUPER_ADMIN_CREATABLE.has(r));
      if (invalidRole || uniqueRoles.length !== 1) {
        throw new EdgeAppError(403, 'FORBIDDEN_ROLE', FORBIDDEN_ROLE_MESSAGE);
      }
      if (body.courseIds.length !== 1) {
        throw new EdgeAppError(
          422,
          'SINGLE_COURSE_REQUIRED',
          'A College Admin must be assigned to exactly one course.'
        );
      }
    } else {
      const invalidRole = uniqueRoles.find((r) => !COLLEGE_ADMIN_CREATABLE.has(r));
      if (invalidRole) {
        throw new EdgeAppError(403, 'FORBIDDEN_ROLE', FORBIDDEN_ROLE_MESSAGE);
      }
      if (body.courseIds.length === 0) {
        throw new EdgeAppError(
          422,
          'COURSE_SCOPE_REQUIRED',
          'Select at least one course within your administrative portal.'
        );
      }
      const allowedSet = new Set(ctx.courseIds.map(String));
      const outOfScope = body.courseIds.some((cid) => !allowedSet.has(String(cid)));
      if (outOfScope) {
        throw new EdgeAppError(
          403,
          'FORBIDDEN_SCOPE',
          'You can only provision users within your assigned course.'
        );
      }
    }

    const admin = deps.clients.admin();

    // Generate a unique username base
    const base = buildUsernameBase(emailLower);
    let username = base;
    for (let suffix = 0; suffix < 10; suffix += 1) {
      const candidate = suffix === 0 ? base : `${base}${suffix + 1}`;
      const { data: existing } = await admin
        .from('profiles')
        .select('id')
        .eq('username', candidate)
        .maybeSingle();
      if (!existing) {
        username = candidate;
        break;
      }
    }

    const temporaryPassword = generateTemporaryPassword(12);
    const { data: authCreated, error: authErr } = await admin.auth.admin.createUser({
      email: emailLower,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: {
        full_name: body.fullName,
        username,
      },
    });

    if (authErr || !authCreated?.user?.id) {
      throw new EdgeAppError(
        409,
        'USER_CREATE_FAILED',
        authErr?.message ?? 'Unable to create auth user (email may already exist).'
      );
    }

    const createdUserId = authCreated.user.id;
    const now = deps.now();
    const activationExpiresAt = new Date(
      now.getTime() + deps.config.activationTtlHours * 3600_000
    ).toISOString();

    const { error: rpcErr } = await admin.rpc('admin_provision_user', {
      p_user_id: createdUserId,
      p_actor_user_id: ctx.userId,
      p_college_id: ctx.collegeId,
      p_username: username,
      p_email: emailLower,
      p_phone: normalizedPhone,
      p_full_name: body.fullName,
      p_employee_code: body.employeeCode?.trim() || null,
      p_designation: body.designation,
      p_department: body.department,
      p_roles: body.roles,
      p_course_ids: body.courseIds,
      p_activation_expires_at: activationExpiresAt,
    });

    if (rpcErr) {
      // Compensate by deleting orphaned Supabase Auth user
      await admin.auth.admin.deleteUser(createdUserId).catch(() => null);
      throw new EdgeAppError(
        422,
        'PROVISION_FAILED',
        rpcErr.message || 'Unable to provision user profile and scopes.'
      );
    }

    await admin
      .from('profiles')
      .update({
        account_status: 'invited',
        must_change_password: true,
        activation_expires_at: activationExpiresAt,
      })
      .eq('id', createdUserId);

    const shouldEnqueueEdgeEmail = deps.config.emailDriver !== 'console';
    let delivery = null;
    if (shouldEnqueueEdgeEmail) {
      const renderedEmail = renderOnboardingEmail({
        fullName: body.fullName,
        username,
        temporaryPassword,
        appPublicUrl: deps.config.appPublicUrl,
        ttlHours: deps.config.activationTtlHours,
        expiresAtIso: activationExpiresAt,
      });

      delivery = await dispatchEmailWithOutbox(
        {
          config: deps.config,
          adminClient: admin,
          logger: deps.logger,
          emailDriver: deps.emailDriver,
          smsDriver: deps.smsDriver,
        },
        {
          collegeId: ctx.collegeId,
          userId: createdUserId,
          userName: body.fullName,
          affectedIsCollegeAdmin: body.roles.includes('COLLEGE_ADMIN'),
          courseIds: body.courseIds,
          to: emailLower,
          templateCode: 'onboarding',
          notificationType: 'ONBOARDING',
          subject: renderedEmail.subject,
          html: renderedEmail.html,
          text: renderedEmail.text,
        }
      );
    }

    await recordAuditLog(admin, {
      actorUserId: ctx.userId,
      actorName: ctx.fullName,
      actorRole: ctx.roles[0] ?? 'ADMIN',
      actionCode: 'USER_CREATE',
      entityName: 'profiles',
      entityRecordId: createdUserId,
      courseId: body.courseIds.length === 1 ? body.courseIds[0] : null,
      newValueSnapshot: {
        email: emailLower,
        username,
        roles: body.roles,
        courseIds: body.courseIds,
        accountStatus: 'invited',
        emailQueued: shouldEnqueueEdgeEmail,
      },
      source: 'API',
      remarks: shouldEnqueueEdgeEmail
        ? `Provisioned user ${body.fullName} with email-only onboarding credentials`
        : `Provisioned user ${body.fullName}; Edge email driver is console so email was not enqueued`,
    });

    await recordAuditLog(admin, {
      actorUserId: ctx.userId,
      actorName: ctx.fullName,
      actorRole: ctx.roles[0] ?? 'ADMIN',
      actionCode: 'CREDENTIALS_REVEALED',
      entityName: 'profiles',
      entityRecordId: createdUserId,
      source: 'API',
      remarks: 'Returned one-time creation credentials in API response',
    });

    return jsonOk(
      req,
      deps.config,
      {
        user: {
          id: createdUserId,
          username,
          email: emailLower,
          phone: normalizedPhone,
          fullName: body.fullName,
          designation: body.designation,
          department: body.department,
          roles: body.roles,
          courseIds: body.courseIds,
          accountStatus: 'invited',
          activationExpiresAt,
        },
        emailQueued: shouldEnqueueEdgeEmail,
        delivery,
        oneTimeCredentials: {
          username,
          temporaryPassword,
        },
      },
      201
    );
  }
);
