import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Loader2 } from 'lucide-react';
import { cn } from '@/src/lib/format';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    'onAnimationStart' | 'onDragStart' | 'onDragEnd' | 'onDrag'
  > {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  succeeded?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-primary-500 text-white hover:bg-primary-600 active:bg-primary-600 shadow-sm disabled:bg-primary-500/50',
  secondary:
    'bg-white text-ink-900 border border-[#ECECEC] hover:bg-[#F7F7F8] hover:border-[#DCDCDC] disabled:opacity-50',
  ghost:
    'bg-transparent text-ink-700 hover:bg-[#F7F7F8] hover:text-ink-900 disabled:opacity-50',
  danger:
    'bg-danger text-white hover:bg-[#b83737] shadow-sm disabled:bg-danger/50',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-[13px] rounded-[12px] gap-1.5',
  md: 'h-10 px-5 text-[14px] rounded-[12px] gap-2',
  lg: 'h-11 px-6 text-[15px] rounded-[12px] gap-2',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      succeeded = false,
      disabled,
      leftIcon,
      rightIcon,
      className,
      children,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const prefersReducedMotion = useReducedMotion();
    const isDisabled = disabled || loading;

    return (
      <motion.button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        whileTap={
          !isDisabled && !prefersReducedMotion ? { scale: 0.98 } : undefined
        }
        transition={{ duration: 0.12 }}
        className={cn(
          'relative inline-flex items-center justify-center font-bold whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          className
        )}
        {...props}
      >
        <span
          className={cn(
            'inline-flex items-center justify-center gap-2',
            loading && 'opacity-0'
          )}
        >
          {succeeded ? (
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            leftIcon && (
              <span className="shrink-0 flex items-center">{leftIcon}</span>
            )
          )}
          <span>{children}</span>
          {!succeeded && rightIcon && (
            <span className="shrink-0 flex items-center">{rightIcon}</span>
          )}
        </span>
        {loading && (
          <span className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          </span>
        )}
      </motion.button>
    );
  }
);

Button.displayName = 'Button';
