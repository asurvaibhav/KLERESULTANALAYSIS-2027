import React from 'react';

export interface LegendChipProps {
  color: string;
  label: string;
}

export const LegendChip: React.FC<LegendChipProps> = ({ color, label }) => {
  return (
    <div className="flex items-center gap-1.5 text-[12px] text-[#8A8A8A]">
      <span
        className="w-2.5 h-2.5 rounded-full shrink-0"
        style={{ backgroundColor: color }}
      />
      <span>{label}</span>
    </div>
  );
};
