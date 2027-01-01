import { requireActive, requirePermission, requireUser } from '../_shared/auth.ts';
import { isEmailConfigured } from '../_shared/email.ts';
import { maskConfiguredEmail } from '../_shared/env.ts';
import { assertMethod, EdgeAppError, jsonOk } from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';
import { isSmsConfigured } from '../_shared/sms.ts';

export const handleCommunicationsStatus = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['GET']);
    const ctx = await requireUser(req, deps.clients);
    requireActive(ctx);
    await requirePermission(ctx, 'COMMS_VIEW');

    const isAdmin =
      ctx.roles.includes('SUPER_ADMIN') || ctx.roles.includes('COLLEGE_ADMIN');
    if (!isAdmin) {
      throw new EdgeAppError(
        403,
        'FORBIDDEN',
        'Only administrators may view communication channel status.'
      );
    }

    const admin = deps.clients.admin();
    const { data: lastEmail } = await admin
      .from('notification_logs')
      .select('sent_at')
      .eq('channel', 'EMAIL')
      .eq('delivery_status', 'SENT')
      .order('sent_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ sent_at: string }>();

    const { data: lastSms } = await admin
      .from('notification_logs')
      .select('sent_at')
      .eq('channel', 'SMS')
      .eq('delivery_status', 'SENT')
      .order('sent_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ sent_at: string }>();

    const { data: settingsRow } = ctx.collegeId
      ? await admin
          .from('communication_settings')
          .select('setting_value')
          .eq('college_id', ctx.collegeId)
          .eq('setting_key', 'require_login_otp')
          .maybeSingle<{ setting_value: string }>()
      : { data: null };

    const senderIdMasked = deps.config.msg91SenderId
      ? `${deps.config.msg91SenderId.slice(0, 2)}***${deps.config.msg91SenderId.slice(-2)}`
      : null;

    return jsonOk(req, deps.config, {
      email: {
        configured: isEmailConfigured(deps.config),
        provider: deps.config.emailDriver,
        maskedSender: maskConfiguredEmail(deps.config.mailFrom),
        replyToMasked: deps.config.mailReplyTo
          ? maskConfiguredEmail(deps.config.mailReplyTo)
          : null,
        smtpHost: deps.config.emailDriver === 'smtp' ? deps.config.smtpHost : null,
        smtpPort: deps.config.emailDriver === 'smtp' ? deps.config.smtpPort : null,
        smtpSecure: deps.config.emailDriver === 'smtp' ? deps.config.smtpSecure : null,
        lastSuccessfulSendAt: lastEmail?.sent_at ?? null,
      },
      sms: {
        configured: isSmsConfigured(deps.config),
        provider: deps.config.smsDriver,
        maskedSenderId: senderIdMasked,
        templateConfigured:
          deps.config.smsDriver === 'demo' ||
          deps.config.smsDriver === 'console' ||
          Boolean(deps.config.msg91OtpTemplateId),
        dltTemplateConfigured: Boolean(deps.config.msg91OtpTemplateId),
        lastSuccessfulSendAt: lastSms?.sent_at ?? null,
      },
      requireLoginOtp: settingsRow?.setting_value?.trim().toLowerCase() === 'true',
      demoOtp:
        deps.config.appEnv === 'development' &&
        deps.config.demoShowOtp &&
        deps.config.smsDriver === 'demo',
    });
  }
);
