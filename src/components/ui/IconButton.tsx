import React from 'react';
import { cn } from '@/src/lib/format';

export interface IconButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  'aria-label': string;
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ variant = 'default', size = 'md', className, children, type = 'button', ...props }, ref) => {
    const variantStyles: Record<NonNullable<IconButtonProps['variant']>, string> = {
      default:
        'bg-white text-ink-700 border border-[#ECECEC] hover:bg-[#FFF7EA] hover:text-primary-700',
      primary:
        'bg-primary-500 text-white hover:bg-primary-600',
      ghost:
        'bg-transparent text-ink-500 hover:bg-[#F4F4F5] hover:text-ink-900',
      danger:
        'bg-[#FDECEC] text-danger hover:bg-[#FAD6D6]',
    };

    const sizeStyles: Record<NonNullable<IconButtonProps['size']>, string> = {
      sm: 'h-9 w-9 rounded-[10px]',
      md: 'h-10 w-10 rounded-[12px]',
    };

    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center shrink-0 transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
          variantStyles[variant],
          sizeStyles[size],
          className
        )}
        {...props}
      >
        {children}
      </button>
    );
  }
);

IconButton.displayName = 'IconButton';
