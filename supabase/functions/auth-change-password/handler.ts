import { z } from 'npm:zod@3.24.2';
import { requireActive, requireUser } from '../_shared/auth.ts';
import {
  extractRequestMeta,
  recordAuditLog,
  recordLoginEvent,
} from '../_shared/log.ts';
import { dispatchEmailWithOutbox } from '../_shared/outbox.ts';
import { validatePasswordPolicy } from '../_shared/passwordPolicy.ts';
import {
  assertMethod,
  EdgeAppError,
  jsonOk,
  parseJsonBody,
} from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';
import { renderPasswordChangedEmail } from '../_shared/templates/passwordChanged.ts';

const changePwdSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(256),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});

export const handleAuthChangePassword = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const meta = extractRequestMeta(req);
    const ctx = await requireUser(req, deps.clients);
    requireActive(ctx);

    const body = await parseJsonBody(req, changePwdSchema);
    const admin = deps.clients.admin();
    const throwaway = deps.clients.throwaway();

    const { error: verifyErr } = await throwaway.auth.signInWithPassword({
      email: ctx.email,
      password: body.currentPassword,
    });
    if (verifyErr) {
      await recordLoginEvent(admin, {
        collegeId: ctx.collegeId,
        userId: ctx.userId,
        identifierAttempted: ctx.email,
        eventType: 'LOGIN_FAILURE',
        method: 'PASSWORD',
        failureReason: 'WRONG_PASSWORD',
        meta,
      });
      throw new EdgeAppError(
        400,
        'INVALID_PASSWORD',
        'Current password is incorrect.'
      );
    }

    const policy = validatePasswordPolicy({
      newPassword: body.newPassword,
      temporaryOrCurrentPassword: body.currentPassword,
      username: ctx.username,
      email: ctx.email,
    });
    if (!policy.valid) {
      throw new EdgeAppError(
        400,
        'WEAK_PASSWORD',
        policy.reason ?? 'New password does not satisfy security policy.'
      );
    }

    const { error: updateErr } = await admin.auth.admin.updateUserById(
      ctx.userId,
      { password: body.newPassword }
    );
    if (updateErr) {
      throw new EdgeAppError(
        500,
        'PASSWORD_UPDATE_FAILED',
        'Unable to update password right now.'
      );
    }

    const nowIso = deps.now().toISOString();
    await admin
      .from('profiles')
      .update({
        must_change_password: false,
        password_changed_at: nowIso,
      })
      .eq('id', ctx.userId);

    await admin.auth.admin.signOut(ctx.accessToken, 'others');

    const mail = renderPasswordChangedEmail({
      fullName: ctx.fullName,
      appPublicUrl: deps.config.appPublicUrl,
      timestampIso: nowIso,
      reason: 'changed',
    });

    await dispatchEmailWithOutbox(
      {
        config: deps.config,
        adminClient: admin,
        logger: deps.logger,
        emailDriver: deps.emailDriver,
        smsDriver: deps.smsDriver,
      },
      {
        collegeId: ctx.collegeId,
        userId: ctx.userId,
        userName: ctx.fullName,
        affectedIsCollegeAdmin: ctx.roles.includes('COLLEGE_ADMIN'),
        courseIds: ctx.courseIds,
        to: ctx.email,
        templateCode: 'password-changed',
        notificationType: 'PASSWORD_CHANGED',
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      }
    );

    await recordLoginEvent(admin, {
      collegeId: ctx.collegeId,
      userId: ctx.userId,
      identifierAttempted: ctx.email,
      eventType: 'PASSWORD_CHANGED',
      method: 'PASSWORD',
      meta,
    });

    await recordAuditLog(admin, {
      actorUserId: ctx.userId,
      actorName: ctx.fullName,
      actorRole: ctx.roles[0] ?? 'FACULTY',
      actionCode: 'PASSWORD_CHANGE',
      entityName: 'profiles',
      entityRecordId: ctx.userId,
      source: 'API',
      remarks: 'User changed password and signed out other sessions',
    });

    return jsonOk(req, deps.config, { passwordUpdated: true });
  }
);
