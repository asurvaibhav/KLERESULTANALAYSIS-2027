import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpenCheck, Calendar, Download, Printer, RotateCcw } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { DistributionCard } from '@/src/components/analytics/DistributionCard';
import { HighlightBarChart } from '@/src/components/analytics/HighlightBarChart';
import { MetricCard } from '@/src/components/analytics/MetricCard';
import { PeriodBarCard } from '@/src/components/analytics/PeriodBarCard';
import type { MetricCardData } from '@/src/components/analytics/types';
import {
  Button,
  Card,
  DataTable,
  type DataTableColumn,
  FilterBar,
  StatusChip,
  Tabs,
} from '@/src/components/ui';
import {
  buildDistributionItems,
  buildHighlightSeries,
  buildMetricCardData,
  buildPeriodSeries,
} from '@/src/features/analytics/selectors';
import {
  RESULT_ANALYTICS_WIDGETS,
  type WidgetManifestItem,
} from '@/src/features/analytics/widgetRegistry';
import { createReportWorksheet } from '@/src/lib/excel';
import { formatPassPct } from '@/src/lib/format';
import { scopeService } from '@/src/services/scopeService';
import { api } from '@/src/services';
import type { BacklogStudentRow, ResultBreakdownRow } from '@/src/services/types';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';
import { ResultSheetTab } from '../components/ResultSheetTab';

type ResultsTab =
  | 'subject'
  | 'exam'
  | 'division'
  | 'semester'
  | 'course'
  | 'top-performers'
  | 'backlog'
  | 'ia-vs-endsem'
  | 'trends'
  | 'result-sheet';

export const ResultAnalyticsPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const addToast = useUiStore((s) => s.addToast);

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
    isReadOnlyYear,
  } = useFilterStore();

  const [searchParams] = useSearchParams();
  const initialTabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<ResultsTab>(
    initialTabParam === 'result-sheet' ? 'result-sheet' : 'subject'
  );
  const [selectedSubjectIdx, setSelectedSubjectIdx] = useState<number | null>(null);
  const [selectedDivisionIdx, setSelectedDivisionIdx] = useState<number | null>(null);
  const [selectedCourseIdx, setSelectedCourseIdx] = useState<number | null>(null);
  const [selectedBacklogBucketIdx, setSelectedBacklogBucketIdx] = useState<number | null>(null);

  useEffect(() => {
    if (initialTabParam === 'result-sheet') {
      setActiveTab('result-sheet');
    }
  }, [initialTabParam]);

  const { data: masters } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
  });

  const { data: exams = [] } = useQuery({
    queryKey: ['exams', academicYearId, user?.id],
    queryFn: () =>
      academicYearId ? api.getExams(academicYearId, user) : Promise.resolve([]),
    enabled: Boolean(academicYearId),
  });

  const { data: analytics, isLoading } = useQuery({
    queryKey: [
      'results-analytics',
      academicYearId,
      programmeLevelId,
      courseId,
      semesterId,
      semesterTerm,
      divisionId,
      subjectId,
      examTypeId,
      user?.id,
    ],
    queryFn: () =>
      api.getResultsAnalytics(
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

  const metrics = analytics?.metrics;

  const scopeSummary = useMemo(
    () => scopeService.getPortalScopeSummary(user, masters?.courses),
    [user, masters?.courses]
  );
  const activeCourseLabel = useMemo(() => {
    if (scopeSummary.isSingleCourse && scopeSummary.courseCode) {
      return scopeSummary.courseCode;
    }
    if (courseId) {
      return (
        masters?.courses.find((c) => c.id === courseId)?.courseCode ?? null
      );
    }
    return null;
  }, [scopeSummary, courseId, masters?.courses]);

  useEffect(() => {
    if (!scopeSummary.isMultiCourse && activeTab === 'course') {
      setActiveTab('subject');
    }
  }, [scopeSummary.isMultiCourse, activeTab]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = activeCourseLabel
        ? `${activeCourseLabel} Result Analytics · KLE College`
        : 'Result Analytics & Broadsheet · KLE College';
    }
  }, [activeCourseLabel]);

  const approvedCourses = useMemo(
    () =>
      (analytics?.byCourse ?? []).filter(
        (c) => c.metrics.appeared > 0 && c.metrics.passPct !== null
      ),
    [analytics]
  );

  const missingCoursesCount = useMemo(() => {
    const allowedCourses = scopeService.filterByCourse(
      user,
      (masters?.courses ?? []).filter((c) => c.isActive),
      (c) => c.id
    );
    return Math.max(0, allowedCourses.length - approvedCourses.length);
  }, [user, masters, approvedCourses]);

  const handleExportExcel = () => {
    if (!analytics) return;

    const wb = XLSX.utils.book_new();
    const summaryData = [
      { Parameter: 'Academic Year', Value: selectedYear.yearLabel },
      { Parameter: 'Total Enrolled', Value: metrics?.totalStudents ?? 0 },
      { Parameter: 'Appeared', Value: metrics?.appeared ?? 0 },
      { Parameter: 'Passed', Value: metrics?.passed ?? 0 },
      { Parameter: 'Failed', Value: metrics?.failed ?? 0 },
      {
        Parameter: 'Pass Percentage',
        Value: metrics?.passPct !== null && metrics?.passPct !== undefined
          ? `${metrics.passPct.toFixed(1)}%`
          : 'Data not available',
      },
      {
        Parameter: 'Class Average',
        Value: metrics?.average !== null && metrics?.average !== undefined
          ? metrics.average.toFixed(1)
          : 'Data not available',
      },
      { Parameter: 'Highest Mark', Value: metrics?.highest ?? '—' },
      { Parameter: 'Lowest Mark', Value: metrics?.lowest ?? '—' },
      { Parameter: 'Absent Count', Value: metrics?.absent ?? 0 },
      { Parameter: 'Withheld Count', Value: metrics?.withheld ?? 0 },
    ];
    const resultFilters = [
      `Academic year: ${selectedYear.yearLabel}`,
      `Programme level: ${programmeLevelId ?? 'All'}`,
      `Course: ${courseId ?? 'All'}`,
      `Term: ${semesterTerm ?? 'All'}`,
      `Semester: ${semesterId ?? 'All'}`,
      `Division: ${divisionId ?? 'All'}`,
      `Subject: ${subjectId ?? 'All'}`,
      `Exam type: ${examTypeId ?? 'All'}`,
    ];
    XLSX.utils.book_append_sheet(
      wb,
      createReportWorksheet('Overall Results Summary', summaryData, resultFilters),
      'Executive Summary'
    );

    if (analytics.bySubject.length > 0) {
      const subjData = analytics.bySubject.map((s) => ({
        'Subject Code': s.label,
        'Subject Name': s.sublabel ?? '',
        'Total Students': s.metrics.totalStudents,
        Appeared: s.metrics.appeared,
        Passed: s.metrics.passed,
        Failed: s.metrics.failed,
        'Pass %': s.metrics.passPct !== null ? `${s.metrics.passPct.toFixed(1)}%` : '—',
        Average: s.metrics.average !== null ? s.metrics.average.toFixed(1) : '—',
        Highest: s.metrics.highest ?? '—',
        Lowest: s.metrics.lowest ?? '—',
      }));
      XLSX.utils.book_append_sheet(
        wb,
        createReportWorksheet('Subject Breakdown', subjData, resultFilters),
        'Subject Analysis'
      );
    }

    if (analytics.topPerformers.length > 0) {
      const topData = analytics.topPerformers.map((t, idx) => ({
        Rank: idx + 1,
        'Student Name': t.fullName,
        'Admission No': t.admissionNumber,
        Course: t.courseCode,
        Semester: t.semesterName,
        Division: t.divisionName,
        'Marks Obtained': t.totalObtained,
        'Total Max': t.totalMax,
        'Percentage %': `${t.percentage.toFixed(1)}%`,
        'Subjects Evaluated': t.subjectsEvaluated,
      }));
      XLSX.utils.book_append_sheet(
        wb,
        createReportWorksheet('Top Performers', topData, resultFilters),
        'Top Performers'
      );
    }

    if (analytics.backlogs.length > 0) {
      const backlogData = analytics.backlogs.map((b) => ({
        'Student Name': b.fullName,
        'Admission No': b.admissionNumber,
        Course: b.courseCode,
        Semester: b.semesterName,
        Division: b.divisionName,
        'Backlog Count': b.failedSubjectsCount,
        'Failed Subjects': b.failedSubjects.join(', '),
      }));
      XLSX.utils.book_append_sheet(
        wb,
        createReportWorksheet('Backlog Students', backlogData, resultFilters),
        'Backlog Register'
      );
    }

    const codePrefix = activeCourseLabel ? `${activeCourseLabel}_` : 'KLE_';
    const fileName = `${codePrefix}Result_Analytics_${selectedYear.yearLabel.replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`;
    XLSX.writeFile(wb, fileName);

    if (user) {
      api.recordExportAudit(
        activeCourseLabel
          ? `${activeCourseLabel} Result Analytics Broadsheet`
          : 'Result Analytics Broadsheet',
        'EXCEL',
        user,
        scopeSummary.courseId ?? courseId ?? null
      );
    }

    addToast({
      title: 'Analytics report exported',
      description: `${fileName} downloaded successfully.`,
      variant: 'success',
    });
  };

  const handlePrint = () => {
    if (user) {
      api.recordExportAudit(
        activeCourseLabel
          ? `${activeCourseLabel} Result Analytics Summary`
          : 'Result Analytics Summary',
        'PRINT',
        user,
        scopeSummary.courseId ?? courseId ?? null
      );
    }
    window.print();
  };

  const breakdownColumns: DataTableColumn<ResultBreakdownRow>[] = [
    {
      key: 'label',
      header: 'Category / Name',
      sortable: true,
      sortValue: (r) => r.label,
      render: (r) => (
        <div>
          <p className="font-bold text-ink-900">{r.label}</p>
          {r.sublabel && (
            <p className="text-[11px] text-ink-500 truncate max-w-[260px]">
              {r.sublabel}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'appeared',
      header: 'Appeared / Total',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-[13px] font-bold text-ink-900 tabular-nums">
          {r.metrics.appeared}{' '}
          <span className="text-[11px] font-normal text-ink-400">
            / {r.metrics.totalStudents}
          </span>
        </span>
      ),
    },
    {
      key: 'passed',
      header: 'Pass / Fail',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-[12px] tabular-nums">
          <span className="text-[#1D7340] font-bold">{r.metrics.passed}</span>
          <span className="text-ink-300"> / </span>
          <span className="text-[#AE2E2E] font-bold">{r.metrics.failed}</span>
        </span>
      ),
    },
    {
      key: 'passPct',
      header: 'Pass Rate',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.metrics.passPct ?? -1,
      render: (r) => {
        const pct = r.metrics.passPct;
        return (
          <span
            className={`font-mono text-[13px] font-bold tabular-nums ${
              pct !== null && pct >= 75
                ? 'text-[#1D7340]'
                : pct !== null && pct >= 40
                ? 'text-primary-700'
                : 'text-[#AE2E2E]'
            }`}
          >
            {formatPassPct(pct)}
          </span>
        );
      },
    },
    {
      key: 'average',
      header: 'Average',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.metrics.average ?? -1,
      render: (r) => (
        <span className="font-mono text-[13px] text-ink-900 font-semibold tabular-nums">
          {r.metrics.average !== null ? r.metrics.average.toFixed(1) : '—'}
        </span>
      ),
    },
    {
      key: 'highLow',
      header: 'High / Low',
      align: 'center',
      render: (r) => (
        <span className="font-mono text-[12px] tabular-nums text-ink-700">
          <span className="text-[#1D7340] font-bold">
            {r.metrics.highest !== null ? r.metrics.highest : '—'}
          </span>
          <span className="text-ink-300"> / </span>
          <span className="text-[#AE2E2E]">
            {r.metrics.lowest !== null ? r.metrics.lowest : '—'}
          </span>
        </span>
      ),
    },
  ];

  const backlogColumns: DataTableColumn<BacklogStudentRow>[] = [
    {
      key: 'fullName',
      header: 'Student',
      sortable: true,
      sortValue: (b) => b.fullName,
      render: (b) => (
        <div>
          <p className="font-bold text-ink-900">{b.fullName}</p>
          <p className="text-[11px] text-ink-500 font-mono">
            {b.admissionNumber}
          </p>
        </div>
      ),
    },
    {
      key: 'cohort',
      header: 'Course / Semester / Division',
      render: (b) => (
        <span className="text-ink-700 text-[13px]">
          {b.courseCode} · {b.semesterName} · {b.divisionName}
        </span>
      ),
    },
    {
      key: 'failedSubjectsCount',
      header: 'Backlogs',
      align: 'center',
      sortable: true,
      sortValue: (b) => b.failedSubjectsCount,
      render: (b) => (
        <span className="font-mono font-bold text-[#AE2E2E]">
          {b.failedSubjectsCount}
        </span>
      ),
    },
    {
      key: 'failedSubjects',
      header: 'Failed Subjects',
      render: (b) => (
        <div className="flex flex-wrap gap-1">
          {b.failedSubjects.map((s, idx) => (
            <span
              key={idx}
              className="bg-[#FDECEC] text-[#AE2E2E] text-[11px] font-bold px-2 py-0.5 rounded"
            >
              {s}
            </span>
          ))}
        </div>
      ),
    },
  ];

  const regularExams = useMemo(
    () => (analytics?.byExam ?? []).filter((e) => e.sublabel !== 'MAKEUP'),
    [analytics]
  );
  const examPeriodNames = useMemo(
    () => regularExams.map((e) => e.sublabel || e.label),
    [regularExams]
  );

  const summaryKpiWidgets = useMemo(
    () =>
      RESULT_ANALYTICS_WIDGETS.filter((w) => w.tab === 'summary'),
    []
  );

  const getSummaryMetricCard = (w: WidgetManifestItem): MetricCardData => {
    const m = metrics;
    const hasData = Boolean(m && m.appeared > 0);
    const prevOf = (arr: Array<number | null>): number | null => {
      const valid = arr.filter((v): v is number => v !== null);
      return valid.length >= 2 ? valid[valid.length - 2] : null;
    };

    if (m && !hasData) {
      const colors: Record<string, string> = {
        'res-kpi-appeared': '#F2B35E',
        'res-kpi-passed': '#2E9E5B',
        'res-kpi-failed': '#D64545',
        'res-kpi-passpct': '#E8851C',
        'res-kpi-avgmarks': '#C96E10',
        'res-kpi-highlow': '#F59A33',
      };
      return {
        title: w.title,
        value: 'N/A',
        unit: '',
        caption: 'No approved results yet',
        color: colors[w.id] ?? '#F59A33',
        hideDotMatrix: true,
        delta: null,
      };
    }

    switch (w.id) {
      case 'res-kpi-appeared': {
        const series = regularExams.map((e) => e.metrics.appeared);
        return buildMetricCardData({
          title: w.title,
          value: m?.appeared ?? 0,
          caption: `of ${m?.totalStudents ?? 0} enrolled`,
          color: '#F2B35E',
          sparklineData: series,
          periodNames: examPeriodNames,
          currentVal: m?.appeared ?? 0,
          prevVal: prevOf(series),
        });
      }
      case 'res-kpi-passed': {
        const series = regularExams.map((e) => e.metrics.passed);
        return buildMetricCardData({
          title: w.title,
          value: m?.passed ?? 0,
          caption: 'Met passing marks',
          color: '#2E9E5B',
          sparklineData: series,
          periodNames: examPeriodNames,
          currentVal: m?.passed ?? 0,
          prevVal: prevOf(series),
        });
      }
      case 'res-kpi-failed': {
        const series = regularExams.map((e) => e.metrics.failed);
        return buildMetricCardData({
          title: w.title,
          value: m?.failed ?? 0,
          caption: `${m?.absent ?? 0} absent · ${m?.withheld ?? 0} withheld`,
          color: '#D64545',
          sparklineData: series,
          periodNames: examPeriodNames,
          currentVal: m?.failed ?? 0,
          prevVal: prevOf(series),
          polarity: 'lower_is_better',
        });
      }
      case 'res-kpi-passpct': {
        const series = regularExams.map((e) => e.metrics.passPct);
        return buildMetricCardData({
          title: w.title,
          value:
            m?.passPct !== null && m?.passPct !== undefined
              ? m.passPct.toFixed(1)
              : 'N/A',
          unit: m?.passPct !== null && m?.passPct !== undefined ? '%' : '',
          caption: 'Passed ÷ Appeared',
          color: '#E8851C',
          sparklineData: series,
          periodNames: examPeriodNames,
          currentVal: m?.passPct ?? null,
          prevVal: prevOf(series),
          hideDotMatrix: m?.passPct === null || m?.passPct === undefined,
        });
      }
      case 'res-kpi-avgmarks': {
        const series = regularExams.map((e) => e.metrics.average);
        return buildMetricCardData({
          title: w.title,
          value:
            m?.average !== null && m?.average !== undefined
              ? m.average.toFixed(1)
              : 'N/A',
          caption: 'Mean marks per entry',
          color: '#C96E10',
          sparklineData: series,
          periodNames: examPeriodNames,
          currentVal: m?.average ?? null,
          prevVal: prevOf(series),
          hideDotMatrix: m?.average === null || m?.average === undefined,
        });
      }
      case 'res-kpi-highlow':
      default: {
        const series = regularExams.map((e) => e.metrics.highest);
        return buildMetricCardData({
          title: w.title,
          value:
            m?.highest !== null && m?.highest !== undefined
              ? m.highest
              : 'N/A',
          caption:
            m?.lowest !== null && m?.lowest !== undefined
              ? `Batch lowest: ${m.lowest}`
              : 'No evaluated marks',
          color: '#F59A33',
          sparklineData: series,
          periodNames: examPeriodNames,
          currentVal: m?.highest ?? null,
          prevVal: prevOf(series),
          hideDotMatrix: m?.highest === null || m?.highest === undefined,
        });
      }
    }
  };

  // Outcome Split calculations for Subject-wise tab DistributionCard
  const totalOutcomeBase = Math.max(
    1,
    (metrics?.passed ?? 0) +
      (metrics?.failed ?? 0) +
      (metrics?.absent ?? 0) +
      (metrics?.withheld ?? 0)
  );
  const passedSplitPct = Number(
    (((metrics?.passed ?? 0) / totalOutcomeBase) * 100).toFixed(1)
  );
  const failedSplitPct = Number(
    (((metrics?.failed ?? 0) / totalOutcomeBase) * 100).toFixed(1)
  );
  const exceptionSplitPct = Number(
    (
      (((metrics?.absent ?? 0) + (metrics?.withheld ?? 0)) / totalOutcomeBase) *
      100
    ).toFixed(1)
  );

  const sortedSubjects = useMemo(
    () =>
      [...(analytics?.bySubject ?? [])]
        .filter((s) => s.metrics.passPct !== null && s.metrics.appeared > 0)
        .sort((a, b) => (b.metrics.passPct ?? 0) - (a.metrics.passPct ?? 0)),
    [analytics]
  );

  const filteredSubjectRows = useMemo(() => {
    if (selectedSubjectIdx !== null && sortedSubjects[selectedSubjectIdx]) {
      return [sortedSubjects[selectedSubjectIdx]];
    }
    return analytics?.bySubject ?? [];
  }, [analytics, sortedSubjects, selectedSubjectIdx]);

  const filteredDivisionRows = useMemo(() => {
    const rows = analytics?.byDivision ?? [];
    if (selectedDivisionIdx !== null && rows[selectedDivisionIdx]) {
      return [rows[selectedDivisionIdx]];
    }
    return rows;
  }, [analytics, selectedDivisionIdx]);

  const filteredCourseRows = useMemo(() => {
    if (selectedCourseIdx !== null && approvedCourses[selectedCourseIdx]) {
      return [approvedCourses[selectedCourseIdx]];
    }
    return approvedCourses;
  }, [approvedCourses, selectedCourseIdx]);

  const filteredBacklogRows = useMemo(() => {
    const rows = analytics?.backlogs ?? [];
    if (selectedBacklogBucketIdx === 1) {
      return rows.filter((b) => b.failedSubjectsCount === 1);
    }
    if (selectedBacklogBucketIdx === 2) {
      return rows.filter((b) => b.failedSubjectsCount >= 2);
    }
    return rows;
  }, [analytics, selectedBacklogBucketIdx]);

  const widgetFor = (id: string) =>
    RESULT_ANALYTICS_WIDGETS.find((w) => w.id === id)!;

  const visibleTabs = [
    { id: 'subject', label: 'Subject-wise', count: analytics?.bySubject?.length },
    { id: 'exam', label: 'Exam-wise', count: analytics?.byExam?.length },
    { id: 'division', label: 'Division-wise', count: analytics?.byDivision?.length },
    { id: 'semester', label: 'Semester-wise', count: analytics?.bySemester?.length },
    ...(scopeSummary.isMultiCourse
      ? [{ id: 'course', label: 'Course-wise', count: approvedCourses.length }]
      : []),
    { id: 'top-performers', label: 'Top Performers', count: analytics?.topPerformers?.length },
    { id: 'backlog', label: 'Failed and Backlog', count: analytics?.backlogs?.length },
    { id: 'ia-vs-endsem', label: 'IA vs End-Sem' },
    { id: 'trends', label: 'Year-on-Year' },
    { id: 'result-sheet', label: 'Result Sheet' },
  ];

  const hasApprovedResults = Boolean(metrics && metrics.appeared > 0);
  const emptyScopeCourseLabel = activeCourseLabel ?? 'the selected scope';

  return (
    <div className="space-y-6 pb-12">
      {/* PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-extrabold text-ink-900 tracking-tight">
            {activeCourseLabel
              ? `${activeCourseLabel} Result Analytics & Broadsheet`
              : 'Result Analytics & Broadsheet'}
          </h1>
          <p className="text-[13px] text-ink-600 mt-0.5">
            {activeCourseLabel
              ? `${activeCourseLabel} course examination analytics for `
              : 'Multi-dimensional institutional examination analytics for '}
            <span className="font-bold text-ink-900">{selectedYear.yearLabel}</span>.
          </p>
        </div>

        <div className="flex items-center gap-2.5 no-print">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Printer className="h-4 w-4" />}
            onClick={handlePrint}
          >
            Print Summary
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<Download className="h-4 w-4" />}
            onClick={handleExportExcel}
            disabled={!analytics}
          >
            Export Broadsheet (.xlsx)
          </Button>
        </div>
      </div>

      {/* CASCADING FILTER BAR */}
      <div className="no-print">
        <FilterBar
          options={{
            programmeLevels: masters?.programmeLevels,
            courses: masters?.courses,
            semesters: masters?.semesters,
            divisions: masters?.divisions,
            subjects: masters?.subjects,
            examTypes: masters?.examTypes,
          }}
          showTerm
          showExamType
        />
      </div>

      {/* READ-ONLY NOTICE IF ARCHIVED */}
      {isReadOnlyYear && (
        <div className="bg-[#FAF7EE] border border-[#ECE0CA] rounded-[12px] p-3 text-[12px] text-ink-700 flex items-center gap-2">
          <Calendar className="h-4 w-4 text-primary-600 shrink-0" />
          <span>
            Viewing archived academic year ({selectedYear.yearLabel}). Results
            are historical and verified.
          </span>
        </div>
      )}

      {/* 6 KPI METRIC CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch">
        {summaryKpiWidgets.map((w) => (
          <MetricCard
            key={w.id}
            data={getSummaryMetricCard(w)}
            loading={isLoading}
          />
        ))}
      </div>

      {/* EMPTY STATE WHEN NO APPROVED DATA EXISTS */}
      {!isLoading && analytics && !hasApprovedResults && activeTab !== 'result-sheet' ? (
        <Card data-testid="results-empty-state" className="p-8 text-center">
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
        /* TABBED RESULT ANALYTICS */
        <div className="space-y-5">
          <div className="bg-white rounded-[20px] border border-[#EDEDED] p-3 shadow-[0_1px_2px_rgba(0,0,0,0.04)] overflow-x-auto">
            <Tabs
              tabs={visibleTabs}
              activeTab={activeTab}
              onChange={(tabId) => setActiveTab(tabId as ResultsTab)}
            />
          </div>

        {/* TAB 1: SUBJECT-WISE */}
        {activeTab === 'subject' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
              <div className="lg:col-span-1">
                <DistributionCard
                  title={widgetFor('res-subject-outcomes').title}
                  subtitle="Passed, Failed, Absent and withheld share"
                  passedPct={passedSplitPct}
                  failedPct={failedSplitPct}
                  absentPct={exceptionSplitPct}
                  loading={isLoading}
                  items={buildDistributionItems(
                    sortedSubjects.slice(0, 3).map((s) => ({
                      id: s.id,
                      initials: s.label.slice(0, 3),
                      name: s.sublabel || s.label,
                      category:
                        (s.metrics.passPct ?? 0) >= 75
                          ? 'passed'
                          : (s.metrics.passPct ?? 0) >= 50
                          ? 'absent'
                          : 'failed',
                      percent: s.metrics.passPct ?? 0,
                      value: `${s.metrics.passed}/${s.metrics.appeared}`,
                    }))
                  )}
                  onRowClick={(item) => {
                    const idx = sortedSubjects.findIndex((s) => s.id === item.id);
                    if (idx >= 0) {
                      setSelectedSubjectIdx(selectedSubjectIdx === idx ? null : idx);
                    }
                  }}
                />
              </div>
              <div className="lg:col-span-2">
                <HighlightBarChart
                  title={widgetFor('res-subject-pass').title}
                  subtitle="Pass percentage per subject (click a bar to filter table)"
                  unit="%"
                  loading={isLoading}
                  items={buildHighlightSeries(
                    sortedSubjects.map((s) => ({
                      id: s.id,
                      label: s.label,
                      value: s.metrics.passPct ?? 0,
                      count: s.metrics.appeared,
                    }))
                  )}
                  selectedIndex={selectedSubjectIdx}
                  onSelect={setSelectedSubjectIdx}
                />
              </div>
            </div>

            <DataTable
              data={filteredSubjectRows}
              columns={breakdownColumns}
              rowKey={(r) => r.id}
              loading={isLoading}
              emptyTitle="No subject breakdown rows"
              emptyDescription="No approved assessment records match the selected filters."
              toolbar={
                <div className="flex items-center gap-3 flex-wrap">
                  <h3 className="text-[16px] font-bold text-ink-900">
                    Subject-wise Result Breakdown
                  </h3>
                  {selectedSubjectIdx !== null && sortedSubjects[selectedSubjectIdx] && (
                    <button
                      type="button"
                      onClick={() => setSelectedSubjectIdx(null)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-100 text-primary-700 text-[12px] font-bold cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Clear {sortedSubjects[selectedSubjectIdx].label}</span>
                    </button>
                  )}
                </div>
              }
            />
          </div>
        )}

        {/* TAB 2: EXAM-WISE */}
        {activeTab === 'exam' && (
          <div className="space-y-5">
            <PeriodBarCard
              title={widgetFor('res-exam-pass').title}
              subtitle="Pass percentage across evaluated examinations"
              color="#E8851C"
              unit="%"
              loading={isLoading}
              items={buildPeriodSeries(
                (analytics?.byExam ?? []).map((e) => ({
                  id: e.id,
                  label: e.label,
                  shortLabel: e.sublabel || e.label,
                  value: e.metrics.passPct,
                  count: e.metrics.appeared,
                }))
              )}
            />
            <DataTable
              data={analytics?.byExam ?? []}
              columns={breakdownColumns}
              rowKey={(r) => r.id}
              loading={isLoading}
              emptyTitle="No exam data found"
              emptyDescription="No approved assessment records match the selected filters."
            />
          </div>
        )}

        {/* TAB 3: DIVISION-WISE */}
        {activeTab === 'division' && (
          <div className="space-y-5">
            <HighlightBarChart
              title={widgetFor('res-division-pass').title}
              subtitle="Pass percentage per division (click a bar to filter table)"
              unit="%"
              loading={isLoading}
              items={buildHighlightSeries(
                (analytics?.byDivision ?? []).map((d) => ({
                  id: d.id,
                  label: d.label,
                  value: d.metrics.passPct ?? 0,
                  count: d.metrics.appeared,
                }))
              )}
              selectedIndex={selectedDivisionIdx}
              onSelect={setSelectedDivisionIdx}
            />
            <DataTable
              data={filteredDivisionRows}
              columns={breakdownColumns}
              rowKey={(r) => r.id}
              loading={isLoading}
              emptyTitle="No division data found"
              emptyDescription="No approved assessment records match the selected filters."
              toolbar={
                selectedDivisionIdx !== null ? (
                  <button
                    type="button"
                    onClick={() => setSelectedDivisionIdx(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-100 text-primary-700 text-[12px] font-bold cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Show all divisions</span>
                  </button>
                ) : undefined
              }
            />
          </div>
        )}

        {/* TAB 4: SEMESTER-WISE */}
        {activeTab === 'semester' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              <PeriodBarCard
                title={widgetFor('res-semester-pass').title}
                subtitle="Pass percentage across semesters"
                color="#2E9E5B"
                unit="%"
                loading={isLoading}
                items={buildPeriodSeries(
                  (analytics?.bySemester ?? []).map((s) => ({
                    id: s.id,
                    label: s.label,
                    shortLabel: s.label,
                    value: s.metrics.passPct,
                    count: s.metrics.appeared,
                  }))
                )}
              />
              <PeriodBarCard
                title={widgetFor('res-semester-avgpct').title}
                subtitle="Average score percentage across semesters"
                color="#E8851C"
                unit="%"
                loading={isLoading}
                items={buildPeriodSeries(
                  (analytics?.bySemester ?? []).map((s) => ({
                    id: s.id,
                    label: s.label,
                    shortLabel: s.label,
                    value: s.metrics.avgScorePct,
                    count: s.metrics.appeared,
                  }))
                )}
              />
            </div>
            <DataTable
              data={analytics?.bySemester ?? []}
              columns={breakdownColumns}
              rowKey={(r) => r.id}
              loading={isLoading}
              emptyTitle="No semester data found"
              emptyDescription="No approved assessment records match the selected filters."
            />
          </div>
        )}

        {/* TAB 5: COURSE-WISE (multi-course / Super Admin only) */}
        {scopeSummary.isMultiCourse && activeTab === 'course' && (
          <div className="space-y-5">
            <HighlightBarChart
              title={widgetFor('res-course-pass').title}
              subtitle={
                missingCoursesCount > 0
                  ? `${missingCoursesCount} ${
                      missingCoursesCount === 1 ? 'course has' : 'courses have'
                    } no approved data`
                  : 'Pass percentage per course with approved data'
              }
              unit="%"
              loading={isLoading}
              items={buildHighlightSeries(
                approvedCourses.map((c) => ({
                  id: c.id,
                  label: c.label,
                  value: c.metrics.passPct ?? 0,
                  count: c.metrics.appeared,
                }))
              )}
              selectedIndex={selectedCourseIdx}
              onSelect={setSelectedCourseIdx}
            />
            {missingCoursesCount > 0 && (
              <p className="text-[12px] text-[#8A8A8A] px-1">
                {missingCoursesCount}{' '}
                {missingCoursesCount === 1 ? 'course has' : 'courses have'} no
                approved data.
              </p>
            )}
            <DataTable
              data={filteredCourseRows}
              columns={breakdownColumns}
              rowKey={(r) => r.id}
              loading={isLoading}
              emptyTitle="No approved course data found"
              emptyDescription="No courses currently have approved examination results."
              toolbar={
                selectedCourseIdx !== null ? (
                  <button
                    type="button"
                    onClick={() => setSelectedCourseIdx(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-100 text-primary-700 text-[12px] font-bold cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Show all courses</span>
                  </button>
                ) : undefined
              }
            />
          </div>
        )}

        {/* TAB: TOP PERFORMERS */}
        {activeTab === 'top-performers' && (
          <Card className="bg-white rounded-[20px] border border-[#EDEDED] p-0 overflow-hidden">
            <div className="p-4 border-b border-[#ECECEC] bg-[#FAF7EE]/50 flex items-center justify-between">
              <h3 className="text-[14px] font-bold text-ink-900">
                {widgetFor('res-top-performers').title}
              </h3>
              <span className="text-[11px] font-bold text-ink-500 uppercase tracking-wider">
                {analytics?.topPerformers?.length ?? 0} Students
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px] border-collapse">
                <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC]">
                  <tr>
                    <th className="py-2.5 px-4 w-12 text-center font-mono">#</th>
                    <th className="py-2.5 px-4">Student</th>
                    <th className="py-2.5 px-4">Course / Sem</th>
                    <th className="py-2.5 px-4 text-right">Marks</th>
                    <th className="py-2.5 px-4 text-right">Percentage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECECEC]">
                  {(analytics?.topPerformers ?? []).map((t, idx) => (
                    <tr key={t.studentId} className="hover:bg-sand-50/50">
                      <td className="py-2.5 px-4 text-center font-bold text-primary-700 font-mono">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-bold text-ink-900">{t.fullName}</p>
                        <p className="text-[10px] text-ink-500 font-mono">
                          {t.admissionNumber}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-ink-700">
                        {t.courseCode} {t.semesterName} {t.divisionName}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-ink-900 tabular-nums">
                        {t.totalObtained} / {t.totalMax}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-[#1D7340] tabular-nums">
                        {t.percentage.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {/* TAB 6: FAILED AND BACKLOG */}
        {activeTab === 'backlog' && (
          <div className="space-y-5">
            <HighlightBarChart
              title={widgetFor('res-backlog-dist').title}
              subtitle="Students grouped by 0, 1, or 2+ backlogs (click a bar to filter table)"
              unit=" students"
              loading={isLoading}
              items={buildHighlightSeries(
                (analytics?.backlogDistribution ?? []).map((b, idx) => ({
                  id: idx,
                  label: b.label,
                  value: b.count,
                  count: b.count,
                }))
              )}
              selectedIndex={selectedBacklogBucketIdx}
              onSelect={setSelectedBacklogBucketIdx}
            />
            <DataTable
              data={filteredBacklogRows}
              columns={backlogColumns}
              rowKey={(b) => b.studentId}
              loading={isLoading}
              emptyTitle="No backlog students in selection"
              emptyDescription="All evaluated students in the selected filter passed or cleared."
              toolbar={
                <div className="flex items-center gap-3 flex-wrap">
                  <h3 className="text-[16px] font-bold text-ink-900">
                    Students Requiring Remedial Attention ({filteredBacklogRows.length})
                  </h3>
                  {selectedBacklogBucketIdx !== null && (
                    <button
                      type="button"
                      onClick={() => setSelectedBacklogBucketIdx(null)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-100 text-primary-700 text-[12px] font-bold cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Clear filter</span>
                    </button>
                  )}
                </div>
              }
            />
          </div>
        )}

        {/* TAB 7: IA VS END-SEM */}
        {activeTab === 'ia-vs-endsem' && (
          <div className="space-y-5">
            <HighlightBarChart
              title={widgetFor('res-ia-endsem').title}
              subtitle="Subject-wise End-Semester average score % (single percentage unit across exams)"
              unit="%"
              loading={isLoading}
              items={buildHighlightSeries(
                (analytics?.iaVsEndSem ?? [])
                  .filter((r) => r.endSemAvgPct !== null || r.iaAvgPct !== null)
                  .map((r) => ({
                    id: r.subjectCode,
                    label: r.subjectCode,
                    value: r.endSemAvgPct ?? r.iaAvgPct ?? 0,
                  }))
              )}
              selectedIndex={null}
              onSelect={() => {}}
            />
            <Card className="bg-white rounded-[20px] border border-[#EDEDED] p-0 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC]">
                    <tr>
                      <th className="py-3 px-4">Subject</th>
                      <th className="py-3 px-4 text-right">Internal Avg %</th>
                      <th className="py-3 px-4 text-right">End Semester Avg %</th>
                      <th className="py-3 px-4 text-right">Variation</th>
                      <th className="py-3 px-4 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECECEC]">
                    {(analytics?.iaVsEndSem ?? []).map((row, idx) => {
                      const ia = row.iaAvgPct;
                      const end = row.endSemAvgPct;
                      const diff = ia !== null && end !== null ? ia - end : null;

                      return (
                        <tr key={idx} className="hover:bg-sand-50/50">
                          <td className="py-3 px-4">
                            <span className="font-bold text-ink-900 mr-2 font-mono">
                              {row.subjectCode}
                            </span>
                            <span className="text-ink-600">{row.subjectName}</span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-primary-700 tabular-nums">
                            {ia !== null ? `${ia.toFixed(1)}%` : '—'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-[#1D7340] tabular-nums">
                            {end !== null ? `${end.toFixed(1)}%` : '—'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                            {diff !== null ? (
                              <span
                                className={
                                  diff > 15
                                    ? 'text-[#A86D00]'
                                    : diff < -15
                                    ? 'text-[#AE2E2E]'
                                    : 'text-ink-700'
                                }
                              >
                                {diff > 0 ? `+${diff.toFixed(1)}%` : `${diff.toFixed(1)}%`}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {diff !== null && Math.abs(diff) <= 12 ? (
                              <StatusChip status="approved" label="Consistent" />
                            ) : diff !== null && diff > 12 ? (
                              <StatusChip status="warning" label="High IA Gap" />
                            ) : (
                              <StatusChip status="neutral" label="Moderate" />
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}

        {/* TAB 8: YEAR-ON-YEAR */}
        {activeTab === 'trends' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
              <PeriodBarCard
                title={widgetFor('res-yoy-pass').title}
                subtitle="Approved pass percentage per academic year"
                color="#2E9E5B"
                unit="%"
                variant="line"
                loading={isLoading}
                items={buildPeriodSeries(
                  (analytics?.yearOnYear ?? []).map((y, idx) => ({
                    id: idx,
                    label: y.yearLabel,
                    shortLabel: y.yearLabel,
                    value: y.passPct,
                    count: y.appeared,
                  }))
                )}
              />
              <PeriodBarCard
                title={widgetFor('res-yoy-avgpct').title}
                subtitle="Mean percentage score per academic year"
                color="#F59A33"
                unit="%"
                variant="line"
                loading={isLoading}
                items={buildPeriodSeries(
                  (analytics?.yearOnYear ?? []).map((y, idx) => ({
                    id: idx,
                    label: y.yearLabel,
                    shortLabel: y.yearLabel,
                    value: y.avgScorePct,
                    count: y.appeared,
                  }))
                )}
              />
            </div>

            <Card className="bg-white rounded-[20px] border border-[#EDEDED] p-0 overflow-hidden">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC]">
                  <tr>
                    <th className="py-3 px-4">Academic Year</th>
                    <th className="py-3 px-4 text-right">Enrolled</th>
                    <th className="py-3 px-4 text-right">Appeared</th>
                    <th className="py-3 px-4 text-right">Passed</th>
                    <th className="py-3 px-4 text-right">Pass %</th>
                    <th className="py-3 px-4 text-right">Batch Avg Marks</th>
                    <th className="py-3 px-4 text-right">Avg Score %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECECEC]">
                  {(analytics?.yearOnYear ?? []).map((y, idx) => (
                    <tr key={idx} className="hover:bg-sand-50/50">
                      <td className="py-3 px-4 font-bold text-ink-900">
                        {y.yearLabel}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {y.enrolled}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {y.appeared}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-[#1D7340] font-bold tabular-nums">
                        {y.passed}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#1D7340]">
                        {formatPassPct(y.passPct)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-ink-900 tabular-nums">
                        {y.average !== null ? y.average.toFixed(1) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-ink-900 tabular-nums">
                        {y.avgScorePct !== null ? `${y.avgScorePct.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        )}

        {activeTab === 'result-sheet' && (
          <ResultSheetTab
            user={user}
            exams={exams}
            courses={masters?.courses ?? []}
            semesters={masters?.semesters ?? []}
            divisions={masters?.divisions ?? []}
            defaultCourseId={courseId}
            defaultSemesterId={semesterId}
            defaultDivisionId={divisionId}
            yearLabel={selectedYear.yearLabel}
          />
        )}
        </div>
      )}
    </div>
  );
};
