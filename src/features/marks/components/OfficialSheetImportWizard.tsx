import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  FileDropzone,
  Input,
  Select,
  StatusChip,
  Stepper,
  type StepItem,
} from '@/src/components/ui';
import {
  computeFileSha256Hex,
  escapeSpreadsheetCell,
  normalizeAliasKey,
  parseSheetGrid,
  readSpreadsheetFileToGrid,
  type DetectedSheetColumn,
  type ParsedSheetResult,
  type SheetColumnRole,
} from '@/src/lib/sheetImport';
import {
  resultBackendService,
  type CommitImportResponse,
  type ImportIssueItem,
  type ValidateImportResponse,
} from '@/src/services/resultBackendService';
import type {
  AcademicYear,
  AuthUser,
  Course,
  Division,
  ExamInstance,
  ExamType,
  Semester,
  Subject,
} from '@/src/types';

const WIZARD_STEPS: StepItem[] = [
  { id: 'context', title: 'Context', description: 'Course, semester & exam' },
  { id: 'upload', title: 'Upload & Mapping', description: 'Sheet headers & subjects' },
  { id: 'preview', title: 'Validate & Preview', description: 'Issues & reconciliation' },
  { id: 'confirm', title: 'Confirm', description: 'Commit import batch' },
];

const COLUMN_ROLE_OPTIONS: Array<{ value: SheetColumnRole; label: string }> = [
  { value: 'serial', label: 'Serial No.' },
  { value: 'rank', label: 'Rank' },
  { value: 'roll', label: 'Roll No.' },
  { value: 'name', label: 'Student Name' },
  { value: 'division', label: 'Division' },
  { value: 'specialisation', label: 'Specialisation' },
  { value: 'subject', label: 'Subject' },
  { value: 'total', label: 'Sheet Total' },
  { value: 'percentage', label: 'Sheet %' },
  { value: 'result', label: 'Sheet Result' },
];

export interface WizardMastersData {
  academicYears: AcademicYear[];
  courses: Course[];
  semesters: Semester[];
  divisions: Division[];
  subjects: Subject[];
  examTypes: ExamType[];
}

export interface OfficialSheetImportWizardProps {
  user: AuthUser;
  masters: WizardMastersData;
  exams: ExamInstance[];
  isAdmin: boolean;
  canDirectApprove: boolean;
  lockedCourseId?: number | null;
  onCommitted?: (result: CommitImportResponse) => void;
  validateFn?: typeof resultBackendService.validateMarksImport;
  commitFn?: typeof resultBackendService.commitMarksImport;
  initialPreview?: ValidateImportResponse | null;
  initialStep?: number;
}

interface ColumnOverrideEntry {
  role?: SheetColumnRole;
  code?: string;
  maxMarks?: number | null;
}

interface IssueTableRow {
  key: string;
  rowNumber: number;
  rollNumber: string;
  studentName: string;
  column: string;
  level: 'error' | 'warning';
  code: string;
  message: string;
}

function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'N/A';
  return `${value.toFixed(2)}%`;
}

function buildCombinedIssues(preview: ValidateImportResponse): IssueTableRow[] {
  const list: IssueTableRow[] = [];
  preview.parserErrors.forEach((err, idx) => {
    list.push({
      key: `pe-${idx}`,
      rowNumber: err.rowNumber ?? err.row_number ?? 0,
      rollNumber: '—',
      studentName: '—',
      column: err.column ?? err.field ?? '—',
      level: 'error',
      code: err.code,
      message: err.message,
    });
  });
  preview.parserWarnings.forEach((warn, idx) => {
    list.push({
      key: `pw-${idx}`,
      rowNumber: warn.rowNumber ?? warn.row_number ?? 0,
      rollNumber: '—',
      studentName: '—',
      column: warn.column ?? warn.field ?? '—',
      level: 'warning',
      code: warn.code,
      message: warn.message,
    });
  });
  preview.rows.forEach((row) => {
    (row.issues ?? []).forEach((iss: ImportIssueItem, idx: number) => {
      list.push({
        key: `ri-${row.row_number}-${idx}`,
        rowNumber: row.row_number,
        rollNumber: row.roll_number || '—',
        studentName: row.student_name || '—',
        column: iss.field ?? iss.column ?? '—',
        level: iss.level === 'error' ? 'error' : 'warning',
        code: iss.code,
        message: iss.message,
      });
    });
  });
  return list.sort((a, b) => a.rowNumber - b.rowNumber);
}

function downloadIssueReportExcel(
  issues: IssueTableRow[],
  fileLabel: string
): void {
  const rows = issues.map((item) => ({
    Row: item.rowNumber || 'Sheet',
    'Roll No': escapeSpreadsheetCell(item.rollNumber),
    'Student Name': escapeSpreadsheetCell(item.studentName),
    Column: escapeSpreadsheetCell(item.column),
    Level: item.level.toUpperCase(),
    Code: escapeSpreadsheetCell(item.code),
    Issue: escapeSpreadsheetCell(item.message),
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Import_Issues');
  const safeSlug = fileLabel.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  XLSX.writeFile(wb, `Import_Issue_Report_${safeSlug}.xlsx`);
}

// ============================================================================
// Module-level Step Components (preserves input focus while typing)
// ============================================================================

interface MappingRowProps {
  column: DetectedSheetColumn;
  codeInputValue: string;
  maxMarksInputValue: string;
  courseSubjects: Subject[];
  isAdmin: boolean;
  isMatched: boolean;
  creatingSubjectKey: string | null;
  onRoleChange: (index: number, role: SheetColumnRole) => void;
  onCodeChange: (index: number, code: string) => void;
  onMaxMarksChange: (index: number, value: string) => void;
  onMapExistingSubject: (index: number, subject: Subject, rawHeader: string) => void;
  onCreateSubject: (index: number, code: string, rawHeader: string) => void;
}

const MappingColumnRow: React.FC<MappingRowProps> = ({
  column,
  codeInputValue,
  maxMarksInputValue,
  courseSubjects,
  isAdmin,
  isMatched,
  creatingSubjectKey,
  onRoleChange,
  onCodeChange,
  onMaxMarksChange,
  onMapExistingSubject,
  onCreateSubject,
}) => {
  const isSubject = column.role === 'subject';
  const rowKey = `${column.index}`;

  return (
    <tr className="border-b border-[#F0F0F0] hover:bg-[#FAFAFA]">
      <td className="py-2.5 px-3 text-[13px] font-medium text-ink-900 align-top">
        <div>{column.headerText}</div>
        <div className="text-[11px] text-ink-500">Column {column.index + 1}</div>
      </td>
      <td className="py-2.5 px-3 align-top">
        <select
          aria-label={`Role for column ${column.headerText}`}
          value={column.role}
          onChange={(e) => onRoleChange(column.index, e.target.value as SheetColumnRole)}
          className="h-9 w-full rounded-[10px] border border-[#E0E0E0] bg-white px-2.5 text-[13px] text-ink-900 focus:border-primary-500 focus:outline-none"
        >
          {COLUMN_ROLE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </td>
      <td className="py-2.5 px-3 align-top">
        {isSubject ? (
          <div className="space-y-1.5">
            <input
              type="text"
              aria-label={`Subject code for column ${column.headerText}`}
              value={codeInputValue}
              onChange={(e) => onCodeChange(column.index, e.target.value)}
              placeholder="Subject code"
              className="h-9 w-full rounded-[10px] border border-[#E0E0E0] bg-white px-2.5 text-[13px] font-mono text-ink-900 focus:border-primary-500 focus:outline-none"
            />
            {isMatched ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-success">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Matched in course
              </span>
            ) : (
              <div className="flex flex-col gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A86D00]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Unknown subject column
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <select
                    aria-label={`Map ${column.headerText} to existing subject`}
                    defaultValue=""
                    onChange={(e) => {
                      const chosen = courseSubjects.find((s) => String(s.id) === e.target.value);
                      if (chosen) {
                        onMapExistingSubject(column.index, chosen, column.headerText);
                      }
                    }}
                    className="h-7 rounded-[8px] border border-[#E0E0E0] bg-white px-2 text-[11px] text-ink-800"
                  >
                    <option value="">Map to existing subject...</option>
                    {courseSubjects.map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.subjectCode} — {s.subjectName}
                      </option>
                    ))}
                  </select>
                  {isAdmin && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      leftIcon={<Plus className="h-3 w-3" />}
                      loading={creatingSubjectKey === rowKey}
                      onClick={() => onCreateSubject(column.index, codeInputValue, column.headerText)}
                    >
                      Create subject
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <span className="text-[12px] text-ink-400">Standard column</span>
        )}
      </td>
      <td className="py-2.5 px-3 align-top">
        {isSubject || column.role === 'total' ? (
          <div className="space-y-1">
            <input
              type="text"
              inputMode="decimal"
              aria-label={`Max marks for column ${column.headerText}`}
              value={maxMarksInputValue}
              onChange={(e) => onMaxMarksChange(column.index, e.target.value)}
              placeholder="e.g. 40"
              className="h-9 w-24 rounded-[10px] border border-[#E0E0E0] bg-white px-2.5 text-[13px] tabular-nums text-ink-900 focus:border-primary-500 focus:outline-none"
            />
            {column.maxMarksSource && (
              <p className="text-[11px] text-ink-500">From {column.maxMarksSource}</p>
            )}
          </div>
        ) : (
          <span className="text-[12px] text-ink-400">—</span>
        )}
      </td>
    </tr>
  );
};

interface ContextStepProps {
  courses: Course[];
  semesters: Semester[];
  divisions: Division[];
  applicableExams: ExamInstance[];
  examTypeMap: Map<number, ExamType>;
  currentYear: AcademicYear | null;
  lockedCourseId?: number | null;
  courseId: number | null;
  semesterId: number | null;
  examId: number | null;
  divisionMode: string;
  onCourseChange: (id: number | null) => void;
  onSemesterChange: (id: number | null) => void;
  onExamChange: (id: number | null) => void;
  onDivisionModeChange: (value: string) => void;
}

const ContextStep: React.FC<ContextStepProps> = ({
  courses,
  semesters,
  divisions,
  applicableExams,
  examTypeMap,
  currentYear,
  lockedCourseId,
  courseId,
  semesterId,
  examId,
  divisionMode,
  onCourseChange,
  onSemesterChange,
  onExamChange,
  onDivisionModeChange,
}) => {
  const courseLocked = Boolean(lockedCourseId);
  return (
    <Card className="p-6 space-y-5">
      <div>
        <h2 className="text-[17px] font-bold text-ink-900">1. Select Import Context</h2>
        <p className="text-[13px] text-ink-600 mt-1">
          Choose the exact course, semester, exam, and division for this sheet. Context is never guessed from the file name or title row.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <Input
            label="Academic Year (current only)"
            value={currentYear?.yearLabel ?? 'No active academic year'}
            disabled
            readOnly
          />
        </div>

        <Select
          label="Course"
          value={courseId ? String(courseId) : ''}
          disabled={courseLocked}
          onChange={(e) => onCourseChange(e.target.value ? Number(e.target.value) : null)}
          options={[
            { value: '', label: 'Select course' },
            ...courses.map((c) => ({
              value: String(c.id),
              label: `${c.courseCode} — ${c.courseName}`,
            })),
          ]}
        />

        <Select
          label="Semester"
          value={semesterId ? String(semesterId) : ''}
          disabled={!courseId}
          onChange={(e) => onSemesterChange(e.target.value ? Number(e.target.value) : null)}
          options={[
            { value: '', label: 'Select semester' },
            ...semesters.map((s) => ({
              value: String(s.id),
              label: `Semester ${s.semesterNumber} (${s.semesterName})`,
            })),
          ]}
        />

        <Select
          label="Exam Instance"
          value={examId ? String(examId) : ''}
          disabled={!semesterId}
          onChange={(e) => onExamChange(e.target.value ? Number(e.target.value) : null)}
          options={[
            { value: '', label: 'Select exam' },
            ...applicableExams.map((ex) => {
              const t = examTypeMap.get(ex.examTypeId);
              return {
                value: String(ex.id),
                label: `${ex.examName} (${t?.examTypeCode ?? ex.semesterTerm})`,
              };
            }),
          ]}
        />

        <Select
          label="Division"
          value={divisionMode}
          disabled={!semesterId}
          onChange={(e) => onDivisionModeChange(e.target.value)}
          options={[
            { value: 'FROM_SHEET', label: 'From Div column in sheet' },
            ...divisions.map((d) => ({
              value: String(d.id),
              label: `Division ${d.divisionCode} (${d.divisionName})`,
            })),
          ]}
        />
      </div>
    </Card>
  );
};

interface PreviewStepProps {
  preview: ValidateImportResponse;
  issueFilter: 'all' | 'error' | 'warning';
  fileName: string;
  onIssueFilterChange: (filter: 'all' | 'error' | 'warning') => void;
  onRevalidate: () => void;
  validating: boolean;
}

const PreviewStep: React.FC<PreviewStepProps> = ({
  preview,
  issueFilter,
  fileName,
  onIssueFilterChange,
  onRevalidate,
  validating,
}) => {
  const allIssues = useMemo(() => buildCombinedIssues(preview), [preview]);
  const errorCount = allIssues.filter((i) => i.level === 'error').length;
  const warningCount = allIssues.filter((i) => i.level === 'warning').length;
  const filteredIssues = allIssues.filter((i) =>
    issueFilter === 'all' ? true : i.level === issueFilter
  );

  const cs = preview.classSummary;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Card className="p-4">
          <p className="text-[12px] text-ink-500">Rows Read</p>
          <p className="text-[22px] font-extrabold text-ink-900 tabular-nums">
            {preview.summary.totalRows}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[12px] text-ink-500">Matched / Valid</p>
          <p className="text-[22px] font-extrabold text-success tabular-nums">
            {preview.summary.validRows}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[12px] text-ink-500">Errors</p>
          <p className="text-[22px] font-extrabold text-danger tabular-nums">
            {Math.max(preview.summary.errorRows, errorCount)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[12px] text-ink-500">Warnings</p>
          <p className="text-[22px] font-extrabold text-[#A86D00] tabular-nums">
            {warningCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[12px] text-ink-500">Missing from Sheet</p>
          <p className="text-[22px] font-extrabold text-ink-900 tabular-nums">
            {preview.summary.missingStudents}
          </p>
        </Card>
      </div>

      {cs && (
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-[15px] font-bold text-ink-900">
                Computed Class Summary (Server-Calculated)
              </h3>
              <p className="text-[12px] text-ink-500">
                Every total, percentage, and pass/fail result is calculated by the database rules engine.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              loading={validating}
              onClick={onRevalidate}
            >
              Re-validate
            </Button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-[13px]">
            <div className="p-2.5 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
              <p className="text-[11px] text-ink-500">Enrolled</p>
              <p className="font-bold text-ink-900 tabular-nums">{cs.enrolled}</p>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
              <p className="text-[11px] text-ink-500">Appeared</p>
              <p className="font-bold text-ink-900 tabular-nums">{cs.appeared}</p>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
              <p className="text-[11px] text-ink-500">Passed</p>
              <p className="font-bold text-success tabular-nums">{cs.passed}</p>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
              <p className="text-[11px] text-ink-500">Failed</p>
              <p className="font-bold text-danger tabular-nums">{cs.failed}</p>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
              <p className="text-[11px] text-ink-500">Absent</p>
              <p className="font-bold text-ink-900 tabular-nums">{cs.fully_absent}</p>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
              <p className="text-[11px] text-ink-500">Not Eligible</p>
              <p className="font-bold text-ink-900 tabular-nums">{cs.fully_not_eligible}</p>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
              <p className="text-[11px] text-ink-500">Pass % (Appeared)</p>
              <p className="font-bold text-ink-900 tabular-nums">{formatPct(cs.pass_pct_of_appeared)}</p>
            </div>
            <div className="p-2.5 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
              <p className="text-[11px] text-ink-500">Pass % (Enrolled)</p>
              <p className="font-bold text-ink-900 tabular-nums">{formatPct(cs.pass_pct_of_enrolled)}</p>
            </div>
          </div>
        </Card>
      )}

      {preview.reconciliation.length > 0 && (
        <Card className="p-5 space-y-3 border border-[#FADBA0] bg-[#FFFDF7]">
          <h3 className="text-[15px] font-bold text-[#A86D00]">
            Reconciliation Differences ({preview.reconciliation.length})
          </h3>
          <p className="text-[12px] text-ink-600">
            Differences between totals, percentages, or results written in the uploaded sheet and the system calculation. The system calculation is always kept.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr className="border-b border-[#FADBA0] text-left text-ink-700">
                  <th className="py-2 px-2">Row</th>
                  <th className="py-2 px-2">Roll No.</th>
                  <th className="py-2 px-2">Student</th>
                  <th className="py-2 px-2">Sheet Total</th>
                  <th className="py-2 px-2">Computed Total</th>
                  <th className="py-2 px-2">Sheet %</th>
                  <th className="py-2 px-2">Computed %</th>
                  <th className="py-2 px-2">Sheet Result</th>
                  <th className="py-2 px-2">Computed Result</th>
                </tr>
              </thead>
              <tbody>
                {preview.reconciliation.map((rec) => (
                  <tr key={`${rec.row_number}-${rec.roll_number}`} className="border-b border-[#F5E6C3]">
                    <td className="py-1.5 px-2 tabular-nums">{rec.row_number}</td>
                    <td className="py-1.5 px-2 font-mono">{rec.roll_number}</td>
                    <td className="py-1.5 px-2">{rec.student_name}</td>
                    <td className={`py-1.5 px-2 tabular-nums ${rec.total_mismatch ? 'font-bold text-danger' : ''}`}>
                      {rec.sheet_total ?? '—'}
                    </td>
                    <td className="py-1.5 px-2 tabular-nums font-bold">{rec.computed_total}</td>
                    <td className={`py-1.5 px-2 tabular-nums ${rec.percent_mismatch ? 'font-bold text-danger' : ''}`}>
                      {rec.sheet_percent ?? '—'}
                    </td>
                    <td className="py-1.5 px-2 tabular-nums font-bold">
                      {formatPct(rec.computed_percent)}
                    </td>
                    <td className={`py-1.5 px-2 ${rec.result_mismatch ? 'font-bold text-danger' : ''}`}>
                      {rec.sheet_result ?? '—'}
                    </td>
                    <td className="py-1.5 px-2 font-bold">{rec.computed_result}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <h3 className="text-[15px] font-bold text-ink-900">Validation Issues</h3>
            <div className="inline-flex rounded-[8px] border border-[#E0E0E0] overflow-hidden text-[12px]">
              {(['all', 'error', 'warning'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => onIssueFilterChange(tab)}
                  className={`px-3 py-1 font-semibold cursor-pointer ${
                    issueFilter === tab
                      ? 'bg-primary-500 text-white'
                      : 'bg-white text-ink-700 hover:bg-[#F5F5F5]'
                  }`}
                >
                  {tab === 'all'
                    ? `All (${allIssues.length})`
                    : tab === 'error'
                      ? `Errors (${errorCount})`
                      : `Warnings (${warningCount})`}
                </button>
              ))}
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Download className="h-3.5 w-3.5" />}
            disabled={allIssues.length === 0}
            onClick={() => downloadIssueReportExcel(allIssues, fileName || 'marks')}
          >
            Download issue report
          </Button>
        </div>

        {filteredIssues.length === 0 ? (
          <p className="text-[13px] text-ink-500 py-4 text-center">
            No {issueFilter === 'all' ? '' : `${issueFilter} `}issues detected.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto border border-[#ECECEC] rounded-[10px]">
            <table className="w-full text-[12px] border-collapse">
              <thead className="bg-[#FAFAFA] sticky top-0">
                <tr className="border-b border-[#ECECEC] text-left text-ink-700">
                  <th className="py-2 px-3">Row</th>
                  <th className="py-2 px-3">Roll No.</th>
                  <th className="py-2 px-3">Name</th>
                  <th className="py-2 px-3">Column</th>
                  <th className="py-2 px-3">Level</th>
                  <th className="py-2 px-3">Issue</th>
                </tr>
              </thead>
              <tbody>
                {filteredIssues.map((iss) => (
                  <tr key={iss.key} className="border-b border-[#F2F2F2]">
                    <td className="py-2 px-3 tabular-nums">{iss.rowNumber || 'Sheet'}</td>
                    <td className="py-2 px-3 font-mono">{iss.rollNumber}</td>
                    <td className="py-2 px-3">{iss.studentName}</td>
                    <td className="py-2 px-3 font-mono">{iss.column}</td>
                    <td className="py-2 px-3">
                      <StatusChip
                        status={iss.level === 'error' ? 'failed' : 'returned'}
                        label={iss.level.toUpperCase()}
                      />
                    </td>
                    <td className="py-2 px-3 text-ink-800">{iss.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};

// ============================================================================
// Main Wizard Component
// ============================================================================

export const OfficialSheetImportWizard: React.FC<OfficialSheetImportWizardProps> = ({
  masters,
  exams,
  isAdmin,
  canDirectApprove,
  lockedCourseId = null,
  onCommitted,
  validateFn,
  commitFn,
  initialPreview = null,
  initialStep = 0,
}) => {
  const currentYear = useMemo(
    () => masters.academicYears.find((y) => y.isCurrent) ?? masters.academicYears[0] ?? null,
    [masters.academicYears]
  );

  const [step, setStep] = useState(initialStep);
  const [courseId, setCourseId] = useState<number | null>(lockedCourseId ?? null);
  const [semesterId, setSemesterId] = useState<number | null>(null);
  const [examId, setExamId] = useState<number | null>(null);
  const [divisionMode, setDivisionMode] = useState<string>('FROM_SHEET');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileHash, setFileHash] = useState<string>('');
  const [rawGrid, setRawGrid] = useState<string[][]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [headerRowOverride, setHeaderRowOverride] = useState<string>('');
  const [columnOverrides, setColumnOverrides] = useState<Record<number, ColumnOverrideEntry>>({});
  const [codeInputs, setCodeInputs] = useState<Record<number, string>>({});
  const [maxInputs, setMaxInputs] = useState<Record<number, string>>({});
  const [extraAliases, setExtraAliases] = useState<Record<string, string>>({});
  const [existingMaxMarks, setExistingMaxMarks] = useState<Record<string, number>>({});
  const [localSubjects, setLocalSubjects] = useState<Subject[]>(masters.subjects);
  const [creatingSubjectKey, setCreatingSubjectKey] = useState<string | null>(null);

  const [validating, setValidating] = useState(false);
  const [validateError, setValidateError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ValidateImportResponse | null>(initialPreview);
  const [issueFilter, setIssueFilter] = useState<'all' | 'error' | 'warning'>('all');

  // Step 4 checkboxes (all start unchecked per spec)
  const [overwriteDrafts, setOverwriteDrafts] = useState(false);
  const [createMissingStudents, setCreateMissingStudents] = useState(false);
  const [createMissingSubjectsAndConfigs, setCreateMissingSubjectsAndConfigs] = useState(false);
  const [approveOnCommit, setApproveOnCommit] = useState(false);
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);

  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<CommitImportResponse | null>(null);

  useEffect(() => {
    setLocalSubjects(masters.subjects);
  }, [masters.subjects]);

  useEffect(() => {
    if (lockedCourseId && courseId !== lockedCourseId) {
      setCourseId(lockedCourseId);
    }
  }, [lockedCourseId, courseId]);

  const courseSemesters = useMemo(
    () => masters.semesters.filter((s) => s.courseId === courseId),
    [masters.semesters, courseId]
  );

  const semesterDivisions = useMemo(
    () => masters.divisions.filter((d) => d.semesterId === semesterId),
    [masters.divisions, semesterId]
  );

  const examTypeMap = useMemo(
    () => new Map(masters.examTypes.map((t) => [t.id, t])),
    [masters.examTypes]
  );

  const applicableExams = useMemo(() => {
    if (!courseId || !semesterId) return [];
    const sem = masters.semesters.find((s) => s.id === semesterId);
    if (!sem) return [];
    const term = sem.semesterNumber % 2 === 1 ? 'ODD' : 'EVEN';
    return exams.filter((e) => e.courseId === courseId && e.semesterTerm === term);
  }, [exams, masters.semesters, courseId, semesterId]);

  const courseSubjects = useMemo(
    () => localSubjects.filter((s) => s.courseId === courseId),
    [localSubjects, courseId]
  );

  const matchedSubjectKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const s of courseSubjects) {
      keys.add(normalizeAliasKey(s.subjectCode));
      keys.add(normalizeAliasKey(s.subjectName));
    }
    for (const k of Object.keys(extraAliases)) {
      keys.add(normalizeAliasKey(k));
    }
    return keys;
  }, [courseSubjects, extraAliases]);

  // Fetch aliases & existing max marks when context changes
  useEffect(() => {
    if (!courseId) return;
    let active = true;
    resultBackendService
      .fetchSubjectAliases(courseId)
      .then((aliases) => {
        if (active) setExtraAliases(aliases);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [courseId]);

  useEffect(() => {
    if (!courseId || !semesterId || !examId) return;
    let active = true;
    resultBackendService
      .fetchExistingMaxMarksForExam({
        examId,
        courseId,
        semesterId,
        divisionId: divisionMode === 'FROM_SHEET' ? null : Number(divisionMode),
      })
      .then((map) => {
        if (active) setExistingMaxMarks(map);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [courseId, semesterId, examId, divisionMode]);

  const parsedLocal: ParsedSheetResult | null = useMemo(() => {
    if (rawGrid.length === 0) return null;
    const overrideNum = Number.parseInt(headerRowOverride, 10);
    return parseSheetGrid(rawGrid, {
      headerRowOverride: Number.isInteger(overrideNum) && overrideNum >= 1 ? overrideNum : undefined,
      aliases: extraAliases,
      existingMaxMarks,
      columnOverrides,
      fileSizeBytes: selectedFile?.size,
    });
  }, [rawGrid, headerRowOverride, extraAliases, existingMaxMarks, columnOverrides, selectedFile]);

  const handleFileSelect = async (file: File | null) => {
    setFileError(null);
    setValidateError(null);
    setPreview(null);
    setCommitResult(null);
    setColumnOverrides({});
    setCodeInputs({});
    setMaxInputs({});
    setHeaderRowOverride('');
    setSelectedFile(file);
    if (!file) {
      setRawGrid([]);
      setFileHash('');
      return;
    }
    try {
      const [gridRes, hash] = await Promise.all([
        readSpreadsheetFileToGrid(file),
        computeFileSha256Hex(file),
      ]);
      setRawGrid(gridRes.grid);
      setFileHash(hash);
    } catch (err) {
      setRawGrid([]);
      setFileError(err instanceof Error ? err.message : 'Unable to read spreadsheet.');
    }
  };

  const handleRoleChange = (index: number, role: SheetColumnRole) => {
    setColumnOverrides((prev) => ({
      ...prev,
      [index]: { ...prev[index], role },
    }));
  };

  const handleCodeChange = (index: number, code: string) => {
    setCodeInputs((prev) => ({ ...prev, [index]: code }));
    setColumnOverrides((prev) => ({
      ...prev,
      [index]: { ...prev[index], code },
    }));
  };

  const handleMaxMarksChange = (index: number, value: string) => {
    setMaxInputs((prev) => ({ ...prev, [index]: value }));
    const trimmed = value.trim();
    const parsed = trimmed === '' ? null : Number(trimmed);
    if (trimmed === '' || (Number.isFinite(parsed) && parsed! > 0)) {
      setColumnOverrides((prev) => ({
        ...prev,
        [index]: { ...prev[index], maxMarks: parsed },
      }));
    }
  };

  const handleMapExistingSubject = async (
    index: number,
    subject: Subject,
    rawHeader: string
  ) => {
    setCodeInputs((prev) => ({ ...prev, [index]: subject.subjectCode }));
    setColumnOverrides((prev) => ({
      ...prev,
      [index]: { ...prev[index], role: 'subject', code: subject.subjectCode },
    }));
    const norm = normalizeAliasKey(rawHeader);
    if (norm) {
      setExtraAliases((prev) => ({ ...prev, [norm]: subject.subjectCode }));
    }
    if (courseId) {
      await resultBackendService
        .saveSubjectAlias(courseId, subject.id, rawHeader)
        .catch(() => undefined);
    }
  };

  const handleCreateSubject = async (
    index: number,
    codeValue: string,
    rawHeader: string
  ) => {
    if (!courseId || !isAdmin) return;
    const cleanCode = codeValue.trim().toUpperCase();
    if (!cleanCode) return;
    setCreatingSubjectKey(String(index));
    try {
      const created = await resultBackendService.createQuickSubjectFromImport({
        courseId,
        subjectCode: cleanCode,
        aliasText: rawHeader,
      });
      const synthetic: Subject = {
        id: Date.now(),
        courseId,
        subjectCode: created.subjectCode,
        subjectName: created.subjectCode,
        subjectCategory: 'core',
        credits: 4,
        isSpecialSubject: false,
        isActive: true,
      };
      setLocalSubjects((prev) => [...prev, synthetic]);
      setCodeInputs((prev) => ({ ...prev, [index]: created.subjectCode }));
      setColumnOverrides((prev) => ({
        ...prev,
        [index]: { ...prev[index], role: 'subject', code: created.subjectCode },
      }));
      setExtraAliases((prev) => ({
        ...prev,
        [normalizeAliasKey(rawHeader)]: created.subjectCode,
      }));
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Unable to create subject.');
    } finally {
      setCreatingSubjectKey(null);
    }
  };

  const runValidation = async () => {
    if (!currentYear || !courseId || !semesterId || !examId || rawGrid.length === 0) return;
    setValidating(true);
    setValidateError(null);
    try {
      const overrideNum = Number.parseInt(headerRowOverride, 10);
      const caller = validateFn ?? resultBackendService.validateMarksImport;
      const response = await caller(
        {
          academicYearId: currentYear.id,
          courseId,
          semesterId,
          examId,
          divisionId: divisionMode === 'FROM_SHEET' ? null : Number(divisionMode),
          fileName: selectedFile?.name ?? 'marks-import.xlsx',
          fileHash: fileHash || undefined,
          headerRowOverride: Number.isInteger(overrideNum) && overrideNum >= 1 ? overrideNum : undefined,
          aliases: extraAliases,
          existingMaxMarks,
          columnOverrides,
        },
        rawGrid
      );
      setPreview(response);
      setStep(2);
    } catch (err) {
      setValidateError(err instanceof Error ? err.message : 'Validation failed.');
    } finally {
      setValidating(false);
    }
  };

  const executeCommit = async () => {
    if (!preview) return;
    setCommitting(true);
    setCommitError(null);
    try {
      const caller = commitFn ?? resultBackendService.commitMarksImport;
      const result = await caller(preview.batchId, {
        overwriteDrafts,
        createMissingStudents,
        approve: approveOnCommit,
      });
      setCommitResult(result);
      onCommitted?.(result);
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : 'Commit failed.');
    } finally {
      setCommitting(false);
      setApproveConfirmOpen(false);
    }
  };

  const { totalPreviewErrors, blockingErrorCount, unknownRollErrorCount, onlyUnknownRollErrors } =
    useMemo(() => {
      if (!preview) {
        return {
          totalPreviewErrors: 0,
          blockingErrorCount: 0,
          unknownRollErrorCount: 0,
          onlyUnknownRollErrors: false,
        };
      }
      const parserErrCount = preview.parserErrors.length;
      let totalRowErrs = 0;
      let unknownRollErrs = 0;
      let nonUnknownRowErrs = 0;

      for (const r of preview.rows) {
        for (const iss of r.issues ?? []) {
          if (iss.level !== 'error') continue;
          totalRowErrs += 1;
          if (iss.code === 'UNKNOWN_ROLL') {
            unknownRollErrs += 1;
          } else {
            nonUnknownRowErrs += 1;
          }
        }
      }

      const total = Math.max(preview.summary.errorRows, parserErrCount + totalRowErrs);
      const onlyUnknown = parserErrCount === 0 && nonUnknownRowErrs === 0 && unknownRollErrs > 0;
      const blocking =
        isAdmin && createMissingStudents && parserErrCount === 0 && nonUnknownRowErrs === 0
          ? 0
          : total - (isAdmin && createMissingStudents ? unknownRollErrs : 0);

      return {
        totalPreviewErrors: total,
        blockingErrorCount: Math.max(0, blocking),
        unknownRollErrorCount: unknownRollErrs,
        onlyUnknownRollErrors: onlyUnknown,
      };
    }, [preview, isAdmin, createMissingStudents]);

  const canProceedContext = Boolean(currentYear && courseId && semesterId && examId);
  const canValidate = canProceedContext && rawGrid.length > 0 && !fileError;
  const commitBlocked = !preview || blockingErrorCount > 0;

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <Stepper steps={WIZARD_STEPS} currentStep={step} />
      </Card>

      {step === 0 && (
        <ContextStep
          courses={masters.courses}
          semesters={courseSemesters}
          divisions={semesterDivisions}
          applicableExams={applicableExams}
          examTypeMap={examTypeMap}
          currentYear={currentYear}
          lockedCourseId={lockedCourseId}
          courseId={courseId}
          semesterId={semesterId}
          examId={examId}
          divisionMode={divisionMode}
          onCourseChange={(id) => {
            setCourseId(id);
            setSemesterId(null);
            setExamId(null);
            setDivisionMode('FROM_SHEET');
          }}
          onSemesterChange={(id) => {
            setSemesterId(id);
            setExamId(null);
            setDivisionMode('FROM_SHEET');
          }}
          onExamChange={setExamId}
          onDivisionModeChange={setDivisionMode}
        />
      )}

      {step === 1 && (
        <div className="space-y-5">
          <Card className="p-6 space-y-4">
            <div>
              <h2 className="text-[17px] font-bold text-ink-900">2. Upload Sheet &amp; Confirm Mapping</h2>
              <p className="text-[13px] text-ink-600 mt-1">
                Upload an .xlsx or .xls mark sheet (max 5 MB, 1,000 rows, 15 subject columns). Values only are read — formulas are never evaluated.
              </p>
            </div>
            <FileDropzone
              accept=".xlsx,.xls"
              label="Official Mark Sheet (.xlsx / .xls)"
              helperText="Drag and drop your mark sheet here or click to browse. Maximum size 5 MB."
              selectedFile={selectedFile}
              onFileSelect={handleFileSelect}
            />
            {fileError && (
              <p className="text-[13px] font-semibold text-danger">{fileError}</p>
            )}
            {validateError && (
              <p className="text-[13px] font-semibold text-danger">{validateError}</p>
            )}
          </Card>

          {parsedLocal && (
            <Card className="p-6 space-y-4">
              <div className="flex items-end justify-between gap-4 flex-wrap">
                <div>
                  <h3 className="text-[15px] font-bold text-ink-900">
                    Detected Columns &amp; Header Mapping
                  </h3>
                  <p className="text-[12px] text-ink-500 mt-0.5">
                    Detected {parsedLocal.stats.studentRowCount} student rows, {parsedLocal.stats.subjectColumnCount} subject columns, {parsedLocal.stats.skippedRepeatedHeaders} repeated header rows skipped.
                  </p>
                </div>
                <div className="w-40">
                  <Input
                    label="Header Row (1-based)"
                    type="number"
                    min={1}
                    max={25}
                    value={
                      headerRowOverride !== ''
                        ? headerRowOverride
                        : parsedLocal.detected.headerRow > 0
                          ? String(parsedLocal.detected.headerRow)
                          : ''
                    }
                    onChange={(e) => setHeaderRowOverride(e.target.value)}
                  />
                </div>
              </div>

              {parsedLocal.errors.length > 0 && (
                <div className="rounded-[12px] border border-[#F2C6C6] bg-[#FFF5F5] p-3 text-[12px] text-danger space-y-1">
                  {parsedLocal.errors.slice(0, 6).map((err, idx) => (
                    <p key={idx}>{err.message}</p>
                  ))}
                  {parsedLocal.errors.length > 6 && (
                    <p>And {parsedLocal.errors.length - 6} more parser errors.</p>
                  )}
                </div>
              )}

              <div className="overflow-x-auto border border-[#ECECEC] rounded-[12px]">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#FAFAFA]">
                    <tr className="border-b border-[#ECECEC] text-[12px] text-ink-700">
                      <th className="py-2.5 px-3">Sheet Header</th>
                      <th className="py-2.5 px-3 w-48">Detected Role</th>
                      <th className="py-2.5 px-3">Subject Mapping / Alias</th>
                      <th className="py-2.5 px-3 w-32">Max Marks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsedLocal.detected.columns.map((col) => {
                      const codeVal = codeInputs[col.index] ?? col.canonicalCode ?? col.code;
                      const maxVal =
                        maxInputs[col.index] ??
                        (col.maxMarks !== null ? String(col.maxMarks) : '');
                      const matched =
                        col.role !== 'subject' ||
                        matchedSubjectKeys.has(normalizeAliasKey(codeVal));
                      return (
                        <MappingColumnRow
                          key={col.index}
                          column={col}
                          codeInputValue={codeVal}
                          maxMarksInputValue={maxVal}
                          courseSubjects={courseSubjects}
                          isAdmin={isAdmin}
                          isMatched={matched}
                          creatingSubjectKey={creatingSubjectKey}
                          onRoleChange={handleRoleChange}
                          onCodeChange={handleCodeChange}
                          onMaxMarksChange={handleMaxMarksChange}
                          onMapExistingSubject={handleMapExistingSubject}
                          onCreateSubject={handleCreateSubject}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {parsedLocal.mappingTable && parsedLocal.mappingTable.length > 0 && (
                <div className="rounded-[12px] border border-[#E0E0E0] bg-[#FAFAFA] p-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="h-4 w-4 text-primary-700" />
                    <h4 className="text-[13px] font-bold text-ink-900">
                      Detected Specialisation Mapping Appendix ({parsedLocal.mappingTable.length})
                    </h4>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {parsedLocal.mappingTable.map((item) => (
                      <Badge key={item.specialisation} variant="outline">
                        {item.specialisation}: {item.electives.join(', ')}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {step === 2 && preview && (
        <PreviewStep
          preview={preview}
          issueFilter={issueFilter}
          fileName={selectedFile?.name ?? 'marks'}
          onIssueFilterChange={setIssueFilter}
          onRevalidate={runValidation}
          validating={validating}
        />
      )}

      {step === 3 && preview && (
        <Card className="p-6 space-y-5">
          {commitResult ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-[#E8F7EE] text-success flex items-center justify-center">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-[18px] font-bold text-ink-900">
                    Import Committed Successfully
                  </h2>
                  <p className="text-[13px] text-ink-600">
                    Batch {commitResult.batchId} has been processed.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
                  <p className="text-[11px] text-ink-500">Marks Saved</p>
                  <p className="text-[20px] font-extrabold text-ink-900 tabular-nums">
                    {commitResult.upsertedMarks}
                  </p>
                </div>
                <div className="p-3 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
                  <p className="text-[11px] text-ink-500">Skipped</p>
                  <p className="text-[20px] font-extrabold text-ink-900 tabular-nums">
                    {commitResult.skippedMarks}
                  </p>
                </div>
                <div className="p-3 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
                  <p className="text-[11px] text-ink-500">Provisional Students</p>
                  <p className="text-[20px] font-extrabold text-ink-900 tabular-nums">
                    {commitResult.createdStudents}
                  </p>
                </div>
                <div className="p-3 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
                  <p className="text-[11px] text-ink-500">Configs Created</p>
                  <p className="text-[20px] font-extrabold text-ink-900 tabular-nums">
                    {commitResult.createdConfigs}
                  </p>
                </div>
                <div className="p-3 rounded-[10px] bg-[#FAFAFA] border border-[#ECECEC]">
                  <p className="text-[11px] text-ink-500">Approved Batches</p>
                  <p className="text-[20px] font-extrabold text-success tabular-nums">
                    {commitResult.approvedSubmissions}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 flex-wrap pt-2">
                <Link
                  to="/results?tab=result-sheet"
                  className="inline-flex items-center justify-center h-10 px-4 rounded-[10px] bg-primary-500 text-white text-[13px] font-bold hover:bg-primary-600 transition-colors"
                >
                  Open Result Sheet
                </Link>
                <Link
                  to="/review-queue"
                  className="inline-flex items-center justify-center h-10 px-4 rounded-[10px] border border-[#E0E0E0] bg-white text-ink-900 text-[13px] font-bold hover:bg-[#F7F7F8] transition-colors"
                >
                  Open Review Queue
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div>
                <h2 className="text-[17px] font-bold text-ink-900">4. Confirm &amp; Commit</h2>
                <p className="text-[13px] text-ink-600 mt-1">
                  All options start unchecked. Select only the actions you explicitly approve for this batch.
                </p>
              </div>

              {commitBlocked && (
                <div
                  role="alert"
                  className="rounded-[12px] border border-[#F2C6C6] bg-[#FFF5F5] p-4 flex items-start gap-2.5 text-[13px] text-danger"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Commit is blocked while errors remain.</p>
                    <p className="mt-0.5">
                      {onlyUnknownRollErrors && isAdmin
                        ? `All ${unknownRollErrorCount} error(s) are missing student roll numbers. Check "Create missing students as provisional (admin)" below to commit them, or add those students in Student Register first.`
                        : `Resolve the ${blockingErrorCount} error(s) in the sheet or column mapping and re-validate before committing. Warnings may be accepted.`}
                    </p>
                  </div>
                </div>
              )}

              {!commitBlocked && totalPreviewErrors > 0 && isAdmin && createMissingStudents && (
                <div
                  role="status"
                  className="rounded-[12px] border border-[#FADBA0] bg-[#FFFDF7] p-4 flex items-start gap-2.5 text-[13px] text-[#7D5100]"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">
                      {unknownRollErrorCount} missing student(s) will be created as provisional.
                    </p>
                    <p className="mt-0.5">
                      Because you approved provisional student creation, you can now commit this import.
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <label className="flex items-start gap-3 p-3.5 rounded-[12px] border border-[#E5E5E5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overwriteDrafts}
                    onChange={(e) => setOverwriteDrafts(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-primary-500"
                  />
                  <div>
                    <p className="text-[13px] font-bold text-ink-900">
                      Overwrite existing draft marks
                    </p>
                    <p className="text-[12px] text-ink-500">
                      Replace draft mark values already saved for the same student and subject. Approved marks are never overwritten.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3.5 rounded-[12px] border border-[#E5E5E5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createMissingStudents}
                    disabled={!isAdmin}
                    onChange={(e) => setCreateMissingStudents(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-primary-500"
                  />
                  <div>
                    <p className="text-[13px] font-bold text-ink-900">
                      Create missing students as provisional (admin)
                    </p>
                    <p className="text-[12px] text-ink-500">
                      Students whose roll numbers do not exist in this semester are created with a provisional flag for later verification.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3.5 rounded-[12px] border border-[#E5E5E5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createMissingSubjectsAndConfigs}
                    disabled={!isAdmin}
                    onChange={(e) => setCreateMissingSubjectsAndConfigs(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-primary-500"
                  />
                  <div>
                    <p className="text-[13px] font-bold text-ink-900">
                      Create missing subjects, offerings and assessment configs (admin)
                    </p>
                    <p className="text-[12px] text-ink-500">
                      New subjects use their short code as the temporary name and are flagged "Full name needed" in Institution Masters.
                    </p>
                  </div>
                </label>

                {canDirectApprove && (
                  <label className="flex items-start gap-3 p-3.5 rounded-[12px] border border-[#FADBA0] bg-[#FFFDF7] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={approveOnCommit}
                      onChange={(e) => setApproveOnCommit(e.target.checked)}
                      className="mt-1 h-4 w-4 accent-primary-500"
                    />
                    <div>
                      <p className="text-[13px] font-bold text-ink-900">
                        Import as approved (official sheet)
                      </p>
                      <p className="text-[12px] text-ink-600">
                        Skips the review queue and records this batch directly as approved official results with an audit log entry.
                      </p>
                    </div>
                  </label>
                )}
              </div>

              {commitError && (
                <p className="text-[13px] font-semibold text-danger">{commitError}</p>
              )}
            </>
          )}
        </Card>
      )}

      {!commitResult && (
        <div className="flex items-center justify-between gap-3 pt-1">
          <Button
            type="button"
            variant="secondary"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            disabled={step === 0 || validating || committing}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            Back
          </Button>

          <div className="flex items-center gap-2.5">
            {step === 0 && (
              <Button
                type="button"
                variant="primary"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                disabled={!canProceedContext}
                onClick={() => setStep(1)}
              >
                Continue to Upload
              </Button>
            )}
            {step === 1 && (
              <Button
                type="button"
                variant="primary"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                disabled={!canValidate}
                loading={validating}
                onClick={runValidation}
              >
                Validate &amp; Preview
              </Button>
            )}
            {step === 2 && (
              <Button
                type="button"
                variant="primary"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                disabled={!preview}
                onClick={() => setStep(3)}
              >
                Continue to Confirm
              </Button>
            )}
            {step === 3 && (
              <Button
                type="button"
                variant="primary"
                disabled={commitBlocked || committing}
                loading={committing}
                onClick={() => {
                  if (approveOnCommit) {
                    setApproveConfirmOpen(true);
                  } else {
                    executeCommit();
                  }
                }}
              >
                Commit Import
              </Button>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={approveConfirmOpen}
        title="Confirm Direct Approval"
        description="Importing as approved skips the marks review queue and publishes these records immediately into official results and analytics. This action is permanently recorded in the audit log."
        confirmLabel="Approve and Commit"
        variant="danger"
        loading={committing}
        onClose={() => setApproveConfirmOpen(false)}
        onConfirm={executeCommit}
      />
    </div>
  );
};
