import { logger } from '../../utils/logger.js';
import { maskEmailAddress, sendRawEmail } from './email.service.js';
import { communicationsRepository, type DeliveryChannel } from './repository.js';
import { maskPhoneNumber, sendSms } from './sms.service.js';

export const DEFAULT_RETRY_BACKOFF_MS = [60_000, 300_000, 900_000] as const;

let retryBackoffMs: readonly number[] = DEFAULT_RETRY_BACKOFF_MS;
const activeTimers = new Map<number, NodeJS.Timeout>();
const pendingDispatchers = new Map<number, () => Promise<void>>();

export function setOutboxRetryBackoffForTest(delaysMs: readonly number[]): void {
  retryBackoffMs = delaysMs;
}

export function resetOutboxTimersForTest(): void {
  for (const t of activeTimers.values()) {
    clearTimeout(t);
  }
  activeTimers.clear();
  pendingDispatchers.clear();
  retryBackoffMs = DEFAULT_RETRY_BACKOFF_MS;
}

export function sanitizeDeliveryError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Delivery error');
  return raw
    .replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/g, '[REDACTED]')
    .replace(/\b\d{6}\b/g, '[REDACTED]')
    .slice(0, 480);
}

interface OutboxContext {
  collegeId: number | null;
  userId: number | null;
  userName?: string;
  affectedUserIsCollegeAdmin?: boolean;
  channel: DeliveryChannel;
  templateCode: string;
  notificationType: string;
  destinationMasked: string;
  subject: string;
}

async function notifyDeliveryFailed(
  logId: number,
  ctx: OutboxContext,
  reason: string
): Promise<void> {
  const recipients = await communicationsRepository.findAdminAlertRecipients(
    ctx.collegeId,
    Boolean(ctx.affectedUserIsCollegeAdmin),
    ctx.userId ?? null
  );
  const nameLabel = ctx.userName ?? ctx.destinationMasked;
  const route = ctx.userId ? `/users?highlightUserId=${ctx.userId}` : '/settings/communications';
  await communicationsRepository.insertInAppNotifications({
    userIds: recipients,
    collegeId: ctx.collegeId,
    type: 'delivery_failed',
    severity: 'error',
    title: `Credentials not delivered to ${nameLabel}`,
    description: `${ctx.channel} delivery (${ctx.templateCode}) to ${ctx.destinationMasked} failed after 3 attempts: ${reason}`,
    actorName: 'Messaging Outbox',
    actorRole: 'SYSTEM',
    entityType: ctx.userId ? 'user' : 'notification_log',
    entityId: String(ctx.userId ?? logId),
    route,
  });
}

async function runAttempt(
  logId: number,
  attemptNumber: number,
  ctx: OutboxContext,
  dispatchFn: () => Promise<void>
): Promise<{ status: 'SENT' | 'RETRYING' | 'FAILED'; error?: string }> {
  try {
    await dispatchFn();
    await communicationsRepository.markSent(logId, attemptNumber);
    pendingDispatchers.delete(logId);
    const timer = activeTimers.get(logId);
    if (timer) {
      clearTimeout(timer);
      activeTimers.delete(logId);
    }
    return { status: 'SENT' };
  } catch (err) {
    const sanitized = sanitizeDeliveryError(err);
    const maxAttempts = retryBackoffMs.length;
    if (attemptNumber < maxAttempts) {
      const delay = retryBackoffMs[attemptNumber - 1] ?? 60_000;
      const nextRetryAt = new Date(Date.now() + delay);
      await communicationsRepository.markRetrying(
        logId,
        attemptNumber,
        sanitized,
        nextRetryAt
      );
      const timer = setTimeout(() => {
        activeTimers.delete(logId);
        void runAttempt(logId, attemptNumber + 1, ctx, dispatchFn).catch(
          (retryErr: unknown) => {
            logger.error({ err: retryErr, logId }, 'Outbox retry worker failed');
          }
        );
      }, delay);
      if (typeof timer.unref === 'function') timer.unref();
      activeTimers.set(logId, timer);
      return { status: 'RETRYING', error: sanitized };
    }

    await communicationsRepository.markFailed(logId, attemptNumber, sanitized);
    pendingDispatchers.delete(logId);
    await notifyDeliveryFailed(logId, ctx, sanitized);
    return { status: 'FAILED', error: sanitized };
  }
}

export const outboxService = {
  async sendEmailWithOutbox(params: {
    collegeId: number | null;
    userId: number | null;
    userName?: string;
    affectedUserIsCollegeAdmin?: boolean;
    to: string;
    templateCode: string;
    notificationType: string;
    subject: string;
    text: string;
    html: string;
  }) {
    const destinationMasked = maskEmailAddress(params.to);
    const logId = await communicationsRepository.insertLog({
      collegeId: params.collegeId,
      userId: params.userId,
      destinationMasked,
      channel: 'EMAIL',
      templateCode: params.templateCode,
      notificationType: params.notificationType,
      subject: params.subject,
    });

    const ctx: OutboxContext = {
      collegeId: params.collegeId,
      userId: params.userId,
      userName: params.userName,
      affectedUserIsCollegeAdmin: params.affectedUserIsCollegeAdmin,
      channel: 'EMAIL',
      templateCode: params.templateCode,
      notificationType: params.notificationType,
      destinationMasked,
      subject: params.subject,
    };

    const dispatchFn = async () => {
      await sendRawEmail({
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });
    };
    pendingDispatchers.set(logId, dispatchFn);

    const outcome = await runAttempt(logId, 1, ctx, dispatchFn);
    return { logId, ...outcome };
  },

  async sendSmsWithOutbox(params: {
    collegeId: number | null;
    userId: number | null;
    userName?: string;
    affectedUserIsCollegeAdmin?: boolean;
    to: string;
    templateCode: string;
    notificationType: string;
    variables: Record<string, string | number>;
    text: string;
  }) {
    const destinationMasked = maskPhoneNumber(params.to);
    const logId = await communicationsRepository.insertLog({
      collegeId: params.collegeId,
      userId: params.userId,
      destinationMasked,
      channel: 'SMS',
      templateCode: params.templateCode,
      notificationType: params.notificationType,
      subject: `SMS (${params.templateCode}) to ${destinationMasked}`,
    });

    const ctx: OutboxContext = {
      collegeId: params.collegeId,
      userId: params.userId,
      userName: params.userName,
      affectedUserIsCollegeAdmin: params.affectedUserIsCollegeAdmin,
      channel: 'SMS',
      templateCode: params.templateCode,
      notificationType: params.notificationType,
      destinationMasked,
      subject: `SMS (${params.templateCode}) to ${destinationMasked}`,
    };

    const dispatchFn = async () => {
      await sendSms({
        to: params.to,
        templateCode: params.templateCode,
        variables: params.variables,
        text: params.text,
      });
    };
    pendingDispatchers.set(logId, dispatchFn);

    const outcome = await runAttempt(logId, 1, ctx, dispatchFn);
    return { logId, ...outcome };
  },

  async retryLog(logId: number) {
    const existing = await communicationsRepository.findLogById(logId);
    if (!existing) {
      return null;
    }

    const timer = activeTimers.get(logId);
    if (timer) {
      clearTimeout(timer);
      activeTimers.delete(logId);
    }

    const dispatcher = pendingDispatchers.get(logId);
    if (!dispatcher) {
      return { log: existing, retried: false, reason: 'Payload expired from memory; use Resend credentials on the user row.' };
    }

    const ctx: OutboxContext = {
      collegeId: existing.collegeId ?? null,
      userId: existing.userId ?? null,
      userName: existing.userName,
      channel: existing.channel,
      templateCode: existing.templateCode ?? 'unknown',
      notificationType: existing.notificationType,
      destinationMasked: existing.recipientEmail,
      subject: existing.subject,
    };

    await runAttempt(logId, Math.max(1, existing.attempts + 1), ctx, dispatcher);
    const updated = await communicationsRepository.findLogById(logId);
    return { log: updated, retried: true };
  },
};
