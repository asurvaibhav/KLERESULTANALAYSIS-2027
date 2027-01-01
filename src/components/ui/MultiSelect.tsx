import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { cn } from '@/src/lib/format';

export interface MultiSelectOption {
  value: string;
  label: string;
}

export interface MultiSelectProps {
  label?: string;
  options: MultiSelectOption[];
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
}

export const MultiSelect: React.FC<MultiSelectProps> = ({
  label,
  options,
  value,
  onChange,
  placeholder = 'Select options...',
  error,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const toggleOption = (optVal: string) => {
    if (value.includes(optVal)) {
      onChange(value.filter((v) => v !== optVal));
    } else {
      onChange([...value, optVal]);
    }
  };

  const selectedLabels = options
    .filter((o) => value.includes(o.value))
    .map((o) => o.label);

  return (
    <div ref={containerRef} className="flex flex-col gap-1.5 w-full relative">
      {label && (
        <span className="text-[13px] font-bold text-ink-900 leading-[18px]">
          {label}
        </span>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn(
          'min-h-10 w-full px-3.5 py-2 bg-white border rounded-[12px] flex items-center justify-between gap-2 text-left text-[14px] transition-colors cursor-pointer',
          error ? 'border-danger' : 'border-[#ECECEC] hover:border-[#D5D5D5]',
          disabled && 'bg-[#F4F4F5] text-ink-500 cursor-not-allowed'
        )}
      >
        <span className="truncate text-ink-900">
          {selectedLabels.length > 0 ? (
            selectedLabels.join(', ')
          ) : (
            <span className="text-ink-300">{placeholder}</span>
          )}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {value.length > 0 && !disabled && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange([]);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  onChange([]);
                }
              }}
              className="p-0.5 rounded hover:bg-[#F4F4F5] text-ink-500"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown className="h-4 w-4 text-ink-500" />
        </span>
      </button>

      {open && (
        <div className="absolute top-full left-0 right-0 mt-1.5 z-40 bg-white border border-[#ECECEC] rounded-[14px] shadow-card max-h-56 overflow-y-auto p-1.5">
          {options.length === 0 ? (
            <div className="px-3 py-2 text-[13px] text-ink-500">
              No options available
            </div>
          ) : (
            options.map((opt) => {
              const checked = value.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => toggleOption(opt.value)}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[14px] text-left transition-colors cursor-pointer',
                    checked
                      ? 'bg-primary-50 text-primary-700 font-bold'
                      : 'text-ink-700 hover:bg-[#F4F4F5]'
                  )}
                >
                  <span
                    className={cn(
                      'h-4 w-4 rounded flex items-center justify-center border shrink-0',
                      checked
                        ? 'bg-primary-500 border-primary-500 text-white'
                        : 'border-[#CCCCCC] bg-white'
                    )}
                  >
                    {checked && <Check className="h-3 w-3" />}
                  </span>
                  <span className="truncate">{opt.label}</span>
                </button>
              );
            })
          )}
        </div>
      )}

      {error && (
        <p className="text-[12px] text-danger font-normal" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
