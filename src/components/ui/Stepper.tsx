import React from 'react';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { MOTION_EASE } from '@/src/lib/motion';
import { cn } from '@/src/lib/format';

export interface StepItem {
  id: string | number;
  title: string;
  description?: string;
}

export interface StepperProps {
  steps: StepItem[];
  currentStep: number; // 0-indexed
}

export const Stepper: React.FC<StepperProps> = ({ steps, currentStep }) => {
  return (
    <nav aria-label="Progress" className="w-full">
      <ol className="flex items-center justify-between gap-2 sm:gap-4">
        {steps.map((step, idx) => {
          const isCompleted = idx < currentStep;
          const isCurrent = idx === currentStep;

          return (
            <li
              key={step.id}
              className="flex-1 flex items-center gap-3 min-w-0"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={cn(
                    'h-8 w-8 rounded-full flex items-center justify-center text-[13px] font-bold shrink-0 tabular-nums transition-colors duration-200',
                    isCompleted
                      ? 'bg-success text-white'
                      : isCurrent
                      ? 'bg-primary-500 text-white'
                      : 'bg-[#ECECEC] text-ink-500'
                  )}
                >
                  {isCompleted ? <Check className="h-4 w-4" /> : idx + 1}
                </span>
                <div className="min-w-0">
                  <p
                    className={cn(
                      'text-[13px] font-bold truncate',
                      isCurrent || isCompleted ? 'text-ink-900' : 'text-ink-500'
                    )}
                  >
                    {step.title}
                  </p>
                  {step.description && (
                    <p className="text-[12px] text-ink-500 truncate hidden sm:block">
                      {step.description}
                    </p>
                  )}
                </div>
              </div>
              {idx < steps.length - 1 && (
                <div className="hidden sm:block flex-1 h-[2px] rounded-full bg-[#ECECEC] overflow-hidden">
                  <motion.div
                    initial={false}
                    animate={{ scaleX: isCompleted ? 1 : 0 }}
                    transition={{ duration: 0.28, ease: MOTION_EASE }}
                    style={{ transformOrigin: 'left' }}
                    className="h-full w-full bg-success"
                  />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
