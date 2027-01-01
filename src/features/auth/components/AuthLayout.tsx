import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CheckCircle2 } from 'lucide-react';
import { Card } from '@/src/components/ui/Card';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import { ToastContainer } from '@/src/components/ui/Toast';
import { MOTION_EASE } from '@/src/lib/motion';

const INSTITUTIONAL_BENEFITS = [
  'Structured IA and End-Semester marks entry with draft saving and validation.',
  'Scoped verification and approval workflow across coordinators and subject leads.',
  'Instant pass-percentage, division comparison, and subject performance analytics.',
];

export const AuthLayout: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="h-dvh w-full cream-backdrop relative overflow-y-auto flex items-center justify-center p-4 sm:p-8">
      <div className="relative z-10 w-full max-w-5xl grid grid-cols-1 min-[901px]:grid-cols-2 gap-8 min-[901px]:gap-12 items-center my-auto">
        {/* Left institutional panel */}
        <div className="hidden min-[901px]:block px-2 sm:px-4 space-y-6">
          <BrandLogo variant="full" size="2xl" />
          <div className="space-y-2.5">
            <h2 className="text-[30px] sm:text-[34px] leading-[38px] font-extrabold text-ink-900 text-balance">
              College Result Analysis System
            </h2>
            <p className="text-[15px] leading-[23px] text-ink-700 max-w-md">
              Institutional academic examination portal for UG and PG programmes.
            </p>
          </div>

          <ul className="space-y-3 max-w-md pt-1">
            {INSTITUTIONAL_BENEFITS.map((line) => (
              <li
                key={line}
                className="flex items-start gap-2.5 text-[14px] leading-[21px] text-ink-700"
              >
                <CheckCircle2 className="h-4 w-4 text-primary-600 shrink-0 mt-1" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Right authentication card */}
        <motion.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: MOTION_EASE }}
          className="w-full max-w-[420px] mx-auto"
        >
          <Card padding="lg" className="w-full">
            <div className="auth-form-brand mb-5">
              <span className="auth-form-brand-mobile">
                <BrandLogo variant="full" size="md" align="center" />
              </span>
              <span className="auth-form-brand-desktop">
                <BrandLogo variant="full" size="lg" align="center" />
              </span>
            </div>
            {children}
          </Card>
        </motion.div>
      </div>

      <ToastContainer />
    </div>
  );
};
