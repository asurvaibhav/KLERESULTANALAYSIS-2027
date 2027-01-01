import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Lock, ShieldAlert } from 'lucide-react';
import { Outlet, useLocation } from 'react-router-dom';
import { getPageTitleForPath } from '@/src/app/navConfig';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import { ToastContainer } from '@/src/components/ui/Toast';
import { useReadOnly } from '@/src/hooks/useReadOnly';
import { getPageVariants } from '@/src/lib/motion';
import { scopeService } from '@/src/services/scopeService';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { Header } from './Header';
import { IconRail } from './IconRail';
import { NavPanel } from './NavPanel';

export const AppShell: React.FC = () => {
  const user = useAuthStore((state) => state.user);
  const { isReadOnly, selectedYear, currentYear, returnToCurrentYear } =
    useReadOnly();
  const location = useLocation();
  const courseId = useFilterStore((state) => state.courseId);
  const semesterId = useFilterStore((state) => state.semesterId);
  const divisionId = useFilterStore((state) => state.divisionId);
  const subjectId = useFilterStore((state) => state.subjectId);
  const examTypeId = useFilterStore((state) => state.examTypeId);
  const mainRef = useRef<HTMLElement | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const [routeProgressVisible, setRouteProgressVisible] = useState(false);
  const noCourseAssigned = scopeService.hasNoCourseScope(user);
  const printFilters = [
    `Academic year: ${selectedYear.yearLabel}`,
    courseId !== null ? `Course ID: ${courseId}` : null,
    semesterId !== null ? `Semester ID: ${semesterId}` : null,
    divisionId !== null ? `Division ID: ${divisionId}` : null,
    subjectId !== null ? `Subject ID: ${subjectId}` : null,
    examTypeId !== null ? `Exam type ID: ${examTypeId}` : null,
  ]
    .filter((filter): filter is string => filter !== null)
    .join(' | ');

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
    document.title = getPageTitleForPath(location.pathname);

    setRouteProgressVisible(true);
    const timer = window.setTimeout(() => setRouteProgressVisible(false), 300);
    return () => window.clearTimeout(timer);
  }, [location.pathname]);

  return (
    <div className="fixed inset-0 flex overflow-hidden bg-canvas print-container">
      {/* Top 2px route-change progress bar */}
      <AnimatePresence>
        {routeProgressVisible && (
          <motion.div
            key={location.pathname}
            initial={{ scaleX: 0, opacity: 1 }}
            animate={{ scaleX: 1, opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformOrigin: 'left' }}
            aria-hidden="true"
            className="fixed top-0 left-0 right-0 h-[2px] bg-primary-500 z-[80] no-print"
          />
        )}
      </AnimatePresence>

      <IconRail />
      <NavPanel />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-canvas">
        {location.pathname !== '/export' && (
          <div className="print-only print-report-header">
            <BrandLogo variant="full" size="md" />
            <div className="print-report-meta">
              <p className="print-report-title">
                {getPageTitleForPath(location.pathname)}
              </p>
              <p>{new Date().toLocaleDateString('en-IN')}</p>
              <p>{printFilters}</p>
            </div>
          </div>
        )}
        <Header />

        {isReadOnly && (
          <div
            role="status"
            className="bg-[#FEF3DA] border-b border-[#F5D68E] px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#8F5C00] shrink-0 no-print"
          >
            <div className="flex items-center gap-2 font-bold">
              <Lock className="h-4 w-4 shrink-0" />
              <span>Viewing {selectedYear.yearLabel} (read-only)</span>
            </div>
            {currentYear && (
              <button
                type="button"
                onClick={returnToCurrentYear}
                className="text-[12px] font-bold underline hover:text-ink-900 cursor-pointer"
              >
                Back to current year
              </button>
            )}
          </div>
        )}

        <main
          ref={mainRef}
          className="flex-1 overflow-y-auto overflow-x-hidden bg-canvas"
        >
          <div className="max-w-[1440px] mx-auto w-full p-4 md:p-6">
            {noCourseAssigned ? (
              <div
                role="alert"
                className="max-w-lg mx-auto my-12 bg-white border border-[#EDEDED] rounded-[20px] p-8 text-center shadow-card space-y-3"
              >
                <div className="mx-auto h-12 w-12 rounded-full bg-[#FEF3DA] text-[#8F5C00] flex items-center justify-center">
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <h2 className="text-[18px] font-extrabold text-ink-900">
                  Course Access Required
                </h2>
                <p className="text-[14px] text-ink-700 font-medium">
                  {scopeService.NO_COURSE_ASSIGNED_MESSAGE}
                </p>
              </div>
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={location.pathname}
                  variants={getPageVariants(prefersReducedMotion)}
                  initial="initial"
                  animate="animate"
                  exit="exit"
                >
                  <Outlet />
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </main>
      </div>

      <ToastContainer />
    </div>
  );
};
