import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { AnalyticsCardShell } from './AnalyticsCardShell';
import { PeriodPills } from './PeriodPills';
import { ChartTooltip } from './ChartTooltip';
import type { PeriodBarItem } from './types';

export interface PeriodBarCardProps {
  title: string;
  subtitle?: string;
  items: PeriodBarItem[];
  color: string;
  unit?: string;
  variant?: 'bar' | 'line';
  onDrill?: () => void;
  onSelectBar?: (item: PeriodBarItem | null, index: number | null) => void;
  loading?: boolean;
}

export const PeriodBarCard: React.FC<PeriodBarCardProps> = ({
  title,
  subtitle = 'Last assessments',
  items,
  color,
  unit = '%',
  variant = 'bar',
  onDrill,
  onSelectBar,
  loading,
}) => {
  const validIndices = useMemo(
    () =>
      items
        .map((item, idx) => (item.value !== null && !Number.isNaN(item.value) ? idx : -1))
        .filter((idx) => idx >= 0),
    [items]
  );

  const defaultIndex =
    validIndices.length > 0 ? validIndices[validIndices.length - 1] : 0;

  const [selectedIndex, setSelectedIndex] = useState<number>(defaultIndex);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setSelectedIndex(defaultIndex);
  }, [defaultIndex, items.length]);

  const validItems = items.filter(
    (i): i is PeriodBarItem & { value: number } =>
      i.value !== null && !Number.isNaN(i.value)
  );

  const activeItem = items[selectedIndex] ?? items[defaultIndex] ?? items[0];
  const maxVal =
    validItems.length > 0 ? Math.max(...validItems.map((i) => i.value), 1) : 100;

  const singlePeriodNote =
    validItems.length === 1 && items.length > 1
      ? `Only ${validItems[0].label} has approved data`
      : null;

  const handleSelect = (idx: number) => {
    setSelectedIndex(idx);
    const chosen = items[idx] ?? null;
    onSelectBar?.(chosen, idx);
  };

  if (items.length === 0 || validItems.length === 0) {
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

  // Build broken SVG line path segments across null gaps
  const lineSegments: string[] = [];
  let currentPath = '';
  const svgW = 300;
  const svgH = 110;
  const padX = 16;
  const padY = 12;
  const usableW = svgW - padX * 2;
  const usableH = svgH - padY * 2;

  const coords = items.map((item, idx) => {
    const x =
      items.length === 1
        ? svgW / 2
        : padX + (idx / (items.length - 1)) * usableW;
    const y =
      item.value === null || Number.isNaN(item.value)
        ? null
        : padY + usableH - (item.value / maxVal) * usableH;
    return { x, y, item, idx };
  });

  for (const pt of coords) {
    if (pt.y === null) {
      if (currentPath) {
        lineSegments.push(currentPath);
        currentPath = '';
      }
    } else if (!currentPath) {
      currentPath = `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    } else {
      currentPath += ` L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
    }
  }
  if (currentPath) lineSegments.push(currentPath);

  return (
    <AnalyticsCardShell
      loading={loading}
      ariaLabel={`${title}: ${activeItem?.value ?? 'Data not available'}${unit}`}
    >
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-4 h-4 rounded-[4px] shrink-0"
            style={{ backgroundColor: color }}
          />
          <h4 className="text-[15px] font-bold text-[#1A1A1A] leading-snug">
            {title}
          </h4>
        </div>
        {onDrill && (
          <button
            type="button"
            onClick={onDrill}
            aria-label={`View details for ${title}`}
            className="text-[#8A8A8A] hover:text-[#1A1A1A] p-1 rounded-lg hover:bg-[#F4F4F5] shrink-0"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>
      {subtitle && (
        <p className="text-[12px] text-[#8A8A8A] mb-3">{subtitle}</p>
      )}

      <div className="mb-3">
        <div className="text-[11px] uppercase tracking-wider text-[#8A8A8A] font-semibold">
          {activeItem?.label ?? 'Selected'}
        </div>
        {activeItem?.value === null || activeItem?.value === undefined ? (
          <div className="text-[18px] font-bold text-[#8A8A8A] mt-1">
            No approved data
          </div>
        ) : (
          <div className="text-[28px] font-extrabold text-[#1A1A1A] tabular-nums tracking-tight mt-0.5 leading-none">
            {activeItem.value}
            <span className="text-[14px] font-normal text-[#8A8A8A] ml-1">
              {unit}
            </span>
          </div>
        )}
        {singlePeriodNote && (
          <p className="text-[11px] text-[#8A8A8A] mt-1.5">{singlePeriodNote}</p>
        )}
      </div>

      <div className="relative h-[146px] w-full flex flex-col justify-end pt-5">
        {variant === 'bar' ? (
          <div className="flex-1 flex items-end justify-between border-b border-[#EFEFEF] pb-1.5 gap-1.5">
            {items.map((item, idx) => {
              const isSelected = selectedIndex === idx;
              const hasValue = item.value !== null && !Number.isNaN(item.value);
              const heightPct = hasValue
                ? Math.max(8, ((item.value as number) / maxVal) * 100)
                : 0;

              return (
                <div
                  key={item.id}
                  className="flex-1 flex flex-col items-center h-full justify-end group cursor-pointer px-1 relative"
                  onClick={() => handleSelect(idx)}
                  onMouseEnter={() => setHoverIdx(idx)}
                  onMouseLeave={() => setHoverIdx(null)}
                >
                  {hasValue ? (
                    <div
                      className="w-full max-w-[44px] rounded-t-[6px] transition-all duration-200 relative"
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor: isSelected ? color : `${color}33`,
                      }}
                    >
                      {hoverIdx === idx && (
                        <ChartTooltip
                          visible
                          label={item.label}
                          value={item.value as number}
                          unit={unit}
                          count={item.count}
                          color={color}
                        />
                      )}
                    </div>
                  ) : (
                    <div
                      className="w-full max-w-[44px] h-full flex items-end justify-center"
                      aria-label={`${item.label}: No approved data`}
                    >
                      {hoverIdx === idx && (
                        <ChartTooltip
                          visible
                          label={item.label}
                          value="No data"
                          unit=""
                          color="#B5B5B5"
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="relative flex-1 w-full border-b border-[#EFEFEF] pb-1.5">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              preserveAspectRatio="none"
              className="w-full h-full overflow-visible"
            >
              {lineSegments.map((d, segIdx) => (
                <path
                  key={segIdx}
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {coords.map((pt) => {
                if (pt.y === null) return null;
                const isSelected = selectedIndex === pt.idx;
                return (
                  <circle
                    key={pt.item.id}
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? 5 : 4}
                    fill={isSelected ? color : '#FFFFFF'}
                    stroke={color}
                    strokeWidth="2.2"
                    vectorEffect="non-scaling-stroke"
                    className="cursor-pointer transition-all"
                    onClick={() => handleSelect(pt.idx)}
                    onMouseEnter={() => setHoverIdx(pt.idx)}
                    onMouseLeave={() => setHoverIdx(null)}
                  />
                );
              })}
            </svg>
            {hoverIdx !== null && items[hoverIdx] && (
              <div
                className="absolute top-0 pointer-events-none"
                style={{
                  left: `${
                    items.length === 1
                      ? 50
                      : ((hoverIdx / (items.length - 1)) * 88 + 6)
                  }%`,
                }}
              >
                <ChartTooltip
                  visible
                  label={items[hoverIdx].label}
                  value={
                    items[hoverIdx].value !== null
                      ? (items[hoverIdx].value as number)
                      : 'No data'
                  }
                  unit={items[hoverIdx].value !== null ? unit : ''}
                  count={items[hoverIdx].count}
                  color={items[hoverIdx].value !== null ? color : '#B5B5B5'}
                />
              </div>
            )}
          </div>
        )}

        {/* Always display period x-axis labels, even for null gaps */}
        <div className="flex items-center justify-between gap-1.5 pt-1.5">
          {items.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(idx)}
              className={`flex-1 text-center text-[11px] truncate cursor-pointer ${
                selectedIndex === idx
                  ? 'font-bold text-[#1A1A1A]'
                  : 'text-[#8A8A8A] hover:text-[#1A1A1A]'
              }`}
              title={item.label}
            >
              {item.shortLabel || item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2">
        <PeriodPills
          items={items.map((i) => ({ id: i.id, label: i.label }))}
          selectedIndex={selectedIndex}
          onSelect={handleSelect}
        />
      </div>
    </AnalyticsCardShell>
  );
};
