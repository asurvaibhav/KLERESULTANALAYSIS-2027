import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  LayoutDashboard,
  Search,
  User,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getVisibleNavItems } from '@/src/app/navConfig';
import { UserAvatar } from '@/src/components/ui/UserAvatar';
import { cn } from '@/src/lib/format';
import { getModalPanelVariants, MOTION_DURATIONS } from '@/src/lib/motion';
import { api } from '@/src/services';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface PaletteEntry {
  key: string;
  section: 'Pages' | 'Subjects' | 'Students' | 'Faculty';
  label: string;
  meta?: string;
  path: string;
  userId?: number;
  icon: 'page' | 'profile' | 'subject' | 'student' | 'faculty';
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const user = useAuthStore((s) => s.user);
  const academicYearId = useFilterStore((s) => s.academicYearId);
  const navigate = useNavigate();
  const prefersReducedMotion = useReducedMotion();

  const { data: masters } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
    enabled: open && Boolean(user),
  });

  const canSearchUsers = Boolean(
    user?.permissions.includes('USERS_VIEW') ||
      user?.roles.includes('SUPER_ADMIN') ||
      user?.roles.includes('COLLEGE_ADMIN')
  );

  const { data: students = [] } = useQuery({
    queryKey: ['cmd-students', academicYearId, user?.id],
    queryFn: () =>
      api.getStudents({ academicYearId: academicYearId ?? 3 }, user),
    enabled: open && Boolean(user),
  });

  const { data: usersList = [] } = useQuery({
    queryKey: ['cmd-users', user?.id],
    queryFn: () => api.getUsers(user),
    enabled: open && Boolean(user) && canSearchUsers,
  });

  const visiblePages = useMemo(() => getVisibleNavItems(user), [user]);
  const hasReportsRoute = visiblePages.some((p) => p.path === '/reports');
  const hasUsersRoute = visiblePages.some((p) => p.path === '/users');
  const q = query.trim().toLowerCase();

  const entries: PaletteEntry[] = useMemo(() => {
    const list: PaletteEntry[] = [];

    for (const p of visiblePages) {
      if (!q || p.label.toLowerCase().includes(q)) {
        list.push({
          key: `page-${p.id}`,
          section: 'Pages',
          label: p.label,
          path: p.path,
          icon: 'page',
        });
      }
    }

    if (!q || 'notifications alerts activity feed'.includes(q)) {
      list.push({
        key: 'page-notifications',
        section: 'Pages',
        label: 'Notifications',
        meta: 'Alerts & Activity',
        path: '/notifications',
        icon: 'page',
      });
    }

    if (!q || 'my profile account security password'.includes(q)) {
      list.push({
        key: 'page-profile',
        section: 'Pages',
        label: 'My Profile',
        meta: 'Account & Security',
        path: '/profile',
        icon: 'profile',
      });
    }

    const subjects = (masters?.subjects ?? [])
      .filter(
        (s) =>
          !q ||
          s.subjectName.toLowerCase().includes(q) ||
          s.subjectCode.toLowerCase().includes(q)
      )
      .slice(0, 5);

    for (const s of subjects) {
      list.push({
        key: `subj-${s.id}`,
        section: 'Subjects',
        label: s.subjectName,
        meta: s.subjectCode,
        path: `/dashboard?subj=${s.id}`,
        icon: 'subject',
      });
    }

    const matchedStudents = students
      .filter(
        (row) =>
          !q ||
          row.student.fullName.toLowerCase().includes(q) ||
          row.student.admissionNumber.toLowerCase().includes(q) ||
          row.enrolment.rollNumber.toLowerCase().includes(q) ||
          row.courseCode.toLowerCase().includes(q)
      )
      .slice(0, 5);

    for (const row of matchedStudents) {
      list.push({
        key: `stu-${row.student.id}`,
        section: 'Students',
        label: row.student.fullName,
        meta: `${row.courseCode} · ${row.enrolment.rollNumber}`,
        path: hasReportsRoute
          ? `/reports?studentId=${row.student.id}`
          : `/students?search=${encodeURIComponent(row.student.admissionNumber)}`,
        icon: 'student',
      });
    }

    const facultyMatches = usersList
      .filter(
        (u) =>
          u.roles.includes('FACULTY') ||
          u.roles.includes('SUBJECT_INCHARGE') ||
          u.roles.includes('ACADEMIC_COORDINATOR')
      )
      .filter(
        (u) =>
          !q ||
          u.fullName.toLowerCase().includes(q) ||
          u.employeeCode.toLowerCase().includes(q) ||
          u.department.toLowerCase().includes(q)
      )
      .slice(0, 5);

    for (const u of facultyMatches) {
      list.push({
        key: `fac-${u.id}`,
        section: 'Faculty',
        label: u.fullName,
        meta: u.employeeCode || u.department,
        path: hasUsersRoute ? `/users?highlightUserId=${u.id}` : '/allocations',
        userId: u.id,
        icon: 'faculty',
      });
    }

    return list;
  }, [
    visiblePages,
    masters?.subjects,
    students,
    usersList,
    q,
    hasReportsRoute,
    hasUsersRoute,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) =>
          entries.length > 0 ? (prev + 1) % entries.length : 0
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          entries.length > 0 ? (prev - 1 + entries.length) % entries.length : 0
        );
        return;
      }
      if (e.key === 'Enter' && entries.length > 0) {
        e.preventDefault();
        const selected = entries[activeIndex] ?? entries[0];
        if (selected) {
          onClose();
          navigate(selected.path);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, entries, activeIndex, navigate]);

  const goTo = (path: string) => {
    onClose();
    navigate(path);
  };

  const sections: Array<{
    title: PaletteEntry['section'];
    items: PaletteEntry[];
  }> = [
    { title: 'Pages', items: entries.filter((e) => e.section === 'Pages') },
    { title: 'Subjects', items: entries.filter((e) => e.section === 'Subjects') },
    { title: 'Students', items: entries.filter((e) => e.section === 'Students') },
    { title: 'Faculty', items: entries.filter((e) => e.section === 'Faculty') },
  ];

  const renderIcon = (item: PaletteEntry) => {
    switch (item.icon) {
      case 'profile':
        return <User className="h-4 w-4 text-primary-500 shrink-0" />;
      case 'subject':
        return <BookOpen className="h-4 w-4 text-primary-500 shrink-0" />;
      case 'student':
        return (
          <UserAvatar
            name={item.label}
            size="sm"
            showPhoto={false}
            className="h-6 w-6 text-[10px] border-0"
          />
        );
      case 'faculty':
        return (
          <UserAvatar
            userId={item.userId}
            name={item.label}
            size="sm"
            className="h-6 w-6 text-[10px] border-0"
          />
        );
      default:
        return <LayoutDashboard className="h-4 w-4 text-primary-500 shrink-0" />;
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cmd-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: MOTION_DURATIONS.fast }}
          className="fixed inset-0 z-[65] bg-black/40 backdrop-blur-[1px] flex items-start justify-center pt-[10vh] px-4"
          role="dialog"
          aria-modal="true"
          aria-label="Global quick search"
          onClick={onClose}
        >
          <motion.div
            variants={getModalPanelVariants(prefersReducedMotion)}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white rounded-[20px] shadow-card-hover border border-[#ECECEC] overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 h-14 border-b border-[#ECECEC]">
              <Search className="h-5 w-5 text-ink-500 shrink-0" />
              <input
                autoFocus
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pages, subjects, students, or faculty..."
                className="flex-1 text-[14px] text-ink-900 placeholder:text-ink-300 bg-transparent focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close search"
                className="h-8 w-8 rounded-[8px] flex items-center justify-center text-ink-500 hover:bg-[#F7F7F8] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4">
              {entries.length === 0 ? (
                <p className="text-center py-6 text-[13px] text-ink-500">
                  No results
                </p>
              ) : (
                sections
                  .filter((s) => s.items.length > 0)
                  .map((sec) => (
                    <div key={sec.title}>
                      <p className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-500">
                        {sec.title}
                      </p>
                      <div className="space-y-0.5">
                        {sec.items.map((item) => {
                          const idx = entries.indexOf(item);
                          const isSelected = idx === activeIndex;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onMouseEnter={() => setActiveIndex(idx)}
                              onClick={() => goTo(item.path)}
                              className={cn(
                                'w-full flex items-center justify-between gap-3 px-3 py-2 rounded-[10px] text-left text-[14px] text-ink-900 cursor-pointer transition-colors',
                                isSelected ? 'bg-[#FFF7EA]' : 'hover:bg-[#F7F7F8]'
                              )}
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                {renderIcon(item)}
                                <span className="font-bold truncate">
                                  {item.label}
                                </span>
                                {item.section === 'Pages' && item.meta && (
                                  <span className="text-[12px] text-ink-500 shrink-0">
                                    {item.meta}
                                  </span>
                                )}
                              </span>
                              {item.section === 'Pages' ? (
                                <ArrowRight className="h-4 w-4 text-ink-300 shrink-0" />
                              ) : (
                                <span className="text-[12px] font-bold text-ink-500 shrink-0">
                                  {item.meta}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
