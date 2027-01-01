import React, { useState } from 'react';
import { ChartTooltip } from './ChartTooltip';

export interface DotMatrixProps {
  data: Array<number | null>;
  periodNames?: string[];
  color: string;
  unit?: string;
  width?: number;
  height?: number;
}

export const DotMatrix: React.FC<DotMatrixProps> = ({
  data,
  periodNames = [],
  color,
  unit = '',
  width = 112,
  height = 44,
}) => {
  const [hoverCol, setHoverCol] = useState<number | null>(null);

  const maxCols = 14;
  const displayData = data.slice(-maxCols);
  const displayNames = periodNames.slice(-maxCols);

  const numRows = 8;
  const dotRadius = 2.5;
  const colPitch = 8; // 5px circle + 3px horizontal gap = 8px (14 * 8 = 112)
  const rowPitch = 5.5; // 8 rows fit cleanly in 44px height

  const validValues = displayData.filter(
    (v): v is number => v !== null && !Number.isNaN(v)
  );
  const seriesMax = validValues.length > 0 ? Math.max(...validValues, 1) : 1;

  // Find index of the latest non-null column for 100% opacity highlight
  let latestValidIdx = -1;
  for (let i = displayData.length - 1; i >= 0; i -= 1) {
    if (displayData[i] !== null && !Number.isNaN(displayData[i] as number)) {
      latestValidIdx = i;
      break;
    }
  }

  // Right-align columns inside the SVG box
  const totalColsWidth = displayData.length * colPitch;
  const startX = Math.max(0, width - totalColsWidth);

  const ariaSummary =
    displayData.length === 0
      ? 'No history yet'
      : displayData
          .map(
            (v, i) =>
              `${displayNames[i] || `Period ${i + 1}`}: ${
                v !== null ? `${v}${unit}` : 'No data'
              }`
          )
          .join(', ');

  return (
    <div
      data-testid="dot-matrix"
      role="img"
      aria-label={`Sparkline trend: ${ariaSummary}`}
      className="relative shrink-0 select-none"
      style={{ width: `${width}px`, height: `${height}px` }}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="overflow-visible block"
      >
        {displayData.length === 0 ? (
          // Empty state: one faint row of 6 light grey dots
          Array.from({ length: 6 }).map((_, idx) => {
            const xOffset = width - 6 * colPitch + idx * colPitch + colPitch / 2;
            const yOffset = height - dotRadius - 2;
            return (
              <circle
                key={idx}
                cx={xOffset}
                cy={yOffset}
                r={dotRadius}
                fill="#E5E5E5"
              />
            );
          })
        ) : (
          displayData.map((val, colIdx) => {
            const colX = startX + colIdx * colPitch;
            const cx = colX + colPitch / 2;

            if (val === null || Number.isNaN(val)) {
              // Null leaves an empty column gap
              return (
                <rect
                  key={colIdx}
                  x={colX}
                  y={0}
                  width={colPitch}
                  height={height}
                  fill="transparent"
                  onMouseEnter={() => setHoverCol(colIdx)}
                  onMouseLeave={() => setHoverCol(null)}
                />
              );
            }

            const dotsFilled = Math.min(
              numRows,
              Math.max(1, Math.round((val / seriesMax) * numRows))
            );
            const colOpacity = colIdx === latestValidIdx ? 1 : 0.85;

            return (
              <g
                key={colIdx}
                className="cursor-pointer"
                onMouseEnter={() => setHoverCol(colIdx)}
                onMouseLeave={() => setHoverCol(null)}
              >
                <rect
                  x={colX}
                  y={0}
                  width={colPitch}
                  height={height}
                  fill="transparent"
                />
                {Array.from({ length: dotsFilled }).map((_, rowIdx) => {
                  const cy = height - dotRadius - rowIdx * rowPitch;
                  return (
                    <circle
                      key={rowIdx}
                      cx={cx}
                      cy={cy}
                      r={dotRadius}
                      fill={color}
                      fillOpacity={colOpacity}
                    />
                  );
                })}
              </g>
            );
          })
        )}
      </svg>

      {hoverCol !== null && displayData[hoverCol] !== undefined && (
        <div
          className="absolute top-0 pointer-events-none"
          style={{
            left: `${startX + hoverCol * colPitch + colPitch / 2}px`,
          }}
        >
          <ChartTooltip
            visible
            label={displayNames[hoverCol] ?? `Period ${hoverCol + 1}`}
            value={
              displayData[hoverCol] !== null
                ? (displayData[hoverCol] as number)
                : 'No data'
            }
            unit={displayData[hoverCol] !== null ? unit : ''}
            color={color}
          />
        </div>
      )}
    </div>
  );
};
