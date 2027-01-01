import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { parseDeviceLabel } from '../../utils/security.js';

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

export type LoginMethod =
  | 'PASSWORD'
  | 'ACTIVATION_CODE'
  | 'OTP_EMAIL'
  | 'OTP_SMS'
  | 'SYSTEM';

export type LoginFailureReason =
  | 'UNKNOWN_USER'
  | 'WRONG_PASSWORD'
  | 'ACCOUNT_INACTIVE'
  | 'ACCOUNT_LOCKED'
  | 'OTP_EXPIRED'
  | 'OTP_INVALID'
  | 'CODE_EXPIRED'
  | 'CODE_INVALID'
  | 'TOO_MANY_ATTEMPTS';

export interface DbLoginEventRow extends RowDataPacket {
  id: number;
  college_id: number | null;
  user_id: number | null;
  user_name?: string | null;
  user_roles?: string | null;
  identifier_attempted: string;
  event_type: LoginEventType;
  method: LoginMethod;
  failure_reason: LoginFailureReason | null;
  ip_address: string | null;
  user_agent: string | null;
  device_label: string | null;
  created_at: Date | string;
}

export function mapLoginEventRow(row: DbLoginEventRow) {
  return {
    id: row.id,
    collegeId: row.college_id,
    userId: row.user_id,
    userName: row.user_name ?? undefined,
    userRole: row.user_roles ? row.user_roles.split(',')[0] : undefined,
    identifierAttempted: row.identifier_attempted,
    eventType: row.event_type,
    method: row.method,
    failureReason: row.failure_reason,
    ipAddress: row.ip_address ?? 'unknown',
    userAgent: row.user_agent ?? '',
    deviceLabel: row.device_label ?? parseDeviceLabel(row.user_agent),
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : new Date(row.created_at).toISOString(),
  };
}

export const loginEventsRepository = {
  async insert(params: {
    collegeId: number | null;
    userId: number | null;
    identifierAttempted: string;
    eventType: LoginEventType;
    method: LoginMethod;
    failureReason?: LoginFailureReason | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<number> {
    const deviceLabel = parseDeviceLabel(params.userAgent);
    const [res] = await pool.execute<ResultSetHeader>(
      `INSERT INTO login_events
         (college_id, user_id, identifier_attempted, event_type, method, failure_reason, ip_address, user_agent, device_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.collegeId,
        params.userId,
        params.identifierAttempted.slice(0, 190),
        params.eventType,
        params.method,
        params.failureReason ?? null,
        params.ipAddress ? params.ipAddress.slice(0, 45) : null,
        params.userAgent ? params.userAgent.slice(0, 400) : null,
        deviceLabel.slice(0, 120),
      ]
    );
    return res.insertId;
  },

  async countRecentFailures(params: {
    userId: number | null;
    identifier: string;
    ipAddress: string | null;
    windowMinutes: number;
  }): Promise<{ accountFailures: number; ipFailures: number }> {
    const [acctRows] = await pool.execute<Array<RowDataPacket & { cnt: number }>>(
      `SELECT COUNT(*) AS cnt
       FROM login_events
       WHERE event_type IN ('LOGIN_FAILURE', 'OTP_FAILED', 'ACTIVATION_FAILED')
         AND created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)
         AND (${params.userId ? 'user_id = ?' : 'identifier_attempted = ?'})`,
      [params.windowMinutes, params.userId ? params.userId : params.identifier]
    );

    let ipFailures = 0;
    if (params.ipAddress) {
      const [ipRows] = await pool.execute<Array<RowDataPacket & { cnt: number }>>(
        `SELECT COUNT(*) AS cnt
         FROM login_events
         WHERE event_type IN ('LOGIN_FAILURE', 'OTP_FAILED', 'ACTIVATION_FAILED')
           AND created_at >= DATE_SUB(NOW(), INTERVAL ? MINUTE)
           AND ip_address = ?`,
        [params.windowMinutes, params.ipAddress]
      );
      ipFailures = Number(ipRows[0]?.cnt ?? 0);
    }

    return {
      accountFailures: Number(acctRows[0]?.cnt ?? 0),
      ipFailures,
    };
  },

  async list(filters: {
    collegeId: number | null;
    isSuperAdmin: boolean;
    allowedUserIds?: number[];
    search?: string;
    userId?: number;
    outcome?: 'SUCCESS' | 'FAILURE' | 'ALL';
    method?: LoginMethod;
    eventType?: LoginEventType;
    fromDate?: string;
    toDate?: string;
    limit?: number;
  }) {
    if (!filters.isSuperAdmin && filters.allowedUserIds !== undefined) {
      if (filters.allowedUserIds.length === 0) {
        return [];
      }
    }
    const params: Array<string | number> = [];
    let sql = `
      SELECT le.*,
             u.full_name AS user_name,
             GROUP_CONCAT(DISTINCT r.role_code ORDER BY r.id SEPARATOR ',') AS user_roles
      FROM login_events le
      LEFT JOIN users u ON u.id = le.user_id
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id
      WHERE 1=1`;

    if (!filters.isSuperAdmin && filters.allowedUserIds !== undefined) {
      const placeholders = filters.allowedUserIds.map(() => '?').join(', ');
      sql += ` AND le.user_id IN (${placeholders})`;
      params.push(...filters.allowedUserIds);
    } else if (!filters.isSuperAdmin && filters.collegeId) {
      sql += ' AND le.college_id = ?';
      params.push(filters.collegeId);
    }
    if (filters.userId) {
      sql += ' AND le.user_id = ?';
      params.push(filters.userId);
    }
    if (filters.method) {
      sql += ' AND le.method = ?';
      params.push(filters.method);
    }
    if (filters.eventType) {
      sql += ' AND le.event_type = ?';
      params.push(filters.eventType);
    }
    if (filters.outcome === 'SUCCESS') {
      sql += ` AND le.event_type IN ('LOGIN_SUCCESS', 'OTP_VERIFIED', 'ACTIVATION_COMPLETED', 'PASSWORD_RESET_COMPLETED', 'PASSWORD_CHANGED', 'LOGOUT')`;
    } else if (filters.outcome === 'FAILURE') {
      sql += ` AND le.event_type IN ('LOGIN_FAILURE', 'ACCOUNT_LOCKED', 'OTP_FAILED', 'ACTIVATION_FAILED')`;
    }
    if (filters.search) {
      const q = `%${filters.search.trim()}%`;
      sql += ' AND (le.identifier_attempted LIKE ? OR u.full_name LIKE ? OR le.ip_address LIKE ? OR le.device_label LIKE ?)';
      params.push(q, q, q, q);
    }
    if (filters.fromDate) {
      sql += ' AND le.created_at >= ?';
      params.push(`${filters.fromDate} 00:00:00`);
    }
    if (filters.toDate) {
      sql += ' AND le.created_at <= ?';
      params.push(`${filters.toDate} 23:59:59`);
    }

    sql += ` GROUP BY le.id ORDER BY le.created_at DESC, le.id DESC LIMIT ${Math.min(500, filters.limit ?? 200)}`;
    const [rows] = await pool.execute<DbLoginEventRow[]>(sql, params);
    return rows.map(mapLoginEventRow);
  },

  async purgeOlderThanDays(retentionDays: number): Promise<number> {
    const [res] = await pool.execute<ResultSetHeader>(
      `DELETE FROM login_events WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY)`,
      [retentionDays]
    );
    return res.affectedRows;
  },
};
