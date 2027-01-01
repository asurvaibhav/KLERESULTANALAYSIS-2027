import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import { BookOpenCheck, RotateCcw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { NAV_CONFIG, isNavItemVisible } from '@/src/app/navConfig';
import { HighlightBarChart } from '@/src/components/analytics/HighlightBarChart';
import { PeriodBarCard } from '@/src/components/analytics/PeriodBarCard';
import { GaugeCard } from '@/src/components/analytics/GaugeCard';
import { MetricCard } from '@/src/components/analytics/MetricCard';
import type { MetricCardData } from '@/src/components/analytics/types';
import {
  buildHighlightSeries,
  buildMetricCardData,
  buildPeriodSeries,
  getMetricSparklineSeries,
} from '@/src/features/analytics/selectors';
import {
  DASHBOARD_WIDGETS,
  getWidgetsForScope,
  type WidgetManifestItem,
} from '@/src/features/analytics/widgetRegistry';
import { PageHeader } from '@/src/components/layout/PageHeader';
import {
  UserAvatar,
  Button,
  Card,
  DataTable,
  type DataTableColumn,
  ErrorState,
  ExportButtonGroup,
  FilterBar,
  Skeleton,
  StatusChip,
} from '@/src/components/ui';
import { usePermission } from '@/src/hooks/usePermission';
import { createReportWorksheet } from '@/src/lib/excel';
import { formatDateTime, formatPassPct } from '@/src/lib/format';
import {
  getStaggerContainerVariants,
  getStaggerItemVariants,
} from '@/src/lib/motion';
import { ROLE_LABELS } from '@/src/lib/permissions';
import { api, dashboardService } from '@/src/services';
import { exportService } from '@/src/services/exportService';
import { resultBackendService } from '@/src/services/resultBackendService';
import { scopeService } from '@/src/services/scopeService';
import type {
  CourseAtAGlanceRow,
  DashboardBundle,
  ResultBreakdownRow,
} from '@/src/services/types';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';

type DetailFilter =
  | { kind: 'subject'; label: string }
  | { kind: 'exam'; label: string }
  | { kind: 'division'; label: string }
  | null;

interface DetailTableRow {
  key: string;
  category: string;
  label: string;
  sublabel: string;
  totalStudents: number;
  appeared: number;
  passed: number;
  failed: number;
  passPct: number | null;
  average: number | null;
}

function isSignInOrLogout(act: { actionCode?: string; remarks?: string }): boolean {
  const code = (act.actionCode ?? '').toLowerCase();
  const remarks = (act.remarks ?? '').toLowerCase();
  return (
    code.includes('login') ||
    code.includes('logout') ||
    code.includes('signin') ||
    remarks.includes('sign in') ||
    remarks.includes('sign-in') ||
    remarks.includes('logged in') ||
    remarks.includes('logged out')
  );
}

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, roles } = usePermission();
  const addToast = useUiStore((s) => s.addToast);
  const prefersReducedMotion = useReducedMotion();
  const [detailFilter, setDetailFilter] = useState<DetailFilter>(null);
  const [subjectBarSelection, setSubjectBarSelection] = useState<number | null>(null);

  const {
    academicYearId,
    programmeLevelId,
    courseId,
    semesterId,
    semesterTerm,
    divisionId,
    subjectId,
    examTypeId,
    selectedYear,
  } = useFilterStore();

  const isSuperAdmin = Boolean(user?.roles.includes('SUPER_ADMIN'));

  const { data: masters } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => dashboardService.getMasters(user),
  });

  const {
    data: bundle,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: [
      'dashboard-bundle',
      academicYearId,
      programmeLevelId,
      courseId,
      semesterId,
      semesterTerm,
      divisionId,
      subjectId,
      examTypeId,
      user?.id,
      user?.roles.join(','),
    ],
    queryFn: () =>
      dashboardService.getBundle(
        {
          academicYearId,
          programmeLevelId,
          courseId,
          semesterId,
          semesterTerm,
          divisionId,
          subjectId,
          examTypeId,
        },
        user
      ),
  });

  const { data: exams = [] } = useQuery({
    queryKey: ['exams', academicYearId, user?.id],
    queryFn: () =>
      academicYearId ? api.getExams(academicYearId, user) : Promise.resolve([]),
    enabled: Boolean(academicYearId && user),
  });

  const filteredExams = useMemo(() => {
    return exams
      .filter((e) => {
        if (courseId && e.courseId !== courseId) return false;
        if (semesterTerm && e.semesterTerm !== semesterTerm) return false;
        if (examTypeId && e.examTypeId !== examTypeId) return false;
        return true;
      })
      .sort((a, b) => (b.examSequence ?? 0) - (a.examSequence ?? 0));
  }, [exams, courseId, semesterTerm, examTypeId]);

  const [selectedExamId, setSelectedExamId] = useState<number | null>(null);
  const activeExamId = useMemo(() => {
    if (selectedExamId && filteredExams.some((e) => e.id === selectedExamId)) {
      return selectedExamId;
    }
    return filteredExams[0]?.id ?? null;
  }, [filteredExams, selectedExamId]);

  const { data: examSummary } = useQuery({
    queryKey: ['exam-summary', activeExamId, courseId, semesterId, divisionId],
    queryFn: () =>
      activeExamId
        ? resultBackendService.getExamSummary({
          examId: activeExamId,
          courseId,
          semesterId,
          divisionId,
          includeUnapproved: false,
        })
        : Promise.resolve(null),
    enabled: Boolean(activeExamId),
    retry: false,
  });

  const { data: subjectSummaryRows = [] } = useQuery({
    queryKey: ['subject-exam-summary', activeExamId, courseId, semesterId, divisionId],
    queryFn: () =>
      activeExamId
        ? resultBackendService.getSubjectExamSummary({
          examId: activeExamId,
          courseId,
          semesterId,
          divisionId,
          includeUnapproved: false,
        })
        : Promise.resolve([]),
    enabled: Boolean(activeExamId && examSummary && examSummary.appeared > 0),
    retry: false,
  });

  const { data: divisionComparisonRows = [] } = useQuery({
    queryKey: ['division-comparison', activeExamId, courseId, semesterId],
    queryFn: () =>
      activeExamId
        ? resultBackendService.getDivisionComparison({
          examId: activeExamId,
          courseId,
          semesterId,
          includeUnapproved: false,
        })
        : Promise.resolve([]),
    enabled: Boolean(activeExamId && examSummary && examSummary.appeared > 0),
    retry: false,
  });

  const { data: atRiskStudents = [] } = useQuery({
    queryKey: ['at-risk-students', activeExamId, courseId, semesterId, divisionId],
    queryFn: () =>
      activeExamId
        ? resultBackendService.getAtRiskStudents({
          examId: activeExamId,
          courseId,
          semesterId,
          divisionId,
          includeUnapproved: false,
        })
        : Promise.resolve([]),
    enabled: Boolean(activeExamId && examSummary && examSummary.appeared > 0),
    retry: false,
  });

  const hasStudentExamSummary = Boolean(examSummary && examSummary.enrolled > 0);

  const scopeSummary = useMemo(
    () => scopeService.getPortalScopeSummary(user, masters?.courses),
    [user, masters?.courses]
  );
  const selectedCourseObj = useMemo(() => {
    const targetId = scopeSummary.courseId ?? courseId;
    return targetId
      ? (masters?.courses ?? []).find((c) => c.id === targetId) ?? null
      : null;
  }, [masters?.courses, scopeSummary.courseId, courseId]);

  const portalTitlePrefix =
    scopeSummary.isSingleCourse && scopeSummary.courseCode
      ? scopeSummary.courseCode
      : selectedCourseObj?.courseCode ?? null;
  const exportTitle = portalTitlePrefix
    ? `${portalTitlePrefix} Result Dashboard`
    : 'Academic Result Dashboard';

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = portalTitlePrefix
        ? `${portalTitlePrefix} Result Dashboard · KLE College`
        : 'Result Dashboard · KLE College';
    }
  }, [portalTitlePrefix]);

  const firstName = (user?.fullName ?? 'User').split(' ')[0];
  const roleSubtitle = roles.map((r) => ROLE_LABELS[r]).join(' · ');
  const headerSubtitle = scopeSummary.isSuperAdmin
    ? `Super Admin · All courses · Academic Year ${selectedYear.yearLabel}`
    : scopeSummary.isSingleCourse && scopeSummary.courseCode
      ? `${scopeSummary.courseCode} ${roleSubtitle} · Academic Year ${selectedYear.yearLabel}`
      : `${roleSubtitle} · Academic Year ${selectedYear.yearLabel}`;

  const isFacultyOnly =
    roles.includes('FACULTY') &&
    !roles.includes('SUPER_ADMIN') &&
    !roles.includes('COLLEGE_ADMIN') &&
    !roles.includes('ACADEMIC_COORDINATOR') &&
    !roles.includes('SUBJECT_INCHARGE');

  const isRouteEnabled = (path: string) => {
    const cfg = NAV_CONFIG.find((n) => n.path === path);
    return Boolean(cfg && isNavItemVisible(user, cfg));
  };

  const toDetailRows = (
    rows: ResultBreakdownRow[],
    category: string
  ): DetailTableRow[] =>
    rows.map((r) => ({
      key: `${category}-${r.id}`,
      category,
      label: r.label,
      sublabel: r.sublabel ?? '',
      totalStudents: r.metrics.totalStudents,
      appeared: r.metrics.appeared,
      passed: r.metrics.passed,
      failed: r.metrics.failed,
      passPct: r.metrics.passPct,
      average: r.metrics.average,
    }));

  const detailRows = useMemo<DetailTableRow[]>(() => {
    if (!bundle) return [];
    const validSubjectBreakdown = bundle.subjectBreakdown.filter(
      (s) => s.metrics.passPct !== null && s.metrics.appeared > 0
    );

    if (!detailFilter) {
      return toDetailRows(validSubjectBreakdown, 'Subject');
    }
    if (detailFilter.kind === 'subject') {
      return toDetailRows(
        validSubjectBreakdown.filter((s) => s.label === detailFilter.label),
        'Subject'
      );
    }
    if (detailFilter.kind === 'exam') {
      return toDetailRows(
        bundle.examBreakdown.filter((e) => e.label === detailFilter.label),
        'Exam'
      );
    }
    return toDetailRows(
      bundle.divisionBreakdown.filter((d) => d.label === detailFilter.label),
      'Division'
    );
  }, [bundle, detailFilter]);

  const detailColumns: DataTableColumn<DetailTableRow>[] = [
    {
      key: 'label',
      header:
        detailFilter?.kind === 'exam'
          ? 'Exam'
          : detailFilter?.kind === 'division'
            ? 'Division'
            : 'Subject',
      sortable: true,
      sortValue: (r) => r.label,
      render: (r) => (
        <div>
          <p className="font-bold text-ink-900">{r.label}</p>
          {r.sublabel && (
            <p className="text-[12px] text-ink-500">{r.sublabel}</p>
          )}
        </div>
      ),
    },
    {
      key: 'totalStudents',
      header: 'Enrolled',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.totalStudents,
      render: (r) => r.totalStudents,
    },
    {
      key: 'appeared',
      header: 'Appeared',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.appeared,
      render: (r) => r.appeared,
    },
    {
      key: 'passed',
      header: 'Passed',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.passed,
      render: (r) => (
        <span className="font-bold text-success">{r.passed}</span>
      ),
    },
    {
      key: 'failed',
      header: 'Failed',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.failed,
      render: (r) => <span className="font-bold text-danger">{r.failed}</span>,
    },
    {
      key: 'passPct',
      header: 'Pass %',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.passPct ?? -1,
      render: (r) => (
        <span className="font-bold text-ink-900">
          {formatPassPct(r.passPct)}
        </span>
      ),
    },
    {
      key: 'average',
      header: 'Average',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.average ?? -1,
      render: (r) =>
        r.average === null ? 'Data not available' : r.average.toFixed(1),
    },
  ];

  const handleExportPdf = async () => {
    if (!bundle) return;
    exportService.triggerPrint({
      title: exportTitle,
      user,
    });
  };

  const handleExportExcel = async () => {
    if (!bundle) return;
    const wb = XLSX.utils.book_new();
    const rows = detailRows.map((r) => ({
      Category: r.category,
      Item: r.label,
      Description: r.sublabel,
      Enrolled: r.totalStudents,
      Appeared: r.appeared,
      Passed: r.passed,
      Failed: r.failed,
      'Pass %': r.passPct !== null ? `${r.passPct.toFixed(1)}%` : 'Data not available',
      Average: r.average !== null ? r.average.toFixed(1) : 'Data not available',
    }));
    const ws = createReportWorksheet(
      `${portalTitlePrefix ? `${portalTitlePrefix} ` : ''}Dashboard Result Breakdown`,
      rows,
      [
        `Academic year: ${selectedYear.yearLabel}`,
        ...(portalTitlePrefix ? [`Course: ${portalTitlePrefix}`] : []),
      ]
    );
    XLSX.utils.book_append_sheet(wb, ws, 'Result Breakdown');
    const codeSlug = portalTitlePrefix ? `${portalTitlePrefix}_` : 'KLE_';
    const fileName = `${codeSlug}Dashboard_${selectedYear.yearLabel.replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`;
    XLSX.writeFile(wb, fileName);
    if (user) {
      api.recordExportAudit(
        exportTitle,
        'EXCEL',
        user,
        scopeSummary.courseId ?? courseId ?? null
      );
    }
    addToast({
      title: 'Dashboard exported',
      description: `${fileName} downloaded successfully.`,
      variant: 'success',
    });
  };

  const scopedDashboardWidgets = useMemo(
    () => getWidgetsForScope(DASHBOARD_WIDGETS, scopeSummary.isMultiCourse),
    [scopeSummary.isMultiCourse]
  );

  const kpiWidgets = useMemo(
    () => scopedDashboardWidgets.filter((w) => w.component === 'MetricCard'),
    [scopedDashboardWidgets]
  );

  const buildKpiCardFromWidget = (
    widget: WidgetManifestItem,
    dataBundle: DashboardBundle
  ): MetricCardData => {
    const m = dataBundle.metrics;
    const hasApprovedData = m.appeared > 0;
    const totalDisplay =
      dataBundle.collegePerformance?.totalStudents ?? m.totalStudents;

    if (!hasApprovedData) {
      const zeroCaptions: Record<string, string> = {
        'kpi-students': `${totalDisplay} enrolled`,
        'kpi-appeared': 'No approved results yet',
        'kpi-passed': 'No approved results yet',
        'kpi-failed': 'No approved results yet',
        'kpi-passpct': 'Passed ÷ Appeared',
        'kpi-avgmarks': 'No approved results yet',
      };
      const colors: Record<string, string> = {
        'kpi-students': '#F59A33',
        'kpi-appeared': '#F2B35E',
        'kpi-passed': '#2E9E5B',
        'kpi-failed': '#D64545',
        'kpi-passpct': '#E8851C',
        'kpi-avgmarks': '#C96E10',
      };
      return {
        title: widget.title,
        value: 'N/A',
        unit: '',
        caption: zeroCaptions[widget.id] ?? 'No approved results yet',
        color: colors[widget.id] ?? '#F59A33',
        hideDotMatrix: true,
        delta: null,
        onDrill: () =>
          navigate(
            widget.id === 'kpi-students'
              ? '/students'
              : widget.id === 'kpi-appeared'
                ? '/marks-entry'
                : '/results'
          ),
      };
    }

    switch (widget.id) {
      case 'kpi-students': {
        const spark = getMetricSparklineSeries('totalStudents', dataBundle);
        return buildMetricCardData({
          title: widget.title,
          value: totalDisplay,
          caption: 'Enrolled records',
          color: '#F59A33',
          sparklineData: spark.data,
          periodNames: spark.periodNames,
          currentVal: totalDisplay,
          prevVal: spark.prevVal,
          polarity: 'higher_is_better',
          onDrill: () => navigate('/students'),
        });
      }
      case 'kpi-appeared': {
        const spark = getMetricSparklineSeries('appeared', dataBundle);
        return buildMetricCardData({
          title: widget.title,
          value: m.appeared,
          caption: `${m.absent} absent · ${m.withheld} withheld`,
          color: '#F2B35E',
          sparklineData: spark.data,
          periodNames: spark.periodNames,
          currentVal: m.appeared,
          prevVal: spark.prevVal,
          polarity: 'higher_is_better',
          onDrill: () => navigate('/marks-entry'),
        });
      }
      case 'kpi-passed': {
        const spark = getMetricSparklineSeries('passed', dataBundle);
        return buildMetricCardData({
          title: widget.title,
          value: m.passed,
          caption: 'Met passing marks',
          color: '#2E9E5B',
          sparklineData: spark.data,
          periodNames: spark.periodNames,
          currentVal: m.passed,
          prevVal: spark.prevVal,
          polarity: 'higher_is_better',
          onDrill: () => navigate('/results'),
        });
      }
      case 'kpi-failed': {
        const spark = getMetricSparklineSeries('failed', dataBundle);
        return buildMetricCardData({
          title: widget.title,
          value: m.failed,
          caption: 'Below passing marks',
          color: '#D64545',
          sparklineData: spark.data,
          periodNames: spark.periodNames,
          currentVal: m.failed,
          prevVal: spark.prevVal,
          polarity: 'lower_is_better',
          onDrill: () => navigate('/results'),
        });
      }
      case 'kpi-passpct': {
        const spark = getMetricSparklineSeries('passPct', dataBundle);
        return buildMetricCardData({
          title: widget.title,
          value: m.passPct === null ? 'N/A' : m.passPct.toFixed(1),
          unit: m.passPct === null ? '' : '%',
          caption: 'Passed ÷ Appeared',
          color: '#E8851C',
          sparklineData: spark.data,
          periodNames: spark.periodNames,
          currentVal: m.passPct,
          prevVal: spark.prevVal,
          polarity: 'higher_is_better',
          hideDotMatrix: m.passPct === null,
          onDrill: () => navigate('/results'),
        });
      }
      case 'kpi-avgmarks':
      default: {
        const spark = getMetricSparklineSeries('average', dataBundle);
        return buildMetricCardData({
          title: widget.title,
          value: m.average === null ? 'N/A' : m.average.toFixed(1),
          caption:
            m.highest !== null
              ? `High ${m.highest} · Low ${m.lowest}`
              : 'No valid attempts',
          color: '#C96E10',
          sparklineData: spark.data,
          periodNames: spark.periodNames,
          currentVal: m.average,
          prevVal: spark.prevVal,
          polarity: 'higher_is_better',
          hideDotMatrix: m.average === null,
          onDrill: () => navigate('/results'),
        });
      }
    }
  };

  const subjectChartWidget = scopedDashboardWidgets.find(
    (w) => w.id === 'chart-subject-pass'
  )!;
  const examChartWidget = scopedDashboardWidgets.find(
    (w) => w.id === 'chart-exam-pass'
  )!;
  const divisionChartWidget = scopedDashboardWidgets.find(
    (w) => w.id === 'chart-div-compare'
  )!;
  const semesterChartWidget = scopedDashboardWidgets.find(
    (w) => w.id === 'chart-sem-trend'
  )!;
  const topPerformersWidget = scopedDashboardWidgets.find(
    (w) => w.id === 'top-performers'
  )!;
  const marksProgressWidget = scopedDashboardWidgets.find(
    (w) => w.id === 'marks-progress'
  )!;
  const coursesAtAGlanceWidget = scopedDashboardWidgets.find(
    (w) => w.id === 'courses-at-a-glance'
  );

  const courseGlanceColumns: DataTableColumn<CourseAtAGlanceRow>[] = [
    {
      key: 'courseCode',
      header: 'Course',
      sortable: true,
      sortValue: (r) => r.courseCode,
      render: (r) => (
        <div>
          <p className="font-bold text-ink-900">{r.courseCode}</p>
          <p className="text-[12px] text-ink-500">{r.courseName}</p>
        </div>
      ),
    },
    {
      key: 'students',
      header: 'Students',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.students,
      render: (r) => <span className="tabular-nums font-bold">{r.students}</span>,
    },
    {
      key: 'appeared',
      header: 'Appeared',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.appeared,
      render: (r) => <span className="tabular-nums">{r.appeared}</span>,
    },
    {
      key: 'passPct',
      header: 'Pass %',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.passPct ?? -1,
      render: (r) => (
        <span className="font-bold tabular-nums">
          {r.passPct !== null ? `${r.passPct.toFixed(1)}%` : 'N/A'}
        </span>
      ),
    },
    {
      key: 'marksEntryCompletionPct',
      header: 'Marks-Entry Completion %',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.marksEntryCompletionPct ?? -1,
      render: (r) => (
        <span className="font-bold tabular-nums">
          {r.marksEntryCompletionPct !== null
            ? `${r.marksEntryCompletionPct.toFixed(1)}%`
            : 'N/A'}
        </span>
      ),
    },
  ];

  const sortedSubjects = useMemo(() => {
    if (subjectSummaryRows.length > 0) {
      return [...subjectSummaryRows]
        .filter((s) => s.pass_pct !== null && s.appeared > 0)
        .sort((a, b) => (b.pass_pct ?? 0) - (a.pass_pct ?? 0))
        .slice(0, 10)
        .map((s, idx) => ({
          id: idx + 1,
          label: s.subject_name || s.subject_code,
          sublabel: s.subject_code,
          metrics: {
            passPct: s.pass_pct,
            appeared: s.appeared,
          },
        }));
    }
    if (!bundle) return [];
    return [...bundle.subjectBreakdown]
      .filter((s) => s.metrics.passPct !== null && s.metrics.appeared > 0)
      .sort((a, b) => (b.metrics.passPct ?? 0) - (a.metrics.passPct ?? 0))
      .slice(0, 10);
  }, [subjectSummaryRows, bundle]);

  const effectiveDivisionSeries = useMemo(() => {
    if (divisionComparisonRows.length >= 2) {
      return divisionComparisonRows.map((d, idx) => ({
        id: idx + 1,
        label: d.division_name || d.division_code,
        shortLabel: d.division_code,
        value: d.pass_pct_of_appeared,
        count: d.appeared,
      }));
    }
    if (!bundle) return [];
    return bundle.divisionBreakdown.map((d) => ({
      id: d.id,
      label: d.label,
      shortLabel: d.label,
      value: d.metrics.passPct,
      count: d.metrics.appeared,
    }));
  }, [divisionComparisonRows, bundle]);

  const passPctTooltip = useMemo(() => {
    if (!examSummary) return undefined;
    const appText =
      examSummary.pass_pct_of_appeared !== null
        ? `${examSummary.pass_pct_of_appeared.toFixed(2)}%`
        : 'N/A';
    const enrText =
      examSummary.pass_pct_of_enrolled !== null
        ? `${examSummary.pass_pct_of_enrolled.toFixed(2)}%`
        : 'N/A';
    return `Active basis: ${examSummary.kpi_pass_basis} | Of appeared: ${appText} | Of enrolled: ${enrText}`;
  }, [examSummary]);

  const buildStudentLevelKpiCard = (widgetId: string, base: MetricCardData): MetricCardData => {
    if (!examSummary) return base;
    switch (widgetId) {
      case 'kpi-students':
        return {
          ...base,
          value: examSummary.enrolled,
          caption: 'Enrolled students',
          hideDotMatrix: false,
        };
      case 'kpi-appeared':
        return {
          ...base,
          value: examSummary.appeared,
          caption: `${examSummary.fully_absent} absent · ${examSummary.incomplete} incomplete`,
          hideDotMatrix: false,
        };
      case 'kpi-passed':
        return {
          ...base,
          value: examSummary.passed,
          caption: 'Passed all applicable subjects',
          hideDotMatrix: false,
        };
      case 'kpi-failed':
        return {
          ...base,
          value: examSummary.failed,
          caption: 'One or more failed subjects',
          hideDotMatrix: false,
        };
      case 'kpi-passpct':
        return {
          ...base,
          value:
            examSummary.kpi_pass_pct !== null
              ? examSummary.kpi_pass_pct.toFixed(2)
              : 'N/A',
          unit: examSummary.kpi_pass_pct !== null ? '%' : '',
          caption:
            examSummary.kpi_pass_basis === 'enrolled'
              ? 'Passed ÷ Enrolled'
              : 'Passed ÷ Appeared',
          hideDotMatrix: examSummary.kpi_pass_pct === null,
        };
      case 'kpi-avgmarks':
        return {
          ...base,
          title: 'Average Percentage',
          value: examSummary.avg_pct !== null ? examSummary.avg_pct.toFixed(2) : 'N/A',
          unit: examSummary.avg_pct !== null ? '%' : '',
          caption:
            examSummary.highest_pct !== null && examSummary.lowest_pct !== null
              ? `High ${examSummary.highest_pct.toFixed(1)}% · Low ${examSummary.lowest_pct.toFixed(1)}%`
              : 'No appeared students',
          hideDotMatrix: examSummary.avg_pct === null,
        };
      default:
        return base;
    }
  };

  const hasApprovedResults = Boolean(
    (examSummary && examSummary.appeared > 0) || (bundle && bundle.metrics.appeared > 0)
  );
  const emptyScopeCourseLabel =
    portalTitlePrefix ?? 'the selected scope';

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title={`Welcome, ${firstName}`}
        subtitle={headerSubtitle}
        breadcrumbs={[
          { label: 'KLE College, Belagavi', to: '/dashboard' },
          {
            label: portalTitlePrefix
              ? `${portalTitlePrefix} Result Dashboard`
              : 'Dashboard',
          },
        ]}
        actions={
          <ExportButtonGroup
            onExportPdf={handleExportPdf}
            onExportExcel={handleExportExcel}
            onPrint={() => {
              if (user) {
                api.recordExportAudit(
                  exportTitle,
                  'PRINT',
                  user,
                  scopeSummary.courseId ?? courseId ?? null
                );
              }
              exportService.triggerPrint({
                title: exportTitle,
                user,
              });
            }}
          />
        }
      />

      <FilterBar
        options={{
          programmeLevels: masters?.programmeLevels ?? [],
          courses: masters?.courses ?? [],
          semesters: masters?.semesters ?? [],
          divisions: masters?.divisions ?? [],
          subjects: masters?.subjects ?? [],
          examTypes: masters?.examTypes ?? [],
        }}
      />

      {error ? (
        <ErrorState
          message={
            error instanceof Error
              ? error.message
              : 'Failed to load dashboard summary.'
          }
          onRetry={() => refetch()}
        />
      ) : isLoading || !bundle ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={idx} className="h-36" />
            ))}
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <Skeleton className="h-72 xl:col-span-2" />
            <Skeleton className="h-72" />
          </div>
        </div>
      ) : (
        <>
          {/* Exam Selector for Student-Level KPIs */}
          {filteredExams.length > 0 && (
            <div className="flex items-center justify-end gap-2">
              <label
                htmlFor="dashboard-exam-selector"
                className="text-[12px] font-bold text-ink-600"
              >
                Exam:
              </label>
              <select
                id="dashboard-exam-selector"
                value={activeExamId ?? ''}
                onChange={(e) =>
                  setSelectedExamId(e.target.value ? Number(e.target.value) : null)
                }
                className="h-9 rounded-[10px] border border-[#E0E0E0] bg-white px-3 text-[13px] font-medium text-ink-900 focus:border-primary-500 focus:outline-none"
              >
                {filteredExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.examName}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* KPI MetricCards (student-level when exam summary available) */}
          <motion.div
            variants={getStaggerContainerVariants(prefersReducedMotion, 0.04)}
            initial="initial"
            animate="animate"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch"
          >
            {kpiWidgets.map((widget) => {
              const rawCard = buildKpiCardFromWidget(widget, bundle);
              const cardData = hasStudentExamSummary
                ? buildStudentLevelKpiCard(widget.id, rawCard)
                : rawCard;
              return (
                <motion.div
                  key={widget.id}
                  variants={getStaggerItemVariants(prefersReducedMotion)}
                  title={widget.id === 'kpi-passpct' ? passPctTooltip : undefined}
                >
                  <MetricCard data={cardData} />
                </motion.div>
              );
            })}
            {hasStudentExamSummary && examSummary && (
              <motion.div variants={getStaggerItemVariants(prefersReducedMotion)}>
                <MetricCard
                  data={{
                    title: 'Not Eligible',
                    value: examSummary.fully_not_eligible,
                    caption: 'Excluded from appeared count',
                    color: '#A86D00',
                    hideDotMatrix: true,
                    delta: null,
                    onDrill: () => navigate('/results?tab=result-sheet'),
                  }}
                />
              </motion.div>
            )}
          </motion.div>

          {/* Super Admin College Admin Accounts Card */}
          {isSuperAdmin &&
            bundle.adminAccounts &&
            bundle.adminAccounts.length > 0 && (
              <Card>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-[16px] font-bold text-ink-900">
                      College Admin Accounts
                    </h3>
                    <p className="text-[12px] text-ink-500">
                      Active institutional principals &amp; administrators
                    </p>
                  </div>
                  {isRouteEnabled('/users') && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate('/users')}
                    >
                      Manage users
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {bundle.adminAccounts.map((adm) => (
                    <div
                      key={adm.id}
                      className="p-3 rounded-[12px] bg-[#FAFAFA] border border-[#ECECEC] flex items-center gap-3"
                    >
                      <UserAvatar userId={adm.id} name={adm.fullName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-ink-900 truncate">
                          {adm.fullName}
                        </p>
                        <p className="text-[12px] text-ink-500 truncate">
                          {adm.email}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}

          {/* Courses at a glance (Super Admin / multi-course only) */}
          {scopeSummary.isMultiCourse &&
            coursesAtAGlanceWidget &&
            bundle.coursesAtAGlance &&
            bundle.coursesAtAGlance.length > 0 && (
              <DataTable
                data={bundle.coursesAtAGlance}
                columns={courseGlanceColumns}
                rowKey={(r) => r.courseId}
                pageSize={10}
                emptyTitle="No courses in scope"
                emptyDescription="No courses match the active filters."
                toolbar={
                  <div>
                    <h3 className="text-[16px] font-bold text-ink-900">
                      {coursesAtAGlanceWidget.title}
                    </h3>
                    <p className="text-[12px] text-ink-500">
                      Enrolment, examination pass rates, and marks-entry completion across courses
                    </p>
                  </div>
                }
              />
            )}

          {!hasApprovedResults ? (
            <Card data-testid="dashboard-empty-results" className="p-8 text-center">
              <div className="mx-auto h-11 w-11 rounded-full bg-[#FFF7EA] text-primary-700 flex items-center justify-center mb-3">
                <BookOpenCheck className="h-5 w-5" />
              </div>
              <h3 className="text-[16px] font-bold text-ink-900">
                No approved results for {emptyScopeCourseLabel} yet
              </h3>
              <p className="text-[13px] text-ink-500 mt-1 max-w-md mx-auto">
                No approved results for {emptyScopeCourseLabel} yet. Marks appear here after batches are approved.
              </p>
            </Card>
          ) : (
            /* Main Dashboard 2-column grid */
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
              {/* Left 2 columns: Charts + Table */}
              <div className="xl:col-span-2 space-y-6">
                <HighlightBarChart
                  title={subjectChartWidget.title}
                  subtitle="Approved assessment pass percentage per subject (highest to lowest)"
                  unit="%"
                  items={buildHighlightSeries(
                    sortedSubjects.map((s) => ({
                      id: s.id,
                      label: s.label,
                      value: s.metrics.passPct ?? 0,
                      count: s.metrics.appeared,
                    }))
                  )}
                  selectedIndex={subjectBarSelection}
                  onSelect={(idx) => {
                    setSubjectBarSelection(idx);
                    if (idx !== null && sortedSubjects[idx]) {
                      setDetailFilter({
                        kind: 'subject',
                        label: sortedSubjects[idx].label,
                      });
                    } else {
                      setDetailFilter(null);
                    }
                  }}
                />

                <PeriodBarCard
                  title={examChartWidget.title}
                  subtitle="Pass percentage across evaluated exams (IA1, IA2, IA3, End Semester)"
                  color="#E8851C"
                  unit="%"
                  items={buildPeriodSeries(
                    bundle.examBreakdown.map((e) => ({
                      id: e.id,
                      label: e.label,
                      shortLabel: e.sublabel || e.label,
                      value: e.metrics.passPct,
                      count: e.metrics.appeared,
                    }))
                  )}
                  onSelectBar={(item) => {
                    if (item) {
                      setSubjectBarSelection(null);
                      setDetailFilter({ kind: 'exam', label: item.label });
                    }
                  }}
                  onDrill={() => navigate('/results')}
                />

                {(effectiveDivisionSeries.length >= 2 ||
                  bundle.semesterTrend.length >= 2) && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                      {effectiveDivisionSeries.length >= 2 && (
                        <PeriodBarCard
                          title={divisionChartWidget.title}
                          subtitle="Pass percentage per division"
                          color="#F59A33"
                          unit="%"
                          items={buildPeriodSeries(effectiveDivisionSeries)}
                          onSelectBar={(item) => {
                            if (item) {
                              setSubjectBarSelection(null);
                              setDetailFilter({
                                kind: 'division',
                                label: item.label,
                              });
                            }
                          }}
                          onDrill={() => navigate('/results')}
                        />
                      )}

                      {bundle.semesterTrend.length >= 2 && (
                        <PeriodBarCard
                          title={semesterChartWidget.title}
                          subtitle="Pass percentage across semesters"
                          color="#2E9E5B"
                          unit="%"
                          variant="line"
                          items={buildPeriodSeries(
                            bundle.semesterTrend.map((t, idx) => ({
                              id: idx,
                              label: t.label,
                              shortLabel: t.label,
                              value: t.passPct,
                            }))
                          )}
                          onDrill={() => navigate('/results')}
                        />
                      )}
                    </div>
                  )}

                {/* ONE Result Breakdown Table at the bottom */}
                <DataTable
                  data={detailRows}
                  columns={detailColumns}
                  rowKey={(r) => r.key}
                  pageSize={10}
                  emptyTitle="No result breakdown rows"
                  emptyDescription="Adjust filters or clear the active chart selection."
                  toolbar={
                    <div className="flex items-center gap-3 flex-wrap">
                      <h3 className="text-[16px] font-bold text-ink-900">
                        Result Breakdown Detail
                      </h3>
                      {detailFilter && (
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary-100 text-primary-700 text-[12px] font-bold">
                          <span>
                            Filtered by {detailFilter.kind}: {detailFilter.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setDetailFilter(null);
                              setSubjectBarSelection(null);
                            }}
                            aria-label="Clear chart filter"
                            className="inline-flex items-center gap-1 underline hover:text-ink-900 cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Clear</span>
                          </button>
                        </div>
                      )}
                    </div>
                  }
                />
              </div>

              {/* Right Column */}
              <div className="space-y-6">
                <Card>
                  <div className="mb-4">
                    <h3 className="text-[18px] font-bold text-ink-900">
                      {topPerformersWidget.title}
                    </h3>
                    <p className="text-[12px] text-ink-500">
                      Highest aggregate across evaluated exams
                    </p>
                  </div>

                  {bundle.topPerformers.length === 0 ? (
                    <p className="text-[13px] text-ink-500 py-4 text-center">
                      No evaluated results match the current filter.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F4F4F5]">
                      {bundle.topPerformers.map((stu) => (
                        <li
                          key={stu.studentId}
                          className="py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <UserAvatar
                              name={stu.fullName}
                              size="sm"
                              showPhoto={false}
                            />
                            <div className="min-w-0">
                              <p className="text-[14px] font-bold text-ink-900 truncate">
                                {stu.fullName}
                              </p>
                              <p className="text-[12px] text-ink-500 truncate">
                                {stu.courseCode} · {stu.divisionName}
                              </p>
                            </div>
                          </div>
                          <span className="text-[15px] font-extrabold text-primary-600 tabular-nums shrink-0">
                            {stu.percentage.toFixed(1)}%
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card>
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[18px] font-bold text-ink-900">
                        At-risk students
                      </h3>
                      <p className="text-[12px] text-ink-500">
                        Failed subjects, near-miss, absent, or not eligible
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => navigate('/results?tab=result-sheet')}
                    >
                      Sheet
                    </Button>
                  </div>

                  {atRiskStudents.length === 0 ? (
                    <p className="text-[13px] text-ink-500 py-4 text-center">
                      No at-risk students recorded for the selected exam.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F4F4F5]">
                      {atRiskStudents.slice(0, 8).map((stu) => (
                        <li
                          key={stu.enrolment_id}
                          className="py-2.5 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-bold text-ink-900 truncate">
                              {stu.roll_number} — {stu.student_name}
                            </p>
                            <p className="text-[11px] text-ink-500 truncate">
                              Div {stu.division_code}
                              {stu.failed_subject_count > 0
                                ? ` · ${stu.failed_subject_count} failed`
                                : ''}
                              {stu.absent_count > 0 ? ` · ${stu.absent_count} AB` : ''}
                              {stu.not_eligible_count > 0
                                ? ` · ${stu.not_eligible_count} NE`
                                : ''}
                              {stu.near_miss ? ' · Near miss' : ''}
                            </p>
                          </div>
                          <span className="text-[12px] font-bold text-danger tabular-nums shrink-0">
                            {stu.percentage !== null ? `${stu.percentage.toFixed(1)}%` : stu.overall_result}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <GaugeCard
                  title={marksProgressWidget.title}
                  value={bundle.collegePerformance?.marksEntryCompletionPct ?? null}
                  unit="%"
                  appearedCount={bundle.metrics.appeared}
                  failedCount={bundle.metrics.failed}
                />

                <Card>
                  <div className="mb-4">
                    <h3 className="text-[18px] font-bold text-ink-900">
                      {isFacultyOnly
                        ? 'My Pending Marks Tasks'
                        : 'Pending Approvals'}
                    </h3>
                    <p className="text-[12px] text-ink-500">
                      {isFacultyOnly
                        ? 'Drafts, returned, or reopened batches'
                        : 'Submitted marks awaiting verification'}
                    </p>
                  </div>

                  {bundle.pendingWorkload.length === 0 ? (
                    <p className="text-[13px] text-ink-500 py-4 text-center">
                      All marks batches in scope are up to date.
                    </p>
                  ) : (
                    <ul className="space-y-2.5">
                      {bundle.pendingWorkload.map((item) => {
                        const clickable = isRouteEnabled(item.link);
                        return (
                          <li key={item.id}>
                            {clickable ? (
                              <button
                                type="button"
                                onClick={() => navigate(item.link)}
                                className="w-full flex items-center justify-between gap-3 p-3 rounded-[12px] border border-[#ECECEC] hover:bg-[#F7F7F8] transition-colors text-left cursor-pointer"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {item.actorName && (
                                    <UserAvatar
                                      userId={item.actorUserId}
                                      name={item.actorName}
                                      size="sm"
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-[13px] font-bold text-ink-900 truncate">
                                      {item.title}
                                    </p>
                                    <p className="text-[12px] text-ink-500 truncate">
                                      {item.subtitle}
                                    </p>
                                  </div>
                                </div>
                                <StatusChip
                                  label={item.status.toUpperCase()}
                                  status={item.status}
                                />
                              </button>
                            ) : (
                              <div className="w-full flex items-center justify-between gap-3 p-3 rounded-[12px] border border-[#ECECEC]">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {item.actorName && (
                                    <UserAvatar
                                      userId={item.actorUserId}
                                      name={item.actorName}
                                      size="sm"
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-[13px] font-bold text-ink-900 truncate">
                                      {item.title}
                                    </p>
                                    <p className="text-[12px] text-ink-500 truncate">
                                      {item.subtitle}
                                    </p>
                                  </div>
                                </div>
                                <StatusChip
                                  label={item.status.toUpperCase()}
                                  status={item.status}
                                />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>

                <Card>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-[18px] font-bold text-ink-900">
                      Recent Activity
                    </h3>
                    {isRouteEnabled('/audit') && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => navigate('/audit')}
                      >
                        View all
                      </Button>
                    )}
                  </div>
                  {bundle.recentActivity.filter((act) => !isSignInOrLogout(act))
                    .length === 0 ? (
                    <p className="text-[13px] text-ink-500 py-4 text-center">
                      No recent institutional activity recorded.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F4F4F5]">
                      {bundle.recentActivity
                        .filter((act) => !isSignInOrLogout(act))
                        .slice(0, 6)
                        .map((act) => (
                          <li
                            key={act.id}
                            className="py-2.5 text-[13px] flex items-start gap-2.5"
                          >
                            <UserAvatar
                              userId={act.actorUserId}
                              name={act.actorName}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-ink-900 truncate">
                                {act.remarks}
                              </p>
                              <p className="text-[12px] text-ink-500 mt-0.5 truncate">
                                {act.actorName} · {formatDateTime(act.actionTimestamp)}
                              </p>
                            </div>
                          </li>
                        ))}
                    </ul>
                  )}
                </Card>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
