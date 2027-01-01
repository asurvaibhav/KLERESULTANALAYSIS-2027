import type { NextFunction, Request, Response } from 'express';
import { pool } from '../config/db.js';
import { logger } from '../utils/logger.js';

export type AuditSource = 'WEB_UI' | 'IMPORT' | 'API' | 'SUPER_ADMIN_OVERRIDE';

export interface AuditRecordInput {
  actorUserId: number;
  actorName: string;
  actorRole: string;
  actionCode: string;
  entityName: string;
  entityRecordId: string;
  courseId?: number | null;
  oldValueSnapshot?: Record<string, unknown> | null;
  newValueSnapshot?: Record<string, unknown> | null;
  source?: AuditSource;
  remarks: string;
}

export async function writeAuditLog(input: AuditRecordInput): Promise<void> {
  await pool.execute(
    `INSERT INTO audit_logs
      (actor_user_id, actor_name, actor_role, action_code, entity_name, entity_record_id, course_id, old_value_snapshot, new_value_snapshot, source, remarks)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.actorUserId,
      input.actorName,
      input.actorRole,
      input.actionCode,
      input.entityName,
      input.entityRecordId,
      input.courseId ?? null,
      input.oldValueSnapshot ? JSON.stringify(input.oldValueSnapshot) : null,
      input.newValueSnapshot ? JSON.stringify(input.newValueSnapshot) : null,
      input.source ?? 'API',
      input.remarks,
    ]
  );
}

export function auditMutation(actionCode: string, entityName: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300 && req.principal) {
        const isSuperAdminOverride =
          req.principal.roles.includes('SUPER_ADMIN') &&
          (entityName === 'marks_entries' || entityName === 'marks_submissions');
        const bodyCourseId =
          typeof req.body?.courseId === 'number'
            ? req.body.courseId
            : undefined;
        const resolvedCourseId =
          req.auditCourseId ??
          bodyCourseId ??
          (req.principal.roles.includes('COLLEGE_ADMIN')
            ? req.principal.resolvedCourseIds?.[0] ?? null
            : null);
        writeAuditLog({
          actorUserId: req.principal.userId,
          actorName: req.principal.fullName,
          actorRole: req.principal.roles[0] ?? 'FACULTY',
          actionCode,
          entityName,
          entityRecordId: String(req.params.id ?? 'BATCH'),
          courseId: resolvedCourseId,
          source: isSuperAdminOverride ? 'SUPER_ADMIN_OVERRIDE' : 'API',
          remarks: `${req.method} ${req.originalUrl}`,
        }).catch((err: unknown) => {
          logger.error({ err }, 'Failed to write audit log entry');
        });
      }
    });
    next();
  };
}
