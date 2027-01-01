import React from 'react';
import { cn } from '@/src/lib/format';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  hoverable?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PAD_MAP: Record<NonNullable<CardProps['padding']>, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-6',
  lg: 'p-7',
};

export const Card: React.FC<CardProps> = ({
  hoverable = false,
  padding = 'md',
  className,
  children,
  ...props
}) => {
  return (
    <div
      className={cn(
        'bg-white rounded-[18px] shadow-card border border-[#ECECEC]/70 print-card transition-all duration-[180ms]',
        hoverable &&
          'hover:-translate-y-[2px] hover:shadow-card-hover hover:border-primary-500/30',
        PAD_MAP[padding],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};
