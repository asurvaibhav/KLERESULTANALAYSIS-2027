import { z } from 'npm:zod@3.24.2';
import { requireActive, requirePermission, requireUser } from '../_shared/auth.ts';
import { generateTemporaryPassword } from '../_shared/crypto.ts';
import {
  extractRequestMeta,
  recordAuditLog,
  recordLoginEvent,
} from '../_shared/log.ts';
import { dispatchEmailWithOutbox } from '../_shared/outbox.ts';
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

const actionSchema = z.object({
  userId: z.string().trim().min(1, 'Target userId is required.'),
  action: z.enum([
    'resend_credentials',
    'deactivate',
    'activate',
    'unlock',
    'set_roles',
    'set_courses',
    'change_course',
  ]),
  roles: z.array(z.enum(VALID_ROLES)).optional(),
  courseIds: z
    .array(z.union([z.number().int().positive(), z.string().trim().min(1)]))
    .optional(),
  courseId: z
    .union([z.number().int().positive(), z.string().trim().min(1)])
    .optional(),
});

interface TargetProfileRow {
  id: string;
  college_id: string | number | null;
  username: string;
  email: string;
  full_name: string;
  account_status: 'invited' | 'active' | 'inactive' | 'locked';
  activated_at: string | null;
}

export const handleAdminUserAction = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const meta = extractRequestMeta(req);
    const ctx = await requireUser(req, deps.clients);
    requireActive(ctx);

    const body = await parseJsonBody(req, actionSchema);
    const requiredPerm =
      body.action === 'resend_credentials' ? 'CREDENTIALS_RESEND' : 'USERS_EDIT';
    await requirePermission(ctx, requiredPerm);

    const admin = deps.clients.admin();
    const callerIsSuper = ctx.roles.includes('SUPER_ADMIN');
    const callerIsCollegeAdmin = ctx.roles.includes('COLLEGE_ADMIN');
    if (!callerIsSuper && !callerIsCollegeAdmin) {
      throw new EdgeAppError(403, 'FORBIDDEN', 'Administrator role required.');
    }

    if (body.action === 'change_course' && !callerIsSuper) {
      throw new EdgeAppError(
        403,
        'FORBIDDEN',
        'Only Super Admin may reassign a College Admin course.'
      );
    }

    if (body.action === 'deactivate' && body.userId === ctx.userId) {
      throw new EdgeAppError(
        400,
        'SELF_DEACTIVATE_BLOCKED',
        'You cannot deactivate your own active account.'
      );
    }

    const { data: target } = await admin
      .from('profiles')
      .select('id, college_id, username, email, full_name, account_status, activated_at')
      .eq('id', body.userId)
      .maybeSingle<TargetProfileRow>();

    if (!target) {
      throw new EdgeAppError(404, 'USER_NOT_FOUND', 'Target user was not found.');
    }

    const { data: targetRoleRows } = await admin
      .from('user_roles')
      .select('roles!inner(role_code)')
      .eq('user_id', target.id);
    const targetRoles = (targetRoleRows ?? [])
      .map((r) => (r as { roles?: { role_code?: string } }).roles?.role_code)
      .filter((r): r is string => Boolean(r));

    const { data: targetScopeRows } = await admin
      .from('user_data_scopes')
      .select('course_id')
      .eq('user_id', target.id)
      .eq('scope_type', 'course')
      .eq('is_active', true);
    const targetCourseIds = (targetScopeRows ?? [])
      .map((s) => s.course_id)
      .filter((cid): cid is string | number => cid !== null && cid !== undefined)
      .map(String);

    // Course-scope enforcement for College Admin
    if (!callerIsSuper) {
      if (
        targetRoles.includes('SUPER_ADMIN') ||
        targetRoles.includes('COLLEGE_ADMIN')
      ) {
        throw new EdgeAppError(
          403,
          'FORBIDDEN',
          'Only Super Admin can manage Super Admin or College Admin accounts.'
        );
      }
      const allowedSet = new Set(ctx.courseIds.map(String));
      if (
        targetCourseIds.length === 0 ||
        targetCourseIds.some((cid) => !allowedSet.has(cid))
      ) {
        throw new EdgeAppError(
          403,
          'FORBIDDEN_SCOPE',
          'This user belongs to another course. Only Super Admin can modify cross-course users.'
        );
      }
    }

    const now = deps.now();
    const nowIso = now.toISOString();
    const actorRole = ctx.roles[0] ?? 'ADMIN';

    if (body.action === 'resend_credentials') {
      const temporaryPassword = generateTemporaryPassword(12);
      const { error: pwdErr } = await admin.auth.admin.updateUserById(
        target.id,
        { password: temporaryPassword, ban_duration: 'none' }
      );
      if (pwdErr) {
        throw new EdgeAppError(
          500,
          'RESEND_FAILED',
          'Unable to issue new temporary password.'
        );
      }

      const activationExpiresAt = new Date(
        now.getTime() + deps.config.activationTtlHours * 3600_000
      ).toISOString();

      await admin
        .from('profiles')
        .update({
          account_status: 'invited',
          must_change_password: true,
          activation_expires_at: activationExpiresAt,
          activation_expiry_notified_at: null,
          failed_login_count: 0,
          locked_until: null,
        })
        .eq('id', target.id);

      // Revoke open OTP challenges & onboarding tokens
      await admin
        .from('otp_challenges')
        .update({ consumed_at: nowIso })
        .eq('user_id', target.id)
        .is('consumed_at', null);
      await admin
        .from('onboarding_tokens')
        .update({ revoked_at: nowIso })
        .eq('user_id', target.id)
        .is('used_at', null)
        .is('revoked_at', null);

      const shouldEnqueueEdgeEmail = deps.config.emailDriver !== 'console';
      let delivery = null;
      if (shouldEnqueueEdgeEmail) {
        const emailTpl = renderOnboardingEmail({
          fullName: target.full_name,
          username: target.username,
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
            collegeId: target.college_id,
            userId: target.id,
            userName: target.full_name,
            affectedIsCollegeAdmin: targetRoles.includes('COLLEGE_ADMIN'),
            courseIds: targetCourseIds,
            to: target.email,
            templateCode: 'onboarding',
            notificationType: 'ONBOARDING',
            subject: emailTpl.subject,
            html: emailTpl.html,
            text: emailTpl.text,
          }
        );
      }

      await recordAuditLog(admin, {
        actorUserId: ctx.userId,
        actorName: ctx.fullName,
        actorRole,
        actionCode: 'CREDENTIALS_RESEND',
        entityName: 'profiles',
        entityRecordId: target.id,
        source: 'API',
        remarks: shouldEnqueueEdgeEmail
          ? `Re-issued temporary password and email link for ${target.full_name}`
          : `Re-issued temporary password for ${target.full_name}; Edge email driver is console so email was not enqueued`,
      });

      await recordAuditLog(admin, {
        actorUserId: ctx.userId,
        actorName: ctx.fullName,
        actorRole,
        actionCode: 'CREDENTIALS_REVEALED',
        entityName: 'profiles',
        entityRecordId: target.id,
        source: 'API',
        remarks: 'Returned re-issued one-time credentials in response',
      });

      return jsonOk(req, deps.config, {
        action: body.action,
        userId: target.id,
        activationExpiresAt,
        emailQueued: shouldEnqueueEdgeEmail,
        delivery,
        oneTimeCredentials: {
          username: target.username,
          temporaryPassword,
        },
      });
    }

    if (body.action === 'deactivate') {
      await admin.auth.admin.updateUserById(target.id, {
        ban_duration: '876600h',
      });
      await admin
        .from('profiles')
        .update({ account_status: 'inactive' })
        .eq('id', target.id);
      await admin
        .from('onboarding_tokens')
        .update({ revoked_at: nowIso })
        .eq('user_id', target.id)
        .is('used_at', null)
        .is('revoked_at', null);

      await recordAuditLog(admin, {
        actorUserId: ctx.userId,
        actorName: ctx.fullName,
        actorRole,
        actionCode: 'USER_STATUS_CHANGE',
        entityName: 'profiles',
        entityRecordId: target.id,
        oldValueSnapshot: { accountStatus: target.account_status },
        newValueSnapshot: { accountStatus: 'inactive' },
        source: 'API',
        remarks: `Deactivated ${target.full_name}`,
      });

      return jsonOk(req, deps.config, {
        action: body.action,
        userId: target.id,
        accountStatus: 'inactive',
      });
    }

    if (body.action === 'activate') {
      if (!target.activated_at) {
        throw new EdgeAppError(
          409,
          'NOT_ACTIVATED',
          'This user has not activated yet. Use Resend credentials.'
        );
      }
      await admin.auth.admin.updateUserById(target.id, {
        ban_duration: 'none',
      });
      await admin
        .from('profiles')
        .update({
          account_status: 'active',
          failed_login_count: 0,
          locked_until: null,
        })
        .eq('id', target.id);

      await recordAuditLog(admin, {
        actorUserId: ctx.userId,
        actorName: ctx.fullName,
        actorRole,
        actionCode: 'USER_STATUS_CHANGE',
        entityName: 'profiles',
        entityRecordId: target.id,
        oldValueSnapshot: { accountStatus: target.account_status },
        newValueSnapshot: { accountStatus: 'active' },
        source: 'API',
        remarks: `Activated ${target.full_name}`,
      });

      return jsonOk(req, deps.config, {
        action: body.action,
        userId: target.id,
        accountStatus: 'active',
      });
    }

    if (body.action === 'unlock') {
      const nextStatus = target.activated_at ? 'active' : 'invited';
      await admin.auth.admin.updateUserById(target.id, {
        ban_duration: 'none',
      });
      await admin
        .from('profiles')
        .update({
          account_status: nextStatus,
          failed_login_count: 0,
          locked_until: null,
        })
        .eq('id', target.id);

      await recordLoginEvent(admin, {
        collegeId: target.college_id,
        userId: target.id,
        identifierAttempted: target.email,
        eventType: 'ACCOUNT_UNLOCKED',
        method: 'SYSTEM',
        meta,
      });

      await recordAuditLog(admin, {
        actorUserId: ctx.userId,
        actorName: ctx.fullName,
        actorRole,
        actionCode: 'USER_LOCK_RESET',
        entityName: 'profiles',
        entityRecordId: target.id,
        oldValueSnapshot: { accountStatus: target.account_status },
        newValueSnapshot: { accountStatus: nextStatus, failedLoginCount: 0 },
        source: 'API',
        remarks: `Unlocked account for ${target.full_name}`,
      });

      return jsonOk(req, deps.config, {
        action: body.action,
        userId: target.id,
        accountStatus: nextStatus,
      });
    }

    if (body.action === 'set_roles') {
      const nextRoles = body.roles ?? [];
      if (nextRoles.length === 0) {
        throw new EdgeAppError(400, 'VALIDATION_ERROR', 'At least one role is required.');
      }
      if (
        !callerIsSuper &&
        (nextRoles.includes('SUPER_ADMIN') || nextRoles.includes('COLLEGE_ADMIN'))
      ) {
        throw new EdgeAppError(
          403,
          'FORBIDDEN_ROLE',
          'College Admins cannot assign admin roles.'
        );
      }

      const { data: roleRows } = await admin
        .from('roles')
        .select('id, role_code')
        .in('role_code', nextRoles);

      await admin.from('user_roles').delete().eq('user_id', target.id);
      if (Array.isArray(roleRows) && roleRows.length > 0) {
        await admin.from('user_roles').insert(
          roleRows.map((r) => ({
            user_id: target.id,
            role_id: r.id,
          }))
        );
      }

      await recordAuditLog(admin, {
        actorUserId: ctx.userId,
        actorName: ctx.fullName,
        actorRole,
        actionCode: 'USER_UPDATE',
        entityName: 'profiles',
        entityRecordId: target.id,
        oldValueSnapshot: { roles: targetRoles },
        newValueSnapshot: { roles: nextRoles },
        source: 'API',
        remarks: `Updated roles for ${target.full_name}`,
      });

      return jsonOk(req, deps.config, {
        action: body.action,
        userId: target.id,
        roles: nextRoles,
      });
    }

    if (body.action === 'set_courses' || body.action === 'change_course') {
      const nextCourses =
        body.action === 'change_course'
          ? body.courseId !== undefined
            ? [body.courseId]
            : (body.courseIds ?? [])
          : body.courseIds ?? [];

      if (body.action === 'change_course' && nextCourses.length !== 1) {
        throw new EdgeAppError(
          422,
          'SINGLE_COURSE_REQUIRED',
          'change_course requires exactly one courseId.'
        );
      }
      if (!callerIsSuper) {
        const allowedSet = new Set(ctx.courseIds.map(String));
        if (nextCourses.some((cid) => !allowedSet.has(String(cid)))) {
          throw new EdgeAppError(
            403,
            'FORBIDDEN_SCOPE',
            'Cannot assign courses outside your administrative scope.'
          );
        }
      }

      await admin
        .from('user_data_scopes')
        .update({ is_active: false })
        .eq('user_id', target.id)
        .eq('scope_type', 'course');

      if (nextCourses.length > 0) {
        const { data: courseRows } = await admin
          .from('courses')
          .select('id, course_code, course_name')
          .in('id', nextCourses);
        const courseLabelMap = new Map<string, string>();
        for (const c of courseRows ?? []) {
          courseLabelMap.set(
            String(c.id),
            `${String(c.course_code)} — ${String(c.course_name)}`
          );
        }

        await admin.from('user_data_scopes').insert(
          nextCourses.map((cid) => ({
            user_id: target.id,
            scope_type: 'course',
            course_id: cid,
            scope_label: courseLabelMap.get(String(cid)) ?? `Course ${cid}`,
            access_level: 'WRITE',
            valid_from: nowIso.slice(0, 10),
            is_active: true,
          }))
        );
      }

      await recordAuditLog(admin, {
        actorUserId: ctx.userId,
        actorName: ctx.fullName,
        actorRole,
        actionCode: 'USER_UPDATE',
        entityName: 'profiles',
        entityRecordId: target.id,
        oldValueSnapshot: { courseIds: targetCourseIds },
        newValueSnapshot: { courseIds: nextCourses },
        source: callerIsSuper ? 'SUPER_ADMIN_OVERRIDE' : 'API',
        remarks: `Updated course scope for ${target.full_name}`,
      });

      return jsonOk(req, deps.config, {
        action: body.action,
        userId: target.id,
        courseIds: nextCourses,
      });
    }

    throw new EdgeAppError(400, 'UNSUPPORTED_ACTION', 'Unsupported user action.');
  }
);
