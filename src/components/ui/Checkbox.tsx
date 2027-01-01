import React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/src/lib/format';

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  id?: string;
}

export const Checkbox: React.FC<CheckboxProps> = ({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  id,
}) => {
  const generatedId = React.useId();
  const checkboxId = id ?? generatedId;

  return (
    <label
      htmlFor={checkboxId}
      className={cn(
        'inline-flex items-start gap-2.5 select-none',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      )}
    >
      <span className="relative flex items-center justify-center mt-0.5">
        <input
          id={checkboxId}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <span
          className={cn(
            'h-[18px] w-[18px] rounded-[5px] border flex items-center justify-center transition-colors',
            checked
              ? 'bg-primary-500 border-primary-500 text-white'
              : 'bg-white border-[#CCCCCC] peer-hover:border-primary-500'
          )}
        >
          {checked && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
        </span>
      </span>
      {(label || description) && (
        <span className="flex flex-col">
          {label && (
            <span className="text-[14px] font-normal text-ink-900 leading-[20px]">
              {label}
            </span>
          )}
          {description && (
            <span className="text-[12px] text-ink-500 leading-[16px]">
              {description}
            </span>
          )}
        </span>
      )}
    </label>
  );
};
