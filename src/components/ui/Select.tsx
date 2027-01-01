import React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/src/lib/format';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label?: string;
  options: SelectOption[];
  placeholder?: string;
  error?: string;
  helperText?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      options,
      placeholder,
      error,
      helperText,
      id,
      className,
      required,
      ...props
    },
    ref
  ) => {
    const generatedId = React.useId();
    const selectId = id ?? generatedId;

    return (
      <div className="flex flex-col gap-1.5 w-full">
        {label && (
          <label
            htmlFor={selectId}
            className="text-[13px] font-bold text-ink-900 leading-[18px]"
          >
            {label}
            {required && <span className="text-danger ml-0.5">*</span>}
          </label>
        )}
        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            required={required}
            aria-invalid={Boolean(error) || undefined}
            className={cn(
              'w-full h-10 appearance-none bg-white text-[14px] font-normal text-ink-900 border rounded-[12px] pl-3.5 pr-9 transition-colors cursor-pointer',
              error
                ? 'border-danger focus:border-danger'
                : 'border-[#ECECEC] hover:border-[#D5D5D5] focus:border-primary-500',
              'disabled:bg-[#F4F4F5] disabled:text-ink-500 disabled:cursor-not-allowed',
              className
            )}
            {...props}
          >
            {placeholder && <option value="">{placeholder}</option>}
            {options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="h-4 w-4 text-ink-500 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
        </div>
        {error ? (
          <p className="text-[12px] text-danger font-normal" role="alert">
            {error}
          </p>
        ) : helperText ? (
          <p className="text-[12px] text-ink-500 font-normal">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

Select.displayName = 'Select';
