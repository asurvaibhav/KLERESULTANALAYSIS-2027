import type { DbClientLike } from './clients.ts';
import { sendEmailViaDriver, type EmailDriverImpl } from './email.ts';
import type { EdgeConfig } from './env.ts';
import { notifyAdmins, redactValue, type SafeLogger } from './log.ts';
import { maskEmail, maskPhone } from './phone.ts';
import { sendSmsViaDriver, type SmsDriverImpl } from './sms.ts';
import { renderAccountLockedEmail } from './templates/accountLocked.ts';
import { renderPasswordChangedEmail } from './templates/passwordChanged.ts';
import {
  renderTestMessageEmail,
  renderTestMessageSmsText,
} from './templates/testMessage.ts';

export const RETRY_BACKOFF_MINUTES = [1, 5, 15] as const;
export const MAX_OUTBOX_ATTEMPTS = RETRY_BACKOFF_MINUTES.length;

export function sanitizeDeliveryError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Delivery error');
  return String(redactValue(raw)).slice(0, 480);
}

export interface OutboxDeps {
  config: EdgeConfig;
  adminClient: DbClientLike;
  logger: SafeLogger;
  emailDriver?: EmailDriverImpl;
  smsDriver?: SmsDriverImpl;
}

export interface OutboxDispatchOutcome {
  logId: number | string;
  channel: 'EMAIL' | 'SMS';
  status: 'SENT' | 'RETRYING' | 'FAILED';
  attempts: number;
  destinationMasked: string;
  error?: string;
}

async function handleFailedDelivery(
  deps: OutboxDeps,
  params: {
    logId: number | string;
    collegeId: string | number | null;
    userId: string | null;
    userName?: string;
    affectedIsCollegeAdmin?: boolean;
    courseIds?: (string | number)[];
    channel: 'EMAIL' | 'SMS';
    templateCode: string;
    destinationMasked: string;
    errorText: string;
  }
): Promise<void> {
  const label = params.userName ?? params.destinationMasked;
  await notifyAdmins(deps.adminClient, {
    collegeId: params.collegeId,
    affectedUserId: params.userId,
    affectedIsCollegeAdmin: Boolean(params.affectedIsCollegeAdmin),
    courseIds: params.courseIds ?? [],
    notificationType: 'delivery_failed',
    severity: 'error',
    title: `Credentials or security alert not delivered to ${label}`,
    description: `${params.channel} delivery (${params.templateCode}) to ${params.destinationMasked} failed after ${MAX_OUTBOX_ATTEMPTS} attempts: ${params.errorText}`,
    entityType: params.userId ? 'profile' : 'notification_log',
    entityId: String(params.userId ?? params.logId),
    route: params.userId
      ? `/users?highlightUserId=${params.userId}`
      : '/settings/communications',
    actionable: true,
  });
}

export async function dispatchEmailWithOutbox(
  deps: OutboxDeps,
  params: {
    collegeId: string | number | null;
    userId: string | null;
    userName?: string;
    affectedIsCollegeAdmin?: boolean;
    courseIds?: (string | number)[];
    to: string;
    templateCode: string;
    notificationType: string;
    subject: string;
    html: string;
    text: string;
    replyTo?: string;
  }
): Promise<OutboxDispatchOutcome> {
  const masked = maskEmail(params.to);
  const { data: inserted, error: insertErr } = await deps.adminClient
    .from('notification_logs')
    .insert({
      college_id: params.collegeId,
      user_id: params.userId,
      recipient_email: masked,
      channel: 'EMAIL',
      template_code: params.templateCode,
      notification_type: params.notificationType,
      subject: params.subject.slice(0, 255),
      delivery_status: 'QUEUED',
      attempts: 0,
    })
    .select('id')
    .single<{ id: number | string }>();

  if (insertErr || !inserted) {
    throw new Error('Failed to create email notification_logs entry.');
  }

  const sendFn = deps.emailDriver ?? sendEmailViaDriver;
  try {
    await sendFn(
      deps.config,
      {
        to: params.to,
        subject: params.subject,
        html: params.html,
        text: params.text,
        replyTo: params.replyTo ?? deps.config.mailReplyTo ?? undefined,
      },
      deps.logger
    );

    await deps.adminClient
      .from('notification_logs')
      .update({
        delivery_status: 'SENT',
        attempts: 1,
        last_error: null,
        failure_reason: null,
        next_retry_at: null,
        sent_at: new Date().toISOString(),
      })
      .eq('id', inserted.id);

    return {
      logId: inserted.id,
      channel: 'EMAIL',
      status: 'SENT',
      attempts: 1,
      destinationMasked: masked,
    };
  } catch (err) {
    const sanitized = sanitizeDeliveryError(err);
    const nextRetryAt = new Date(
      Date.now() + RETRY_BACKOFF_MINUTES[0]! * 60_000
    ).toISOString();

    await deps.adminClient
      .from('notification_logs')
      .update({
        delivery_status: 'RETRYING',
        attempts: 1,
        last_error: sanitized,
        failure_reason: sanitized,
        next_retry_at: nextRetryAt,
      })
      .eq('id', inserted.id);

    deps.logger.warn('Email delivery queued for retry', {
      logId: inserted.id,
      templateCode: params.templateCode,
      to: masked,
    });

    return {
      logId: inserted.id,
      channel: 'EMAIL',
      status: 'RETRYING',
      attempts: 1,
      destinationMasked: masked,
      error: sanitized,
    };
  }
}

export async function dispatchSmsWithOutbox(
  deps: OutboxDeps,
  params: {
    collegeId: string | number | null;
    userId: string | null;
    userName?: string;
    affectedIsCollegeAdmin?: boolean;
    courseIds?: (string | number)[];
    to: string;
    otpCode?: string;
    templateCode: string;
    notificationType: string;
    subject: string;
    text: string;
  }
): Promise<OutboxDispatchOutcome> {
  const masked = maskPhone(params.to);
  const { data: inserted, error: insertErr } = await deps.adminClient
    .from('notification_logs')
    .insert({
      college_id: params.collegeId,
      user_id: params.userId,
      recipient_email: masked,
      channel: 'SMS',
      template_code: params.templateCode,
      notification_type: params.notificationType,
      subject: params.subject.slice(0, 255),
      delivery_status: 'QUEUED',
      attempts: 0,
    })
    .select('id')
    .single<{ id: number | string }>();

  if (insertErr || !inserted) {
    throw new Error('Failed to create SMS notification_logs entry.');
  }

  const sendFn = deps.smsDriver ?? sendSmsViaDriver;
  try {
    await sendFn(
      deps.config,
      {
        to: params.to,
        otpCode: params.otpCode,
        text: params.text,
        templateCode: params.templateCode,
      },
      deps.logger
    );

    await deps.adminClient
      .from('notification_logs')
      .update({
        delivery_status: 'SENT',
        attempts: 1,
        last_error: null,
        failure_reason: null,
        next_retry_at: null,
        sent_at: new Date().toISOString(),
      })
      .eq('id', inserted.id);

    return {
      logId: inserted.id,
      channel: 'SMS',
      status: 'SENT',
      attempts: 1,
      destinationMasked: masked,
    };
  } catch (err) {
    const sanitized = sanitizeDeliveryError(err);
    const nextRetryAt = new Date(
      Date.now() + RETRY_BACKOFF_MINUTES[0]! * 60_000
    ).toISOString();

    await deps.adminClient
      .from('notification_logs')
      .update({
        delivery_status: 'RETRYING',
        attempts: 1,
        last_error: sanitized,
        failure_reason: sanitized,
        next_retry_at: nextRetryAt,
      })
      .eq('id', inserted.id);

    deps.logger.warn('SMS delivery queued for retry', {
      logId: inserted.id,
      templateCode: params.templateCode,
      to: masked,
    });

    return {
      logId: inserted.id,
      channel: 'SMS',
      status: 'RETRYING',
      attempts: 1,
      destinationMasked: masked,
      error: sanitized,
    };
  }
}

interface OutboxLogRow {
  id: number | string;
  college_id: string | number | null;
  user_id: string | null;
  recipient_email: string | null;
  channel: 'EMAIL' | 'SMS' | 'IN_APP';
  template_code: string | null;
  notification_type: string;
  subject: string;
  delivery_status: 'QUEUED' | 'SENT' | 'RETRYING' | 'FAILED';
  attempts: number;
}

interface ProfileContactRow {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  locked_until: string | null;
}

/**
 * Attempts re-delivery for a queued/retrying/failed notification_logs row.
 * Secret-bearing templates (onboarding temp password, live OTP) are never stored in plaintext,
 * so stale OTP/onboarding retries cannot replay stored secrets and fail cleanly with instructions
 * to request a new OTP or resend credentials.
 */
export async function attemptOutboxRetry(
  deps: OutboxDeps,
  logRow: OutboxLogRow
): Promise<{ status: 'SENT' | 'RETRYING' | 'FAILED'; error?: string }> {
  const nextAttempt = (logRow.attempts ?? 0) + 1;

  let profile: ProfileContactRow | null = null;
  let isCollegeAdmin = false;
  if (logRow.user_id) {
    const { data: profData } = await deps.adminClient
      .from('profiles')
      .select('id, full_name, email, phone, locked_until')
      .eq('id', logRow.user_id)
      .maybeSingle<ProfileContactRow>();
    profile = profData ?? null;

    const { data: roleRows } = await deps.adminClient
      .from('user_roles')
      .select('roles!inner(role_code)')
      .eq('user_id', logRow.user_id);
    isCollegeAdmin = (roleRows ?? []).some(
      (r) =>
        (r as { roles?: { role_code?: string } }).roles?.role_code === 'COLLEGE_ADMIN'
    );
  }

  try {
    const tpl = logRow.template_code ?? '';
    if (tpl === 'onboarding' || tpl === 'password-reset-otp' || tpl === 'activation-otp') {
      throw new Error(
        'One-time credentials and OTPs are never stored for replay; re-issue via resend credentials or request a new OTP.'
      );
    }

    if (logRow.channel === 'EMAIL') {
      const targetEmail = profile?.email;
      if (!targetEmail) {
        throw new Error('Recipient email address is unavailable for retry.');
      }
      const rendered =
        tpl === 'account-locked'
          ? renderAccountLockedEmail({
              fullName: profile?.full_name ?? 'User',
              lockMinutes: deps.config.loginLockMinutes,
              lockedUntilIso: profile?.locked_until ?? new Date().toISOString(),
              appPublicUrl: deps.config.appPublicUrl,
            })
          : tpl === 'test-message'
          ? renderTestMessageEmail({
              recipientEmail: targetEmail,
              actorName: 'Messaging Outbox Retry',
              timestampIso: new Date().toISOString(),
            })
          : renderPasswordChangedEmail({
              fullName: profile?.full_name ?? 'User',
              appPublicUrl: deps.config.appPublicUrl,
              timestampIso: new Date().toISOString(),
              reason: 'changed',
            });

      const sendFn = deps.emailDriver ?? sendEmailViaDriver;
      await sendFn(
        deps.config,
        {
          to: targetEmail,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          replyTo: deps.config.mailReplyTo ?? undefined,
        },
        deps.logger
      );
    } else if (logRow.channel === 'SMS') {
      const targetPhone = profile?.phone;
      if (!targetPhone) {
        throw new Error('Recipient phone number is unavailable for retry.');
      }
      const sendFn = deps.smsDriver ?? sendSmsViaDriver;
      await sendFn(
        deps.config,
        {
          to: targetPhone,
          text: renderTestMessageSmsText(new Date().toISOString()),
          templateCode: tpl || 'test-message',
        },
        deps.logger
      );
    } else {
      throw new Error(`Channel ${logRow.channel} cannot be retried via outbox.`);
    }

    await deps.adminClient
      .from('notification_logs')
      .update({
        delivery_status: 'SENT',
        attempts: nextAttempt,
        last_error: null,
        failure_reason: null,
        next_retry_at: null,
        sent_at: new Date().toISOString(),
      })
      .eq('id', logRow.id);

    return { status: 'SENT' };
  } catch (err) {
    const sanitized = sanitizeDeliveryError(err);
    const nonRetryableSecret =
      sanitized.includes('never stored for replay') ||
      nextAttempt >= MAX_OUTBOX_ATTEMPTS;

    if (!nonRetryableSecret) {
      const backoffMin =
        RETRY_BACKOFF_MINUTES[
          Math.min(nextAttempt, RETRY_BACKOFF_MINUTES.length - 1)
        ] ?? 15;
      const nextRetryAt = new Date(Date.now() + backoffMin * 60_000).toISOString();
      await deps.adminClient
        .from('notification_logs')
        .update({
          delivery_status: 'RETRYING',
          attempts: nextAttempt,
          last_error: sanitized,
          failure_reason: sanitized,
          next_retry_at: nextRetryAt,
        })
        .eq('id', logRow.id);
      return { status: 'RETRYING', error: sanitized };
    }

    await deps.adminClient
      .from('notification_logs')
      .update({
        delivery_status: 'FAILED',
        attempts: Math.max(nextAttempt, MAX_OUTBOX_ATTEMPTS),
        last_error: sanitized,
        failure_reason: sanitized,
        next_retry_at: null,
      })
      .eq('id', logRow.id);

    if (logRow.channel === 'EMAIL' || logRow.channel === 'SMS') {
      await handleFailedDelivery(deps, {
        logId: logRow.id,
        collegeId: logRow.college_id,
        userId: logRow.user_id,
        userName: profile?.full_name,
        affectedIsCollegeAdmin: isCollegeAdmin,
        channel: logRow.channel,
        templateCode: logRow.template_code ?? 'notification',
        destinationMasked: logRow.recipient_email ?? 'recipient',
        errorText: sanitized,
      });
    }

    return { status: 'FAILED', error: sanitized };
  }
}

export async function processDueOutboxBatch(
  deps: OutboxDeps,
  limit = 25
): Promise<{ processed: number; sent: number; retrying: number; failed: number }> {
  const nowIso = new Date().toISOString();
  const { data: dueRows } = await deps.adminClient
    .from('notification_logs')
    .select(
      'id, college_id, user_id, recipient_email, channel, template_code, notification_type, subject, delivery_status, attempts'
    )
    .eq('delivery_status', 'RETRYING')
    .lte('next_retry_at', nowIso)
    .order('next_retry_at', { ascending: true })
    .limit(limit);

  const rows = (dueRows ?? []) as unknown as OutboxLogRow[];
  let sent = 0;
  let retrying = 0;
  let failed = 0;

  for (const row of rows) {
    const res = await attemptOutboxRetry(deps, row);
    if (res.status === 'SENT') sent += 1;
    else if (res.status === 'RETRYING') retrying += 1;
    else failed += 1;
  }

  return {
    processed: rows.length,
    sent,
    retrying,
    failed,
  };
}
