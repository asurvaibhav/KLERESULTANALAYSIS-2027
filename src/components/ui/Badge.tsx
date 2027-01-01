import React from 'react';
import { cn } from '@/src/lib/format';

export interface BadgeProps {
  children: React.ReactNode;
  variant?: 'default' | 'primary' | 'outline';
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'default',
  className,
}) => {
  const styles = {
    default: 'bg-[#F4F4F5] text-ink-700',
    primary: 'bg-primary-100 text-primary-700',
    outline: 'bg-white border border-[#ECECEC] text-ink-700',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-bold whitespace-nowrap shrink-0 tabular-nums',
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  );
};
