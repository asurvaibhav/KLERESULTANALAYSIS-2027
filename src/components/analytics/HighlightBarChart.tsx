import React, { useState } from 'react';
import { AnalyticsCardShell } from './AnalyticsCardShell';
import { LegendChip } from './LegendChip';
import { ChartTooltip } from './ChartTooltip';
import type { HighlightBarItem } from './types';

export interface HighlightBarChartProps {
  title: string;
  subtitle?: string;
  items: HighlightBarItem[];
  unit?: string;
  selectedIndex: number | null;
  onSelect: (index: number | null) => void;
  selectedLabel?: string;
  otherLabel?: string;
  loading?: boolean;
}

export const HighlightBarChart: React.FC<HighlightBarChartProps> = ({
  title,
  subtitle,
  items,
  unit = '%',
  selectedIndex,
  onSelect,
  selectedLabel = 'Selected',
  otherLabel = 'Other items',
  loading,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const maxVal = Math.max(...items.map((i) => i.value), 100);
  const avgVal =
    items.length > 0
      ? Number(
          (items.reduce((acc, i) => acc + i.value, 0) / items.length).toFixed(1)
        )
      : 0;

  if (items.length === 0) {
    return (
      <AnalyticsCardShell
        title={title}
        subtitle={subtitle}
        loading={loading}
        isEmpty
        emptyMessage="Data not available"
      >
        <div />
      </AnalyticsCardShell>
    );
  }

  return (
    <AnalyticsCardShell loading={loading} ariaLabel={`${title} chart`}>
      <div className="mb-3">
        <h4 className="text-[16px] font-bold text-[#1A1A1A] leading-snug">
          {title}
        </h4>
        {subtitle && (
          <p className="text-[12px] text-[#8A8A8A] mt-0.5">{subtitle}</p>
        )}
      </div>

      <div className="flex items-center justify-between gap-4 flex-wrap mb-4">
        <div className="flex items-baseline gap-2.5">
          <span className="text-[28px] font-extrabold text-[#1A1A1A] tabular-nums leading-none">
            {avgVal}
            {unit}
          </span>
          <span className="px-2 py-0.5 rounded-md bg-[#FFF3D6] text-[#C96E10] text-[12px] font-bold">
            Mean
          </span>
        </div>
        <div className="flex items-center gap-4">
          <LegendChip color="#F59A33" label={selectedLabel} />
          <LegendChip color="#EFEFEF" label={otherLabel} />
        </div>
      </div>

      <div className="relative h-[220px] w-full flex items-end justify-between pt-8 pb-2 gap-2">
        {/* Dashed grid lines */}
        <div className="absolute inset-0 flex flex-col justify-between pointer-events-none pb-8 pt-8">
          {[0.25, 0.5, 0.75, 1].map((ratio) => (
            <div
              key={ratio}
              className="w-full border-b border-dashed border-[#EFEFEF]"
            />
          ))}
        </div>

        {items.map((item, idx) => {
          const isSelected = selectedIndex === idx;
          const heightPct = Math.max(8, (item.value / maxVal) * 100);

          return (
            <div
              key={item.id}
              className="relative flex-1 flex flex-col items-center h-full justify-end group cursor-pointer min-w-0"
              onClick={() => onSelect(isSelected ? null : idx)}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <div className="w-full flex-1 flex flex-col justify-end items-center border-b border-[#EFEFEF] relative">
                {isSelected && (
                  <span className="mb-1 w-2 h-2 rounded-full bg-[#F59A33] shrink-0" />
                )}
                <div
                  className="w-full max-w-[48px] rounded-t-[6px] transition-all duration-200 relative border border-[#EFEFEF]"
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: isSelected ? '#F59A33' : '#F4F4F5',
                  }}
                />
              </div>
              <span
                className={`text-[11px] mt-2 w-full text-center leading-tight line-clamp-2 ${
                  isSelected ? 'font-bold text-[#1A1A1A]' : 'text-[#8A8A8A]'
                }`}
                title={item.label}
              >
                {item.label}
              </span>

              {hoverIdx === idx && (
                <ChartTooltip
                  visible
                  label={item.label}
                  value={item.value}
                  unit={unit}
                  count={item.count}
                  color={isSelected ? '#F59A33' : '#8A8A8A'}
                />
              )}
            </div>
          );
        })}
      </div>
    </AnalyticsCardShell>
  );
};
