import React from 'react';
import { ChevronRight } from 'lucide-react';
import { AnalyticsCardShell } from './AnalyticsCardShell';
import type { DistributionItem } from './types';

export interface DistributionCardProps {
  title: string;
  subtitle?: string;
  passedPct: number;
  failedPct: number;
  absentPct: number;
  items: DistributionItem[];
  onRowClick?: (item: DistributionItem) => void;
  loading?: boolean;
}

export const DistributionCard: React.FC<DistributionCardProps> = ({
  title,
  subtitle,
  passedPct,
  failedPct,
  absentPct,
  items,
  onRowClick,
  loading,
}) => {
  const totalTicks = 60;
  const passedTicks = Math.round((passedPct / 100) * totalTicks);
  const failedTicks = Math.round((failedPct / 100) * totalTicks);
  const absentTicks = Math.max(0, totalTicks - passedTicks - failedTicks);

  return (
    <AnalyticsCardShell loading={loading} ariaLabel={`${title} distribution`}>
      <div className="mb-4">
        <h4 className="text-[15px] font-bold text-[#1A1A1A]">{title}</h4>
        {subtitle && <p className="text-[12px] text-[#8A8A8A] mt-0.5">{subtitle}</p>}
      </div>

      <div className="grid grid-cols-3 gap-3 mb-4">
        <div>
          <div className="flex items-center gap-1.5 text-[12px] text-[#8A8A8A] mb-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2E9E5B]" />
            <span>Passed</span>
          </div>
          <div className="text-[24px] font-extrabold text-[#1A1A1A] tabular-nums">
            {passedPct}%
          </div>
        </div>

        <div>
          <div className="flex items-center gap-1.5 text-[12px] text-[#8A8A8A] mb-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#D64545]" />
            <span>Failed</span>
          </div>
          <div className="text-[24px] font-extrabold text-[#1A1A1A] tabular-nums">
            {failedPct}%
          </div>
        </div>

        <div>
          <div className="flex items-center gap-1.5 text-[12px] text-[#8A8A8A] mb-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F2B35E]" />
            <span>Absent/Other</span>
          </div>
          <div className="text-[24px] font-extrabold text-[#1A1A1A] tabular-nums">
            {absentPct}%
          </div>
        </div>
      </div>

      {/* Segmented Tick Bar */}
      <div className="flex items-center gap-[2px] h-7 w-full bg-[#F4F4F5] rounded-xl p-1 mb-5 overflow-hidden">
        {Array.from({ length: totalTicks }).map((_, idx) => {
          let bg = '#2E9E5B';
          if (idx >= passedTicks) {
            bg = idx < passedTicks + failedTicks ? '#D64545' : '#F2B35E';
          }
          return (
            <span
              key={idx}
              className="flex-1 h-full rounded-sm transition-colors"
              style={{ backgroundColor: bg }}
            />
          );
        })}
      </div>

      <div className="space-y-2 mt-auto">
        <div className="text-[11px] font-semibold text-[#8A8A8A] uppercase tracking-wider mb-2">
          Top items
        </div>
        {items.slice(0, 3).map((item) => {
          const badgeBg =
            item.category === 'passed'
              ? 'bg-[#E8F8EE] text-[#2E9E5B]'
              : item.category === 'failed'
              ? 'bg-[#FEECEE] text-[#D64545]'
              : 'bg-[#FFF3D6] text-[#C96E10]';

          return (
            <div
              key={item.id}
              onClick={() => onRowClick?.(item)}
              className="flex items-center justify-between p-2 rounded-xl hover:bg-[#FAFAFA] transition-colors cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#F4F4F5] text-[#1A1A1A] font-bold text-[12px] flex items-center justify-center shrink-0">
                  {item.initials}
                </div>
                <div>
                  <div className="text-[13px] font-bold text-[#1A1A1A] group-hover:text-[#F59A33] transition-colors">
                    {item.name}
                  </div>
                  <div className="text-[11px] text-[#8A8A8A]">Pass: {item.percent}%</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${badgeBg}`}>
                  {item.value}
                </span>
                <ChevronRight className="w-4 h-4 text-[#B5B5B5] group-hover:text-[#1A1A1A] transition-colors" />
              </div>
            </div>
          );
        })}
      </div>
    </AnalyticsCardShell>
  );
};
