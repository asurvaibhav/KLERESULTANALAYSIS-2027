import { parseDeviceLabel } from '@/src/lib/academic';
import { hasPermission } from '@/src/lib/permissions';
import {
  coerceNumericId,
  getSingleSupabaseClient,
  registerUuidMapping,
  resolveRemoteUserId,
  toRemoteId,
} from '@/src/services/supabase/supabaseClient';
import type {
  AuthUser,
  LoginEvent,
  LoginEventMethod,
  LoginEventType,
  LoginFailureReason,
  RoleCode,
} from '@/src/types';

export interface LoginEventFilters {
  search?: string;
  userId?: number | null;
  outcome?: 'ALL' | 'SUCCESS' | 'FAILURE';
  method?: LoginEventMethod | '';
  eventType?: LoginEventType | '';
  fromDate?: string;
  toDate?: string;
  limit?: number;
}

export function isFailureEvent(eventType: LoginEventType): boolean {
  return (
    eventType === 'LOGIN_FAILURE' ||
    eventType === 'ACCOUNT_LOCKED' ||
    eventType === 'OTP_FAILED' ||
    eventType === 'ACTIVATION_FAILED'
  );
}

function mapSupabaseLoginEvent(
  row: Record<string, unknown>,
  profileMap: Map<string, { fullName: string; role: RoleCode }>
): LoginEvent {
  const userUuid = row.user_id ? String(row.user_id) : null;
  const numericUserId = userUuid ? registerUuidMapping(userUuid) : null;
  const profile = userUuid ? profileMap.get(userUuid) : undefined;
  const ua = String(row.user_agent ?? '');

  return {
    id: coerceNumericId(row.id as number | string),
    collegeId: row.college_id ? coerceNumericId(row.college_id as number | string) : 1,
    userId: numericUserId,
    userName: profile?.fullName ?? (row.user_name ? String(row.user_name) : null),
    userRole: profile?.role ?? (row.user_role as RoleCode | null) ?? null,
    identifierAttempted: String(row.identifier_attempted ?? ''),
    eventType: String(row.event_type ?? 'LOGIN_SUCCESS') as LoginEventType,
    method: String(row.method ?? 'PASSWORD') as LoginEventMethod,
    failureReason: row.failure_reason ? (String(row.failure_reason) as LoginFailureReason) : null,
    ipAddress: String(row.ip_address ?? ''),
    userAgent: ua,
    deviceLabel: parseDeviceLabel(ua),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

export const loginEventService = {
  async list(
    filters: LoginEventFilters,
    currentUser: AuthUser | null
  ): Promise<LoginEvent[]> {
    if (!currentUser) {
      throw new Error('Authentication required.');
    }
    const isSelfOnly =
      !hasPermission(currentUser, 'LOGIN_AUDIT_VIEW') &&
      filters.userId === currentUser.id;
    if (!hasPermission(currentUser, 'LOGIN_AUDIT_VIEW') && !isSelfOnly) {
      throw new Error('FORBIDDEN: Sign-in audit view permission is required.');
    }

    const client = getSingleSupabaseClient();
    let query = client
      .from('login_events')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(filters.limit ?? 200);

    if (isSelfOnly && currentUser.authId) {
      query = query.eq('user_id', currentUser.authId);
    } else if (filters.userId) {
      const remoteId = resolveRemoteUserId(filters.userId, currentUser);
      if (remoteId) {
        query = query.eq('user_id', remoteId);
      }
    }
    if (filters.method) {
      query = query.eq('method', filters.method);
    }
    if (filters.eventType) {
      query = query.eq('event_type', filters.eventType);
    }
    if (filters.fromDate) {
      query = query.gte('created_at', `${filters.fromDate}T00:00:00Z`);
    }
    if (filters.toDate) {
      query = query.lte('created_at', `${filters.toDate}T23:59:59.999Z`);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(error.message || 'Unable to load sign-in events.');
    }

    const rawRows = (data ?? []) as Array<Record<string, unknown>>;
    const uuids = Array.from(
      new Set(
        rawRows
          .map((r) => (r.user_id ? String(r.user_id) : null))
          .filter((id): id is string => Boolean(id) && !/^\d+$/.test(id!))
      )
    );

    const profileMap = new Map<string, { fullName: string; role: RoleCode }>();
    if (uuids.length > 0) {
      const { data: profRows } = await client
        .from('profiles')
        .select('id, full_name, user_roles(roles(role_code))')
        .in('id', uuids);

      for (const p of (profRows ?? []) as Array<Record<string, unknown>>) {
        const pId = String(p.id ?? '');
        const fName = String(p.full_name ?? 'User');
        const rolesArr = (p.user_roles as Array<{ roles?: { role_code?: string } }>) ?? [];
        const role = (rolesArr[0]?.roles?.role_code as RoleCode) ?? 'FACULTY';
        if (pId) profileMap.set(pId, { fullName: fName, role });
      }
    }

    let mapped = rawRows.map((r) => mapSupabaseLoginEvent(r, profileMap));

    if (filters.outcome === 'SUCCESS') {
      mapped = mapped.filter((ev) => !isFailureEvent(ev.eventType));
    } else if (filters.outcome === 'FAILURE') {
      mapped = mapped.filter((ev) => isFailureEvent(ev.eventType));
    }

    if (filters.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      mapped = mapped.filter(
        (ev) =>
          ev.identifierAttempted.toLowerCase().includes(q) ||
          (ev.userName ?? '').toLowerCase().includes(q) ||
          ev.eventType.toLowerCase().includes(q) ||
          (ev.ipAddress ?? '').toLowerCase().includes(q) ||
          (ev.deviceLabel ?? '').toLowerCase().includes(q)
      );
    }

    return mapped;
  },

  async recordLoginEvent(_params: {
    user?: Pick<AuthUser, 'id' | 'collegeId' | 'fullName' | 'roles' | 'authId'> | null;
    identifierAttempted: string;
    eventType: LoginEventType;
    method: LoginEventMethod;
    failureReason?: LoginFailureReason | null;
    ipAddress?: string;
  }): Promise<void> {
    // Login events are recorded server-side by Supabase Edge Functions using service_role.
    // Direct client inserts into public.login_events are revoked by database security policy.
  },

  async listForUser(
    userId: number,
    currentUser: AuthUser | null,
    limit = 50
  ): Promise<LoginEvent[]> {
    return this.list({ userId, limit }, currentUser);
  },

  async recordExport(params: {
    actor: AuthUser;
    format: 'CSV' | 'PDF' | 'XLSX';
    rowCount: number;
    courseId?: number | null;
  }): Promise<void> {
    try {
      const client = getSingleSupabaseClient();
      const action = params.format === 'PDF' ? 'EXPORT_PDF' : 'EXPORT_EXCEL';
      const details: Record<string, unknown> = {
        format: params.format,
        rowCount: params.rowCount,
        remarks: `Exported ${params.rowCount} login events as ${params.format}.`,
      };
      const remoteCourseId = toRemoteId(params.courseId);
      if (remoteCourseId) {
        details.course_id = remoteCourseId;
      }

      await client.rpc('log_event', {
        p_action: action,
        p_entity: 'login_events',
        p_entity_id: String(params.rowCount),
        p_details: details,
      });
    } catch {
      // non-fatal export audit
    }
  },
};
