import React from 'react';
import { Inbox } from 'lucide-react';
import { Button } from './Button';

export interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction,
  icon,
}) => {
  return (
    <div className="flex flex-col items-center justify-center text-center py-12 px-6 rounded-[18px] bg-white border border-[#ECECEC]">
      <div className="h-[72px] w-[72px] rounded-full bg-[#F4F4F5] text-ink-500 flex items-center justify-center mb-4 shrink-0">
        {icon ?? <Inbox className="h-12 w-12" strokeWidth={1.75} />}
      </div>
      <h3 className="text-[18px] font-bold text-ink-900">{title}</h3>
      <p className="text-[14px] text-ink-500 max-w-md mt-1.5 leading-[22px]">
        {description}
      </p>
      {actionLabel && onAction && (
        <div className="mt-5">
          <Button onClick={onAction}>{actionLabel}</Button>
        </div>
      )}
    </div>
  );
};
