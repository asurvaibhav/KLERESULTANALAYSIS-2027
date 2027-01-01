import React from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';
import type { DeltaInfo } from './types';

export interface DeltaBadgeProps {
  delta?: DeltaInfo | null;
}

export const DeltaBadge: React.FC<DeltaBadgeProps> = ({ delta }) => {
  if (!delta || !delta.hasData) {
    return <span className="text-[12px] text-[#8A8A8A] font-normal">No previous data</span>;
  }

  const isGood = delta.polarity === 'higher_is_better' ? delta.value >= 0 : delta.value <= 0;
  const colorClass = isGood
    ? 'bg-[#E8F8EE] text-[#2E9E5B]'
    : 'bg-[#FEECEE] text-[#D64545]';

  const Icon = delta.value >= 0 ? ArrowUp : ArrowDown;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[12px] font-bold ${colorClass}`}
    >
      <Icon className="w-3.5 h-3.5 stroke-[2.2]" />
      {delta.text}
    </span>
  );
};
