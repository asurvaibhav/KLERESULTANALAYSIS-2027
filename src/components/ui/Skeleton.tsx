import React from 'react';
import { cn } from '@/src/lib/format';

export interface SkeletonProps {
  className?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({ className }) => {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse rounded-[12px] bg-[#ECECEC]',
        className
      )}
    />
  );
};

export const TableSkeleton: React.FC<{ rows?: number; columns?: number }> = ({
  rows = 5,
  columns = 5,
}) => {
  return (
    <div className="bg-white rounded-[18px] border border-[#ECECEC] p-4 space-y-3">
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {Array.from({ length: columns }).map((_, idx) => (
          <Skeleton key={`h-${idx}`} className="h-5" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div
          key={`r-${rIdx}`}
          className="grid gap-3 pt-2 border-t border-[#F4F4F5]"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: columns }).map((__, cIdx) => (
            <Skeleton key={`c-${rIdx}-${cIdx}`} className="h-4" />
          ))}
        </div>
      ))}
    </div>
  );
};
