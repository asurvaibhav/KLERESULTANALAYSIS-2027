import {
  coerceNumericId,
  getSingleSupabaseClient,
  registerUuidMapping,
  resolveRemoteUserId,
  toRemoteId,
} from '@/src/services/supabase/supabaseClient';
import type {
  NotificationItem,
  NotificationPreferences,
  NotificationSeverity,
  NotificationType,
  RoleCode,
} from '@/src/types';

type NotificationListener = () => void;
const listeners = new Set<NotificationListener>();
const serverCache = new Map<number, NotificationItem[]>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function defaultPrefs(userId: number): NotificationPreferences {
  return {
    userId,
    marksSubmitted: true,
    marksReviewed: true,
    importsCompleted: true,
    userInvites: true,
  };
}

function mapSupabaseNotificationRow(
  row: Record<string, unknown>,
  fallbackUserId: number
): NotificationItem {
  const rawUserId = row.user_id ? String(row.user_id) : null;
  const userId = rawUserId ? registerUuidMapping(rawUserId) : fallbackUserId;
  const rawSeverity = String(row.severity ?? 'info');
  const severity: NotificationSeverity =
    rawSeverity === 'success' ||
    rawSeverity === 'info' ||
    rawSeverity === 'warning' ||
    rawSeverity === 'error'
      ? rawSeverity
      : 'info';

  return {
    id: coerceNumericId(row.id as number | string),
    userId,
    type: String(row.notification_type ?? 'system') as NotificationType,
    severity,
    title: String(row.title ?? 'Notification'),
    description: String(row.description ?? ''),
    actorName: String(row.actor_name ?? 'System'),
    actorRole: (String(row.actor_role ?? 'SYSTEM') as RoleCode | 'SYSTEM'),
    entity: {
      type: String(row.entity_type ?? 'system'),
      id: (row.entity_id as number | string) ?? '',
    },
    route: String(row.route ?? '/'),
    actionable: Boolean(row.actionable),
    actionStatus: String(row.action_status ?? ''),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    readAt: row.read_at ? String(row.read_at) : null,
  };
}

export const notificationService = {
  subscribe(listener: NotificationListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  listForUserSync(userId: number): NotificationItem[] {
    return structuredClone(serverCache.get(userId) ?? []);
  },

  async listForUser(userId: number): Promise<NotificationItem[]> {
    try {
      const client = getSingleSupabaseClient();
      const remoteUid = resolveRemoteUserId(userId);
      let query = client
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (remoteUid && !/^\d+$/.test(remoteUid)) {
        query = query.eq('user_id', remoteUid);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(error.message || 'Unable to load notifications.');
      }
      if (!Array.isArray(data)) {
        return [];
      }

      const rows = data.map((row) =>
        mapSupabaseNotificationRow(row as Record<string, unknown>, userId)
      );
      serverCache.set(userId, rows);
      emitChange();
      return structuredClone(rows);
    } catch {
      return structuredClone(serverCache.get(userId) ?? []);
    }
  },

  async markRead(id: number): Promise<void> {
    try {
      const remoteId = toRemoteId(id);
      if (!remoteId) return;
      const client = getSingleSupabaseClient();
      const nowIso = new Date().toISOString();
      await client
        .from('notifications')
        .update({ read_at: nowIso })
        .eq('id', remoteId)
        .select();

      for (const [uid, items] of serverCache.entries()) {
        serverCache.set(
          uid,
          items.map((n) => (n.id === id ? { ...n, readAt: nowIso } : n))
        );
      }
      emitChange();
    } catch {
      // non-fatal
    }
  },

  async markUnread(id: number): Promise<void> {
    try {
      const remoteId = toRemoteId(id);
      if (!remoteId) return;
      const client = getSingleSupabaseClient();
      await client
        .from('notifications')
        .update({ read_at: null })
        .eq('id', remoteId)
        .select();

      for (const [uid, items] of serverCache.entries()) {
        serverCache.set(
          uid,
          items.map((n) => (n.id === id ? { ...n, readAt: null } : n))
        );
      }
      emitChange();
    } catch {
      // non-fatal
    }
  },

  async toggleRead(id: number): Promise<void> {
    let currentRead = false;
    for (const items of serverCache.values()) {
      const target = items.find((n) => n.id === id);
      if (target) {
        currentRead = Boolean(target.readAt);
        break;
      }
    }
    if (currentRead) {
      await this.markUnread(id);
    } else {
      await this.markRead(id);
    }
  },

  async markAllRead(userId: number): Promise<void> {
    try {
      const client = getSingleSupabaseClient();
      const remoteUid = resolveRemoteUserId(userId);
      const nowIso = new Date().toISOString();

      let query = client.from('notifications').update({ read_at: nowIso });
      if (remoteUid && !/^\d+$/.test(remoteUid)) {
        query = query.eq('user_id', remoteUid);
      }
      await query.select();

      const items = serverCache.get(userId) ?? [];
      serverCache.set(
        userId,
        items.map((n) => ({ ...n, readAt: nowIso }))
      );
      emitChange();
    } catch {
      // non-fatal
    }
  },

  async markManyRead(ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    try {
      const remoteIds = ids
        .map((id) => toRemoteId(id))
        .filter((uid): uid is string => Boolean(uid));
      if (remoteIds.length === 0) return;
      const client = getSingleSupabaseClient();
      const nowIso = new Date().toISOString();
      await client
        .from('notifications')
        .update({ read_at: nowIso })
        .in('id', remoteIds)
        .select();

      const idSet = new Set(ids);
      for (const [uid, items] of serverCache.entries()) {
        serverCache.set(
          uid,
          items.map((n) => (idSet.has(n.id) ? { ...n, readAt: nowIso } : n))
        );
      }
      emitChange();
    } catch {
      // non-fatal
    }
  },

  async deleteMany(ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    try {
      const remoteIds = ids
        .map((id) => toRemoteId(id))
        .filter((uid): uid is string => Boolean(uid));
      if (remoteIds.length === 0) return;
      const client = getSingleSupabaseClient();
      await client.from('notifications').delete().in('id', remoteIds);

      const idSet = new Set(ids);
      for (const [uid, items] of serverCache.entries()) {
        serverCache.set(
          uid,
          items.filter((n) => !idSet.has(n.id))
        );
      }
      emitChange();
    } catch {
      // non-fatal
    }
  },

  async getPreferences(userId: number): Promise<NotificationPreferences> {
    try {
      const client = getSingleSupabaseClient();
      const remoteUid = resolveRemoteUserId(userId);
      if (!remoteUid || /^\d+$/.test(remoteUid)) {
        return defaultPrefs(userId);
      }

      const { data, error } = await client
        .from('notification_preferences')
        .select('*')
        .eq('user_id', remoteUid)
        .maybeSingle();

      if (error || !data) {
        return defaultPrefs(userId);
      }

      const raw = data as Record<string, unknown>;
      return {
        userId,
        marksSubmitted:
          typeof raw.marks_submitted === 'boolean'
            ? raw.marks_submitted
            : raw.in_app_notifications !== false,
        marksReviewed:
          typeof raw.marks_reviewed === 'boolean'
            ? raw.marks_reviewed
            : raw.email_notifications !== false,
        importsCompleted:
          typeof raw.imports_completed === 'boolean' ? raw.imports_completed : true,
        userInvites:
          typeof raw.user_invites === 'boolean'
            ? raw.user_invites
            : raw.sms_notifications !== false,
      };
    } catch {
      return defaultPrefs(userId);
    }
  },

  async savePreferences(
    userId: number,
    prefs: Partial<NotificationPreferences>
  ): Promise<NotificationPreferences> {
    const existing = await this.getPreferences(userId);
    const updated: NotificationPreferences = { ...existing, ...prefs };

    const client = getSingleSupabaseClient();
    const remoteUid = resolveRemoteUserId(userId);
    if (!remoteUid || /^\d+$/.test(remoteUid)) {
      throw new Error('Unable to resolve user profile reference.');
    }

    const { data, error } = await client
      .from('notification_preferences')
      .upsert(
        {
          user_id: remoteUid,
          email_notifications: updated.marksReviewed,
          sms_notifications: updated.userInvites,
          in_app_notifications: updated.marksSubmitted,
          marks_submitted: updated.marksSubmitted,
          marks_reviewed: updated.marksReviewed,
          imports_completed: updated.importsCompleted,
          user_invites: updated.userInvites,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      )
      .select();

    if (error) {
      throw new Error(error.message || 'Unable to save notification preferences.');
    }
    if (!data || data.length === 0) {
      throw new Error('You do not have access to this, or the record no longer exists');
    }

    return updated;
  },

  checkExpiredActivationsOnce(): void {
    // Scheduled backend edge cron (activation-expiry) authoritative sweep
  },
};
