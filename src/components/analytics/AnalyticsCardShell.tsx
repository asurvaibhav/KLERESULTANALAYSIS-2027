import React from 'react';
import { AlertCircle } from 'lucide-react';

export interface AnalyticsCardShellProps {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  isEmpty?: boolean;
  emptyMessage?: string;
  className?: string;
  children: React.ReactNode;
  ariaLabel?: string;
}

export const AnalyticsCardShell: React.FC<AnalyticsCardShellProps> = ({
  title,
  subtitle,
  actions,
  loading = false,
  error = null,
  onRetry,
  isEmpty = false,
  emptyMessage = 'Data not available',
  className = '',
  children,
  ariaLabel,
}) => {
  return (
    <div
      aria-label={ariaLabel}
      className={`bg-white rounded-[20px] border border-[#EDEDED] p-5 md:p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_rgba(30,20,0,0.04)] hover:-translate-y-0.5 hover:shadow-[0_4px_12px_rgba(0,0,0,0.06),0_12px_32px_rgba(30,20,0,0.08)] transition-all duration-180 flex flex-col ${className}`}
    >
      {(title || actions) && (
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            {title && (
              <h3 className="text-[15px] font-bold text-[#1A1A1A] leading-tight">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="text-[12px] text-[#8A8A8A] mt-0.5">{subtitle}</p>
            )}
          </div>
          {actions && <div className="shrink-0">{actions}</div>}
        </div>
      )}

      {loading ? (
        <div className="animate-pulse space-y-3 py-6">
          <div className="h-8 bg-[#F4F4F5] rounded-lg w-1/3" />
          <div className="h-32 bg-[#F4F4F5] rounded-xl w-full" />
        </div>
      ) : error ? (
        <div className="py-8 text-center flex flex-col items-center justify-center gap-3">
          <AlertCircle className="w-8 h-8 text-[#D64545]" />
          <p className="text-[13px] text-[#D64545] font-medium">{error}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-3 py-1.5 bg-[#1A1A1A] text-white rounded-lg text-[12px] font-bold hover:bg-[#333]"
            >
              Retry
            </button>
          )}
        </div>
      ) : isEmpty ? (
        <div className="py-12 text-center text-[#8A8A8A] text-[13px] font-medium">
          {emptyMessage}
        </div>
      ) : (
        <div className="flex-1 flex flex-col">{children}</div>
      )}
    </div>
  );
};
