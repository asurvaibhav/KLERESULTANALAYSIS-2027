import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Printer,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import {
  Button,
  Card,
  Select,
  StatusChip,
} from '@/src/components/ui';
import { formatDate, formatDateTime, formatPassPct } from '@/src/lib/format';
import { createReportWorksheet } from '@/src/lib/excel';
import { api } from '@/src/services';
import { scopeService } from '@/src/services/scopeService';
import type { StudentWithEnrolment } from '@/src/services/types';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';

export const ExportPrintPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const selectedYear = useFilterStore((s) => s.selectedYear);
  const addToast = useUiStore((s) => s.addToast);

  const [reportType, setReportType] = useState<
    'broadsheet' | 'subject-summary' | 'backlogs' | 'faculty-progress'
  >('broadsheet');

  const [selectedCourseId, setSelectedCourseId] = useState<number>(0);
  const [selectedSemesterId, setSelectedSemesterId] = useState<number>(0);
  const [selectedDivisionId, setSelectedDivisionId] = useState<number>(0);

  // Fetch masters
  const { data: masters } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
  });

  const scopedCourses = useMemo(
    () =>
      scopeService.filterByCourse(
        user,
        (masters?.courses ?? []).filter((c) => c.isActive),
        (c) => c.id
      ),
    [user, masters?.courses]
  );

  const scopeSummary = useMemo(
    () => scopeService.getPortalScopeSummary(user, masters?.courses),
    [user, masters?.courses]
  );

  useEffect(() => {
    document.title = scopeSummary.courseCode
      ? `${scopeSummary.courseCode} Export & Print Hub · KLE College`
      : 'Institutional Export & Print Hub · KLE College';
  }, [scopeSummary.courseCode]);

  // Keep course/semester/division synced to user's allowed course
  useEffect(() => {
    if (scopedCourses.length === 0) {
      setSelectedCourseId(0);
      setSelectedSemesterId(0);
      setSelectedDivisionId(0);
      return;
    }
    const validCourse = scopedCourses.some((c) => c.id === selectedCourseId)
      ? selectedCourseId
      : scopedCourses[0].id;
    if (validCourse !== selectedCourseId) {
      setSelectedCourseId(validCourse);
    }
    const sems = (masters?.semesters ?? []).filter(
      (s) => s.isActive && s.courseId === validCourse
    );
    const validSem = sems.some((s) => s.id === selectedSemesterId)
      ? selectedSemesterId
      : sems[0]?.id ?? 0;
    if (validSem !== selectedSemesterId) {
      setSelectedSemesterId(validSem);
    }
    const divs = (masters?.divisions ?? []).filter(
      (d) => d.isActive && d.semesterId === validSem
    );
    const validDiv = divs.some((d) => d.id === selectedDivisionId)
      ? selectedDivisionId
      : divs[0]?.id ?? 0;
    if (validDiv !== selectedDivisionId) {
      setSelectedDivisionId(validDiv);
    }
  }, [
    scopedCourses,
    masters?.semesters,
    masters?.divisions,
    selectedCourseId,
    selectedSemesterId,
    selectedDivisionId,
  ]);

  // Fetch all students for cohort
  const { data: cohortStudents = [] } = useQuery({
    queryKey: [
      'export-cohort-students',
      selectedYear?.id,
      selectedCourseId,
      selectedSemesterId,
      selectedDivisionId,
      user?.id,
    ],
    queryFn: () =>
      selectedYear && selectedCourseId > 0
        ? api.getStudents(
            {
              academicYearId: selectedYear.id,
              courseId: selectedCourseId,
              semesterId: selectedSemesterId || undefined,
              divisionId: selectedDivisionId || undefined,
            },
            user
          )
        : Promise.resolve([]),
    enabled: Boolean(selectedYear && selectedCourseId > 0),
  });

  // Fetch all submissions for year
  const { data: submissions = [] } = useQuery({
    queryKey: ['export-submissions', selectedYear?.id, user?.id],
    queryFn: () =>
      selectedYear ? api.getSubmissions(selectedYear.id, user) : Promise.resolve([]),
    enabled: Boolean(selectedYear),
  });

  // Fetch results analytics
  const { data: analytics } = useQuery({
    queryKey: [
      'export-analytics',
      selectedYear?.id,
      selectedCourseId,
      selectedSemesterId,
      user?.id,
    ],
    queryFn: () =>
      selectedYear
        ? api.getResultsAnalytics(
            {
              academicYearId: selectedYear.id,
              courseId: selectedCourseId > 0 ? selectedCourseId : null,
              semesterId: selectedSemesterId > 0 ? selectedSemesterId : null,
            },
            user
          )
        : Promise.resolve(null),
    enabled: Boolean(selectedYear),
  });

  // Fetch faculty reports
  const { data: facultyReports = [] } = useQuery({
    queryKey: ['export-faculty-reports', selectedYear?.id, user?.id],
    queryFn: () =>
      selectedYear ? api.getFacultyReports(selectedYear.id, user) : Promise.resolve([]),
    enabled: Boolean(selectedYear),
  });

  const courseOptions = useMemo(() => {
    return scopedCourses.map((c) => ({
      value: String(c.id),
      label: `${c.courseCode} — ${c.courseName}`,
    }));
  }, [scopedCourses]);

  const semesterOptions = useMemo(() => {
    return (masters?.semesters ?? [])
      .filter((s) => s.courseId === selectedCourseId)
      .map((s) => ({
        value: String(s.id),
        label: s.semesterName,
      }));
  }, [masters, selectedCourseId]);

  const divisionOptions = useMemo(() => {
    return (masters?.divisions ?? [])
      .filter((d) => d.semesterId === selectedSemesterId)
      .map((d) => ({
        value: String(d.id),
        label: d.divisionName,
      }));
  }, [masters, selectedSemesterId]);

  // Export 1: Broadsheet Excel
  const handleExportBroadsheet = () => {
    const wb = XLSX.utils.book_new();

    const selectedCourse = masters?.courses.find((c) => c.id === selectedCourseId);
    const selectedSem = masters?.semesters.find((s) => s.id === selectedSemesterId);
    const selectedDiv = masters?.divisions.find((d) => d.id === selectedDivisionId);

    // Build tabular rows for students in this cohort
    const rows = cohortStudents.map((s, idx) => ({
      'Sl No': idx + 1,
      'Roll Number': s.enrolment.rollNumber,
      'Admission Number': s.student.admissionNumber,
      'University Register No': s.student.universityRegisterNumber || '—',
      'Student Name': s.student.fullName,
      Gender: s.student.gender || '—',
      Status: s.student.status,
    }));

    const coursePrefix = selectedCourse?.courseCode ? `${selectedCourse.courseCode} - ` : '';
    const auditCourseId = selectedCourseId > 0 ? selectedCourseId : null;
    const ws = createReportWorksheet(`${coursePrefix}Class Broadsheet Ledger`, rows, [
      `Academic year: ${selectedYear?.yearLabel ?? 'All'}`,
      `Course: ${selectedCourse?.courseCode ?? selectedCourseId}`,
      `Semester: ${selectedSem?.semesterNumber ?? selectedSemesterId}`,
      `Division: ${selectedDiv?.divisionCode ?? selectedDivisionId}`,
    ]);
    ws['!cols'] = [
      { wch: 8 },
      { wch: 14 },
      { wch: 20 },
      { wch: 24 },
      { wch: 28 },
      { wch: 12 },
      { wch: 12 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Class Broadsheet');

    const fileName = `${selectedCourse?.courseCode ?? 'KLE'}_Broadsheet_Sem${selectedSem?.semesterNumber ?? ''}_Div${selectedDiv?.divisionCode ?? ''}.xlsx`;
    XLSX.writeFile(wb, fileName);

    if (user) {
      api.recordExportAudit(`${coursePrefix}Class Broadsheet Ledger`, 'EXCEL', user, auditCourseId);
    }

    addToast({
      title: 'Broadsheet exported',
      description: `${fileName} downloaded successfully.`,
      variant: 'success',
    });
  };

  // Export 2: Subject-wise Summary
  const handleExportSubjectSummary = () => {
    if (!analytics?.bySubject) return;
    const activeCourseCode = scopeSummary.courseCode ?? (selectedCourseId > 0 ? masters?.courses.find((c) => c.id === selectedCourseId)?.courseCode : null);
    const coursePrefix = activeCourseCode ? `${activeCourseCode} - ` : '';
    const auditCourseId = scopeSummary.courseId ?? (selectedCourseId > 0 ? selectedCourseId : null);

    const data = analytics.bySubject.map((s) => ({
      'Subject Code': s.label,
      'Subject Name': s.sublabel || '',
      Enrolled: s.metrics.totalStudents,
      Appeared: s.metrics.appeared,
      Passed: s.metrics.passed,
      Failed: s.metrics.failed,
      'Pass %': s.metrics.passPct !== null ? `${s.metrics.passPct.toFixed(1)}%` : '—',
      Average: s.metrics.average !== null ? s.metrics.average.toFixed(1) : '—',
      Highest: s.metrics.highest ?? '—',
      Lowest: s.metrics.lowest ?? '—',
    }));

    const ws = createReportWorksheet(`${coursePrefix}Subject-wise Analysis`, data, [
      `Academic year: ${selectedYear?.yearLabel ?? 'All'}`,
      `Course: ${activeCourseCode ?? 'All Courses'}`,
      `Semester: ${selectedSemesterId || 'All'}`,
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Subject Summary');

    const fileName = `${activeCourseCode ?? 'KLE'}_Subject_Analysis_${selectedYear.yearLabel.replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`;
    XLSX.writeFile(wb, fileName);

    if (user) {
      api.recordExportAudit(`${coursePrefix}Subject-wise Analysis Sheet`, 'EXCEL', user, auditCourseId);
    }

    addToast({
      title: 'Subject summary exported',
      description: `${fileName} downloaded.`,
      variant: 'success',
    });
  };

  // Export 3: Backlog Register
  const handleExportBacklogs = () => {
    if (!analytics?.backlogs) return;
    const activeCourseCode = scopeSummary.courseCode ?? (selectedCourseId > 0 ? masters?.courses.find((c) => c.id === selectedCourseId)?.courseCode : null);
    const coursePrefix = activeCourseCode ? `${activeCourseCode} - ` : '';
    const auditCourseId = scopeSummary.courseId ?? (selectedCourseId > 0 ? selectedCourseId : null);

    const data = analytics.backlogs.map((b) => ({
      'Student Name': b.fullName,
      'Admission Number': b.admissionNumber,
      Course: b.courseCode,
      Semester: b.semesterName,
      Division: b.divisionName,
      'Failed Subjects Count': b.failedSubjectsCount,
      'Backlog Subjects': b.failedSubjects.join(', '),
    }));

    const ws = createReportWorksheet(`${coursePrefix}Backlog Student Register`, data, [
      `Academic year: ${selectedYear?.yearLabel ?? 'All'}`,
      `Course: ${activeCourseCode ?? 'All Courses'}`,
      `Semester: ${selectedSemesterId || 'All'}`,
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Backlog Students');

    const fileName = `${activeCourseCode ?? 'KLE'}_Backlogs_Register_${selectedYear.yearLabel.replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`;
    XLSX.writeFile(wb, fileName);

    if (user) {
      api.recordExportAudit(`${coursePrefix}Backlog Student Register`, 'EXCEL', user, auditCourseId);
    }

    addToast({
      title: 'Backlog register exported',
      description: `${fileName} downloaded.`,
      variant: 'success',
    });
  };

  // Export 4: Faculty Progress
  const handleExportFaculty = () => {
    if (facultyReports.length === 0) return;
    const activeCourseCode = scopeSummary.courseCode;
    const coursePrefix = activeCourseCode ? `${activeCourseCode} - ` : '';
    const auditCourseId = scopeSummary.courseId;

    const data = facultyReports.map((f) => ({
      'Faculty Member': f.facultyName,
      'Employee Code': f.employeeCode,
      Department: f.department,
      'Assigned Offerings': f.assignedOfferingsCount,
      'Total Batches': f.submissionsTotal,
      'Approved Batches': f.submissionsApproved,
      'Completion %': `${f.completionPct}%`,
      'Average Pass %': f.averagePassPct !== null ? `${f.averagePassPct.toFixed(1)}%` : '—',
    }));

    const ws = createReportWorksheet(`${coursePrefix}Faculty Assessment Audit`, data, [
      `Academic year: ${selectedYear?.yearLabel ?? 'All'}`,
      `Course: ${activeCourseCode ?? 'All Courses'}`,
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Faculty Assessment Audit');

    const fileName = `${activeCourseCode ?? 'KLE'}_Faculty_Assessment_Audit_${selectedYear.yearLabel.replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`;
    XLSX.writeFile(wb, fileName);

    if (user) {
      api.recordExportAudit(`${coursePrefix}Faculty Assessment Audit`, 'EXCEL', user, auditCourseId);
    }

    addToast({
      title: 'Faculty assessment audit exported',
      description: `${fileName} downloaded.`,
      variant: 'success',
    });
  };

  const selectedCourse = masters?.courses.find(
    (course) => course.id === selectedCourseId
  );
  const selectedSemester = masters?.semesters.find(
    (semester) => semester.id === selectedSemesterId
  );
  const selectedDivision = masters?.divisions.find(
    (division) => division.id === selectedDivisionId
  );

  const activeCourseForPortal = scopeSummary.isSingleCourse
    ? selectedCourse ?? scopedCourses[0]
    : reportType === 'broadsheet'
    ? selectedCourse
    : null;
  const activeCoursePrefix = activeCourseForPortal
    ? `${activeCourseForPortal.courseCode} - `
    : '';

  const reportTitles = {
    broadsheet: `${activeCoursePrefix}Class Broadsheet Ledger`,
    'subject-summary': `${activeCoursePrefix}Subject-wise Analysis`,
    backlogs: `${activeCoursePrefix}Backlog Student Register`,
    'faculty-progress': `${activeCoursePrefix}Faculty Assessment Audit`,
  };

  const handlePrint = () => {
    if (user) {
      api.recordExportAudit(
        `${activeCoursePrefix}Institutional Document Print`,
        'PRINT',
        user,
        activeCourseForPortal?.id ?? scopeSummary.courseId
      );
    }
    window.print();
  };

  const printFilters = [
    `Academic year: ${selectedYear?.yearLabel ?? 'All'}`,
    activeCourseForPortal
      ? `Course: ${activeCourseForPortal.courseCode}`
      : 'Course: All Courses',
    reportType === 'broadsheet'
      ? `Semester: ${selectedSemester?.semesterName ?? selectedSemesterId}`
      : null,
    reportType === 'broadsheet'
      ? `Division: ${selectedDivision?.divisionName ?? selectedDivisionId}`
      : null,
  ]
    .filter((filter): filter is string => filter !== null)
    .join(' | ');

  return (
    <div className="space-y-6 pb-12">
      <div className="print-only print-report-header">
        <BrandLogo variant="full" size="md" />
        <div className="print-report-meta">
          <p className="print-report-title">{reportTitles[reportType]}</p>
          <p>{new Date().toLocaleDateString('en-IN')}</p>
          <p>{printFilters}</p>
        </div>
      </div>

      {/* PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-extrabold text-ink-900 tracking-tight">
            {scopeSummary.courseCode
              ? `${scopeSummary.courseCode} Export & Print Hub`
              : 'Institutional Export & Print Hub'}
          </h1>
          <p className="text-[13px] text-ink-600 mt-0.5">
            Generate and export verified academic broadsheets, marks ledgers,
            and compliance reports for{' '}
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
            Print Clean View
          </Button>
        </div>
      </div>

      {/* DOCUMENT TYPE SELECTOR GRID */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        <button
          type="button"
          onClick={() => setReportType('broadsheet')}
          className={`p-4 rounded-[12px] border text-left transition-all cursor-pointer ${
            reportType === 'broadsheet'
              ? 'border-primary-500 bg-primary-50/60 ring-2 ring-primary-500/20'
              : 'border-[#ECECEC] bg-white hover:border-[#D4D4D8]'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="h-9 w-9 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-bold">
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            {reportType === 'broadsheet' && (
              <span className="text-[11px] font-bold text-primary-700 bg-primary-100 px-2 py-0.5 rounded-full">
                Active
              </span>
            )}
          </div>
          <h3 className="text-[14px] font-bold text-ink-900">
            Class Broadsheet Ledger
          </h3>
          <p className="text-[12px] text-ink-500 mt-1">
            Complete cohort student register with individual subject evaluations.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setReportType('subject-summary')}
          className={`p-4 rounded-[12px] border text-left transition-all cursor-pointer ${
            reportType === 'subject-summary'
              ? 'border-primary-500 bg-primary-50/60 ring-2 ring-primary-500/20'
              : 'border-[#ECECEC] bg-white hover:border-[#D4D4D8]'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="h-9 w-9 rounded-full bg-success/10 text-success flex items-center justify-center font-bold">
              <BarChart3 className="h-5 w-5" />
            </span>
            {reportType === 'subject-summary' && (
              <span className="text-[11px] font-bold text-primary-700 bg-primary-100 px-2 py-0.5 rounded-full">
                Active
              </span>
            )}
          </div>
          <h3 className="text-[14px] font-bold text-ink-900">
            Subject-wise Analysis
          </h3>
          <p className="text-[12px] text-ink-500 mt-1">
            Summary of pass rates, averages, and evaluation performance.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setReportType('backlogs')}
          className={`p-4 rounded-[12px] border text-left transition-all cursor-pointer ${
            reportType === 'backlogs'
              ? 'border-primary-500 bg-primary-50/60 ring-2 ring-primary-500/20'
              : 'border-[#ECECEC] bg-white hover:border-[#D4D4D8]'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="h-9 w-9 rounded-full bg-danger/10 text-danger flex items-center justify-center font-bold">
              <AlertTriangle className="h-5 w-5" />
            </span>
            {reportType === 'backlogs' && (
              <span className="text-[11px] font-bold text-primary-700 bg-primary-100 px-2 py-0.5 rounded-full">
                Active
              </span>
            )}
          </div>
          <h3 className="text-[14px] font-bold text-ink-900">
            Backlog Student Register
          </h3>
          <p className="text-[12px] text-ink-500 mt-1">
            Remedial roster of students needing revaluation or supplementary exams.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setReportType('faculty-progress')}
          className={`p-4 rounded-[12px] border text-left transition-all cursor-pointer ${
            reportType === 'faculty-progress'
              ? 'border-primary-500 bg-primary-50/60 ring-2 ring-primary-500/20'
              : 'border-[#ECECEC] bg-white hover:border-[#D4D4D8]'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="h-9 w-9 rounded-full bg-[#E9F2FB] text-[#245E96] flex items-center justify-center font-bold">
              <User className="h-5 w-5" />
            </span>
            {reportType === 'faculty-progress' && (
              <span className="text-[11px] font-bold text-primary-700 bg-primary-100 px-2 py-0.5 rounded-full">
                Active
              </span>
            )}
          </div>
          <h3 className="text-[14px] font-bold text-ink-900">
            Faculty Assessment Audit
          </h3>
          <p className="text-[12px] text-ink-500 mt-1">
            Institutional verification of marks entry submission compliance.
          </p>
        </button>
      </div>

      {/* FILTER SELECTION BAR (IF BROADSHEET) */}
      {reportType === 'broadsheet' && (
        <Card className="bg-white border border-[#ECECEC] p-4 no-print">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div
              title={
                scopeSummary.isSingleCourse && scopeSummary.courseCode
                  ? `Your portal is limited to ${scopeSummary.courseCode}`
                  : undefined
              }
            >
              <Select
                label="Course"
                value={String(selectedCourseId)}
                disabled={scopedCourses.length <= 1}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setSelectedCourseId(id);
                  const sems = (masters?.semesters ?? []).filter((s) => s.courseId === id);
                  if (sems[0]) setSelectedSemesterId(sems[0].id);
                }}
                options={courseOptions}
              />
            </div>

            <Select
              label="Semester"
              value={String(selectedSemesterId)}
              onChange={(e) => {
                const id = Number(e.target.value);
                setSelectedSemesterId(id);
                const divs = (masters?.divisions ?? []).filter((d) => d.semesterId === id);
                if (divs[0]) setSelectedDivisionId(divs[0].id);
              }}
              options={semesterOptions}
            />

            <Select
              label="Division"
              value={String(selectedDivisionId)}
              onChange={(e) => setSelectedDivisionId(Number(e.target.value))}
              options={divisionOptions}
            />
          </div>
        </Card>
      )}

      {/* DOCUMENT PREVIEW & ACTION CARD */}
      <Card className="bg-white border border-[#ECECEC] p-0 overflow-hidden">
        {/* Institutional Watermark / Print Header */}
        <div className="p-6 border-b border-[#ECECEC] bg-[#FAF7EE]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3.5">
            <div>
              <h2 className="text-[16px] font-bold text-ink-900">
                {activeCourseForPortal
                  ? `${activeCourseForPortal.courseCode} — ${activeCourseForPortal.courseName} · KLE College, Belagavi`
                  : 'KLE College, Belagavi (All Courses)'}
              </h2>
              <p className="text-[12px] text-ink-600">
                Official Examination Broadsheet &amp; Institutional Ledger •{' '}
                {selectedYear.yearLabel}
              </p>
            </div>
          </div>

          <div className="no-print">
            {reportType === 'broadsheet' && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={handleExportBroadsheet}
                disabled={cohortStudents.length === 0}
              >
                Download Broadsheet (.xlsx)
              </Button>
            )}

            {reportType === 'subject-summary' && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={handleExportSubjectSummary}
                disabled={!analytics}
              >
                Download Subject Analysis (.xlsx)
              </Button>
            )}

            {reportType === 'backlogs' && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={handleExportBacklogs}
                disabled={!analytics?.backlogs?.length}
              >
                Download Backlog List (.xlsx)
              </Button>
            )}

            {reportType === 'faculty-progress' && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={handleExportFaculty}
                disabled={facultyReports.length === 0}
              >
                Download Faculty Audit (.xlsx)
              </Button>
            )}
          </div>
        </div>

        {/* PREVIEW CONTENT */}
        <div className="p-6">
          {reportType === 'broadsheet' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-[13px] text-ink-600">
                <span>
                  Showing roster for{' '}
                  <strong className="text-ink-900">
                    {cohortStudents.length} Students
                  </strong>
                </span>
                <span>
                  Academic Year:{' '}
                  <strong className="text-ink-900">{selectedYear.yearLabel}</strong>
                </span>
              </div>

              <div className="border border-[#ECECEC] rounded-[8px] overflow-hidden">
                <table className="w-full text-left text-[12px] border-collapse">
                  <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC]">
                    <tr>
                      <th className="py-2.5 px-3 w-12 text-center font-mono">#</th>
                      <th className="py-2.5 px-3">Roll No</th>
                      <th className="py-2.5 px-3">Admission No</th>
                      <th className="py-2.5 px-3">University Register No</th>
                      <th className="py-2.5 px-3">Student Name</th>
                      <th className="py-2.5 px-3">Gender</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECECEC]">
                    {cohortStudents.map((s, idx) => (
                      <tr key={s.student.id} className="hover:bg-sand-50/50">
                        <td className="py-2 px-3 text-center font-mono text-ink-400">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-ink-900">
                          {s.enrolment.rollNumber}
                        </td>
                        <td className="py-2 px-3 font-mono text-ink-600">
                          {s.student.admissionNumber}
                        </td>
                        <td className="py-2 px-3 font-mono text-ink-600">
                          {s.student.universityRegisterNumber || '—'}
                        </td>
                        <td className="py-2 px-3 font-medium text-ink-900">
                          {s.student.fullName}
                        </td>
                        <td className="py-2 px-3 text-ink-700">
                          {s.student.gender || '—'}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <StatusChip
                            status={s.student.status}
                            label={s.student.status}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reportType === 'subject-summary' && (
            <div className="space-y-4">
              <div className="border border-[#ECECEC] rounded-[8px] overflow-hidden">
                <table className="w-full text-left text-[12px] border-collapse">
                  <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC]">
                    <tr>
                      <th className="py-2.5 px-3">Subject Code</th>
                      <th className="py-2.5 px-3">Subject Name</th>
                      <th className="py-2.5 px-3 text-right">Appeared</th>
                      <th className="py-2.5 px-3 text-right">Passed</th>
                      <th className="py-2.5 px-3 text-right">Failed</th>
                      <th className="py-2.5 px-3 text-right">Pass %</th>
                      <th className="py-2.5 px-3 text-right">Class Average</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECECEC]">
                    {(analytics?.bySubject ?? []).map((s, idx) => (
                      <tr key={idx} className="hover:bg-sand-50/50">
                        <td className="py-2 px-3 font-mono font-bold text-primary-700">
                          {s.label}
                        </td>
                        <td className="py-2 px-3 text-ink-900 font-medium">
                          {s.sublabel || '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {s.metrics.appeared}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-[#1D7340] tabular-nums">
                          {s.metrics.passed}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-[#AE2E2E] tabular-nums">
                          {s.metrics.failed}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-[#1D7340] tabular-nums">
                          {formatPassPct(s.metrics.passPct)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-ink-900">
                          {s.metrics.average !== null ? s.metrics.average.toFixed(1) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reportType === 'backlogs' && (
            <div className="space-y-4">
              <div className="border border-[#ECECEC] rounded-[8px] overflow-hidden">
                <table className="w-full text-left text-[12px] border-collapse">
                  <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC]">
                    <tr>
                      <th className="py-2.5 px-3">Student Name</th>
                      <th className="py-2.5 px-3">Admission No</th>
                      <th className="py-2.5 px-3">Course / Sem</th>
                      <th className="py-2.5 px-3 text-center">Backlogs</th>
                      <th className="py-2.5 px-3">Failed Subjects</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECECEC]">
                    {(analytics?.backlogs ?? []).map((b) => (
                      <tr key={b.studentId} className="hover:bg-sand-50/50">
                        <td className="py-2 px-3 font-bold text-ink-900">
                          {b.fullName}
                        </td>
                        <td className="py-2 px-3 font-mono text-ink-600">
                          {b.admissionNumber}
                        </td>
                        <td className="py-2 px-3 text-ink-700">
                          {b.courseCode} {b.semesterName} {b.divisionName}
                        </td>
                        <td className="py-2 px-3 text-center font-mono font-bold text-[#AE2E2E]">
                          {b.failedSubjectsCount}
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex flex-wrap gap-1">
                            {b.failedSubjects.map((s, idx) => (
                              <span
                                key={idx}
                                className="bg-[#FDECEC] text-[#AE2E2E] text-[10px] font-bold px-1.5 py-0.5 rounded"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {reportType === 'faculty-progress' && (
            <div className="space-y-4">
              <div className="border border-[#ECECEC] rounded-[8px] overflow-hidden">
                <table className="w-full text-left text-[12px] border-collapse">
                  <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC]">
                    <tr>
                      <th className="py-2.5 px-3">Faculty Member</th>
                      <th className="py-2.5 px-3">Code / Dept</th>
                      <th className="py-2.5 px-3 text-right">Offerings</th>
                      <th className="py-2.5 px-3 text-right">Approved / Total</th>
                      <th className="py-2.5 px-3 text-center">Completion %</th>
                      <th className="py-2.5 px-3 text-right">Average Pass %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECECEC]">
                    {facultyReports.map((f) => (
                      <tr key={f.facultyUserId} className="hover:bg-sand-50/50">
                        <td className="py-2 px-3 font-bold text-ink-900">
                          {f.facultyName}
                        </td>
                        <td className="py-2 px-3 font-mono text-ink-500">
                          {f.employeeCode} • {f.department}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {f.assignedOfferingsCount}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          <span className="text-[#1D7340] font-bold">{f.submissionsApproved}</span>
                          <span className="text-ink-400"> / {f.submissionsTotal}</span>
                        </td>
                        <td className="py-2 px-3 text-center font-bold tabular-nums">
                          <span className={f.completionPct === 100 ? 'text-[#1D7340]' : 'text-primary-700'}>
                            {f.completionPct}%
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-[#1D7340] tabular-nums">
                          {f.averagePassPct !== null ? `${f.averagePassPct.toFixed(1)}%` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Printable Signature Signoff Footer */}
          <div className="hidden print:grid grid-cols-3 gap-8 pt-16 mt-12 text-center text-[12px] font-bold text-ink-900 border-t border-gray-300">
            <div>
              <div className="border-t border-black pt-1">
                Prepared By (Academic Office)
              </div>
            </div>
            <div>
              <div className="border-t border-black pt-1">
                Verified By (HOD)
              </div>
            </div>
            <div>
              <div className="border-t border-black pt-1">
                Principal &amp; Controller of Examinations
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
};
