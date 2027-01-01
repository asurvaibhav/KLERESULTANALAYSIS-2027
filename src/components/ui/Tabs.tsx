import React from 'react';
import { cn } from '@/src/lib/format';

export interface TabItem {
  id: string;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface TabsProps {
  tabs: TabItem[];
  activeTab: string;
  onChange: (tabId: string) => void;
  className?: string;
}

export const Tabs: React.FC<TabsProps> = ({
  tabs,
  activeTab,
  onChange,
  className,
}) => {
  return (
    <div
      role="tablist"
      className={cn(
        'flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#ECECEC]',
        className
      )}
    >
      {tabs.map((tab, index) => {
        const isActive = tab.id === activeTab;
        const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
          if (tabs.length === 0) return;
          let nextIdx: number | null = null;
          if (e.key === 'ArrowRight') {
            nextIdx = (index + 1) % tabs.length;
          } else if (e.key === 'ArrowLeft') {
            nextIdx = (index - 1 + tabs.length) % tabs.length;
          } else if (e.key === 'Home') {
            nextIdx = 0;
          } else if (e.key === 'End') {
            nextIdx = tabs.length - 1;
          }
          if (nextIdx !== null) {
            e.preventDefault();
            const nextTab = tabs[nextIdx];
            onChange(nextTab.id);
            const container = e.currentTarget.parentElement;
            const buttons = container?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            buttons?.[nextIdx]?.focus();
          }
        };

        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={handleKeyDown}
            className={cn(
              'inline-flex items-center gap-2 px-4 py-2.5 text-[14px] rounded-t-[12px] whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 -mb-[5px]',
              isActive
                ? 'border-primary-500 text-primary-700 font-bold bg-primary-50/70'
                : 'border-transparent text-ink-500 font-normal hover:text-ink-900 hover:bg-[#F4F4F5]'
            )}
          >
            {tab.icon && <span className="shrink-0">{tab.icon}</span>}
            <span>{tab.label}</span>
            {typeof tab.count === 'number' && (
              <span
                className={cn(
                  'px-2 py-0.5 text-[11px] rounded-full font-bold tabular-nums',
                  isActive
                    ? 'bg-primary-500 text-white'
                    : 'bg-[#ECECEC] text-ink-700'
                )}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
