export type MeasureKey =
  | 'studentCount'
  | 'appeared'
  | 'passed'
  | 'failed'
  | 'passPct'
  | 'avgMarks'
  | 'avgScorePct'
  | 'highLow'
  | 'outcomeShare'
  | 'backlog'
  | 'entryCompletion'
  | 'examsCompleted'
  | 'ranking';

export type DimensionKey =
  | 'overall'
  | 'course'
  | 'semester'
  | 'division'
  | 'subject'
  | 'exam'
  | 'year'
  | 'student'
  | 'faculty';

export type AnalyticsPageKey = 'dashboard' | 'results' | 'reports';

export type ScopeCondition = 'ALWAYS' | 'MULTI_COURSE_ONLY';

export interface WidgetManifestItem {
  id: string;
  page: AnalyticsPageKey;
  tab?: string;
  title: string;
  measure: MeasureKey;
  dimension: DimensionKey;
  component: string;
  scopeCondition?: ScopeCondition;
}

export const DASHBOARD_WIDGETS: WidgetManifestItem[] = [
  {
    id: 'kpi-students',
    page: 'dashboard',
    title: 'Total Students',
    measure: 'studentCount',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'kpi-appeared',
    page: 'dashboard',
    title: 'Appeared',
    measure: 'appeared',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'kpi-passed',
    page: 'dashboard',
    title: 'Passed',
    measure: 'passed',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'kpi-failed',
    page: 'dashboard',
    title: 'Failed',
    measure: 'failed',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'kpi-passpct',
    page: 'dashboard',
    title: 'Pass %',
    measure: 'passPct',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'kpi-avgmarks',
    page: 'dashboard',
    title: 'Average Marks',
    measure: 'avgMarks',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'chart-subject-pass',
    page: 'dashboard',
    title: 'Subject-wise Pass %',
    measure: 'passPct',
    dimension: 'subject',
    component: 'HighlightBarChart',
  },
  {
    id: 'chart-exam-pass',
    page: 'dashboard',
    title: 'Exam-wise Pass %',
    measure: 'passPct',
    dimension: 'exam',
    component: 'PeriodBarCard',
  },
  {
    id: 'chart-div-compare',
    page: 'dashboard',
    title: 'Division Comparison',
    measure: 'passPct',
    dimension: 'division',
    component: 'PeriodBarCard',
  },
  {
    id: 'chart-sem-trend',
    page: 'dashboard',
    title: 'Semester Trend',
    measure: 'passPct',
    dimension: 'semester',
    component: 'PeriodBarCard',
  },
  {
    id: 'top-performers',
    page: 'dashboard',
    title: 'Top Performers',
    measure: 'ranking',
    dimension: 'student',
    component: 'TopPerformersList',
  },
  {
    id: 'marks-progress',
    page: 'dashboard',
    title: 'Marks Entry Progress',
    measure: 'entryCompletion',
    dimension: 'overall',
    component: 'GaugeCard',
  },
  {
    id: 'courses-at-a-glance',
    page: 'dashboard',
    title: 'Courses at a Glance',
    measure: 'passPct',
    dimension: 'course',
    component: 'DataTable',
    scopeCondition: 'MULTI_COURSE_ONLY',
  },
];

export const RESULT_ANALYTICS_WIDGETS: WidgetManifestItem[] = [
  // Shared summary KPI strip
  {
    id: 'res-kpi-appeared',
    page: 'results',
    tab: 'summary',
    title: 'Total Appeared',
    measure: 'appeared',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'res-kpi-passed',
    page: 'results',
    tab: 'summary',
    title: 'Passed Students',
    measure: 'passed',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'res-kpi-failed',
    page: 'results',
    tab: 'summary',
    title: 'Failed Students',
    measure: 'failed',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'res-kpi-passpct',
    page: 'results',
    tab: 'summary',
    title: 'Pass %',
    measure: 'passPct',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'res-kpi-avgmarks',
    page: 'results',
    tab: 'summary',
    title: 'Class Average',
    measure: 'avgMarks',
    dimension: 'overall',
    component: 'MetricCard',
  },
  {
    id: 'res-kpi-highlow',
    page: 'results',
    tab: 'summary',
    title: 'Highest Score',
    measure: 'highLow',
    dimension: 'overall',
    component: 'MetricCard',
  },
  // Tab: Subject-wise
  {
    id: 'res-subject-outcomes',
    page: 'results',
    tab: 'subject',
    title: 'Outcome Split',
    measure: 'outcomeShare',
    dimension: 'overall',
    component: 'DistributionCard',
  },
  {
    id: 'res-subject-pass',
    page: 'results',
    tab: 'subject',
    title: 'Subject-wise Pass %',
    measure: 'passPct',
    dimension: 'subject',
    component: 'HighlightBarChart',
  },
  // Tab: Exam-wise
  {
    id: 'res-exam-pass',
    page: 'results',
    tab: 'exam',
    title: 'Exam-wise Pass %',
    measure: 'passPct',
    dimension: 'exam',
    component: 'PeriodBarCard',
  },
  // Tab: Division-wise
  {
    id: 'res-division-pass',
    page: 'results',
    tab: 'division',
    title: 'Division-wise Pass %',
    measure: 'passPct',
    dimension: 'division',
    component: 'HighlightBarChart',
  },
  // Tab: Semester-wise
  {
    id: 'res-semester-pass',
    page: 'results',
    tab: 'semester',
    title: 'Semester-wise Pass %',
    measure: 'passPct',
    dimension: 'semester',
    component: 'PeriodBarCard',
  },
  {
    id: 'res-semester-avgpct',
    page: 'results',
    tab: 'semester',
    title: 'Semester-wise Average Score %',
    measure: 'avgScorePct',
    dimension: 'semester',
    component: 'PeriodBarCard',
  },
  // Tab: Course-wise (multi-course / Super Admin only)
  {
    id: 'res-course-pass',
    page: 'results',
    tab: 'course',
    title: 'Course-wise Pass %',
    measure: 'passPct',
    dimension: 'course',
    component: 'HighlightBarChart',
    scopeCondition: 'MULTI_COURSE_ONLY',
  },
  // Tab: Top Performers
  {
    id: 'res-top-performers',
    page: 'results',
    tab: 'top-performers',
    title: 'Top Performers (Merit Roster)',
    measure: 'ranking',
    dimension: 'student',
    component: 'DataTable',
  },
  // Tab: Failed and Backlog
  {
    id: 'res-backlog-dist',
    page: 'results',
    tab: 'backlog',
    title: 'Backlog Distribution',
    measure: 'backlog',
    dimension: 'student',
    component: 'HighlightBarChart',
  },
  // Tab: IA vs End-Sem
  {
    id: 'res-ia-endsem',
    page: 'results',
    tab: 'ia-vs-endsem',
    title: 'Internal vs End-Semester Score %',
    measure: 'avgScorePct',
    dimension: 'subject',
    component: 'HighlightBarChart',
  },
  // Tab: Year-on-Year
  {
    id: 'res-yoy-pass',
    page: 'results',
    tab: 'trends',
    title: 'Year-on-Year Pass %',
    measure: 'passPct',
    dimension: 'year',
    component: 'PeriodBarCard',
  },
  {
    id: 'res-yoy-avgpct',
    page: 'results',
    tab: 'trends',
    title: 'Year-on-Year Average Score %',
    measure: 'avgScorePct',
    dimension: 'year',
    component: 'PeriodBarCard',
  },
];

export const REPORTS_WIDGETS: WidgetManifestItem[] = [
  {
    id: 'rep-faculty-completion',
    page: 'reports',
    tab: 'faculty',
    title: 'Marks-Entry Completion per Faculty',
    measure: 'entryCompletion',
    dimension: 'faculty',
    component: 'HighlightBarChart',
  },
];

export const ALL_ANALYTICS_WIDGETS: WidgetManifestItem[] = [
  ...DASHBOARD_WIDGETS,
  ...RESULT_ANALYTICS_WIDGETS,
  ...REPORTS_WIDGETS,
];

export function getWidgetsForScope(
  widgets: WidgetManifestItem[],
  isMultiCourse: boolean
): WidgetManifestItem[] {
  return widgets.filter(
    (w) => w.scopeCondition !== 'MULTI_COURSE_ONLY' || isMultiCourse
  );
}

export function validateWidgetRegistry(widgets: WidgetManifestItem[]): {
  valid: boolean;
  clashes: string[];
} {
  const seen = new Map<string, string>();
  const clashes: string[] = [];

  for (const w of widgets) {
    const scope = `${w.page}::${w.tab ?? 'default'}`;
    const key = `${scope}::${w.measure}|${w.dimension}`;
    if (seen.has(key)) {
      clashes.push(
        `Measure/Dimension clash on ${scope} between "${seen.get(key)}" and "${w.title}" for (${w.measure}, ${w.dimension})`
      );
    } else {
      seen.set(key, w.title);
    }
  }

  return { valid: clashes.length === 0, clashes };
}
