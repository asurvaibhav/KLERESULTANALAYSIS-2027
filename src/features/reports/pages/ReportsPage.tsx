import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  GraduationCap,
  Printer,
  Search,
  TrendingUp,
  User,
  Users,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { HighlightBarChart } from '@/src/components/analytics/HighlightBarChart';
import {
  Button,
  Card,
  DataTable,
  type DataTableColumn,
  Input,
  StatusChip,
  Tabs,
  UserAvatar,
} from '@/src/components/ui';
import { buildHighlightSeries } from '@/src/features/analytics/selectors';
import { REPORTS_WIDGETS } from '@/src/features/analytics/widgetRegistry';
import { NotFoundPage } from '@/src/features/errors/NotFoundPage';
import { formatDate, formatDateTime, formatPassPct } from '@/src/lib/format';
import { createReportWorksheet } from '@/src/lib/excel';
import { api } from '@/src/services';
import { scopeService } from '@/src/services/scopeService';
import type { FacultyReportRow, StudentReportBundle } from '@/src/services/types';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';

export const ReportsPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const selectedYear = useFilterStore((s) => s.selectedYear);
  const addToast = useUiStore((s) => s.addToast);
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<'students' | 'faculty'>('students');
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [facultySearchQuery, setFacultySearchQuery] = useState('');
  const [selectedFacultyIdx, setSelectedFacultyIdx] = useState<number | null>(null);

  const paramStudentId = searchParams.get('studentId');

  const { data: masters } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
  });

  const scopeSummary = useMemo(
    () => scopeService.getPortalScopeSummary(user, masters?.courses),
    [user, masters?.courses]
  );

  useEffect(() => {
    document.title = scopeSummary.courseCode
      ? `${scopeSummary.courseCode} Academic & Faculty Reports · KLE College`
      : 'Academic & Faculty Reports · KLE College';
  }, [scopeSummary.courseCode]);

  // 1. Fetch Students list for the student picker
  const { data: students = [], isLoading: studentsLoading } = useQuery({
    queryKey: ['students-report-list', selectedYear?.id, user?.id],
    queryFn: () =>
      selectedYear
        ? api.getStudents({ academicYearId: selectedYear.id }, user)
        : Promise.resolve([]),
  });

  const parsedParamStudentId = paramStudentId ? Number(paramStudentId) : null;
  const invalidStudentRequested =
    !studentsLoading &&
    Boolean(paramStudentId) &&
    (!parsedParamStudentId ||
      !Number.isInteger(parsedParamStudentId) ||
      parsedParamStudentId <= 0 ||
      !students.some((s) => s.student.id === parsedParamStudentId));

  // Auto-select from ?studentId= or default to first student
  useEffect(() => {
    if (studentsLoading) return;
    if (
      paramStudentId &&
      parsedParamStudentId &&
      students.some((s) => s.student.id === parsedParamStudentId)
    ) {
      setActiveTab('students');
      setSelectedStudentId(parsedParamStudentId);
      return;
    }
    if (students.length > 0) {
      if (!selectedStudentId || !students.some((s) => s.student.id === selectedStudentId)) {
        setSelectedStudentId(students[0].student.id);
      }
    } else {
      setSelectedStudentId(null);
    }
  }, [students, studentsLoading, selectedStudentId, paramStudentId, parsedParamStudentId, user?.id]);

  // 2. Fetch Selected Student Report
  const { data: studentReport, isLoading: studentReportLoading } = useQuery({
    queryKey: ['student-report', selectedStudentId, user?.id],
    queryFn: () =>
      selectedStudentId
        ? api.getStudentReport(selectedStudentId, user)
        : Promise.resolve(null),
    enabled: Boolean(selectedStudentId) && !invalidStudentRequested,
  });

  // 3. Fetch Faculty Reports
  const { data: facultyReports = [], isLoading: facultyReportsLoading } = useQuery({
    queryKey: ['faculty-reports', selectedYear?.id, user?.id],
    queryFn: () =>
      selectedYear
        ? api.getFacultyReports(selectedYear.id, user)
        : Promise.resolve([]),
    enabled: Boolean(selectedYear),
  });

  // Filtered students for student picker
  const filteredStudents = useMemo(() => {
    if (!studentSearchQuery.trim()) return students.slice(0, 8);
    const q = studentSearchQuery.toLowerCase().trim();
    return students
      .filter(
        (s) =>
          s.student.fullName.toLowerCase().includes(q) ||
          s.student.admissionNumber.toLowerCase().includes(q) ||
          s.enrolment.rollNumber.toLowerCase().includes(q)
      )
      .slice(0, 15);
  }, [students, studentSearchQuery]);

  const facultyWidget = REPORTS_WIDGETS.find(
    (w) => w.id === 'rep-faculty-completion'
  )!;

  // Filtered faculty reports
  const filteredFaculty = useMemo(() => {
    let base = facultyReports;
    if (selectedFacultyIdx !== null && facultyReports[selectedFacultyIdx]) {
      base = [facultyReports[selectedFacultyIdx]];
    }
    if (!facultySearchQuery.trim()) return base;
    const q = facultySearchQuery.toLowerCase().trim();
    return base.filter(
      (f) =>
        f.facultyName.toLowerCase().includes(q) ||
        f.employeeCode.toLowerCase().includes(q) ||
        f.department.toLowerCase().includes(q)
    );
  }, [facultyReports, facultySearchQuery, selectedFacultyIdx]);

  // Download Student Transcript
  const handleExportStudentTranscript = () => {
    if (!studentReport) return;
    const { student, marksHistory, enrolments, backlogs } = studentReport;

    const wb = XLSX.utils.book_new();

    // Bio sheet
    const bioData = [
      { Parameter: 'Full Name', Value: student.fullName },
      { Parameter: 'Admission Number', Value: student.admissionNumber },
      { Parameter: 'University Register No', Value: student.universityRegisterNumber || '—' },
      { Parameter: 'Gender', Value: student.gender || '—' },
      { Parameter: 'Email', Value: student.email || '—' },
      { Parameter: 'Phone', Value: student.phone || '—' },
      { Parameter: 'Status', Value: student.status },
      { Parameter: 'Current Course', Value: enrolments[0]?.courseName ?? '—' },
      { Parameter: 'Current Semester', Value: enrolments[0]?.semesterName ?? '—' },
      { Parameter: 'Division', Value: enrolments[0]?.divisionName ?? '—' },
      { Parameter: 'Roll Number', Value: enrolments[0]?.enrolment.rollNumber ?? '—' },
    ];
    const reportFilters = [
      `Student: ${student.fullName}`,
      `Academic year: ${selectedYear.yearLabel}`,
    ];
    const wsBio = createReportWorksheet('Student Transcript', bioData, reportFilters);
    XLSX.utils.book_append_sheet(wb, wsBio, 'Student Profile');

    // Marks transcript sheet
    const marksData = marksHistory.map((m) => ({
      'Academic Year': m.academicYearLabel,
      Semester: m.semesterName,
      Examination: m.examName,
      'Subject Code': m.subjectCode,
      'Subject Name': m.subjectName,
      'Max Marks': m.maxMarks,
      'Passing Marks': m.passingMarks,
      'Marks Obtained': m.marksObtained !== null ? m.marksObtained : '—',
      Attendance: m.attendanceStatus.toUpperCase(),
      Result: m.resultStatus,
    }));
    const wsMarks = createReportWorksheet(
      'Academic Transcript',
      marksData,
      reportFilters
    );
    XLSX.utils.book_append_sheet(wb, wsMarks, 'Academic Transcript');

    // Backlogs sheet
    if (backlogs.length > 0) {
      const backlogData = backlogs.map((b) => ({
        'Subject Code': b.subjectCode,
        'Subject Name': b.subjectName,
        Examination: b.examName,
        'Marks Obtained': b.marksObtained !== null ? b.marksObtained : '—',
      }));
      const wsBacklog = createReportWorksheet(
        'Student Backlogs',
        backlogData,
        reportFilters
      );
      XLSX.utils.book_append_sheet(wb, wsBacklog, 'Backlogs');
    }

    const courseCode = enrolments[0]?.courseCode ?? scopeSummary.courseCode;
    const coursePrefix = courseCode ? `${courseCode} - ` : '';
    const auditCourseId = enrolments[0]?.enrolment.courseId ?? scopeSummary.courseId;
    const fileName = `${courseCode ?? 'KLE'}_Transcript_${student.admissionNumber}_${student.fullName.replace(/\s+/g, '_')}.xlsx`;
    XLSX.writeFile(wb, fileName);

    if (user) {
      api.recordExportAudit(
        `${coursePrefix}Student Transcript (${student.admissionNumber})`,
        'EXCEL',
        user,
        auditCourseId
      );
    }

    addToast({
      title: 'Student transcript downloaded',
      description: `${fileName} generated successfully.`,
      variant: 'success',
    });
  };

  // Download Faculty Report
  const handleExportFacultyReport = () => {
    if (facultyReports.length === 0) return;
    const coursePrefix = scopeSummary.courseCode ? `${scopeSummary.courseCode} - ` : '';

    const exportData = facultyReports.map((f) => ({
      'Faculty Name': f.facultyName,
      'Employee Code': f.employeeCode,
      Department: f.department,
      'Assigned Offerings': f.assignedOfferingsCount,
      'Total Batches': f.submissionsTotal,
      'Approved Batches': f.submissionsApproved,
      'Pending Batches': f.submissionsPending,
      'Completion %': `${f.completionPct}%`,
      'Average Pass %': f.averagePassPct !== null ? `${f.averagePassPct.toFixed(1)}%` : '—',
    }));

    const ws = createReportWorksheet(`${coursePrefix}Faculty Submission Report`, exportData, [
      `Academic year: ${selectedYear.yearLabel}`,
      `Course: ${scopeSummary.courseCode ?? 'All Courses'}`,
      `Search: ${facultySearchQuery.trim() || 'None'}`,
    ]);
    ws['!cols'] = [
      { wch: 24 },
      { wch: 16 },
      { wch: 20 },
      { wch: 18 },
      { wch: 14 },
      { wch: 16 },
      { wch: 16 },
      { wch: 14 },
      { wch: 16 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Faculty Reports');

    const fileName = `${scopeSummary.courseCode ?? 'KLE'}_Faculty_Report_${selectedYear.yearLabel.replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`;
    XLSX.writeFile(wb, fileName);

    if (user) {
      api.recordExportAudit(
        `${coursePrefix}Faculty Submission Report`,
        'EXCEL',
        user,
        scopeSummary.courseId
      );
    }

    addToast({
      title: 'Faculty report downloaded',
      description: `${fileName} generated successfully.`,
      variant: 'success',
    });
  };

  const handlePrint = () => {
    const courseCode =
      studentReport?.enrolments[0]?.courseCode ?? scopeSummary.courseCode;
    const coursePrefix = courseCode ? `${courseCode} - ` : '';
    const auditCourseId =
      studentReport?.enrolments[0]?.enrolment.courseId ?? scopeSummary.courseId;
    if (user) {
      api.recordExportAudit(
        `${coursePrefix}Academic Report Print`,
        'PRINT',
        user,
        auditCourseId
      );
    }
    window.print();
  };

  // Faculty columns
  const facultyColumns: DataTableColumn<FacultyReportRow>[] = [
    {
      key: 'name',
      header: 'Faculty Member',
      sortable: true,
      sortValue: (r) => r.facultyName,
      render: (r) => (
        <div className="flex items-center gap-2.5 min-w-[180px]">
          <UserAvatar
            userId={r.facultyUserId}
            name={r.facultyName}
            size="sm"
          />
          <div className="min-w-0">
            <p className="font-bold text-ink-900 truncate">{r.facultyName}</p>
            <p className="text-[11px] text-ink-500 font-mono truncate">
              {r.employeeCode} • {r.department}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'offerings',
      header: 'Assigned Offerings',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-[13px] font-bold text-ink-900 tabular-nums">
          {r.assignedOfferingsCount}
        </span>
      ),
    },
    {
      key: 'submissions',
      header: 'Submissions (Appr / Total)',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-[13px] tabular-nums">
          <span className="text-[#1D7340] font-bold">{r.submissionsApproved}</span>
          <span className="text-ink-400"> / {r.submissionsTotal}</span>
        </span>
      ),
    },
    {
      key: 'completion',
      header: 'Completion Rate',
      align: 'center',
      sortable: true,
      sortValue: (r) => r.completionPct,
      render: (r) => (
        <div className="w-28 mx-auto space-y-1">
          <div className="flex justify-between text-[11px] font-bold tabular-nums">
            <span className={r.completionPct === 100 ? 'text-[#1D7340]' : 'text-ink-700'}>
              {r.completionPct}%
            </span>
          </div>
          <div className="h-1.5 w-full bg-[#ECECEC] rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                r.completionPct === 100
                  ? 'bg-success'
                  : r.completionPct >= 50
                  ? 'bg-primary-500'
                  : 'bg-[#A86D00]'
              }`}
              style={{ width: `${r.completionPct}%` }}
            />
          </div>
        </div>
      ),
    },
    {
      key: 'passRate',
      header: 'Average Pass %',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.averagePassPct ?? -1,
      render: (r) => (
        <span
          className={`font-mono text-[13px] font-bold tabular-nums ${
            r.averagePassPct !== null && r.averagePassPct >= 75
              ? 'text-[#1D7340]'
              : r.averagePassPct !== null && r.averagePassPct >= 40
              ? 'text-primary-700'
              : 'text-[#AE2E2E]'
          }`}
        >
          {r.averagePassPct !== null ? `${r.averagePassPct.toFixed(1)}%` : '—'}
        </span>
      ),
    },
  ];

  if (invalidStudentRequested) {
    return <NotFoundPage />;
  }

  return (
    <div className="space-y-6 pb-12">
      {/* PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-extrabold text-ink-900 tracking-tight">
            {scopeSummary.courseCode
              ? `${scopeSummary.courseCode} Academic & Faculty Reports`
              : 'Academic & Faculty Reports'}
          </h1>
          <p className="text-[13px] text-ink-600 mt-0.5">
            Student individual marks transcripts and faculty assessment progress
            for <span className="font-bold text-ink-900">{selectedYear.yearLabel}</span>.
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
            Print
          </Button>
          {activeTab === 'students' ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={handleExportStudentTranscript}
              disabled={!studentReport}
            >
              Export Transcript (.xlsx)
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={handleExportFacultyReport}
              disabled={facultyReports.length === 0}
            >
              Export Faculty Report (.xlsx)
            </Button>
          )}
        </div>
      </div>

      {/* TOP TABS */}
      <div className="no-print">
        <Tabs
          tabs={[
            { id: 'students', label: 'Student Performance & Transcript', icon: <GraduationCap className="h-4 w-4" /> },
            { id: 'faculty', label: 'Faculty Assessment & Result Progress', icon: <User className="h-4 w-4" />, count: facultyReports.length },
          ]}
          activeTab={activeTab}
          onChange={(tabId) => setActiveTab(tabId as typeof activeTab)}
        />
      </div>

      {/* TAB 1: STUDENT PERFORMANCE & TRANSCRIPT */}
      {activeTab === 'students' && (
        <div className="space-y-5">
          {/* Student Selector Card */}
          <Card className="bg-white border border-[#ECECEC] p-4 no-print">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="w-full sm:w-80">
                <label className="block text-[12px] font-bold text-ink-700 mb-1">
                  Search &amp; Select Student
                </label>
                <Input
                  placeholder="Search name, admission no, or roll..."
                  value={studentSearchQuery}
                  onChange={(e) => setStudentSearchQuery(e.target.value)}
                  leftIcon={<Search className="h-3.5 w-3.5 text-ink-400" />}
                  className="h-9 text-[13px]"
                />
              </div>

              {/* Quick Student Selection Badges */}
              <div className="flex-1 overflow-x-auto pb-1">
                <p className="text-[11px] font-bold text-ink-500 uppercase tracking-wider mb-1.5">
                  Select Student
                </p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {filteredStudents.map((s) => (
                    <button
                      key={s.student.id}
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(s.student.id);
                        if (searchParams.has('studentId')) {
                          const next = new URLSearchParams(searchParams);
                          next.delete('studentId');
                          setSearchParams(next, { replace: true });
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer border ${
                        selectedStudentId === s.student.id
                          ? 'bg-primary-500 text-white border-primary-500 font-bold'
                          : 'bg-sand-50 hover:bg-sand-100 text-ink-800 border-[#ECECEC]'
                      }`}
                    >
                      <span className="font-mono text-[11px]">
                        {s.enrolment.rollNumber}
                      </span>
                      <span>{s.student.fullName}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </Card>

          {/* Student Report Content */}
          {studentReportLoading ? (
            <div className="py-20 text-center text-[13px] text-ink-500 font-medium">
              Loading student transcript and academic history...
            </div>
          ) : !studentReport ? (
            <div className="py-20 text-center text-[13px] text-ink-500 font-medium">
              Please select a student above to inspect their performance transcript.
            </div>
          ) : (
            <div className="space-y-5 print:space-y-4">
              {/* Institutional Header for Print */}
              <div className="hidden print:block text-center border-b pb-4 mb-4">
                <h2 className="text-[18px] font-bold text-black uppercase tracking-wider">
                  KLE Society&apos;s College, Belagavi
                </h2>
                <p className="text-[12px] text-gray-600">
                  Affiliated to Rani Channamma University • Official Academic Transcript
                </p>
                <p className="text-[11px] text-gray-500 mt-1">
                  Generated on {formatDate(new Date().toISOString())}
                </p>
              </div>

              {/* Student Bio Profile Card */}
              <Card className="bg-white border border-[#ECECEC] p-5">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <UserAvatar
                      name={studentReport.student.fullName}
                      size="lg"
                      showPhoto={false}
                      className="bg-primary-100 text-primary-800 text-[18px] font-extrabold"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-[18px] font-bold text-ink-900">
                          {studentReport.student.fullName}
                        </h2>
                        <StatusChip
                          status={studentReport.student.status}
                          label={studentReport.student.status}
                        />
                      </div>
                      <p className="text-[12px] text-ink-500 font-mono mt-0.5">
                        Admission No:{' '}
                        <strong className="text-ink-800 font-bold">
                          {studentReport.student.admissionNumber}
                        </strong>{' '}
                        • Univ Reg:{' '}
                        <strong>
                          {studentReport.student.universityRegisterNumber || '—'}
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-[12px] bg-sand-50 p-3 rounded-[8px] border border-[#ECECEC]">
                    <div>
                      <p className="text-[10px] text-ink-500 font-bold uppercase">
                        Current Course
                      </p>
                      <p className="font-bold text-ink-900">
                        {studentReport.enrolments[0]?.courseCode ?? '—'} (
                        {studentReport.enrolments[0]?.courseName ?? '—'})
                      </p>
                    </div>
                    <div className="h-6 w-px bg-[#ECECEC]" />
                    <div>
                      <p className="text-[10px] text-ink-500 font-bold uppercase">
                        Semester &amp; Div
                      </p>
                      <p className="font-bold text-ink-900">
                        {studentReport.enrolments[0]?.semesterName ?? '—'} ·{' '}
                        {studentReport.enrolments[0]?.divisionName ?? '—'}
                      </p>
                    </div>
                    <div className="h-6 w-px bg-[#ECECEC]" />
                    <div>
                      <p className="text-[10px] text-ink-500 font-bold uppercase">
                        Roll Number
                      </p>
                      <p className="font-bold text-primary-700 font-mono">
                        {studentReport.enrolments[0]?.enrolment.rollNumber ?? '—'}
                      </p>
                    </div>
                  </div>
                </div>
              </Card>

              {/* Backlog Alert if Any */}
              {studentReport.backlogs.length > 0 && (
                <div className="bg-[#FDECEC] border border-[#F5C2C2] rounded-[8px] p-4 flex items-start gap-3">
                  <AlertTriangle className="h-5 w-5 text-[#AE2E2E] shrink-0 mt-0.5" />
                  <div className="space-y-1 text-[13px]">
                    <p className="font-bold text-[#AE2E2E]">
                      Active Backlogs Detected ({studentReport.backlogs.length}{' '}
                      Subject{studentReport.backlogs.length === 1 ? '' : 's'})
                    </p>
                    <p className="text-ink-800 text-[12px]">
                      Student has not attained minimum passing criteria in the
                      following subjects:
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {studentReport.backlogs.map((b, idx) => (
                        <span
                          key={idx}
                          className="bg-white border border-[#F5C2C2] text-[#AE2E2E] font-bold text-[11px] px-2 py-0.5 rounded font-mono"
                        >
                          {b.subjectCode} ({b.subjectName}) — {b.examName}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Academic Ledger & Marks Transcript Table */}
              <Card className="bg-white border border-[#ECECEC] p-0 overflow-hidden">
                <div className="p-4 border-b border-[#ECECEC] bg-[#FAF7EE]/50 flex items-center justify-between">
                  <h3 className="text-[14px] font-bold text-ink-900 flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-primary-600" />
                    Complete Marks Ledger Transcript (
                    {studentReport.marksHistory.length} Recorded Entries)
                  </h3>
                  <span className="text-[11px] font-bold text-ink-500 uppercase tracking-wider">
                    Official College Record
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12px] border-collapse">
                    <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC]">
                      <tr>
                        <th className="py-2.5 px-3">Year</th>
                        <th className="py-2.5 px-3">Semester</th>
                        <th className="py-2.5 px-3">Examination</th>
                        <th className="py-2.5 px-3">Subject</th>
                        <th className="py-2.5 px-3 text-right">Max</th>
                        <th className="py-2.5 px-3 text-right">Pass</th>
                        <th className="py-2.5 px-3 text-right">Obtained</th>
                        <th className="py-2.5 px-3 text-center">Attendance</th>
                        <th className="py-2.5 px-3 text-center">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECECEC]">
                      {studentReport.marksHistory.map((m, idx) => {
                        const isPass = m.resultStatus === 'PASS';
                        return (
                          <tr key={idx} className="hover:bg-sand-50/50">
                            <td className="py-2 px-3 font-semibold text-ink-800">
                              {m.academicYearLabel}
                            </td>
                            <td className="py-2 px-3 text-ink-700">
                              {m.semesterName}
                            </td>
                            <td className="py-2 px-3 text-ink-900 font-medium">
                              {m.examName}
                            </td>
                            <td className="py-2 px-3">
                              <span className="font-mono font-bold text-primary-700 mr-1.5">
                                {m.subjectCode}
                              </span>
                              <span className="text-ink-600">{m.subjectName}</span>
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-ink-500">
                              {m.maxMarks}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-ink-500">
                              {m.passingMarks}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-bold tabular-nums text-ink-900">
                              {m.attendanceStatus === 'present'
                                ? m.marksObtained !== null
                                  ? m.marksObtained
                                  : '—'
                                : '—'}
                            </td>
                            <td className="py-2 px-3 text-center">
                              <StatusChip
                                status={m.attendanceStatus}
                                label={m.attendanceStatus.toUpperCase()}
                                className="text-[10px] py-0 px-2"
                              />
                            </td>
                            <td className="py-2 px-3 text-center">
                              <StatusChip
                                status={m.resultStatus}
                                label={m.resultStatus}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Print Signatures Block */}
                <div className="hidden print:grid grid-cols-3 gap-8 p-8 pt-16 text-center text-[12px] font-bold text-ink-900 border-t border-gray-300 mt-8">
                  <div>
                    <div className="border-t border-black pt-1">
                      Faculty / Subject In-charge
                    </div>
                  </div>
                  <div>
                    <div className="border-t border-black pt-1">
                      Head of Department
                    </div>
                  </div>
                  <div>
                    <div className="border-t border-black pt-1">
                      Principal / Controller of Exams
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: FACULTY ASSESSMENT PROGRESS */}
      {activeTab === 'faculty' && (
        <div className="space-y-5">
          <HighlightBarChart
            title={facultyWidget.title}
            subtitle="Submitted or approved marks batches divided by total assigned batches per faculty (click a bar to filter)"
            unit="%"
            loading={facultyReportsLoading}
            items={buildHighlightSeries(
              facultyReports.map((f) => ({
                id: f.facultyUserId,
                label: f.facultyName,
                value: f.completionPct,
                count: f.submissionsTotal,
              }))
            )}
            selectedIndex={selectedFacultyIdx}
            onSelect={setSelectedFacultyIdx}
          />

          <Card className="bg-white border border-[#ECECEC] p-0 overflow-hidden">
            <div className="p-4 border-b border-[#ECECEC] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FAF7EE]/40">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-[14px] font-bold text-ink-900">
                  Faculty Assessment Submission &amp; Result Report ({filteredFaculty.length} Faculty Members)
                </span>
                {selectedFacultyIdx !== null && (
                  <button
                    type="button"
                    onClick={() => setSelectedFacultyIdx(null)}
                    className="px-2.5 py-1 rounded-full bg-primary-100 text-primary-700 text-[12px] font-bold cursor-pointer"
                  >
                    Show all faculty
                  </button>
                )}
              </div>

              <div className="w-full sm:w-72">
                <Input
                  placeholder="Search faculty name, code, dept..."
                  value={facultySearchQuery}
                  onChange={(e) => setFacultySearchQuery(e.target.value)}
                  leftIcon={<Search className="h-3.5 w-3.5 text-ink-400" />}
                  className="h-9 text-[13px]"
                />
              </div>
            </div>

            <DataTable
              data={filteredFaculty}
              columns={facultyColumns}
              rowKey={(r) => r.facultyUserId}
              loading={facultyReportsLoading}
              emptyTitle="No faculty records found"
              emptyDescription="No faculty assignments were found for this academic year."
            />
          </Card>
        </div>
      )}
    </div>
  );
};
