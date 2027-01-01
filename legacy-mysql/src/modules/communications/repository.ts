import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { getUserCourseIdsDb } from '../../middleware/courseScope.js';

export type DeliveryChannel = 'EMAIL' | 'SMS' | 'IN_APP';
export type DeliveryStatus = 'QUEUED' | 'SENT' | 'RETRYING' | 'FAILED';

export interface DbNotificationLogRow extends RowDataPacket {
  id: number;
  college_id: number | null;
  user_id: number | null;
  user_name?: string | null;
  recipient_email: string | null;
  channel: DeliveryChannel;
  template_code: string | null;
  notification_type: string;
  subject: string;
  delivery_status: DeliveryStatus;
  attempts: number;
  last_error: string | null;
  next_retry_at: Date | string | null;
  sent_at: Date | string;
  failure_reason: string | null;
}

export interface DbAdminRecipientRow extends RowDataPacket {
  id: number;
  college_id: number | null;
  full_name: string;
  role_code: string;
}

function toIso(v: Date | string | null): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

export function mapNotificationLog(row: DbNotificationLogRow) {
  return {
    id: row.id,
    collegeId: row.college_id ?? undefined,
    userId: row.user_id ?? undefined,
    userName: row.user_name ?? undefined,
    recipientEmail: row.recipient_email ?? '',
    channel: row.channel,
    templateCode: row.template_code ?? undefined,
    notificationType: row.notification_type,
    subject: row.subject,
    deliveryStatus: row.delivery_status,
    attempts: Number(row.attempts ?? 0),
    lastError: row.last_error ?? null,
    nextRetryAt: toIso(row.next_retry_at),
    sentAt: toIso(row.sent_at) ?? new Date().toISOString(),
    failureReason: row.failure_reason ?? row.last_error ?? null,
  };
}

export const communicationsRepository = {
  async insertLog(params: {
    collegeId: number | null;
    userId: number | null;
    destinationMasked: string;
    channel: DeliveryChannel;
    templateCode: string;
    notificationType: string;
    subject: string;
  }): Promise<number> {
    const [res] = await pool.execute<ResultSetHeader>(
      `INSERT INTO notification_logs
         (college_id, user_id, recipient_email, channel, template_code, notification_type, subject, delivery_status, attempts)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'QUEUED', 0)`,
      [
        params.collegeId,
        params.userId,
        params.destinationMasked,
        params.channel,
        params.templateCode,
        params.notificationType,
        params.subject.slice(0, 250),
      ]
    );
    return res.insertId;
  },

  async markSent(logId: number, attempts: number): Promise<void> {
    await pool.execute(
      `UPDATE notification_logs
       SET delivery_status = 'SENT',
           attempts = ?,
           last_error = NULL,
           failure_reason = NULL,
           next_retry_at = NULL,
           sent_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [attempts, logId]
    );
  },

  async markRetrying(
    logId: number,
    attempts: number,
    sanitizedError: string,
    nextRetryAt: Date
  ): Promise<void> {
    await pool.execute(
      `UPDATE notification_logs
       SET delivery_status = 'RETRYING',
           attempts = ?,
           last_error = ?,
           failure_reason = ?,
           next_retry_at = ?
       WHERE id = ?`,
      [attempts, sanitizedError, sanitizedError, nextRetryAt, logId]
    );
  },

  async markFailed(
    logId: number,
    attempts: number,
    sanitizedError: string
  ): Promise<void> {
    await pool.execute(
      `UPDATE notification_logs
       SET delivery_status = 'FAILED',
           attempts = ?,
           last_error = ?,
           failure_reason = ?,
           next_retry_at = NULL
       WHERE id = ?`,
      [attempts, sanitizedError, sanitizedError, logId]
    );
  },

  async findLogById(logId: number) {
    const [rows] = await pool.execute<DbNotificationLogRow[]>(
      `SELECT nl.*, u.full_name AS user_name
       FROM notification_logs nl
       LEFT JOIN users u ON u.id = nl.user_id
       WHERE nl.id = ?
       LIMIT 1`,
      [logId]
    );
    return rows[0] ? mapNotificationLog(rows[0]) : null;
  },

  async listLogs(filters: {
    collegeId?: number | null;
    isSuperAdmin?: boolean;
    allowedUserIds?: number[] | null;
    channel?: DeliveryChannel;
    status?: DeliveryStatus;
    userId?: number;
    fromDate?: string;
    toDate?: string;
  }) {
    if (filters.allowedUserIds && filters.allowedUserIds.length === 0) {
      return [];
    }
    const params: Array<string | number> = [];
    let sql = `
      SELECT nl.*, u.full_name AS user_name
      FROM notification_logs nl
      LEFT JOIN users u ON u.id = nl.user_id
      WHERE 1=1`;

    if (!filters.isSuperAdmin && filters.allowedUserIds) {
      const placeholders = filters.allowedUserIds.map(() => '?').join(', ');
      sql += ` AND nl.user_id IN (${placeholders})`;
      params.push(...filters.allowedUserIds);
    } else if (!filters.isSuperAdmin && filters.collegeId) {
      sql += ' AND nl.college_id = ?';
      params.push(filters.collegeId);
    }
    if (filters.channel) {
      sql += ' AND nl.channel = ?';
      params.push(filters.channel);
    }
    if (filters.status) {
      sql += ' AND nl.delivery_status = ?';
      params.push(filters.status);
    }
    if (filters.userId) {
      sql += ' AND nl.user_id = ?';
      params.push(filters.userId);
    }
    if (filters.fromDate) {
      sql += ' AND nl.sent_at >= ?';
      params.push(`${filters.fromDate} 00:00:00`);
    }
    if (filters.toDate) {
      sql += ' AND nl.sent_at <= ?';
      params.push(`${filters.toDate} 23:59:59`);
    }

    sql += ' ORDER BY nl.id DESC LIMIT 200';
    const [rows] = await pool.execute<DbNotificationLogRow[]>(sql, params);
    return rows.map(mapNotificationLog);
  },

  async getLastSuccessfulSent(
    collegeId: number | null,
    channel: 'EMAIL' | 'SMS'
  ): Promise<string | null> {
    const params: Array<string | number> = [channel];
    let sql = `
      SELECT sent_at
      FROM notification_logs
      WHERE channel = ? AND delivery_status = 'SENT'`;
    if (collegeId) {
      sql += ' AND college_id = ?';
      params.push(collegeId);
    }
    sql += ' ORDER BY sent_at DESC LIMIT 1';
    const [rows] = await pool.execute<Array<RowDataPacket & { sent_at: Date | string }>>(
      sql,
      params
    );
    return rows[0]?.sent_at ? toIso(rows[0].sent_at) : null;
  },

  async getSecuritySettings(collegeId: number): Promise<boolean> {
    const [rows] = await pool.execute<
      Array<RowDataPacket & { require_login_otp: number }>
    >(
      `SELECT require_login_otp FROM communication_settings WHERE college_id = ? LIMIT 1`,
      [collegeId]
    );
    return Boolean(rows[0]?.require_login_otp ?? 0);
  },

  async upsertSecuritySettings(
    collegeId: number,
    requireLoginOtp: boolean,
    updatedBy: number
  ): Promise<boolean> {
    await pool.execute(
      `INSERT INTO communication_settings (college_id, require_login_otp, updated_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         require_login_otp = VALUES(require_login_otp),
         updated_by = VALUES(updated_by),
         updated_at = CURRENT_TIMESTAMP`,
      [collegeId, requireLoginOtp ? 1 : 0, updatedBy]
    );
    return requireLoginOtp;
  },

  async findAdminAlertRecipients(
    _collegeId: number | null,
    onlySuperAdmins: boolean,
    targetUserId: number | null = null
  ): Promise<number[]> {
    const querySuperAdmins = async (): Promise<number[]> => {
      const [rows] = await pool.execute<Array<RowDataPacket & { id: number }>>(
        `SELECT DISTINCT u.id
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         WHERE u.account_status = 'active'
           AND r.role_code = 'SUPER_ADMIN'`
      );
      return rows.map((r) => r.id);
    };

    if (onlySuperAdmins || !targetUserId) {
      return querySuperAdmins();
    }

    const targetCourses = await getUserCourseIdsDb(targetUserId);
    if (targetCourses.length === 0) {
      return querySuperAdmins();
    }

    const placeholders = targetCourses.map(() => '?').join(', ');
    const [rows] = await pool.execute<Array<RowDataPacket & { id: number }>>(
      `SELECT DISTINCT u.id
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r ON r.id = ur.role_id
       JOIN user_data_scopes uds ON uds.user_id = u.id
       WHERE u.account_status = 'active'
         AND r.role_code = 'COLLEGE_ADMIN'
         AND uds.scope_type = 'course'
         AND uds.is_active = 1
         AND uds.valid_from <= CURDATE()
         AND (uds.valid_to IS NULL OR uds.valid_to >= CURDATE())
         AND uds.scope_record_id IN (${placeholders})`,
      targetCourses
    );
    return rows.map((r) => r.id);
  },

  async insertInAppNotifications(params: {
    userIds: number[];
    collegeId: number | null;
    type: string;
    severity: 'success' | 'info' | 'warning' | 'error';
    title: string;
    description: string;
    actorName?: string;
    actorRole?: string;
    entityType: string;
    entityId: string;
    route: string;
  }): Promise<void> {
    if (params.userIds.length === 0) return;
    for (const userId of params.userIds) {
      await pool.execute(
        `INSERT INTO notifications
           (college_id, user_id, notification_type, severity, title, description, actor_name, actor_role, entity_type, entity_id, route, actionable, action_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending')`,
        [
          params.collegeId,
          userId,
          params.type,
          params.severity,
          params.title.slice(0, 200),
          params.description,
          params.actorName ?? 'System',
          params.actorRole ?? 'SYSTEM',
          params.entityType,
          params.entityId,
          params.route,
        ]
      );
    }
  },
};
