import {
  maskEmail,
  maskPhone,
  normalizeIndianPhone,
} from '@/src/lib/academic';
import { hasPermission } from '@/src/lib/permissions';
import { auditService } from '@/src/services/auditService';
import {
  coerceNumericId,
  getSingleSupabaseClient,
  invokeEdgeFunction,
  mapPostgresError,
  registerUuidMapping,
  resolveRemoteUserId,
  toRemoteId,
} from '@/src/services/supabase/supabaseClient';
import type {
  AuthUser,
  CommunicationStatusResponse,
  NotificationLogEntry,
} from '@/src/types';

export interface ChannelDispatchOutcome {
  channel: 'EMAIL' | 'SMS';
  status: 'SENT' | 'FAILED' | 'QUEUED';
  attempts: number;
  destinationMasked: string;
  error: string | null;
  logId: number;
}

export interface SessionRenderedMessage {
  logId: number;
  channel: 'EMAIL' | 'SMS';
  templateCode: string;
  destinationMasked: string;
  subject: string;
  preview: string;
  createdAt: string;
}

interface OneTimeRevealRecord {
  userId: number;
  temporaryPassword: string;
  username: string;
  createdAt: number;
  revealed: boolean;
}

// Held ONLY in memory for the current browser session (never persisted to storage)
const sessionMessages = new Map<number, SessionRenderedMessage>();
const oneTimeReveals = new Map<number, OneTimeRevealRecord>();

function mapNotificationLogRow(
  row: Record<string, unknown>,
  userNameMap?: Map<string, string>
): NotificationLogEntry {
  const rawUserId = row.user_id ? String(row.user_id) : null;
  const numericUserId = rawUserId ? registerUuidMapping(rawUserId) : null;
  const rawType = String(row.notification_type ?? row.template_code ?? 'TEST_MESSAGE');
  const normalizedType = (
    rawType === 'ONBOARDING' || rawType === 'onboarding'
      ? 'ONBOARDING_INVITE'
      : rawType
  ) as NotificationLogEntry['notificationType'];

  const rawStatus = String(row.status ?? row.delivery_status ?? 'QUEUED').toUpperCase();
  const deliveryStatus: NotificationLogEntry['deliveryStatus'] =
    rawStatus === 'SENT' ||
    rawStatus === 'QUEUED' ||
    rawStatus === 'RETRYING' ||
    rawStatus === 'FAILED'
      ? rawStatus
      : 'QUEUED';

  const rawChannel = String(row.channel ?? 'EMAIL').toUpperCase();
  const channel: NotificationLogEntry['channel'] =
    rawChannel === 'SMS' || rawChannel === 'IN_APP' ? rawChannel : 'EMAIL';

  return {
    id: coerceNumericId(row.id as number | string),
    collegeId:
      row.college_id !== null && row.college_id !== undefined
        ? coerceNumericId(row.college_id as number | string)
        : null,
    userId: numericUserId,
    userName: rawUserId ? userNameMap?.get(rawUserId) ?? null : null,
    recipientEmail: String(row.recipient ?? row.recipient_email ?? ''),
    channel,
    templateCode: row.template_code ? String(row.template_code) : null,
    notificationType: normalizedType,
    subject: String(row.subject ?? ''),
    deliveryStatus,
    attempts: Number(row.attempts ?? row.retry_count ?? 1),
    sentAt: String(row.sent_at ?? row.created_at ?? new Date().toISOString()),
    failureReason: row.error_message
      ? String(row.error_message)
      : row.failure_reason
        ? String(row.failure_reason)
        : row.last_error
          ? String(row.last_error)
          : null,
  };
}

export const communicationService = {
  getSessionMessage(logId: number): SessionRenderedMessage | null {
    return sessionMessages.get(logId) ?? null;
  },

  registerOneTimeCredentials(
    userId: number,
    credentials: { username: string; temporaryPassword: string }
  ): void {
    oneTimeReveals.set(userId, {
      userId,
      username: credentials.username,
      temporaryPassword: credentials.temporaryPassword,
      createdAt: Date.now(),
      revealed: false,
    });
  },

  canRevealOnce(userId: number): boolean {
    const rec = oneTimeReveals.get(userId);
    return Boolean(rec && !rec.revealed);
  },

  async revealOneTimeCredentials(
    userId: number,
    actor: AuthUser
  ): Promise<{ temporaryPassword: string; username: string }> {
    if (!hasPermission(actor, 'USERS_CREATE')) {
      throw new Error('FORBIDDEN: Not permitted to reveal onboarding credentials.');
    }

    const rec = oneTimeReveals.get(userId);
    if (!rec || rec.revealed) {
      throw new Error(
        'One-time credentials have already been viewed or expired. Use Resend credentials to generate a new set.'
      );
    }

    rec.revealed = true;
    oneTimeReveals.set(userId, rec);

    await auditService.log({
      actor,
      action: 'CREDENTIALS_REVEALED',
      entity: 'profiles',
      recordId: `USR-${userId}`,
      targetUserId: userId,
      before: null,
      after: { revealedOnce: true },
      source: actor.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN_OVERRIDE' : 'WEB_UI',
      remarks: `Viewed one-time onboarding credentials for user #${userId}.`,
    });

    return {
      temporaryPassword: rec.temporaryPassword,
      username: rec.username,
    };
  },

  async getStatus(currentUser: AuthUser | null): Promise<CommunicationStatusResponse> {
    if (!currentUser || !hasPermission(currentUser, 'COMMS_VIEW')) {
      throw new Error('FORBIDDEN: Communication settings permission required.');
    }

    const res = await invokeEdgeFunction<{
      email: {
        configured: boolean;
        provider: string;
        maskedSender: string | null;
        replyToMasked?: string | null;
        lastSuccessfulSendAt: string | null;
      };
      sms: {
        configured: boolean;
        provider: string;
        maskedSenderId: string | null;
        templateConfigured?: boolean;
        dltTemplateConfigured?: boolean;
        lastSuccessfulSendAt: string | null;
      };
      requireLoginOtp: boolean;
    }>('communications-status', { method: 'GET' });

    return {
      email: {
        configured: Boolean(res.email?.configured),
        provider: res.email?.provider ?? 'resend',
        senderMasked: res.email?.maskedSender ?? null,
        lastSuccessAt: res.email?.lastSuccessfulSendAt ?? null,
      },
      sms: {
        configured: Boolean(res.sms?.configured),
        provider: res.sms?.provider ?? 'msg91',
        senderIdMasked: res.sms?.maskedSenderId ?? null,
        lastSuccessAt: res.sms?.lastSuccessfulSendAt ?? null,
        dltNote:
          'Indian carrier SMS requires a TRAI DLT-registered Principal Entity, approved Sender ID, and matching template IDs in Supabase Edge Function secrets.',
      },
      security: {
        requireLoginOtp: Boolean(res.requireLoginOtp),
      },
    };
  },

  async sendTestEmail(
    to: string,
    actor: AuthUser
  ): Promise<NotificationLogEntry> {
    if (!hasPermission(actor, 'COMMS_TEST')) {
      throw new Error('FORBIDDEN: Communication test permission required.');
    }
    const trimmed = to.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      throw new Error('Enter a valid recipient email address.');
    }

    const res = await invokeEdgeFunction<ChannelDispatchOutcome>(
      'send-test-message',
      {
        method: 'POST',
        body: { channel: 'EMAIL', to: trimmed },
      }
    );

    const masked = res.destinationMasked || maskEmail(trimmed);
    const logEntry: NotificationLogEntry = {
      id: coerceNumericId(res.logId),
      collegeId: actor.collegeId,
      userId: actor.id,
      userName: actor.fullName,
      recipientEmail: masked,
      channel: 'EMAIL',
      templateCode: 'test-message',
      notificationType: 'TEST_MESSAGE',
      subject: 'KLE College Result System — Test Email',
      deliveryStatus: res.status,
      attempts: res.attempts ?? 1,
      sentAt: new Date().toISOString(),
      failureReason: res.error ?? null,
    };

    sessionMessages.set(logEntry.id, {
      logId: logEntry.id,
      channel: 'EMAIL',
      templateCode: 'test-message',
      destinationMasked: masked,
      subject: logEntry.subject,
      preview: `Test email initiated by ${actor.fullName}.`,
      createdAt: logEntry.sentAt,
    });

    return logEntry;
  },

  async sendTestSms(
    to: string,
    actor: AuthUser
  ): Promise<NotificationLogEntry> {
    if (!hasPermission(actor, 'COMMS_TEST')) {
      throw new Error('FORBIDDEN: Communication test permission required.');
    }
    const normalized = normalizeIndianPhone(to);
    if (!normalized) {
      throw new Error('Enter a valid 10-digit Indian mobile number (+91).');
    }

    const res = await invokeEdgeFunction<ChannelDispatchOutcome>(
      'send-test-message',
      {
        method: 'POST',
        body: { channel: 'SMS', to: normalized },
      }
    );

    const masked = res.destinationMasked || maskPhone(normalized);
    const logEntry: NotificationLogEntry = {
      id: coerceNumericId(res.logId),
      collegeId: actor.collegeId,
      userId: actor.id,
      userName: actor.fullName,
      recipientEmail: masked,
      channel: 'SMS',
      templateCode: 'test-message',
      notificationType: 'TEST_MESSAGE',
      subject: `Test SMS (${masked})`,
      deliveryStatus: res.status,
      attempts: res.attempts ?? 1,
      sentAt: new Date().toISOString(),
      failureReason: res.error ?? null,
    };

    sessionMessages.set(logEntry.id, {
      logId: logEntry.id,
      channel: 'SMS',
      templateCode: 'test-message',
      destinationMasked: masked,
      subject: logEntry.subject,
      preview: `Test SMS initiated by ${actor.fullName}.`,
      createdAt: logEntry.sentAt,
    });

    return logEntry;
  },

  async listLogs(
    filters: {
      channel?: 'EMAIL' | 'SMS' | 'IN_APP' | '';
      status?: 'SENT' | 'QUEUED' | 'RETRYING' | 'FAILED' | '';
      userId?: number | null;
      fromDate?: string;
      toDate?: string;
    },
    actor: AuthUser | null
  ): Promise<NotificationLogEntry[]> {
    if (!actor || !hasPermission(actor, 'COMMS_VIEW')) {
      throw new Error('FORBIDDEN: Communication logs permission required.');
    }

    const client = getSingleSupabaseClient();
    let query = client
      .from('notification_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (filters.channel) {
      query = query.eq('channel', filters.channel);
    }
    if (filters.status) {
      query = query.eq('status', filters.status);
    }
    if (filters.userId) {
      const remoteId = resolveRemoteUserId(filters.userId);
      if (remoteId && !/^\d+$/.test(remoteId)) {
        query = query.eq('user_id', remoteId);
      }
    }
    if (filters.fromDate) {
      query = query.gte('created_at', `${filters.fromDate}T00:00:00Z`);
    }
    if (filters.toDate) {
      query = query.lte('created_at', `${filters.toDate}T23:59:59.999Z`);
    }

    const { data, error } = await query;
    if (error) {
      throw mapPostgresError(error, 'Unable to load notification logs.');
    }

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const userUuids = Array.from(
      new Set(
        rows
          .map((r) => (r.user_id ? String(r.user_id) : ''))
          .filter((id) => Boolean(id) && !/^\d+$/.test(id))
      )
    );

    const userNameMap = new Map<string, string>();
    if (userUuids.length > 0) {
      const { data: profiles } = await client
        .from('profiles')
        .select('id, full_name')
        .in('id', userUuids);
      for (const p of profiles ?? []) {
        userNameMap.set(String(p.id), String(p.full_name ?? 'User'));
      }
    }

    return rows.map((row) => mapNotificationLogRow(row, userNameMap));
  },

  async retryLog(
    logId: number,
    actor: AuthUser
  ): Promise<NotificationLogEntry> {
    if (!hasPermission(actor, 'COMMS_RETRY')) {
      throw new Error('FORBIDDEN: Communication retry permission required.');
    }

    const remoteLogId = toRemoteId(logId) ?? String(logId);
    const res = await invokeEdgeFunction<{
      logId: number | string;
      status: 'SENT' | 'FAILED' | 'QUEUED' | 'RETRYING';
      attempts?: number;
      error?: string | null;
    }>('retry-delivery', {
      method: 'POST',
      body: { id: remoteLogId },
    });

    const client = getSingleSupabaseClient();
    const { data: updatedRow } = await client
      .from('notification_logs')
      .select('*')
      .eq('id', remoteLogId)
      .maybeSingle<Record<string, unknown>>();

    if (updatedRow) {
      return mapNotificationLogRow(updatedRow);
    }

    return {
      id: coerceNumericId(res.logId),
      userId: null,
      recipientEmail: '',
      channel: 'EMAIL',
      notificationType: 'TEST_MESSAGE',
      subject: 'Delivery retry',
      deliveryStatus: res.status,
      attempts: res.attempts ?? 1,
      sentAt: new Date().toISOString(),
      failureReason: res.error ?? null,
    };
  },

  async updateSecuritySettings(
    requireLoginOtp: boolean,
    actor: AuthUser
  ): Promise<{ requireLoginOtp: boolean }> {
    if (!hasPermission(actor, 'SECURITY_SETTINGS_EDIT')) {
      throw new Error('FORBIDDEN: Security settings permission required.');
    }

    const client = getSingleSupabaseClient();
    const collegeUuid = toRemoteId(actor.collegeId);
    if (!collegeUuid) {
      throw new Error('Unable to resolve college reference for security settings.');
    }
    const actorUuid = resolveRemoteUserId(actor.id, actor);
    const { data, error } = await client
      .from('communication_settings')
      .upsert(
        {
          college_id: collegeUuid,
          setting_key: 'require_login_otp',
          setting_value: String(requireLoginOtp),
          is_secret: false,
          updated_by: actorUuid && !/^\d+$/.test(actorUuid) ? actorUuid : null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'college_id,setting_key' }
      )
      .select();

    if (error) {
      throw mapPostgresError(error, 'Unable to update security settings.');
    }
    if (!data || data.length === 0) {
      throw new Error('You do not have access to this, or the record no longer exists');
    }

    await auditService.log({
      actor,
      action: 'SECURITY_SETTINGS_UPDATE',
      entity: 'communication_settings',
      recordId: `${collegeUuid}:require_login_otp`,
      before: null,
      after: { requireLoginOtp },
      source: actor.roles.includes('SUPER_ADMIN') ? 'SUPER_ADMIN_OVERRIDE' : 'WEB_UI',
      remarks: `${requireLoginOtp ? 'Enabled' : 'Disabled'} mandatory one-time code at sign-in.`,
    });

    return { requireLoginOtp };
  },
};
