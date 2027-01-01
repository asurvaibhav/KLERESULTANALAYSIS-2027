import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { MOTION_EASE } from '@/src/lib/motion';
import { cn } from '@/src/lib/format';
import { useUiStore, type ToastVariant } from '@/src/store/uiStore';

const VARIANT_STYLES: Record<
  ToastVariant,
  { container: string; bar: string; icon: React.ReactNode }
> = {
  success: {
    container: 'bg-white border-[#BFE7CE] text-ink-900',
    bar: 'bg-success',
    icon: <CheckCircle2 className="h-5 w-5 text-success shrink-0" />,
  },
  error: {
    container: 'bg-white border-[#F5CACA] text-ink-900',
    bar: 'bg-danger',
    icon: <AlertCircle className="h-5 w-5 text-danger shrink-0" />,
  },
  warning: {
    container: 'bg-white border-[#F9DF9B] text-ink-900',
    bar: 'bg-warning',
    icon: <AlertTriangle className="h-5 w-5 text-warning shrink-0" />,
  },
  info: {
    container: 'bg-white border-[#C5DDF4] text-ink-900',
    bar: 'bg-info',
    icon: <Info className="h-5 w-5 text-info shrink-0" />,
  },
};

export const ToastContainer: React.FC = () => {
  const toasts = useUiStore((s) => s.toasts);
  const removeToast = useUiStore((s) => s.removeToast);
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      aria-live="polite"
      className="fixed top-4 right-4 z-[70] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0 no-print"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const style = VARIANT_STYLES[toast.variant];
          return (
            <motion.div
              key={toast.id}
              layout
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, x: 24, scale: 0.98 }
              }
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, x: 24, scale: 0.98 }
              }
              transition={{ duration: 0.2, ease: MOTION_EASE }}
              role="status"
              className={cn(
                'pointer-events-auto relative overflow-hidden flex items-start gap-3 p-4 rounded-[14px] border shadow-card-hover',
                style.container
              )}
            >
              {style.icon}
              <div className="flex-1 min-w-0">
                <p className="text-[14px] font-bold text-ink-900 leading-[20px]">
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="text-[12px] text-ink-500 mt-0.5 leading-[17px]">
                    {toast.description}
                  </p>
                )}
                {toast.action && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.action?.onClick();
                      removeToast(toast.id);
                    }}
                    className="mt-1.5 inline-flex items-center text-[12px] font-bold text-primary-700 hover:underline cursor-pointer"
                  >
                    {toast.action.label}
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                aria-label="Dismiss notification"
                className="p-1 rounded-[8px] text-ink-500 hover:bg-[#F4F4F5] hover:text-ink-900 cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
              <span
                aria-hidden="true"
                className={cn(
                  'absolute bottom-0 left-0 right-0 h-[3px] animate-toast-progress',
                  style.bar
                )}
              />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
