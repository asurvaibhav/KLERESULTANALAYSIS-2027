import { z } from 'npm:zod@3.24.2';
import { requireActive, requirePermission, requireUser } from '../_shared/auth.ts';
import { recordAuditLog } from '../_shared/log.ts';
import {
  dispatchEmailWithOutbox,
  dispatchSmsWithOutbox,
} from '../_shared/outbox.ts';
import { normalizeIndianPhone } from '../_shared/phone.ts';
import {
  assertMethod,
  EdgeAppError,
  jsonOk,
  parseJsonBody,
} from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';
import {
  renderTestMessageEmail,
  renderTestMessageSmsText,
} from '../_shared/templates/testMessage.ts';

const testMessageSchema = z.object({
  channel: z.enum(['EMAIL', 'SMS']),
  to: z.string().trim().min(1, 'Destination address or mobile is required.').max(190),
});

export const handleSendTestMessage = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const ctx = await requireUser(req, deps.clients);
    requireActive(ctx);
    if (!ctx.roles.includes('SUPER_ADMIN')) {
      throw new EdgeAppError(
        403,
        'FORBIDDEN',
        'Only Super Admin can send communication channel test messages.'
      );
    }
    await requirePermission(ctx, 'COMMS_TEST');

    const body = await parseJsonBody(req, testMessageSchema);
    const admin = deps.clients.admin();
    const nowIso = deps.now().toISOString();

    if (body.channel === 'EMAIL') {
      const emailCheck = z.string().email().safeParse(body.to);
      if (!emailCheck.success) {
        throw new EdgeAppError(400, 'VALIDATION_ERROR', 'Enter a valid recipient email.');
      }

      const tpl = renderTestMessageEmail({
        recipientEmail: emailCheck.data,
        actorName: ctx.fullName,
        timestampIso: nowIso,
      });

      const outcome = await dispatchEmailWithOutbox(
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
          to: emailCheck.data,
          templateCode: 'test-message',
          notificationType: 'TEST_MESSAGE',
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        }
      );

      await recordAuditLog(admin, {
        actorUserId: ctx.userId,
        actorName: ctx.fullName,
        actorRole: 'SUPER_ADMIN',
        actionCode: 'COMMS_TEST_EMAIL',
        entityName: 'notification_logs',
        entityRecordId: String(outcome.logId),
        source: 'API',
        remarks: `Dispatched test email (${outcome.status})`,
      });

      return jsonOk(req, deps.config, outcome);
    }

    const normalizedMobile = normalizeIndianPhone(body.to);
    if (!normalizedMobile) {
      throw new EdgeAppError(
        400,
        'VALIDATION_ERROR',
        'Enter a valid 10-digit Indian mobile number (+91).'
      );
    }

    const outcome = await dispatchSmsWithOutbox(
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
        to: normalizedMobile,
        templateCode: 'test-message',
        notificationType: 'TEST_MESSAGE',
        subject: 'SMS Channel Connectivity Test',
        text: renderTestMessageSmsText(nowIso),
      }
    );

    await recordAuditLog(admin, {
      actorUserId: ctx.userId,
      actorName: ctx.fullName,
      actorRole: 'SUPER_ADMIN',
      actionCode: 'COMMS_TEST_SMS',
      entityName: 'notification_logs',
      entityRecordId: String(outcome.logId),
      source: 'API',
      remarks: `Dispatched test SMS (${outcome.status})`,
    });

    return jsonOk(req, deps.config, outcome);
  }
);
