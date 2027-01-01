import { AppError } from '../../utils/response.js';
import {
  getManagedUserIdsDb,
  type FreshPrincipal,
} from '../../middleware/courseScope.js';
import { getEmailChannelStatus } from './email.service.js';
import { outboxService } from './outbox.service.js';
import { communicationsRepository } from './repository.js';
import { getSmsChannelStatus, normalizeE164Phone } from './sms.service.js';
import {
  renderTestMessageEmail,
  renderTestMessageSms,
} from './templates/test-message.js';
import type { ListCommunicationLogsQuery } from './schema.js';

export const communicationsService = {
  async getSettings(collegeId: number) {
    const [lastEmailSentAt, lastSmsSentAt, requireLoginOtp] = await Promise.all([
      communicationsRepository.getLastSuccessfulSent(collegeId, 'EMAIL'),
      communicationsRepository.getLastSuccessfulSent(collegeId, 'SMS'),
      communicationsRepository.getSecuritySettings(collegeId),
    ]);

    const emailStatus = getEmailChannelStatus();
    const smsStatus = getSmsChannelStatus();

    return {
      email: {
        configured: emailStatus.configured,
        provider: emailStatus.providerName,
        senderMasked: emailStatus.senderMasked,
        lastSuccessAt: lastEmailSentAt,
      },
      sms: {
        configured: smsStatus.configured,
        provider: smsStatus.providerName,
        senderIdMasked: smsStatus.senderMasked,
        lastSuccessAt: lastSmsSentAt,
        dltNote:
          'Indian carrier SMS requires a TRAI DLT-registered Principal Entity, approved Sender ID, and matching template IDs in server environment variables.',
      },
      security: {
        requireLoginOtp,
      },
    };
  },

  async sendTestEmail(params: {
    collegeId: number;
    actorUserId: number;
    actorName: string;
    to: string;
  }) {
    const rendered = renderTestMessageEmail({
      senderName: params.actorName,
      sentAtIso: new Date().toISOString(),
    });
    const outcome = await outboxService.sendEmailWithOutbox({
      collegeId: params.collegeId,
      userId: params.actorUserId,
      userName: params.actorName,
      to: params.to,
      templateCode: 'test-message',
      notificationType: 'TEST_MESSAGE',
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });
    return outcome;
  },

  async sendTestSms(params: {
    collegeId: number;
    actorUserId: number;
    actorName: string;
    to: string;
  }) {
    const normalized = normalizeE164Phone(params.to);
    if (!normalized) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Enter a valid 10-digit Indian mobile number (+91) or E.164 number.'
      );
    }
    const text = renderTestMessageSms({ sentAtIso: new Date().toISOString() });
    return outboxService.sendSmsWithOutbox({
      collegeId: params.collegeId,
      userId: params.actorUserId,
      userName: params.actorName,
      to: normalized,
      templateCode: 'test-message',
      notificationType: 'TEST_MESSAGE',
      variables: { timestamp: new Date().toISOString() },
      text,
    });
  },

  async listLogs(params: {
    principal: FreshPrincipal;
    query: ListCommunicationLogsQuery;
  }) {
    const isSuperAdmin = params.principal.roles.includes('SUPER_ADMIN');
    const allowedUserIds = isSuperAdmin
      ? null
      : await getManagedUserIdsDb(params.principal);
    if (allowedUserIds !== null && allowedUserIds.length === 0) {
      return [];
    }
    if (
      params.query.userId &&
      allowedUserIds !== null &&
      !allowedUserIds.includes(params.query.userId)
    ) {
      return [];
    }
    return communicationsRepository.listLogs({
      collegeId: params.principal.collegeId,
      isSuperAdmin,
      allowedUserIds,
      channel: params.query.channel,
      status: params.query.status,
      userId: params.query.userId,
      fromDate: params.query.fromDate,
      toDate: params.query.toDate,
    });
  },

  async retryLog(logId: number, principal: FreshPrincipal) {
    const existing = await communicationsRepository.findLogById(logId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Communication log entry not found.');
    }
    if (!principal.roles.includes('SUPER_ADMIN')) {
      const allowedUserIds = await getManagedUserIdsDb(principal);
      if (
        !existing.userId ||
        !allowedUserIds ||
        !allowedUserIds.includes(existing.userId)
      ) {
        throw new AppError(404, 'NOT_FOUND', 'Communication log entry not found.');
      }
    }
    const res = await outboxService.retryLog(logId);
    if (!res) {
      throw new AppError(404, 'NOT_FOUND', 'Communication log entry not found.');
    }
    return res;
  },

  async updateSecuritySettings(params: {
    collegeId: number;
    requireLoginOtp: boolean;
    updatedBy: number;
  }) {
    const saved = await communicationsRepository.upsertSecuritySettings(
      params.collegeId,
      params.requireLoginOtp,
      params.updatedBy
    );
    return { requireLoginOtp: saved };
  },
};
