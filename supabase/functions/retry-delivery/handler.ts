import { z } from 'npm:zod@3.24.2';
import { requireActive, requirePermission, requireUser } from '../_shared/auth.ts';
import { recordAuditLog } from '../_shared/log.ts';
import { attemptOutboxRetry } from '../_shared/outbox.ts';
import {
  assertMethod,
  EdgeAppError,
  jsonOk,
  parseJsonBody,
} from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';

const retryBodySchema = z.object({
  id: z.union([z.number().int().positive(), z.string().trim().min(1)]),
});

interface OutboxRow {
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

export const handleRetryDelivery = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const ctx = await requireUser(req, deps.clients);
    requireActive(ctx);
    await requirePermission(ctx, 'COMMS_RETRY');

    const body = await parseJsonBody(req, retryBodySchema);
    const admin = deps.clients.admin();

    const { data: row } = await admin
      .from('notification_logs')
      .select(
        'id, college_id, user_id, recipient_email, channel, template_code, notification_type, subject, delivery_status, attempts'
      )
      .eq('id', body.id)
      .maybeSingle<OutboxRow>();

    if (!row) {
      throw new EdgeAppError(404, 'NOT_FOUND', 'Delivery log record was not found.');
    }

    if (!ctx.roles.includes('SUPER_ADMIN')) {
      if (!row.user_id) {
        throw new EdgeAppError(
          403,
          'FORBIDDEN_SCOPE',
          'Only Super Admin can retry system-level delivery logs.'
        );
      }
      const { data: targetScopes } = await admin
        .from('user_data_scopes')
        .select('course_id')
        .eq('user_id', row.user_id)
        .eq('scope_type', 'course')
        .eq('is_active', true);

      const allowedSet = new Set(ctx.courseIds.map(String));
      const targetCourseIds = (targetScopes ?? [])
        .map((s) => s.course_id)
        .filter((cid): cid is string | number => cid !== null && cid !== undefined)
        .map(String);
      if (
        targetCourseIds.length === 0 ||
        targetCourseIds.some((cid) => !allowedSet.has(cid))
      ) {
        throw new EdgeAppError(
          403,
          'FORBIDDEN_SCOPE',
          'Delivery log belongs to a user outside your course scope.'
        );
      }
    }

    if (row.delivery_status === 'SENT') {
      return jsonOk(req, deps.config, {
        logId: row.id,
        status: 'SENT',
        attempts: row.attempts,
      });
    }

    const result = await attemptOutboxRetry(
      {
        config: deps.config,
        adminClient: admin,
        logger: deps.logger,
        emailDriver: deps.emailDriver,
        smsDriver: deps.smsDriver,
      },
      row
    );

    await recordAuditLog(admin, {
      actorUserId: ctx.userId,
      actorName: ctx.fullName,
      actorRole: ctx.roles[0] ?? 'ADMIN',
      actionCode: 'COMMS_RETRY',
      entityName: 'notification_logs',
      entityRecordId: String(row.id),
      source: 'API',
      remarks: `Manual delivery retry completed with status ${result.status}`,
    });

    return jsonOk(req, deps.config, {
      logId: row.id,
      status: result.status,
      error: result.error ?? null,
    });
  }
);
