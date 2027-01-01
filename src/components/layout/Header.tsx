import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Bell,
  Calendar,
  ChevronDown,
  Lock,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  User as UserIcon,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { UserAvatar } from '@/src/components/ui/UserAvatar';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { NotificationPopover } from '@/src/features/notifications/components/NotificationPopover';
import { NotificationSettingsModal } from '@/src/features/notifications/components/NotificationSettingsModal';
import { cn } from '@/src/lib/format';
import { getDropdownVariants } from '@/src/lib/motion';
import { ROLE_LABELS } from '@/src/lib/permissions';
import { authService } from '@/src/services';
import { scopeService } from '@/src/services/scopeService';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';
import { CommandPalette } from './CommandPalette';

export const Header: React.FC = () => {
  const { user, notifications, clearSession } = useAuthStore();
  const { availableYears, selectedYear, setAcademicYear } = useFilterStore();
  const { isNavCollapsed, toggleNavCollapsed, setMobileNavOpen, addToast } =
    useUiStore();
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();

  const [cmdOpen, setCmdOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifSettingsOpen, setNotifSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const bellButtonRef = useRef<HTMLButtonElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = notifications.filter((n) => !n.readAt).length;
  const unreadLabel = unreadCount > 9 ? '9+' : String(unreadCount);
  const primaryRole = user?.roles[0] ? ROLE_LABELS[user.roles[0]] : '';
  const scopeSummary = React.useMemo(
    () => scopeService.getPortalScopeSummary(user),
    [user]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (
        profileRef.current &&
        !profileRef.current.contains(e.target as Node)
      ) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const handleConfirmSignOut = async () => {
    try {
      setSigningOut(true);
      await authService.logout();
      clearSession();
      setSignOutConfirmOpen(false);
      addToast({
        title: 'You have been signed out',
        variant: 'info',
      });
      navigate('/login', { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 h-16 w-full bg-white border-b border-[#ECECEC] px-4 sm:px-6 flex items-center gap-3 shrink-0 no-print">
        {/* 1. Sidebar toggle */}
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open navigation menu"
          className="lg:hidden h-9 w-9 rounded-[10px] border border-[#ECECEC] flex items-center justify-center text-ink-700 hover:bg-[#F7F7F8] cursor-pointer shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={toggleNavCollapsed}
          aria-label={
            isNavCollapsed
              ? 'Expand navigation panel'
              : 'Collapse navigation panel'
          }
          className="hidden lg:flex h-9 w-9 rounded-[10px] border border-[#ECECEC] items-center justify-center text-ink-500 hover:bg-[#F7F7F8] hover:text-ink-900 cursor-pointer shrink-0 transition-colors"
        >
          {isNavCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>

        {/* 2. Global search */}
        <button
          type="button"
          onClick={() => setCmdOpen(true)}
          aria-label="Search pages and records"
          className="flex-1 min-w-[160px] sm:min-w-[200px] max-w-[520px] flex items-center justify-between gap-3 h-9 px-3.5 rounded-full bg-[#F4F4F5] hover:bg-[#ECECEF] text-[13px] text-ink-500 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-4 w-4 text-ink-500 shrink-0" />
            <span className="truncate">Search pages, subjects...</span>
          </span>
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-white border border-[#DCDCDC] text-[11px] font-bold text-ink-500 shrink-0">
            ⌘K
          </kbd>
        </button>

        {/* 3. Spacer */}
        <div className="flex-1" />

        {/* 4. Academic Year chip (never truncated, short on <1024px) */}
        <div className="relative flex items-center gap-1.5 bg-[#FFF7EA] border border-primary-500/25 rounded-full px-3 py-1.5 shrink-0 whitespace-nowrap">
          <Calendar className="h-3.5 w-3.5 text-primary-700 shrink-0" />
          <label htmlFor="header-year-select" className="sr-only">
            Academic Year
          </label>
          <span className="lg:hidden text-[12px] font-bold text-primary-700 pointer-events-none select-none">
            {selectedYear.yearLabel}
          </span>
          <select
            id="header-year-select"
            value={selectedYear.id}
            onChange={(e) => {
              const id = Number(e.target.value);
              setAcademicYear(id);
              const target = availableYears.find((y) => y.id === id);
              if (target && !target.isCurrent) {
                addToast({
                  title: `Viewing ${target.yearLabel} (read-only)`,
                  description: 'Historical academic years cannot be modified.',
                  variant: 'warning',
                });
              }
            }}
            className={cn(
              'bg-transparent text-[12px] font-bold text-primary-700 cursor-pointer focus:outline-none',
              'lg:static lg:opacity-100 lg:w-auto lg:pr-1',
              'max-lg:absolute max-lg:inset-0 max-lg:opacity-0 max-lg:w-full'
            )}
          >
            {availableYears.map((yr) => (
              <option key={yr.id} value={yr.id}>
                Academic Year {yr.yearLabel}{' '}
                {yr.isCurrent ? '(Current)' : '(Read-only)'}
              </option>
            ))}
          </select>
        </div>

        {/* 5. Notification bell */}
        <div className="relative shrink-0">
          <button
            ref={bellButtonRef}
            type="button"
            onClick={() => setNotifOpen((o) => !o)}
            aria-label="Notifications"
            aria-expanded={notifOpen}
            className={cn(
              'relative h-9 w-9 rounded-full border bg-white hover:bg-[#F7F7F8] flex items-center justify-center text-ink-700 cursor-pointer transition-colors',
              notifOpen
                ? 'border-primary-500/40 bg-[#FFF7EA] text-primary-700'
                : 'border-[#ECECEC]'
            )}
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 && (
              <motion.span
                key={unreadLabel}
                initial={prefersReducedMotion ? false : { scale: 1.25 }}
                animate={{ scale: 1 }}
                transition={{ duration: 0.22 }}
                className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-primary-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums"
              >
                {unreadLabel}
              </motion.span>
            )}
          </button>

          <NotificationPopover
            open={notifOpen}
            onClose={() => setNotifOpen(false)}
            bellButtonRef={bellButtonRef}
            onOpenSettings={() => setNotifSettingsOpen(true)}
          />
        </div>

        {/* 6. Profile dropdown */}
        <div ref={profileRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setProfileOpen((o) => !o)}
            aria-expanded={profileOpen}
            aria-label="Open profile menu"
            className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full border border-[#ECECEC] hover:bg-[#F7F7F8] transition-colors cursor-pointer"
          >
            <UserAvatar
              userId={user?.id}
              name={user?.fullName ?? 'User'}
              size="sm"
              loading="eager"
            />
            <div className="hidden md:flex flex-col items-start text-left max-w-[180px]">
              <span className="text-[12px] font-bold text-ink-900 truncate w-full">
                {user?.fullName ?? 'User'}
              </span>
              <span className="flex items-center gap-1.5 text-[11px] text-ink-500 w-full">
                <span className="truncate">{primaryRole}</span>
                {scopeSummary.isSingleCourse && scopeSummary.courseCode ? (
                  <span
                    data-testid="header-course-badge"
                    className="inline-flex items-center px-1.5 py-0.5 rounded bg-primary-100 text-primary-700 text-[10px] font-bold leading-none shrink-0"
                  >
                    {scopeSummary.courseCode}
                  </span>
                ) : scopeSummary.isSuperAdmin ? (
                  <span
                    data-testid="header-scope-label"
                    className="text-[10px] font-medium text-ink-500 shrink-0"
                  >
                    · All courses
                  </span>
                ) : null}
              </span>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-ink-500 shrink-0" />
          </button>

          <AnimatePresence>
            {profileOpen && (
              <motion.div
                variants={getDropdownVariants(prefersReducedMotion)}
                initial="initial"
                animate="animate"
                exit="exit"
                style={{ transformOrigin: 'top right' }}
                className="absolute right-0 top-full mt-2 w-64 bg-white rounded-[18px] shadow-card-hover border border-[#ECECEC] p-2 z-50"
              >
                <div className="px-3 py-2.5 border-b border-[#ECECEC] flex items-center gap-2.5">
                  <UserAvatar
                    userId={user?.id}
                    name={user?.fullName ?? 'User'}
                    size="sm"
                    loading="eager"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[14px] font-bold text-ink-900 truncate">
                        {user?.fullName}
                      </p>
                      {scopeSummary.isSingleCourse && scopeSummary.courseCode ? (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-primary-100 text-primary-700 text-[10px] font-bold shrink-0">
                          {scopeSummary.courseCode}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[12px] text-ink-500 truncate">
                      {user?.email}
                    </p>
                  </div>
                </div>

                <div className="py-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/profile');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[13px] text-ink-900 hover:bg-[#F7F7F8] cursor-pointer"
                  >
                    <UserIcon className="h-4 w-4 text-ink-500" />
                    <span>My Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/profile?tab=security');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[13px] text-ink-900 hover:bg-[#F7F7F8] cursor-pointer"
                  >
                    <Lock className="h-4 w-4 text-ink-500" />
                    <span>Change Password</span>
                  </button>
                </div>

                <div className="pt-1.5 border-t border-[#ECECEC]">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      setSignOutConfirmOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[13px] font-bold text-danger hover:bg-[#FDECEC] transition-colors cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Sign out</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />

      <NotificationSettingsModal
        open={notifSettingsOpen}
        onClose={() => setNotifSettingsOpen(false)}
      />

      <ConfirmDialog
        open={signOutConfirmOpen}
        onClose={() => setSignOutConfirmOpen(false)}
        onConfirm={handleConfirmSignOut}
        title="Sign out"
        description="Are you sure you want to sign out of your institutional session?"
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        variant="danger"
        loading={signingOut}
      />
    </>
  );
};
