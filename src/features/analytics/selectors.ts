import type {
  DeltaInfo,
  DeltaPolarity,
  DistributionItem,
  HighlightBarItem,
  MetricCardData,
  PeriodBarItem,
} from '@/src/components/analytics/types';
import type { DashboardBundle, ResultBreakdownRow } from '@/src/services/types';

export function buildDelta(
  current: number | null,
  previous: number | null,
  polarity: DeltaPolarity = 'higher_is_better',
  unit = '%'
): DeltaInfo | null {
  if (
    current === null ||
    Number.isNaN(current) ||
    previous === null ||
    Number.isNaN(previous)
  ) {
    return {
      value: 0,
      text: 'No previous data',
      isPositive: true,
      polarity,
      hasData: false,
    };
  }

  const diff = Number((current - previous).toFixed(1));
  const sign = diff > 0 ? '+' : '';
  const suffix = unit ? unit : '';
  const text = `${sign}${diff}${suffix} vs previous`;
  const isPositive = polarity === 'higher_is_better' ? diff >= 0 : diff <= 0;

  return {
    value: diff,
    text,
    isPositive,
    polarity,
    hasData: true,
  };
}

export function buildMetricCardData(params: {
  title: string;
  value: string | number;
  unit?: string;
  caption: string;
  color: string;
  sparklineData?: Array<number | null>;
  periodNames?: string[];
  currentVal: number | null;
  prevVal: number | null;
  polarity?: DeltaPolarity;
  hideDotMatrix?: boolean;
  onDrill?: () => void;
}): MetricCardData {
  return {
    title: params.title,
    value: params.value,
    unit: params.unit,
    caption: params.caption,
    color: params.color,
    sparklineData: params.sparklineData,
    periodNames: params.periodNames,
    hideDotMatrix: params.hideDotMatrix,
    delta: buildDelta(
      params.currentVal,
      params.prevVal,
      params.polarity ?? 'higher_is_better',
      params.unit ?? ''
    ),
    onDrill: params.onDrill,
  };
}

export function buildPeriodSeries(
  rawItems: Array<{
    id: string | number;
    label: string;
    shortLabel: string;
    value: number | null;
    count?: number;
    secondaryValue?: number | null;
  }>
): PeriodBarItem[] {
  return rawItems.map((item) => ({
    id: item.id,
    label: item.label,
    shortLabel: item.shortLabel,
    value:
      item.value === null || Number.isNaN(item.value)
        ? null
        : Number(item.value.toFixed(1)),
    count: item.count,
    secondaryValue:
      item.secondaryValue === undefined || item.secondaryValue === null
        ? null
        : Number(item.secondaryValue.toFixed(1)),
  }));
}

export function buildHighlightSeries(
  rawItems: Array<{
    id: string | number;
    label: string;
    value: number;
    count?: number;
  }>
): HighlightBarItem[] {
  return rawItems.map((item) => ({
    id: item.id,
    label: item.label,
    value: Number(item.value.toFixed(1)),
    count: item.count,
  }));
}

export function buildDistributionItems(
  rawItems: Array<{
    id: string | number;
    initials: string;
    name: string;
    category: 'passed' | 'failed' | 'absent' | 'withheld' | 'exempt';
    percent: number;
    value: number | string;
  }>
): DistributionItem[] {
  return rawItems.map((item) => ({
    id: item.id,
    initials: item.initials,
    name: item.name,
    category: item.category,
    percent: Number(item.percent.toFixed(1)),
    value: item.value,
  }));
}

export type SparklineMetricKey =
  | 'totalStudents'
  | 'appeared'
  | 'passed'
  | 'failed'
  | 'passPct'
  | 'average';

function extractRowMetric(
  row: ResultBreakdownRow,
  metricKey: Exclude<SparklineMetricKey, 'totalStudents'>
): number | null {
  const m = row.metrics;
  if (metricKey === 'passPct') return m.passPct;
  if (metricKey === 'average') return m.average;
  return m[metricKey];
}

function getPreviousValidValue(data: Array<number | null>): number | null {
  const valid: number[] = [];
  for (const val of data) {
    if (val !== null && !Number.isNaN(val)) {
      valid.push(val);
    }
  }
  return valid.length >= 2 ? valid[valid.length - 2] : null;
}

export function getMetricSparklineSeries(
  metricKey: SparklineMetricKey,
  bundle: DashboardBundle
): {
  data: Array<number | null>;
  periodNames: string[];
  prevVal: number | null;
} {
  if (metricKey === 'totalStudents') {
    const yoy = bundle.yoyTrend ?? bundle.collegePerformance?.yoyTrend ?? [];
    if (yoy.length > 0) {
      const data = yoy.map((y) => (y.enrolled > 0 ? y.enrolled : null));
      return {
        data,
        periodNames: yoy.map((y) => y.yearLabel),
        prevVal: getPreviousValidValue(data),
      };
    }
    if (bundle.divisionBreakdown.length > 0) {
      const data = bundle.divisionBreakdown.map((d) =>
        d.metrics.totalStudents > 0 ? d.metrics.totalStudents : null
      );
      return {
        data,
        periodNames: bundle.divisionBreakdown.map((d) => d.label),
        prevVal: getPreviousValidValue(data),
      };
    }
    return { data: [], periodNames: [], prevVal: null };
  }

  // Primary time-ordered exam progression (excluding MAKEUP)
  const regularExams = bundle.examBreakdown.filter(
    (e) => e.sublabel !== 'MAKEUP'
  );
  if (regularExams.length >= 2) {
    const data = regularExams.map((e) => extractRowMetric(e, metricKey));
    return {
      data,
      periodNames: regularExams.map((e) => e.sublabel || e.label),
      prevVal: getPreviousValidValue(data),
    };
  }

  // Fallback to YoY series when filtered to a single exam or historical year
  const yoy = bundle.yoyTrend ?? bundle.collegePerformance?.yoyTrend ?? [];
  const yoyNonNullCount = yoy.filter((y) => {
    if (metricKey === 'passPct') return y.passPct !== null;
    if (metricKey === 'average') return y.average !== null;
    return y.appeared > 0;
  }).length;
  if (yoyNonNullCount >= 2) {
    const data = yoy.map((y) => {
      if (y.appeared === 0) return null;
      if (metricKey === 'passPct') return y.passPct;
      if (metricKey === 'average') return y.average;
      if (metricKey === 'appeared') return y.appeared;
      if (metricKey === 'passed') return y.passed;
      return Math.max(0, y.appeared - y.passed);
    });
    return {
      data,
      periodNames: yoy.map((y) => y.yearLabel),
      prevVal: getPreviousValidValue(data),
    };
  }

  if (regularExams.length === 1) {
    const data = regularExams.map((e) => extractRowMetric(e, metricKey));
    return {
      data,
      periodNames: regularExams.map((e) => e.sublabel || e.label),
      prevVal: null,
    };
  }

  if (bundle.subjectBreakdown.length > 0) {
    const data = bundle.subjectBreakdown.map((s) =>
      extractRowMetric(s, metricKey)
    );
    return {
      data,
      periodNames: bundle.subjectBreakdown.map((s) => s.label),
      prevVal: getPreviousValidValue(data),
    };
  }

  return { data: [], periodNames: [], prevVal: null };
}
