import {
  coerceNumericId,
  getSingleSupabaseClient,
  registerUuidMapping,
  toRemoteId,
} from '@/src/services/supabase/supabaseClient';
import type { AuditLogEntry, AuthUser, RoleCode } from '@/src/types';

export interface AuditLogInput {
  actor:
    | Pick<AuthUser, 'id' | 'fullName' | 'roles' | 'authId'>
    | { id: number; fullName: string; roles: RoleCode[]; authId?: string };
  action: string;
  entity: string;
  recordId: string;
  courseId?: number | null;
  targetUserId?: number | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  source?: 'WEB_UI' | 'IMPORT' | 'API' | 'SUPER_ADMIN_OVERRIDE';
  remarks?: string;
}

function mapAuditRow(row: Record<string, unknown>): AuditLogEntry {
  const actorUuid = row.actor_user_id ? String(row.actor_user_id) : '';
  const actorId = actorUuid ? registerUuidMapping(actorUuid) : 0;

  return {
    id: coerceNumericId(row.id as number | string),
    actorUserId: actorId,
    actorName: String(row.actor_name ?? 'System'),
    actorRole: (row.actor_role as RoleCode) ?? 'FACULTY',
    courseId: row.course_id ? coerceNumericId(row.course_id as number | string) : null,
    targetUserId: null,
    actionCode: String(row.action_code ?? ''),
    entityName: String(row.entity_name ?? ''),
    entityRecordId: String(row.entity_record_id ?? ''),
    oldValueSnapshot: (row.old_value_snapshot as Record<string, unknown>) ?? null,
    newValueSnapshot: (row.new_value_snapshot as Record<string, unknown>) ?? null,
    actionTimestamp: String(row.created_at ?? new Date().toISOString()),
    source: (row.source as AuditLogEntry['source']) ?? 'WEB_UI',
    remarks: String(row.remarks ?? ''),
  };
}

const ALLOWED_CLIENT_LOG_EVENTS = new Set<string>([
  'EXPORT_PDF',
  'EXPORT_EXCEL',
  'EXPORT_PRINT',
  'IMPORT_STUDENTS',
  'IMPORT_MARKS',
]);

function normalizeLogEventAction(action: string): string | null {
  const upper = action.trim().toUpperCase();
  if (ALLOWED_CLIENT_LOG_EVENTS.has(upper)) return upper;
  if (upper === 'REPORT_EXPORT_PDF' || upper === 'LOGIN_AUDIT_EXPORT_PDF') return 'EXPORT_PDF';
  if (
    upper === 'REPORT_EXPORT_EXCEL' ||
    upper === 'REPORT_EXPORT_XLSX' ||
    upper === 'REPORT_EXPORT_CSV' ||
    upper === 'LOGIN_AUDIT_EXPORT_XLSX' ||
    upper === 'LOGIN_AUDIT_EXPORT_CSV'
  ) {
    return 'EXPORT_EXCEL';
  }
  if (upper === 'REPORT_EXPORT_PRINT') return 'EXPORT_PRINT';
  return null;
}

export const auditService = {
  async log(input: AuditLogInput): Promise<AuditLogEntry> {
    const fallbackEntry: AuditLogEntry = {
      id: Date.now(),
      actorUserId: input.actor.id,
      actorName: input.actor.fullName,
      actorRole: input.actor.roles[0] ?? 'FACULTY',
      courseId: input.courseId ?? null,
      targetUserId: null,
      actionCode: input.action,
      entityName: input.entity,
      entityRecordId: input.recordId,
      oldValueSnapshot: input.before ?? null,
      newValueSnapshot: input.after ?? null,
      actionTimestamp: new Date().toISOString(),
      source: input.source ?? 'WEB_UI',
      remarks:
        input.remarks ??
        `${input.action} on ${input.entity} (${input.recordId})`,
    };

    // Row mutations are recorded server-side by SECURITY DEFINER DB triggers.
    // Only allow-listed business events (exports/imports) are sent via log_event RPC.
    const rpcAction = normalizeLogEventAction(input.action);
    if (!rpcAction) {
      return fallbackEntry;
    }

    try {
      const client = getSingleSupabaseClient();
      const details: Record<string, unknown> = {
        ...(input.after ?? {}),
        remarks: fallbackEntry.remarks,
      };
      const remoteCourseId = toRemoteId(input.courseId);
      if (remoteCourseId) {
        details.course_id = remoteCourseId;
      }

      const { error } = await client.rpc('log_event', {
        p_action: rpcAction,
        p_entity: input.entity,
        p_entity_id: String(input.recordId),
        p_details: details,
      });

      if (error) {
        return fallbackEntry;
      }
      return {
        ...fallbackEntry,
        actionCode: rpcAction,
      };
    } catch {
      return fallbackEntry;
    }
  },

  async list(limit = 100): Promise<AuditLogEntry[]> {
    const client = getSingleSupabaseClient();
    const { data, error } = await client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) {
      return [];
    }

    return data.map((row) => mapAuditRow(row as Record<string, unknown>));
  },
};
