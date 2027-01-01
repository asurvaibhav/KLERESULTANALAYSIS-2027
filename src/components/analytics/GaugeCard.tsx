import React from 'react';
import { Users, AlertTriangle } from 'lucide-react';
import { AnalyticsCardShell } from './AnalyticsCardShell';
import { DeltaBadge } from './DeltaBadge';
import type { DeltaInfo } from './types';

export interface GaugeCardProps {
  title: string;
  value: number | null; // percentage 0..100 or null when unavailable
  unit?: string;
  appearedCount: number;
  failedCount: number;
  delta?: DeltaInfo | null;
  loading?: boolean;
}

export const GaugeCard: React.FC<GaugeCardProps> = ({
  title,
  value,
  unit = '%',
  appearedCount,
  failedCount,
  delta,
  loading,
}) => {
  const totalSegments = 20;
  const clampedVal = value !== null ? Math.max(0, Math.min(100, value)) : 0;
  const filledCount = value !== null ? Math.round((clampedVal / 100) * totalSegments) : 0;

  return (
    <AnalyticsCardShell
      loading={loading}
      ariaLabel={`${title}: ${value !== null ? `${value}${unit}` : 'N/A'}`}
    >
      <div className="mb-2">
        <h4 className="text-[15px] font-bold text-[#1A1A1A]">{title}</h4>
      </div>

      <div className="flex flex-col items-center my-4">
        {/* Semicircle gauge representation */}
        <div className="relative w-48 h-24 overflow-hidden flex items-end justify-center">
          <div className="flex items-center gap-1 absolute bottom-0">
            {Array.from({ length: totalSegments }).map((_, idx) => {
              const isFilled = idx < filledCount;
              const color = isFilled
                ? idx < totalSegments / 2
                  ? '#FDE7C7'
                  : '#F59A33'
                : '#F1F1F1';

              return (
                <div
                  key={idx}
                  className="w-2 h-16 rounded-full origin-bottom transition-all duration-300"
                  style={{
                    backgroundColor: color,
                    transform: `rotate(${(idx - totalSegments / 2 + 0.5) * 8}deg)`,
                  }}
                />
              );
            })}
          </div>
        </div>

        <div className="text-center mt-2">
          <div className="text-[36px] font-extrabold text-[#1A1A1A] tabular-nums tracking-tight">
            {value !== null ? (
              <>
                {value}
                <span className="text-[18px] font-normal text-[#8A8A8A] ml-0.5">{unit}</span>
              </>
            ) : (
              'N/A'
            )}
          </div>
          <div className="mt-1">
            <DeltaBadge delta={delta} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-auto">
        <div className="bg-[#FAFAFA] rounded-[14px] p-3 border border-[#F1F1F1]">
          <div className="flex items-center gap-1.5 text-[12px] text-[#8A8A8A] mb-1">
            <Users className="w-3.5 h-3.5 text-[#F59A33]" />
            <span>Appeared</span>
          </div>
          <div className="text-[18px] font-bold text-[#1A1A1A] tabular-nums">
            {appearedCount}
          </div>
        </div>

        <div className="bg-[#FAFAFA] rounded-[14px] p-3 border border-[#F1F1F1]">
          <div className="flex items-center gap-1.5 text-[12px] text-[#8A8A8A] mb-1">
            <AlertTriangle className="w-3.5 h-3.5 text-[#D64545]" />
            <span>Failed</span>
          </div>
          <div className="text-[18px] font-bold text-[#1A1A1A] tabular-nums">
            {failedCount}
          </div>
        </div>
      </div>
    </AnalyticsCardShell>
  );
};
