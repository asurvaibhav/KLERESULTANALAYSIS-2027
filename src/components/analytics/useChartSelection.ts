import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

export function useChartSelection(
  itemCount: number,
  queryKey = 'chartIndex'
) {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryVal = searchParams.get(queryKey);
  
  const initialIndex = queryVal !== null && !Number.isNaN(Number(queryVal))
    ? Math.max(0, Math.min(itemCount - 1, Number(queryVal)))
    : itemCount > 0 ? itemCount - 1 : 0;

  const [selectedIndex, setSelectedIndex] = useState<number | null>(
    itemCount > 0 ? initialIndex : null
  );

  useEffect(() => {
    if (itemCount > 0 && (selectedIndex === null || selectedIndex >= itemCount)) {
      setSelectedIndex(itemCount - 1);
    }
  }, [itemCount]);

  const selectIndex = useCallback(
    (index: number | null) => {
      setSelectedIndex(index);
      const newParams = new URLSearchParams(searchParams);
      if (index !== null) {
        newParams.set(queryKey, String(index));
      } else {
        newParams.delete(queryKey);
      }
      setSearchParams(newParams, { replace: true });
    },
    [searchParams, setSearchParams, queryKey]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent, max: number) => {
      if (max <= 0) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = selectedIndex === null ? 0 : (selectedIndex + 1) % max;
        selectIndex(next);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = selectedIndex === null ? max - 1 : (selectedIndex - 1 + max) % max;
        selectIndex(prev);
      } else if (e.key === 'Home') {
        e.preventDefault();
        selectIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        selectIndex(max - 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        selectIndex(null);
      }
    },
    [selectedIndex, selectIndex]
  );

  return { selectedIndex, selectIndex, handleKeyDown };
}
