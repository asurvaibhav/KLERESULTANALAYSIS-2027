import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import { getDrawerPanelVariants, MOTION_DURATIONS } from '@/src/lib/motion';
import { cn } from '@/src/lib/format';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  width?: 'md' | 'lg' | 'xl';
  children: React.ReactNode;
  footer?: React.ReactNode;
}

const WIDTH_MAP: Record<NonNullable<DrawerProps['width']>, string> = {
  md: 'max-w-md',
  lg: 'max-w-xl',
  xl: 'max-w-3xl',
};

export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  width = 'lg',
  children,
  footer,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: MOTION_DURATIONS.fast }}
          className="fixed inset-0 z-50 flex justify-end bg-black/35"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drawer-title"
          onClick={onClose}
        >
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            variants={getDrawerPanelVariants(prefersReducedMotion)}
            initial="initial"
            animate="animate"
            exit="exit"
            className={cn(
              'w-full h-full bg-white shadow-card-hover border-l border-[#ECECEC] flex flex-col focus:outline-none',
              WIDTH_MAP[width]
            )}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[#ECECEC]">
              <div>
                <h2
                  id="drawer-title"
                  className="text-[20px] leading-[28px] font-bold text-ink-900"
                >
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-[13px] text-ink-500 mt-0.5">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close panel"
                className="h-9 w-9 rounded-[10px] flex items-center justify-center text-ink-500 hover:bg-[#F4F4F5] hover:text-ink-900 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

            {footer && (
              <div className="px-6 py-4 border-t border-[#ECECEC] bg-[#FAFAFA] flex items-center justify-end gap-3">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
