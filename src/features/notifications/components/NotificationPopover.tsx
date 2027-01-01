import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowUpRight,
  Bell,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { canUserAccessRoute } from '@/src/app/navConfig';
import { cn, getNotificationDateGroup } from '@/src/lib/format';
import { MOTION_DURATIONS, MOTION_EASE } from '@/src/lib/motion';
import { useAuthStore } from '@/src/store/authStore';
import type { NotificationItem } from '@/src/types';
import { FeaturedActionCard } from './FeaturedActionCard';
import { NotificationRow } from './NotificationRow';

export interface NotificationPopoverProps {
  open: boolean;
  onClose: () => void;
  bellButtonRef: React.RefObject<HTMLButtonElement | null>;
  onOpenSettings: () => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

type FilterMode = 'all' | 'unread';

const GROUP_ORDER = ['Today', 'Yesterday', 'Earlier'] as const;

export const NotificationPopover: React.FC<NotificationPopoverProps> = ({
  open,
  onClose,
  bellButtonRef,
  onOpenSettings,
  loading = false,
  error = null,
  onRetry,
}) => {
  const {
    user,
    notifications,
    markNotificationRead,
    toggleNotificationRead,
    markAllNotificationsRead,
  } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const prefersReducedMotion = useReducedMotion();

  const [filter, setFilter] = useState<FilterMode>('all');
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [childModalOpen, setChildModalOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(max-width: 639px)').matches
      : false
  );

  const panelRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const prevOpenRef = useRef(false);
  const initialRouteKeyRef = useRef(`${location.pathname}${location.search}`);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia('(max-width: 639px)');
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mql.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  // Close on route change
  useEffect(() => {
    const currentKey = `${location.pathname}${location.search}`;
    if (open && currentKey !== initialRouteKeyRef.current) {
      onClose();
    }
    initialRouteKeyRef.current = currentKey;
  }, [location.pathname, location.search, open, onClose]);

  // Focus management: focus inside panel on open, return focus to bell on close
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      initialRouteKeyRef.current = `${location.pathname}${location.search}`;
      setFocusedIndex(-1);
      requestAnimationFrame(() => {
        panelRef.current?.focus();
      });
    } else if (!open && prevOpenRef.current) {
      requestAnimationFrame(() => {
        bellButtonRef.current?.focus();
      });
    }
    prevOpenRef.current = open;
  }, [open, bellButtonRef, location.pathname, location.search]);

  // Outside click & Escape handling
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !childModalOpen) {
        e.preventDefault();
        onClose();
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (childModalOpen) return;
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        bellButtonRef.current &&
        !bellButtonRef.current.contains(target)
      ) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [open, onClose, bellButtonRef, childModalOpen]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.readAt).length,
    [notifications]
  );

  const visibleItems = useMemo(() => {
    const filtered =
      filter === 'unread'
        ? notifications.filter((n) => !n.readAt)
        : notifications;
    return filtered.slice(0, 30);
  }, [notifications, filter]);

  const groupedItems = useMemo(() => {
    const map: Record<(typeof GROUP_ORDER)[number], NotificationItem[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };
    for (const item of visibleItems) {
      const group = getNotificationDateGroup(item.createdAt);
      map[group].push(item);
    }
    return GROUP_ORDER.map((group) => ({
      group,
      items: map[group],
    })).filter((g) => g.items.length > 0);
  }, [visibleItems]);

  const handleSelectRow = (item: NotificationItem) => {
    if (!item.readAt) {
      markNotificationRead(item.id);
    }
    onClose();
    if (item.route) {
      const cleanPath = item.route.split('?')[0];
      if (canUserAccessRoute(user, cleanPath)) {
        navigate(item.route);
        return;
      }
    }
    navigate('/notifications');
  };

  const handleToggleRead = (item: NotificationItem) => {
    toggleNotificationRead(item.id);
  };

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (visibleItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.min(focusedIndex + 1, visibleItems.length - 1);
      setFocusedIndex(next);
      const rowEls = listRef.current?.querySelectorAll<HTMLElement>('[role="listitem"]');
      rowEls?.[next]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = Math.max(focusedIndex - 1, 0);
      setFocusedIndex(prev);
      const rowEls = listRef.current?.querySelectorAll<HTMLElement>('[role="listitem"]');
      rowEls?.[prev]?.focus();
    }
  };

  let flatRenderCounter = 0;

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Mobile bottom-sheet backdrop */}
          {isMobile && (
            <motion.div
              key="notif-mobile-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: MOTION_DURATIONS.fast }}
              onClick={onClose}
              className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px] sm:hidden"
              aria-hidden="true"
            />
          )}

          <motion.div
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal={isMobile ? 'true' : undefined}
            aria-label="Notifications panel"
            initial={
              prefersReducedMotion
                ? { opacity: 1 }
                : isMobile
                ? { opacity: 0, y: 24 }
                : { opacity: 0, scale: 0.97 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : isMobile
                ? { opacity: 1, y: 0 }
                : { opacity: 1, scale: 1 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : isMobile
                ? { opacity: 0, y: 24 }
                : { opacity: 0, scale: 0.97 }
            }
            transition={{
              duration: 0.2,
              ease: MOTION_EASE,
            }}
            style={
              isMobile
                ? { transformOrigin: 'bottom center' }
                : { transformOrigin: 'top right' }
            }
            className={cn(
              'notification-glass-panel p-5 flex flex-col focus:outline-none z-50',
              isMobile
                ? 'fixed inset-x-0 bottom-0 w-full max-h-[85dvh] rounded-t-[24px] rounded-b-none'
                : 'absolute right-0 top-full mt-2.5 w-[420px] max-w-[calc(100vw-24px)] max-h-[min(640px,calc(100dvh-96px))] rounded-[24px]'
            )}
          >
            {/* Header */}
            <div className="shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-[18px] font-extrabold text-ink-900 tracking-[-0.01em]">
                    Notifications
                  </h2>
                  <span className="inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-full bg-primary-100 text-primary-700 text-[12px] font-bold tabular-nums">
                    {unreadCount}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={unreadCount === 0}
                    onClick={markAllNotificationsRead}
                    className={cn(
                      'px-2.5 py-1 rounded-[10px] text-[12px] font-bold transition-colors',
                      unreadCount === 0
                        ? 'text-ink-300 cursor-not-allowed'
                        : 'text-primary-700 hover:bg-[rgba(254,235,208,0.65)] cursor-pointer'
                    )}
                  >
                    Mark all as read
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close notifications"
                    className="h-8 w-8 rounded-full flex items-center justify-center text-ink-500 hover:text-ink-900 hover:bg-[rgba(254,235,208,0.65)] transition-colors cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Filter Tabs (All / Unread) */}
              <div
                className="mt-3 mb-3.5 inline-flex items-center p-1 rounded-full bg-[rgba(255,255,255,0.72)] border border-[rgba(236,220,196,0.9)]"
                role="tablist"
                aria-label="Filter notifications"
              >
                {(['all', 'unread'] as const).map((tab) => {
                  const active = filter === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFilter(tab)}
                      className={cn(
                        'relative px-3.5 py-1 rounded-full text-[12px] font-bold transition-colors cursor-pointer z-10',
                        active
                          ? 'text-ink-900'
                          : 'text-ink-500 hover:text-ink-900'
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="notif-filter-pill"
                          transition={{
                            duration: prefersReducedMotion ? 0 : 0.18,
                            ease: MOTION_EASE,
                          }}
                          className="absolute inset-0 rounded-full bg-white shadow-[0_2px_6px_rgba(120,70,0,0.10)] -z-10"
                        />
                      )}
                      <span>
                        {tab === 'all' ? 'All' : `Unread (${unreadCount})`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Featured Action Card */}
            <FeaturedActionCard
              onClosePopover={onClose}
              onModalActiveChange={setChildModalOpen}
            />

            {/* Scrollable Notification List */}
            <div
              ref={listRef}
              onKeyDown={handleListKeyDown}
              role="list"
              aria-label="Notification items"
              className="notification-scroll-area min-h-0 flex-1 overflow-y-auto pt-3 pb-3 -mx-2 px-2 space-y-4"
            >
              {loading ? (
                <div className="space-y-2.5 py-1">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-3 p-3 rounded-[16px] bg-white/70 animate-pulse"
                    >
                      <div className="h-10 w-10 rounded-full bg-[#F2E5CF] shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 w-3/5 rounded bg-[#F2E5CF]" />
                        <div className="h-3 w-full rounded bg-[#F7EFE1]" />
                        <div className="h-2.5 w-1/3 rounded bg-[#F7EFE1]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : error ? (
                <div className="py-10 px-4 text-center flex flex-col items-center">
                  <div className="h-12 w-12 rounded-full bg-[#FDECEC] text-danger flex items-center justify-center mb-3">
                    <AlertCircle className="h-6 w-6" />
                  </div>
                  <p className="text-[14px] font-bold text-ink-900">
                    Unable to load notifications
                  </p>
                  <p className="text-[12px] text-ink-500 mt-1">{error}</p>
                  {onRetry && (
                    <button
                      type="button"
                      onClick={onRetry}
                      className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-white border border-[#ECECEC] text-[12px] font-bold text-ink-700 hover:bg-[#F7F7F8] cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry
                    </button>
                  )}
                </div>
              ) : visibleItems.length === 0 ? (
                <div className="py-10 px-4 text-center flex flex-col items-center">
                  <div className="h-16 w-16 rounded-full bg-[#FFF7EA] border border-[#F5E6CC] text-primary-600 flex items-center justify-center mb-3">
                    <Bell className="h-8 w-8 stroke-[1.75]" />
                  </div>
                  <p className="text-[14px] font-bold text-ink-900">
                    {filter === 'unread' || notifications.length > 0
                      ? 'You are all caught up'
                      : 'No notifications yet'}
                  </p>
                  <p className="text-[12px] text-ink-500 mt-1 max-w-[260px]">
                    {filter === 'unread'
                      ? 'All unread alerts have been reviewed.'
                      : 'Marks submissions, review updates, and import activity will appear here.'}
                  </p>
                </div>
              ) : (
                groupedItems.map(({ group, items }) => (
                  <div key={group} className="space-y-1">
                    <p className="px-2 pb-1 text-[11px] font-bold uppercase tracking-[0.06em] text-ink-500">
                      {group}
                    </p>
                    <div className="space-y-1">
                      {items.map((item) => {
                        const itemIndex = flatRenderCounter++;
                        const delay = prefersReducedMotion
                          ? 0
                          : Math.min(itemIndex, 7) * 0.03;

                        return (
                          <motion.div
                            key={item.id}
                            initial={
                              prefersReducedMotion
                                ? false
                                : { opacity: 0, y: 6 }
                            }
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              duration: 0.16,
                              delay,
                              ease: MOTION_EASE,
                            }}
                          >
                            <NotificationRow
                              item={item}
                              onSelect={handleSelectRow}
                              onToggleRead={handleToggleRead}
                              isFocused={focusedIndex === itemIndex}
                              onFocusRow={() => setFocusedIndex(itemIndex)}
                              compact
                            />
                          </motion.div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Quiet Footer */}
            <div className="shrink-0 pt-3 mt-1 border-t border-[rgba(201,110,16,0.14)] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="inline-flex items-center gap-1.5 text-[12px] font-bold text-ink-500 hover:text-ink-900 transition-colors cursor-pointer py-1 px-1.5 rounded-[8px] hover:bg-[rgba(254,235,208,0.45)]"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Notification settings</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/notifications');
                }}
                className="inline-flex items-center gap-1 text-[12px] font-bold text-primary-700 hover:text-primary-600 transition-colors cursor-pointer py-1 px-1.5 rounded-[8px] hover:bg-[rgba(254,235,208,0.45)]"
              >
                <span>View all</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
