import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

export interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Unable to load data',
  message,
  onRetry,
}) => {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center text-center py-10 px-6 rounded-[18px] bg-white border border-[#F5CACA]"
    >
      <div className="h-12 w-12 rounded-full bg-[#FDECEC] text-danger flex items-center justify-center mb-3">
        <AlertCircle className="h-6 w-6" />
      </div>
      <h3 className="text-[17px] font-bold text-ink-900">{title}</h3>
      <p className="text-[14px] text-ink-500 max-w-md mt-1 leading-[22px]">
        {message}
      </p>
      {onRetry && (
        <div className="mt-4">
          <Button
            variant="secondary"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={onRetry}
          >
            Try Again
          </Button>
        </div>
      )}
    </div>
  );
};
