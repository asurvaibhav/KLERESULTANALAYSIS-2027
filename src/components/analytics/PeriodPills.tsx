import React from 'react';

export interface PeriodPillItem {
  id: string | number;
  label: string;
}

export interface PeriodPillsProps {
  items: PeriodPillItem[];
  selectedIndex: number | null;
  onSelect: (index: number) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
}

export const PeriodPills: React.FC<PeriodPillsProps> = ({
  items,
  selectedIndex,
  onSelect,
  onKeyDown,
}) => {
  return (
    <div
      role="tablist"
      aria-label="Period selector"
      className="flex items-center gap-1.5 overflow-x-auto py-2"
      onKeyDown={onKeyDown}
    >
      {items.map((item, idx) => {
        const isSelected = selectedIndex === idx;
        return (
          <button
            key={item.id}
            role="tab"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            type="button"
            onClick={() => onSelect(idx)}
            title={item.label}
            className={`min-w-[28px] h-7 px-2.5 rounded-full text-[12px] font-bold transition-all duration-180 focus:outline-none focus:ring-2 focus:ring-[#F59A33] ${
              isSelected
                ? 'bg-[#1A1A1A] text-white shadow-sm'
                : 'bg-transparent text-[#8A8A8A] hover:bg-[#F4F4F5] hover:text-[#1A1A1A]'
            }`}
          >
            {idx + 1}
          </button>
        );
      })}
    </div>
  );
};
