import type React from 'react';

export type DeltaPolarity = 'higher_is_better' | 'lower_is_better';

export interface DeltaInfo {
  value: number; // e.g. 3.1 or -2.5
  text: string;  // e.g. "+3.1% vs previous"
  isPositive: boolean;
  polarity: DeltaPolarity;
  hasData: boolean;
}

export interface MetricCardData {
  title: string;
  value: string | number;
  unit?: string;
  caption: string;
  color: string; // hex color e.g. #F59A33
  sparklineData?: Array<number | null>;
  periodNames?: string[];
  delta?: DeltaInfo | null;
  hideDotMatrix?: boolean;
  onDrill?: () => void;
}

export interface PeriodBarItem {
  id: string | number;
  label: string;
  shortLabel: string;
  value: number | null;
  count?: number;
  secondaryValue?: number | null;
}

export interface HighlightBarItem {
  id: string | number;
  label: string;
  value: number;
  secondaryValue?: number;
  count?: number;
  periodName?: string;
}

export interface DistributionItem {
  id: string | number;
  initials: string;
  name: string;
  category: 'passed' | 'failed' | 'absent' | 'withheld' | 'exempt';
  percent: number;
  value: number | string;
}

export interface TableColumn<T> {
  key: keyof T | string;
  header: string;
  render?: (row: T) => React.ReactNode;
  sortable?: boolean;
}
