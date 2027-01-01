import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/src/lib/format';

export type StatusChipTone =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'neutral'
  | 'primary';

export interface StatusChipProps {
  label: string;
  tone?: StatusChipTone;
  status?: string;
  className?: string;
}

const TONE_MAP: Record<StatusChipTone, string> = {
  success: 'bg-[#E8F7EE] text-[#1D7340]',
  warning: 'bg-[#FEF3DA] text-[#A86D00]',
  danger: 'bg-[#FDECEC] text-[#AE2E2E]',
  info: 'bg-[#E9F2FB] text-[#245E96]',
  neutral: 'bg-[#F4F4F5] text-ink-700',
  primary: 'bg-primary-100 text-primary-700',
};

const AUTO_STATUS_TONE: Record<string, StatusChipTone> = {
  approved: 'success',
  pass: 'success',
  active: 'success',
  present: 'success',
  completed: 'success',
  current: 'primary',
  submitted: 'warning',
  pending: 'warning',
  invited: 'warning',
  expired: 'danger',
  scheduled: 'warning',
  open: 'primary',
  draft: 'neutral',
  archived: 'neutral',
  inactive: 'neutral',
  not_applicable: 'neutral',
  failed: 'danger',
  fail: 'danger',
  returned: 'danger',
  absent: 'danger',
  locked: 'danger',
  reopened: 'info',
  withheld: 'info',
  exempt: 'neutral',
};

export const StatusChip: React.FC<StatusChipProps> = ({
  label,
  tone,
  status,
  className,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const resolvedTone: StatusChipTone =
    tone ??
    (status ? AUTO_STATUS_TONE[status.toLowerCase()] ?? 'neutral' : 'neutral');

  return (
    <motion.span
      key={`${label}-${resolvedTone}`}
      initial={prefersReducedMotion ? false : { scale: 0.94, opacity: 0.85 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.18 }}
      className={cn(
        'inline-flex items-center px-3 py-1 rounded-full text-[12px] leading-[16px] font-bold whitespace-nowrap shrink-0',
        TONE_MAP[resolvedTone],
        className
      )}
    >
      {label}
    </motion.span>
  );
};
