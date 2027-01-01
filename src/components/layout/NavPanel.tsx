import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  BarChart3,
  BookOpen,
  Calendar,
  CheckSquare,
  ClipboardCheck,
  Database,
  Download,
  FileBarChart,
  FileEdit,
  GraduationCap,
  Home,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import {
  getVisibleNavItems,
  NAV_CONFIG,
  NAV_GROUP_ORDER,
  isNavItemVisible,
  type NavIconName,
  type NavItemConfig,
} from '@/src/app/navConfig';
import { Button } from '@/src/components/ui/Button';
import { cn } from '@/src/lib/format';
import { MOTION_EASE, MOTION_SPRING } from '@/src/lib/motion';
import { ROLE_LABELS } from '@/src/lib/permissions';
import { api } from '@/src/services';
import { scopeService } from '@/src/services/scopeService';
import type { SubmissionDetailView } from '@/src/services/types';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';

const ICON_MAP: Record<NavIconName, React.ReactNode> = {
  dashboard: <Home className="h-5 w-5" strokeWidth={1.75} />,
  masters: <Database className="h-5 w-5" strokeWidth={1.75} />,
  users: <Users className="h-5 w-5" strokeWidth={1.75} />,
  'academic-year': <Calendar className="h-5 w-5" strokeWidth={1.75} />,
  allocations: <UserCheck className="h-5 w-5" strokeWidth={1.75} />,
  students: <GraduationCap className="h-5 w-5" strokeWidth={1.75} />,
  exams: <BookOpen className="h-5 w-5" strokeWidth={1.75} />,
  'marks-entry': <FileEdit className="h-5 w-5" strokeWidth={1.75} />,
  'review-queue': <ClipboardCheck className="h-5 w-5" strokeWidth={1.75} />,
  results: <BarChart3 className="h-5 w-5" strokeWidth={1.75} />,
  reports: <FileBarChart className="h-5 w-5" strokeWidth={1.75} />,
  export: <Download className="h-5 w-5" strokeWidth={1.75} />,
  audit: <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />,
  settings: <Settings className="h-5 w-5" strokeWidth={1.75} />,
};

export const NavPanel: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const selectedYear = useFilterStore((s) => s.selectedYear);
  const { isNavCollapsed, isMobileNavOpen, setMobileNavOpen } = useUiStore();
  const navigate = useNavigate();
  const location = useLocation();
  const prefersReducedMotion = useReducedMotion();
  const navRef = useRef<HTMLElement | null>(null);

  const { data: submissions = [] } = useQuery({
    queryKey: ['submissions', selectedYear?.id],
    queryFn: () => api.getSubmissions(selectedYear?.id ?? 3, user),
    enabled: Boolean(user),
  });

  const livePendingCount = React.useMemo(() => {
    return submissions.filter((s: SubmissionDetailView) => s.submission.status === 'submitted').length;
  }, [submissions]);

  const liveDraftCount = React.useMemo(() => {
    return submissions.filter(
      (s: SubmissionDetailView) =>
        s.submission.status === 'draft' || s.submission.status === 'returned'
    ).length;
  }, [submissions]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname, setMobileNavOpen]);

  useEffect(() => {
    if (!isMobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileNavOpen, setMobileNavOpen]);

  const visibleItems = getVisibleNavItems(user);
  const groupedItems = NAV_GROUP_ORDER.map((group) => ({
    group,
    items: visibleItems.filter((item) => item.group === group),
  })).filter((g) => g.items.length > 0);
  const scopeSummary = React.useMemo(
    () => scopeService.getPortalScopeSummary(user),
    [user]
  );
  const primaryRoleLabel = user?.roles[0]
    ? ROLE_LABELS[user.roles[0]] ?? user.roles[0]
    : '';

  const getItemBadgeCount = (item: NavItemConfig): number | null => {
    if (item.id === 'review-queue') {
      return livePendingCount > 0 ? livePendingCount : null;
    }
    if (item.id === 'marks-entry') {
      return liveDraftCount > 0 ? liveDraftCount : null;
    }
    return null;
  };

  // Context-aware bottom primary button: only shown when target route is enabled and permitted
  const primaryButton = (() => {
    if (!user) return null;
    const effectiveRoles =
      user.effectiveRoles && user.effectiveRoles.length > 0
        ? user.effectiveRoles
        : user.roles;
    const candidates: Array<{
      id: string;
      label: string;
      count: number | null;
      match: boolean;
    }> = [
      {
        id: 'review-queue',
        label: 'Review Queue',
        count: livePendingCount > 0 ? livePendingCount : null,
        match:
          (user.permissions.includes('MARKS_APPROVE') ||
            (user.inchargeOfferingIds?.length ?? 0) > 0) &&
          effectiveRoles.some(
            (r) =>
              r === 'SUPER_ADMIN' ||
              r === 'COLLEGE_ADMIN' ||
              r === 'ACADEMIC_COORDINATOR' ||
              r === 'SUBJECT_INCHARGE'
          ),
      },
      {
        id: 'results',
        label: 'My Subjects',
        count: null,
        match:
          effectiveRoles.includes('SUBJECT_INCHARGE') &&
          !effectiveRoles.includes('FACULTY'),
      },
      {
        id: 'marks-entry',
        label: 'Enter Marks',
        count: liveDraftCount > 0 ? liveDraftCount : null,
        match: user.permissions.includes('MARKS_EDIT'),
      },
    ];

    for (const cand of candidates) {
      if (!cand.match) continue;
      const cfg = NAV_CONFIG.find((n) => n.id === cand.id);
      if (cfg && isNavItemVisible(user, cfg)) {
        return { label: cand.label, count: cand.count, to: cfg.path };
      }
    }
    return null;
  })();

  const handleNavKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const links = navRef.current?.querySelectorAll<HTMLAnchorElement>(
      'a[data-nav-item="true"]'
    );
    if (!links || links.length === 0) return;
    const list = Array.from(links);
    const currentIdx = list.findIndex((el) => el === document.activeElement);
    if (currentIdx === -1) return;
    e.preventDefault();
    const nextIdx =
      e.key === 'ArrowDown'
        ? (currentIdx + 1) % list.length
        : (currentIdx - 1 + list.length) % list.length;
    list[nextIdx].focus();
  };

  const renderPanelContent = (mobile: boolean) => (
    <div className="flex flex-col h-full bg-white w-[264px] shrink-0 border-r border-[#ECECEC] select-none">
      {/* Brand header — single institutional lockup */}
      <div className="h-16 px-5 border-b border-[#ECECEC] flex items-center justify-between gap-2 shrink-0">
        <BrandLogo variant="full" size="md" align="left" />
        {mobile && (
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="h-8 w-8 rounded-[8px] flex items-center justify-center text-ink-500 hover:bg-[#F7F7F8] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {user && (
        <div className="px-5 py-2.5 border-b border-[#ECECEC] bg-[#FAFAFA] flex items-center justify-between gap-2 text-[11px] shrink-0">
          <span className="font-semibold text-ink-600 truncate">
            {primaryRoleLabel}
          </span>
          {scopeSummary.isSingleCourse && scopeSummary.courseCode ? (
            <span
              data-testid="sidebar-course-badge"
              className="inline-flex items-center px-2 py-0.5 rounded bg-primary-100 text-primary-700 font-bold tracking-wide shrink-0"
            >
              {scopeSummary.courseCode}
            </span>
          ) : scopeSummary.isSuperAdmin ? (
            <span
              data-testid="sidebar-scope-label"
              className="text-ink-500 font-medium shrink-0"
            >
              All courses
            </span>
          ) : null}
        </div>
      )}

      {/* Grouped navigation */}
      <nav
        ref={mobile ? undefined : navRef}
        aria-label="Main navigation"
        onKeyDown={handleNavKeyDown}
        className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
      >
        {groupedItems.map(({ group, items }) => (
          <div key={group || 'root'} className="space-y-1">
            {group !== '' && (
              <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">
                {group}
              </p>
            )}
            {items.map((item) => {
              const badgeCount = getItemBadgeCount(item);
              return (
                <NavLink
                  key={item.id}
                  to={item.path}
                  end={item.end}
                  data-nav-item="true"
                  onClick={() => mobile && setMobileNavOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex items-center justify-between gap-2.5 h-[44px] px-3 rounded-[12px] text-[14px] transition-colors duration-150 whitespace-nowrap',
                      isActive
                        ? 'bg-primary-100 text-primary-700 font-bold'
                        : 'text-ink-700 font-normal hover:bg-[#F7F7F8] hover:text-ink-900'
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <motion.span
                          layoutId={
                            mobile
                              ? 'nav-active-mobile'
                              : 'nav-active-indicator'
                          }
                          transition={
                            prefersReducedMotion
                              ? { duration: 0.05 }
                              : MOTION_SPRING
                          }
                          aria-hidden="true"
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-primary-500"
                        />
                      )}
                      <span className="flex items-center gap-3 min-w-0">
                        <span
                          className={cn(
                            'shrink-0 transition-transform duration-150 group-hover:translate-x-[2px]',
                            isActive ? 'text-primary-500' : 'text-ink-500'
                          )}
                        >
                          {ICON_MAP[item.icon]}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {badgeCount !== null && (
                        <span
                          className={cn(
                            'px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums shrink-0',
                            isActive
                              ? 'bg-primary-500 text-white'
                              : 'bg-[#F4F4F5] text-ink-700'
                          )}
                        >
                          {badgeCount}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Context-aware primary action button */}
      {primaryButton && (
        <div className="p-3 border-t border-[#ECECEC] shrink-0">
          <Button
            variant="primary"
            className="w-full"
            leftIcon={<CheckSquare className="h-4 w-4" />}
            onClick={() => {
              navigate(primaryButton.to);
              if (mobile) setMobileNavOpen(false);
            }}
          >
            <span>{primaryButton.label}</span>
            {primaryButton.count !== null && primaryButton.count > 0 && (
              <span className="ml-1 px-2 py-0.5 rounded-full bg-white/25 text-white text-[11px] font-bold tabular-nums">
                {primaryButton.count}
              </span>
            )}
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <motion.aside
        aria-label="Navigation sidebar"
        initial={false}
        animate={{
          width: isNavCollapsed ? 0 : 264,
          opacity: isNavCollapsed ? 0 : 1,
        }}
        transition={{
          duration: prefersReducedMotion ? 0 : 0.28,
          ease: MOTION_EASE,
        }}
        className="hidden lg:block h-full overflow-hidden shrink-0 no-print"
      >
        {renderPanelContent(false)}
      </motion.aside>

      <AnimatePresence>
        {isMobileNavOpen && (
          <motion.div
            key="mobile-nav-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex lg:hidden bg-black/40 no-print"
            onClick={() => setMobileNavOpen(false)}
          >
            <motion.aside
              initial={prefersReducedMotion ? { opacity: 0 } : { x: -264 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { x: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { x: -264 }}
              transition={{ duration: 0.24, ease: MOTION_EASE }}
              className="h-full shadow-card-hover"
              onClick={(e) => e.stopPropagation()}
            >
              {renderPanelContent(true)}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
