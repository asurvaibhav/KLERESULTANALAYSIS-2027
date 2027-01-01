import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { cn } from '@/src/lib/format';

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  valid?: boolean;
  helperText?: string;
  leftIcon?: React.ReactNode;
  rightElement?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      error,
      valid,
      helperText,
      leftIcon,
      rightElement,
      id,
      className,
      required,
      ...props
    },
    ref
  ) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;
    const helperId = `${inputId}-helper`;

    return (
      <div className="flex flex-col gap-1.5 w-full">
        {label && (
          <label
            htmlFor={inputId}
            className="text-[13px] font-bold text-ink-900 leading-[18px]"
          >
            {label}
            {required && <span className="text-danger ml-0.5">*</span>}
          </label>
        )}
        <div className={cn('relative flex items-center', error && 'animate-input-shake')}>
          {leftIcon && (
            <span
              className="absolute left-3.5 text-ink-500 pointer-events-none flex items-center"
              aria-hidden="true"
            >
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            required={required}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={
              error ? errorId : helperText ? helperId : undefined
            }
            className={cn(
              'w-full h-10 bg-white text-[14px] font-normal text-ink-900 placeholder:text-ink-300 border rounded-[12px] transition-colors',
              leftIcon ? 'pl-10' : 'px-3.5',
              rightElement || valid ? 'pr-10' : 'pr-3.5',
              error
                ? 'border-danger focus:border-danger'
                : valid
                ? 'border-success/70 focus:border-success'
                : 'border-[#ECECEC] hover:border-[#D5D5D5] focus:border-primary-500',
              'disabled:bg-[#F4F4F5] disabled:text-ink-500 disabled:cursor-not-allowed',
              className
            )}
            {...props}
          />
          {rightElement ? (
            <div className="absolute right-2.5 flex items-center">
              {rightElement}
            </div>
          ) : valid && !error ? (
            <span
              className="absolute right-3 text-success pointer-events-none"
              aria-hidden="true"
            >
              <Check className="h-4 w-4" />
            </span>
          ) : null}
        </div>
        <AnimatePresence initial={false}>
          {error ? (
            <motion.p
              key="error"
              id={errorId}
              role="alert"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
              className="text-[12px] text-danger font-normal"
            >
              {error}
            </motion.p>
          ) : helperText ? (
            <p id={helperId} className="text-[12px] text-ink-500 font-normal">
              {helperText}
            </p>
          ) : null}
        </AnimatePresence>
      </div>
    );
  }
);

Input.displayName = 'Input';
