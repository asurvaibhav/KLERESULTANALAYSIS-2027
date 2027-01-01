import React from 'react';

export interface ChartTooltipProps {
  label: string;
  value: string | number;
  unit?: string;
  count?: number | string;
  color?: string;
  visible: boolean;
  x?: number;
  y?: number;
}

export const ChartTooltip: React.FC<ChartTooltipProps> = ({
  label,
  value,
  unit,
  count,
  color = '#F59A33',
  visible,
}) => {
  if (!visible) return null;

  return (
    <div
      className="absolute z-50 pointer-events-none bg-white rounded-xl p-3 shadow-[0_8px_24px_rgba(30,20,0,0.12)] border border-[#EDEDED] text-[12px] transition-opacity duration-120 animate-in fade-in-50"
      style={{ transform: 'translate(-50%, -115%)' }}
    >
      <div className="text-[#8A8A8A] mb-1 font-normal">{label}</div>
      <div className="flex items-center gap-2">
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: color }}
        />
        <span className="font-bold text-[#1A1A1A] tabular-nums">
          {value} {unit}
        </span>
        {count !== undefined && (
          <span className="text-[#8A8A8A] text-[11px]">({count} students)</span>
        )}
      </div>
    </div>
  );
};
