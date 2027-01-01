import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { getUserCourseIdsDb } from '../../middleware/courseScope.js';

export interface DbNotificationRow extends RowDataPacket {
  id: number;
  college_id: number | null;
  user_id: number;
  notification_type: string;
  severity: 'success' | 'info' | 'warning' | 'error';
  title: string;
  description: string;
  actor_name: string;
  actor_role: string;
  entity_type: string;
  entity_id: string;
  route: string;
  actionable: number;
  action_status: string;
  created_at: Date | string;
  read_at: Date | string | null;
}

function toIso(v: Date | string | null): string | undefined {
  if (!v) return undefined;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

export function mapNotificationRow(row: DbNotificationRow) {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.notification_type,
    severity: row.severity,
    title: row.title,
    description: row.description,
    actorName: row.actor_name,
    actorRole: row.actor_role,
    entity: {
      type: row.entity_type,
      id: Number(row.entity_id) || row.entity_id,
    },
    route: row.route,
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
    readAt: toIso(row.read_at),
    actionable: Boolean(row.actionable),
    actionStatus: row.action_status,
  };
}

export const notificationsRepository = {
  async listForUser(userId: number) {
    const [rows] = await pool.execute<DbNotificationRow[]>(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100`,
      [userId]
    );
    return rows.map(mapNotificationRow);
  },

  async markRead(userId: number, notificationId: number) {
    await pool.execute(
      `UPDATE notifications SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP) WHERE id = ? AND user_id = ?`,
      [notificationId, userId]
    );
  },

  async markAllRead(userId: number) {
    await pool.execute(
      `UPDATE notifications SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP) WHERE user_id = ? AND read_at IS NULL`,
      [userId]
    );
  },

  async findAdminRecipientIds(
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

  async existsForEntity(type: string, entityId: string): Promise<boolean> {
    const [rows] = await pool.execute<Array<RowDataPacket & { cnt: number }>>(
      `SELECT COUNT(*) AS cnt FROM notifications WHERE notification_type = ? AND entity_id = ?`,
      [type, entityId]
    );
    return Number(rows[0]?.cnt ?? 0) > 0;
  },

  async createMany(params: {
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
  }) {
    for (const userId of params.userIds) {
      await pool.execute<ResultSetHeader>(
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
