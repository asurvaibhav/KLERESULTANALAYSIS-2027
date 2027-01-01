import React from 'react';
import {
  BarChart3,
  FileBarChart,
  FileSpreadsheet,
  GraduationCap,
  Home,
  ShieldCheck,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import {
  getNavItemByPath,
  getRailShortcuts,
  type NavIconName,
} from '@/src/app/navConfig';
import { UserAvatar } from '@/src/components/ui/UserAvatar';
import { cn } from '@/src/lib/format';
import { useAuthStore } from '@/src/store/authStore';

const RAIL_ICONS: Partial<Record<NavIconName, React.ReactNode>> = {
  dashboard: <Home className="h-5 w-5" strokeWidth={1.75} />,
  students: <GraduationCap className="h-5 w-5" strokeWidth={1.75} />,
  'marks-entry': <FileSpreadsheet className="h-5 w-5" strokeWidth={1.75} />,
  'review-queue': <FileSpreadsheet className="h-5 w-5" strokeWidth={1.75} />,
  results: <BarChart3 className="h-5 w-5" strokeWidth={1.75} />,
  reports: <FileBarChart className="h-5 w-5" strokeWidth={1.75} />,
  audit: <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />,
};

export const IconRail: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  const navigate = useNavigate();

  const shortcuts = getRailShortcuts(user);
  const currentNav = getNavItemByPath(location.pathname);
  const isProfilePage = location.pathname === '/profile';

  return (
    <aside
      aria-label="Module shortcuts"
      className="hidden md:flex flex-col items-center justify-between w-[72px] shrink-0 h-full bg-primary-500 text-white py-4 px-2 select-none no-print"
    >
      <div className="flex flex-col items-center gap-6 w-full">
        <BrandLogo to="/dashboard" variant="icon" size="md" align="center" />

        <nav className="flex flex-col items-center gap-2.5 w-full">
          {shortcuts.map((item) => {
            const isActive = !isProfilePage && currentNav?.id === item.id;
            return (
              <div
                key={item.id}
                className="relative group flex justify-center w-full"
              >
                <button
                  type="button"
                  onClick={() => navigate(item.path)}
                  aria-label={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'h-11 w-11 rounded-full flex items-center justify-center transition-colors duration-150 cursor-pointer',
                    isActive
                      ? 'bg-white text-primary-600 shadow-sm'
                      : 'text-white/90 hover:bg-white/20 hover:text-white'
                  )}
                >
                  {RAIL_ICONS[item.icon] ?? (
                    <Home className="h-5 w-5" strokeWidth={1.75} />
                  )}
                </button>
                <span
                  role="tooltip"
                  className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute left-[64px] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-[8px] bg-ink-900 text-white text-[12px] font-bold whitespace-nowrap shadow-card"
                >
                  {item.label}
                </span>
              </div>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-col items-center gap-2.5 w-full">
        <div className="relative group flex justify-center w-full">
          <button
            type="button"
            onClick={() => navigate('/profile')}
            aria-label="My Profile"
            aria-current={isProfilePage ? 'page' : undefined}
            className={cn(
              'h-11 w-11 rounded-full flex items-center justify-center transition-all duration-150 cursor-pointer',
              isProfilePage
                ? 'ring-2 ring-white ring-offset-2 ring-offset-primary-500'
                : 'hover:ring-2 hover:ring-white/50'
            )}
          >
            <UserAvatar
              userId={user?.id}
              name={user?.fullName ?? 'User'}
              size="sm"
              loading="eager"
            />
          </button>
          <span
            role="tooltip"
            className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute left-[64px] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-[8px] bg-ink-900 text-white text-[12px] font-bold whitespace-nowrap shadow-card"
          >
            My Profile
          </span>
        </div>
      </div>
    </aside>
  );
};
