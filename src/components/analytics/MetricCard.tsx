import React from 'react';
import { AnalyticsCardShell } from './AnalyticsCardShell';
import { CircularLinkButton } from './CircularLinkButton';
import { DeltaBadge } from './DeltaBadge';
import { DotMatrix } from './DotMatrix';
import type { MetricCardData } from './types';

export interface MetricCardProps {
  data: MetricCardData;
  loading?: boolean;
}

export const MetricCard: React.FC<MetricCardProps> = ({ data, loading }) => {
  return (
    <AnalyticsCardShell
      loading={loading}
      ariaLabel={`${data.title}: ${data.value}`}
      className="h-full"
    >
      <div data-testid="metric-card" className="flex flex-col h-full justify-between gap-3">
        <div className="flex items-start justify-between gap-2">
          <h4 className="text-[15px] font-bold text-[#1A1A1A] leading-snug break-words">
            {data.title}
          </h4>
          <CircularLinkButton
            onClick={data.onDrill}
            ariaLabel={`View detailed ${data.title}`}
          />
        </div>

        <div className="flex items-end justify-between gap-3 mt-auto">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="text-[32px] md:text-[34px] font-extrabold text-[#1A1A1A] tabular-nums tracking-[-0.01em] leading-none">
                {data.value}
              </span>
              {data.unit && (
                <span className="text-[13px] text-[#8A8A8A] font-normal">
                  {data.unit}
                </span>
              )}
            </div>
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              <DeltaBadge delta={data.delta} />
              <span className="text-[12px] text-[#8A8A8A] leading-snug break-words">
                {data.caption}
              </span>
            </div>
          </div>

          {!data.hideDotMatrix && data.value !== 'N/A' && (
            <DotMatrix
              data={data.sparklineData ?? []}
              periodNames={data.periodNames ?? []}
              color={data.color}
              unit={data.unit}
            />
          )}
        </div>
      </div>
    </AnalyticsCardShell>
  );
};
