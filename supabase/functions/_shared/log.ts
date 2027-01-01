import type { DbClientLike } from './clients.ts';

export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
  deviceLabel: string;
}

export interface SafeLogger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, detail?: unknown): void;
}

const SENSITIVE_KEY_PATTERN =
  /(password|tempPassword|temporaryPassword|newPassword|currentPassword|otp|code|token|secret|authkey|apiKey|authorization)/i;

export function redactValue(raw: unknown): unknown {
  if (raw === null || raw === undefined) return raw;
  if (typeof raw === 'string') {
    return raw
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
      .replace(/\b(re|xkeysib|sb_secret|eyJ)[A-Za-z0-9._-]{6,}\b/g, '[REDACTED]')
      .replace(/\b\d{4,6}\b/g, '[REDACTED]');
  }
  if (Array.isArray(raw)) {
    return raw.map((item) => redactValue(item));
  }
  if (typeof raw === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactValue(v);
      }
    }
    return out;
  }
  return raw;
}

export function createSafeLogger(
  sink: (level: 'info' | 'warn' | 'error', line: string) => void = (
    level,
    line
  ) => {
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.info(line);
  }
): SafeLogger {
  const emit = (
    level: 'info' | 'warn' | 'error',
    msg: string,
    payload?: unknown
  ) => {
    const safeMsg = String(redactValue(msg));
    const safePayload = payload !== undefined ? redactValue(payload) : undefined;
    sink(
      level,
      JSON.stringify({
        ts: new Date().toISOString(),
        level,
        msg: safeMsg,
        ...(safePayload !== undefined ? { detail: safePayload } : {}),
      })
    );
  };
  return {
    info: (msg, meta) => emit('info', msg, meta),
    warn: (msg, meta) => emit('warn', msg, meta),
    error: (msg, detail) =>
      emit(
        'error',
        msg,
        detail instanceof Error ? { name: detail.name, message: detail.message } : detail
      ),
  };
}

export function parseDeviceLabel(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  let browser = 'Browser';
  if (/Edg\//i.test(userAgent)) browser = 'Edge';
  else if (/Chrome\//i.test(userAgent) && !/Chromium/i.test(userAgent)) browser = 'Chrome';
  else if (/Firefox\//i.test(userAgent)) browser = 'Firefox';
  else if (/Safari\//i.test(userAgent) && !/Chrome\//i.test(userAgent)) browser = 'Safari';
  else if (/curl/i.test(userAgent)) browser = 'curl';

  let os = 'Unknown OS';
  if (/Windows/i.test(userAgent)) os = 'Windows';
  else if (/Android/i.test(userAgent)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(userAgent)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(userAgent)) os = 'macOS';
  else if (/Linux/i.test(userAgent)) os = 'Linux';

  return `${browser} on ${os}`;
}

export function extractRequestMeta(req: Request): RequestMeta {
  const xff = req.headers.get('x-forwarded-for') ?? '';
  const firstIp = xff.split(',')[0]?.trim() ?? '';
  const cfIp = req.headers.get('cf-connecting-ip')?.trim() ?? '';
  const realIp = req.headers.get('x-real-ip')?.trim() ?? '';
  const ipAddress = (firstIp || cfIp || realIp || null)?.slice(0, 45) ?? null;

  const uaRaw = req.headers.get('user-agent')?.trim() ?? '';
  const userAgent = uaRaw ? uaRaw.slice(0, 400) : null;
  const deviceLabel = parseDeviceLabel(userAgent);

  return { ipAddress, userAgent, deviceLabel };
}

export type LoginEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILURE'
  | 'LOGOUT'
  | 'ACCOUNT_LOCKED'
  | 'ACCOUNT_UNLOCKED'
  | 'OTP_SENT'
  | 'OTP_VERIFIED'
  | 'OTP_FAILED'
  | 'PASSWORD_RESET_REQUESTED'
  | 'PASSWORD_RESET_COMPLETED'
  | 'PASSWORD_CHANGED'
  | 'ACTIVATION_COMPLETED'
  | 'ACTIVATION_FAILED';

export type LoginMethod = 'PASSWORD' | 'OTP_EMAIL' | 'OTP_SMS' | 'SYSTEM';

export type LoginFailureReason =
  | 'UNKNOWN_USER'
  | 'WRONG_PASSWORD'
  | 'ACTIVATION_REQUIRED'
  | 'ACCOUNT_INACTIVE'
  | 'ACCOUNT_LOCKED'
  | 'OTP_EXPIRED'
  | 'OTP_INVALID'
  | 'TOO_MANY_ATTEMPTS';

export async function recordLoginEvent(
  adminClient: DbClientLike,
  params: {
    collegeId: string | number | null;
    userId: string | null;
    identifierAttempted: string;
    eventType: LoginEventType;
    method: LoginMethod;
    failureReason?: LoginFailureReason | null;
    meta: RequestMeta;
  }
): Promise<void> {
  await adminClient.from('login_events').insert({
    college_id: params.collegeId,
    user_id: params.userId,
    identifier_attempted: params.identifierAttempted.slice(0, 190),
    event_type: params.eventType,
    method: params.method,
    failure_reason: params.failureReason ?? null,
    ip_address: params.meta.ipAddress,
    user_agent: params.meta.userAgent,
    device_label: params.meta.deviceLabel,
  });
}

export async function recordAuditLog(
  adminClient: DbClientLike,
  params: {
    actorUserId: string;
    actorName: string;
    actorRole: string;
    actionCode: string;
    entityName: string;
    entityRecordId: string;
    courseId?: string | number | null;
    oldValueSnapshot?: Record<string, unknown> | null;
    newValueSnapshot?: Record<string, unknown> | null;
    source?: 'WEB_UI' | 'IMPORT' | 'API' | 'SUPER_ADMIN_OVERRIDE';
    remarks: string;
  }
): Promise<void> {
  await adminClient.from('audit_logs').insert({
    actor_user_id: params.actorUserId,
    actor_name: params.actorName,
    actor_role: params.actorRole,
    action_code: params.actionCode,
    entity_name: params.entityName,
    entity_record_id: params.entityRecordId,
    course_id: params.courseId ?? null,
    old_value_snapshot: params.oldValueSnapshot
      ? (redactValue(params.oldValueSnapshot) as Record<string, unknown>)
      : null,
    new_value_snapshot: params.newValueSnapshot
      ? (redactValue(params.newValueSnapshot) as Record<string, unknown>)
      : null,
    source: params.source ?? 'API',
    remarks: String(redactValue(params.remarks)),
  });
}

/**
 * Resolves admin recipients for an affected user:
 * - If affected user is a College Admin (or has no course scope), notifies active SUPER_ADMIN users.
 * - Otherwise notifies active COLLEGE_ADMIN users assigned to the affected user's course(s) (falling back to SUPER_ADMIN if none found).
 */
export async function findAdminRecipientsForUser(
  adminClient: DbClientLike,
  affectedUserId: string | null,
  affectedIsCollegeAdmin: boolean,
  courseIds: (string | number)[] = []
): Promise<string[]> {
  let effectiveCourses = [...courseIds];

  if (affectedUserId && effectiveCourses.length === 0 && !affectedIsCollegeAdmin) {
    const { data: scopes } = await adminClient
      .from('user_data_scopes')
      .select('course_id')
      .eq('user_id', affectedUserId)
      .eq('scope_type', 'course')
      .eq('is_active', true);
    if (Array.isArray(scopes)) {
      effectiveCourses = scopes
        .map((s) => s.course_id as string | number)
        .filter((v) => v !== undefined && v !== null);
    }
  }

  if (!affectedIsCollegeAdmin && effectiveCourses.length > 0) {
    const { data: roleRows } = await adminClient
      .from('user_roles')
      .select('user_id, roles!inner(role_code)')
      .eq('roles.role_code', 'COLLEGE_ADMIN');

    const collegeAdminIds = new Set<string>(
      (roleRows ?? []).map((r) => String(r.user_id))
    );

    if (collegeAdminIds.size > 0) {
      const { data: adminScopes } = await adminClient
        .from('user_data_scopes')
        .select('user_id, course_id')
        .eq('scope_type', 'course')
        .eq('is_active', true)
        .in('course_id', effectiveCourses);

      const matched = new Set<string>();
      for (const sc of adminScopes ?? []) {
        const uid = String(sc.user_id);
        if (collegeAdminIds.has(uid) && uid !== affectedUserId) {
          matched.add(uid);
        }
      }
      if (matched.size > 0) {
        return Array.from(matched);
      }
    }
  }

  const { data: superRows } = await adminClient
    .from('user_roles')
    .select('user_id, roles!inner(role_code)')
    .eq('roles.role_code', 'SUPER_ADMIN');

  return Array.from(
    new Set<string>(
      (superRows ?? [])
        .map((r) => String(r.user_id))
        .filter((uid) => uid !== affectedUserId)
    )
  );
}

export async function notifyAdmins(
  adminClient: DbClientLike,
  params: {
    collegeId: string | number | null;
    affectedUserId: string | null;
    affectedIsCollegeAdmin: boolean;
    courseIds?: (string | number)[];
    notificationType: string;
    severity: 'success' | 'info' | 'warning' | 'error';
    title: string;
    description: string;
    entityType: string;
    entityId: string;
    route: string;
    actionable?: boolean;
  }
): Promise<void> {
  const recipients = await findAdminRecipientsForUser(
    adminClient,
    params.affectedUserId,
    params.affectedIsCollegeAdmin,
    params.courseIds ?? []
  );
  if (recipients.length === 0) return;

  const rows = recipients.map((uid) => ({
    college_id: params.collegeId,
    user_id: uid,
    notification_type: params.notificationType,
    severity: params.severity,
    title: params.title.slice(0, 200),
    description: String(redactValue(params.description)),
    actor_name: 'Security & Messaging System',
    actor_role: 'SYSTEM',
    entity_type: params.entityType,
    entity_id: params.entityId,
    route: params.route,
    actionable: Boolean(params.actionable),
    action_status: 'pending',
  }));

  await adminClient.from('notifications').insert(rows);
}
