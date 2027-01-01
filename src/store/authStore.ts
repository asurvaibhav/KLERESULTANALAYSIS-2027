import { create } from 'zustand';
import { authService } from '@/src/services/authService';
import { notificationService } from '@/src/services/notificationService';
import { profileMediaService } from '@/src/services/profileMediaService';
import type { AuthUser, NotificationItem } from '@/src/types';

interface AuthState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  profileMissing: boolean;
  profileMissingEmail: string | null;
  isDirectLoginFallback: boolean;
  sessionExpiredNotice: boolean;
  hydrated: boolean;
  accessToken: string | null;
  notifications: NotificationItem[];
  hydrateSession: () => Promise<void>;
  setSessionUser: (user: AuthUser, token?: string) => void;
  setProfileMissing: (missing: boolean, email?: string | null) => void;
  setDirectLoginFallback: (active: boolean) => void;
  clearSession: () => void;
  clearExpiredNotice: () => void;
  refreshNotifications: () => void;
  markNotificationRead: (id: number) => void;
  markNotificationUnread: (id: number) => void;
  toggleNotificationRead: (id: number) => void;
  markAllNotificationsRead: () => void;
  markNotificationsReadBulk: (ids: number[]) => void;
  deleteNotificationsBulk: (ids: number[]) => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  profileMissing: false,
  profileMissingEmail: null,
  isDirectLoginFallback: false,
  sessionExpiredNotice: false,
  hydrated: false,
  accessToken: null,
  notifications: [],

  hydrateSession: async () => {
    try {
      const sessionResult = await authService.getSession();
      if (!sessionResult) {
        set({
          user: null,
          isAuthenticated: false,
          profileMissing: false,
          profileMissingEmail: null,
          hydrated: true,
          accessToken: null,
          notifications: [],
        });
        return;
      }

      if ('profileMissing' in sessionResult) {
        set({
          user: null,
          isAuthenticated: false,
          profileMissing: true,
          profileMissingEmail: sessionResult.email,
          hydrated: true,
          accessToken: null,
          notifications: [],
        });
        return;
      }

      const activeUser = sessionResult.user;
      set({
        user: activeUser,
        isAuthenticated: true,
        profileMissing: false,
        profileMissingEmail: null,
        sessionExpiredNotice: false,
        hydrated: true,
        accessToken: sessionResult.token,
      });

      void notificationService
        .listForUser(activeUser.id)
        .then((notifs) => set({ notifications: notifs }))
        .catch(() => undefined);

      void profileMediaService
        .fetchMyProfile()
        .then((freshProfile) => {
          if (freshProfile) {
            set({ user: freshProfile });
          }
        })
        .catch(() => undefined);
    } catch {
      set({
        user: null,
        isAuthenticated: false,
        profileMissing: false,
        profileMissingEmail: null,
        sessionExpiredNotice: false,
        hydrated: true,
        accessToken: null,
        notifications: [],
      });
    }
  },

  setSessionUser: (user, token) => {
    set((state) => ({
      user,
      isAuthenticated: true,
      profileMissing: false,
      profileMissingEmail: null,
      sessionExpiredNotice: false,
      hydrated: true,
      accessToken: token ?? state.accessToken,
    }));
    void notificationService
      .listForUser(user.id)
      .then((notifs) => set({ notifications: notifs }))
      .catch(() => undefined);
  },

  setProfileMissing: (missing, email) =>
    set({ profileMissing: missing, profileMissingEmail: email ?? null }),

  setDirectLoginFallback: (active) => set({ isDirectLoginFallback: active }),

  clearSession: () => {
    profileMediaService.clearMemoryCache();
    void authService.logout().catch(() => undefined);
    set({
      user: null,
      isAuthenticated: false,
      profileMissing: false,
      profileMissingEmail: null,
      accessToken: null,
      notifications: [],
    });
  },

  clearExpiredNotice: () => set({ sessionExpiredNotice: false }),

  refreshNotifications: () => {
    const userId = get().user?.id;
    if (!userId) {
      set({ notifications: [] });
      return;
    }
    void notificationService
      .listForUser(userId)
      .then((notifs) => set({ notifications: notifs }))
      .catch(() => undefined);
  },

  markNotificationRead: (id) => {
    void notificationService.markRead(id);
    const nowIso = new Date().toISOString();
    set((state) => ({
      notifications: state.notifications.map((n) =>
        n.id === id ? { ...n, readAt: nowIso } : n
      ),
    }));
  },

  markNotificationUnread: (id) => {
    void notificationService.markUnread(id);
    set((state) => ({
      notifications: state.notifications.map((n) =>
        n.id === id ? { ...n, readAt: null } : n
      ),
    }));
  },

  toggleNotificationRead: (id) => {
    void notificationService.toggleRead(id);
    const nowIso = new Date().toISOString();
    set((state) => ({
      notifications: state.notifications.map((n) =>
        n.id === id ? { ...n, readAt: n.readAt ? null : nowIso } : n
      ),
    }));
  },

  markAllNotificationsRead: () => {
    const userId = get().user?.id;
    if (!userId) return;
    void notificationService.markAllRead(userId);
    const nowIso = new Date().toISOString();
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, readAt: nowIso })),
    }));
  },

  markNotificationsReadBulk: (ids) => {
    void notificationService.markManyRead(ids);
    const idSet = new Set(ids);
    const nowIso = new Date().toISOString();
    set((state) => ({
      notifications: state.notifications.map((n) =>
        idSet.has(n.id) ? { ...n, readAt: nowIso } : n
      ),
    }));
  },

  deleteNotificationsBulk: (ids) => {
    notificationService.deleteMany(ids);
    const idSet = new Set(ids);
    set((state) => ({
      notifications: state.notifications.filter((n) => !idSet.has(n.id)),
    }));
  },
}));

notificationService.subscribe(() => {
  const { user, refreshNotifications } = useAuthStore.getState();
  if (user) {
    refreshNotifications();
  }
});
