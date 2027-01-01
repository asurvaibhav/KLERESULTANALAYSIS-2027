import type { RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';

export const auditRepository = {
  async listLogs(filters: {
    actionCode?: string;
    entityName?: string;
    courseId?: number;
    fromDate?: string;
    toDate?: string;
    isSuperAdmin?: boolean;
    allowedCourseIds?: number[];
    managedUserIds?: number[];
  }) {
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (!filters.isSuperAdmin) {
      clauses.push("actor_role <> 'SUPER_ADMIN'");
      const allowedCourses = filters.allowedCourseIds ?? [];
      if (allowedCourses.length === 0) {
        return [];
      }
      const coursePlaceholders = allowedCourses.map(() => '?').join(', ');
      const managed = filters.managedUserIds ?? [];
      if (managed.length > 0) {
        const userPlaceholders = managed.map(() => '?').join(', ');
        clauses.push(
          `(course_id IN (${coursePlaceholders}) OR (course_id IS NULL AND actor_user_id IN (${userPlaceholders})))`
        );
        params.push(...allowedCourses, ...managed);
      } else {
        clauses.push(`course_id IN (${coursePlaceholders})`);
        params.push(...allowedCourses);
      }
    }

    if (filters.courseId) {
      clauses.push('course_id = ?');
      params.push(filters.courseId);
    }
    if (filters.actionCode) {
      clauses.push('action_code = ?');
      params.push(filters.actionCode);
    }
    if (filters.entityName) {
      clauses.push('entity_name = ?');
      params.push(filters.entityName);
    }
    if (filters.fromDate) {
      clauses.push('DATE(action_timestamp) >= ?');
      params.push(filters.fromDate);
    }
    if (filters.toDate) {
      clauses.push('DATE(action_timestamp) <= ?');
      params.push(filters.toDate);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const [rows] = await pool.execute<RowDataPacket[]>(
      `SELECT id, actor_user_id, actor_name, actor_role, action_code, entity_name, entity_record_id,
              course_id, old_value_snapshot, new_value_snapshot, action_timestamp, source, remarks
       FROM audit_logs
       ${whereSql}
       ORDER BY action_timestamp DESC
       LIMIT 500`,
      params
    );
    return rows;
  },
};
