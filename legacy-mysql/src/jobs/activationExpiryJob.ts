import type { RowDataPacket } from 'mysql2';
import { pool } from '../config/db.js';
import { notificationsService } from '../modules/notifications/service.js';
import { logger } from '../utils/logger.js';

interface ExpiredInvitedRow extends RowDataPacket {
  id: number;
  college_id: number | null;
  full_name: string;
  email: string;
  role_codes: string | null;
  expired_at: Date | string;
}

export async function runActivationExpiryCheckOnce(): Promise<number> {
  const [rows] = await pool.execute<ExpiredInvitedRow[]>(
    `SELECT u.id,
            u.college_id,
            u.full_name,
            u.email,
            GROUP_CONCAT(DISTINCT r.role_code SEPARATOR ',') AS role_codes,
            u.activation_expires_at AS expired_at
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE u.account_status = 'invited'
       AND u.activation_expires_at IS NOT NULL
       AND u.activation_expires_at < NOW()
     GROUP BY u.id, u.college_id, u.full_name, u.email, u.activation_expires_at`
  );

  let created = 0;
  for (const row of rows) {
    const isCollegeAdmin = (row.role_codes ?? '').split(',').includes('COLLEGE_ADMIN');
    await notificationsService.notifyAdmins({
      collegeId: row.college_id,
      affectedUserIsCollegeAdmin: isCollegeAdmin,
      targetUserId: row.id,
      type: 'activation_expired',
      severity: 'warning',
      title: `Activation expired for ${row.full_name}`,
      description: `${row.full_name} (${row.email}) did not activate their account before the validity window ended.`,
      entityType: 'user',
      entityId: String(row.id),
      route: `/users?highlightUserId=${row.id}`,
      oncePerEntity: true,
    });
    created += 1;
  }
  return created;
}

export function startActivationExpiryJob(): NodeJS.Timeout {
  const timer = setInterval(() => {
    void runActivationExpiryCheckOnce().catch((err: unknown) => {
      logger.error({ err }, 'activationExpiryJob failed');
    });
  }, 60 * 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}
