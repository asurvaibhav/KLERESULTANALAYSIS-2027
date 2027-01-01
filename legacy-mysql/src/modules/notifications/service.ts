import { notificationsRepository } from './repository.js';

export const notificationsService = {
  async listForUser(userId: number) {
    return notificationsRepository.listForUser(userId);
  },

  async markRead(userId: number, notificationId: number) {
    await notificationsRepository.markRead(userId, notificationId);
    return { ok: true };
  },

  async markAllRead(userId: number) {
    await notificationsRepository.markAllRead(userId);
    return { ok: true };
  },

  async notifyAdmins(params: {
    collegeId: number | null;
    affectedUserIsCollegeAdmin: boolean;
    targetUserId?: number | null;
    type:
      | 'delivery_failed'
      | 'activation_expired'
      | 'account_locked'
      | 'repeated_failed_logins'
      | 'password_reset_completed';
    severity: 'info' | 'warning' | 'error';
    title: string;
    description: string;
    entityType: 'user' | 'login_event' | 'notification_log';
    entityId: string;
    route: string;
    oncePerEntity?: boolean;
  }): Promise<void> {
    if (params.oncePerEntity) {
      const already = await notificationsRepository.existsForEntity(
        params.type,
        params.entityId
      );
      if (already) return;
    }

    const recipients = await notificationsRepository.findAdminRecipientIds(
      params.collegeId,
      params.affectedUserIsCollegeAdmin,
      params.targetUserId ?? null
    );
    if (recipients.length === 0) return;

    await notificationsRepository.createMany({
      userIds: recipients,
      collegeId: params.collegeId,
      type: params.type,
      severity: params.severity,
      title: params.title,
      description: params.description,
      actorName: 'Security Monitor',
      actorRole: 'SYSTEM',
      entityType: params.entityType,
      entityId: params.entityId,
      route: params.route,
    });
  },
};
