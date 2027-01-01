import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  Badge,
  Button,
  ConfirmDialog,
  FileDropzone,
  Modal,
  Select,
  StatusChip,
  Stepper,
  type StepItem,
} from '@/src/components/ui';
import {
  api,
  type StudentImportValidationResult,
} from '@/src/services';
import { useUiStore } from '@/src/store/uiStore';
import type { Course, Division, Semester } from '@/src/types';

export interface StudentImportModalProps {
  open: boolean;
  onClose: () => void;
  academicYearId: number;
  academicYearLabel: string;
  courses: Course[];
  semesters: Semester[];
  divisions: Division[];
  initialCourseId: number | null;
  initialSemesterId: number | null;
  initialDivisionId: number | null;
}

const STEPS: StepItem[] = [
  { id: 0, title: 'Choose file', description: 'Select cohort & spreadsheet' },
  { id: 1, title: 'Validate preview', description: 'Review valid & error rows' },
  { id: 2, title: 'Confirm import', description: 'Save valid enrolments' },
];

export const StudentImportModal: React.FC<StudentImportModalProps> = ({
  open,
  onClose,
  academicYearId,
  academicYearLabel,
  courses,
  semesters,
  divisions,
  initialCourseId,
  initialSemesterId,
  initialDivisionId,
}) => {
  const queryClient = useQueryClient();
  const addToast = useUiStore((s) => s.addToast);

  const [step, setStep] = useState(0);
  const [courseId, setCourseId] = useState<number>(0);
  const [semesterId, setSemesterId] = useState<number>(0);
  const [divisionId, setDivisionId] = useState<number>(0);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [validation, setValidation] =
    useState<StudentImportValidationResult | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const activeCourses = useMemo(
    () => courses.filter((c) => c.isActive),
    [courses]
  );

  const availableSemesters = useMemo(
    () =>
      semesters
        .filter((s) => s.isActive && s.courseId === courseId)
        .sort((a, b) => a.semesterNumber - b.semesterNumber),
    [semesters, courseId]
  );

  const availableDivisions = useMemo(
    () =>
      divisions
        .filter((d) => d.isActive && d.semesterId === semesterId)
        .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode)),
    [divisions, semesterId]
  );

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setSelectedFile(null);
    setParseError(null);
    setValidation(null);
    setConfirmOpen(false);

    const nextCourse =
      initialCourseId && activeCourses.some((c) => c.id === initialCourseId)
        ? initialCourseId
        : activeCourses[0]?.id ?? 0;
    setCourseId(nextCourse);

    const semsForCourse = semesters
      .filter((s) => s.isActive && s.courseId === nextCourse)
      .sort((a, b) => a.semesterNumber - b.semesterNumber);
    const nextSem =
      initialSemesterId && semsForCourse.some((s) => s.id === initialSemesterId)
        ? initialSemesterId
        : semsForCourse[0]?.id ?? 0;
    setSemesterId(nextSem);

    const divsForSem = divisions
      .filter((d) => d.isActive && d.semesterId === nextSem)
      .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode));
    const nextDiv =
      initialDivisionId && divsForSem.some((d) => d.id === initialDivisionId)
        ? initialDivisionId
        : divsForSem[0]?.id ?? 0;
    setDivisionId(nextDiv);
  }, [
    open,
    initialCourseId,
    initialSemesterId,
    initialDivisionId,
    activeCourses,
    semesters,
    divisions,
  ]);

  const handleCourseChange = (nextCourseId: number) => {
    setCourseId(nextCourseId);
    const sems = semesters
      .filter((s) => s.isActive && s.courseId === nextCourseId)
      .sort((a, b) => a.semesterNumber - b.semesterNumber);
    const nextSem = sems[0]?.id ?? 0;
    setSemesterId(nextSem);
    const divs = divisions
      .filter((d) => d.isActive && d.semesterId === nextSem)
      .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode));
    setDivisionId(divs[0]?.id ?? 0);
  };

  const handleSemesterChange = (nextSemId: number) => {
    setSemesterId(nextSemId);
    const divs = divisions
      .filter((d) => d.isActive && d.semesterId === nextSemId)
      .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode));
    setDivisionId(divs[0]?.id ?? 0);
  };

  const handleDownloadTemplate = () => {
    const templateRows = [
      {
        'Admission Number': 'KLE2026BCA501',
        'University Register No': 'U15KL26BCA501',
        'Full Name': 'Aarav Kulkarni',
        'Roll Number': 'BCAA51',
        Gender: 'Male',
        Email: 'aarav.k501@klebelagavi.edu.in',
        Phone: '9845011223',
      },
      {
        'Admission Number': 'KLE2026BCA502',
        'University Register No': 'U15KL26BCA502',
        'Full Name': 'Sneha Deshpande',
        'Roll Number': 'BCAA52',
        Gender: 'Female',
        Email: 'sneha.d502@klebelagavi.edu.in',
        Phone: '9845011224',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(templateRows);
    ws['!cols'] = [
      { wch: 20 },
      { wch: 24 },
      { wch: 24 },
      { wch: 14 },
      { wch: 12 },
      { wch: 30 },
      { wch: 15 },
    ];
    const guideRows = [
      { Column: 'Admission Number', Requirement: 'Required & unique across college' },
      { Column: 'University Register No', Requirement: 'Optional' },
      { Column: 'Full Name', Requirement: 'Required' },
      { Column: 'Roll Number', Requirement: 'Optional (auto-generated if omitted)' },
      { Column: 'Gender', Requirement: 'Optional (Male, Female, or Other)' },
      { Column: 'Email', Requirement: 'Optional (valid email format if filled)' },
      { Column: 'Phone', Requirement: 'Optional' },
    ];
    const wsGuide = XLSX.utils.json_to_sheet(guideRows);
    wsGuide['!cols'] = [{ wch: 24 }, { wch: 44 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Students');
    XLSX.utils.book_append_sheet(wb, wsGuide, 'Instructions');
    XLSX.writeFile(wb, 'KLE_Student_Import_Template.xlsx');
    addToast({
      title: 'Import template downloaded',
      description: 'KLE_Student_Import_Template.xlsx generated.',
      variant: 'info',
    });
  };

  const handleFileChange = async (file: File | null) => {
    setSelectedFile(file);
    setParseError(null);
    setValidation(null);
    if (!file) return;

    if (!courseId || !semesterId || !divisionId) {
      setParseError(
        'Please select target Course, Semester, and Division before uploading.'
      );
      return;
    }

    setParsing(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        throw new Error('The uploaded file contains no worksheet.');
      }
      const sheet = workbook.Sheets[firstSheetName];
      const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
      });

      const normalizedRows: Array<Record<string, string>> = rawJson
        .map((r) => {
          const out: Record<string, string> = {};
          for (const [k, v] of Object.entries(r)) {
            out[k] = v === null || v === undefined ? '' : String(v).trim();
          }
          return out;
        })
        .filter((r) => Object.values(r).some((v) => v !== ''));

      if (normalizedRows.length === 0) {
        throw new Error(
          'No student rows were detected in the first sheet of the uploaded file.'
        );
      }

      const result = await api.validateStudentImport(normalizedRows, {
        academicYearId,
        courseId,
        semesterId,
        divisionId,
      });
      setValidation(result);
      setStep(1);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to parse spreadsheet.';
      setParseError(msg);
      addToast({
        title: 'Import file error',
        description: msg,
        variant: 'error',
      });
    } finally {
      setParsing(false);
    }
  };

  const errorEntries = useMemo(() => {
    if (!validation) return [];
    const list: Array<{
      rowNumber: number;
      admissionNumber: string;
      fullName: string;
      field: string;
      value: string;
      message: string;
    }> = [];
    for (const r of validation.rows) {
      for (const err of r.errors) {
        list.push({
          rowNumber: r.rowNumber,
          admissionNumber: r.admissionNumber || '—',
          fullName: r.fullName || '—',
          field: err.field,
          value: err.value || '(blank)',
          message: err.message,
        });
      }
    }
    return list;
  }, [validation]);

  const handleDownloadErrorReport = () => {
    if (errorEntries.length === 0) return;
    const rows = errorEntries.map((e) => ({
      Row: e.rowNumber,
      'Admission Number': e.admissionNumber,
      'Full Name': e.fullName,
      Field: e.field,
      Value: e.value,
      'Error Message': e.message,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 8 },
      { wch: 20 },
      { wch: 22 },
      { wch: 18 },
      { wch: 20 },
      { wch: 44 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Validation Errors');
    XLSX.writeFile(wb, 'Student_Import_Error_Report.xlsx');
    addToast({
      title: 'Error report downloaded',
      description: `${errorEntries.length} validation issue(s) exported.`,
      variant: 'info',
    });
  };

  const confirmImportMutation = useMutation({
    mutationFn: () => {
      if (!validation) throw new Error('No validated rows to import.');
      return api.confirmStudentImport(validation.rows, academicYearId, {
        courseId,
        semesterId,
        divisionId,
        fileName: selectedFile?.name ?? 'student_import.xlsx',
      });
    },
    onSuccess: (res) => {
      setConfirmOpen(false);
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['importBatches'] });
      queryClient.invalidateQueries({ queryKey: ['audit'] });
      addToast({
        title: `Imported ${res.importedCount} student${res.importedCount === 1 ? '' : 's'}`,
        description:
          res.rejectedCount > 0
            ? `${res.rejectedCount} rejected row(s) were skipped. Import batch #${res.batch.id} logged.`
            : `All rows enrolled cleanly. Import batch #${res.batch.id} logged.`,
        variant: 'success',
      });
      onClose();
    },
    onError: (err) => {
      setConfirmOpen(false);
      addToast({
        title: 'Import failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const selectedCourse = courses.find((c) => c.id === courseId);
  const selectedSemester = semesters.find((s) => s.id === semesterId);
  const selectedDivision = divisions.find((d) => d.id === divisionId);

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Bulk Student Excel Import"
        subtitle={`Enrol new students into ${academicYearLabel} via .xlsx or .csv spreadsheet`}
        size="xl"
        footer={
          <div className="flex items-center justify-between w-full gap-3">
            <div>
              {step > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                  disabled={confirmImportMutation.isPending}
                >
                  Back
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <Button
                variant="secondary"
                onClick={onClose}
                disabled={confirmImportMutation.isPending}
              >
                Cancel
              </Button>
              {step === 1 && (
                <Button
                  disabled={!validation || validation.validRows === 0}
                  onClick={() => setStep(2)}
                >
                  Continue ({validation?.validRows ?? 0} valid)
                </Button>
              )}
              {step === 2 && (
                <Button
                  loading={confirmImportMutation.isPending}
                  disabled={!validation || validation.validRows === 0}
                  onClick={() => setConfirmOpen(true)}
                >
                  Confirm & Import {validation?.validRows ?? 0} Students
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="space-y-6">
          <Stepper steps={STEPS} currentStep={step} />

          {step === 0 && (
            <div className="space-y-5">
              <div className="p-4 rounded-[14px] bg-[#FAFAFA] border border-[#ECECEC] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-bold text-ink-900">
                      1. Select Target Enrolment Group ({academicYearLabel})
                    </h3>
                    <p className="text-[12px] text-ink-500">
                      Imported valid rows will be enrolled into this cohort.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Download className="h-4 w-4" />}
                    onClick={handleDownloadTemplate}
                  >
                    Download template (.xlsx)
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Select
                    label="Course"
                    required
                    value={String(courseId || '')}
                    onChange={(e) => handleCourseChange(Number(e.target.value))}
                    options={activeCourses.map((c) => ({
                      value: String(c.id),
                      label: `${c.courseCode} — ${c.courseName}`,
                    }))}
                  />
                  <Select
                    label="Semester"
                    required
                    value={String(semesterId || '')}
                    onChange={(e) => handleSemesterChange(Number(e.target.value))}
                    options={availableSemesters.map((s) => ({
                      value: String(s.id),
                      label: s.semesterName,
                    }))}
                  />
                  <Select
                    label="Division"
                    required
                    value={String(divisionId || '')}
                    onChange={(e) => setDivisionId(Number(e.target.value))}
                    options={availableDivisions.map((d) => ({
                      value: String(d.id),
                      label: d.divisionName,
                    }))}
                  />
                </div>
              </div>

              <FileDropzone
                label="2. Upload Student Spreadsheet (.xlsx or .csv)"
                helperText="Template columns: Admission Number, University Register No, Full Name, Roll Number, Gender, Email, Phone"
                accept=".xlsx,.xls,.csv"
                selectedFile={selectedFile}
                onFileSelect={handleFileChange}
                disabled={parsing}
              />

              {parsing && (
                <div className="flex items-center gap-2 text-[13px] text-ink-700 font-bold">
                  <Upload className="h-4 w-4 animate-pulse text-primary-600" />
                  <span>Parsing workbook and validating admission numbers...</span>
                </div>
              )}

              {parseError && (
                <div className="p-3.5 rounded-[12px] bg-[#FDECEC] border border-[#F5C6C6] text-[13px] text-[#AE2E2E]">
                  {parseError}
                </div>
              )}
            </div>
          )}

          {step === 1 && validation && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-[14px] border border-[#ECECEC] bg-white">
                  <p className="text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500">
                    Total Rows Parsed
                  </p>
                  <p className="text-[24px] font-extrabold text-ink-900 mt-1 tabular-nums">
                    {validation.totalRows}
                  </p>
                </div>
                <div className="p-4 rounded-[14px] border border-[#CBEAD7] bg-[#F2FBF5]">
                  <p className="text-[12px] font-bold uppercase tracking-[0.04em] text-[#1D7340]">
                    Valid & Ready
                  </p>
                  <p className="text-[24px] font-extrabold text-[#1D7340] mt-1 tabular-nums">
                    {validation.validRows}
                  </p>
                </div>
                <div className="p-4 rounded-[14px] border border-[#F5C6C6] bg-[#FFF5F5]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[12px] font-bold uppercase tracking-[0.04em] text-[#AE2E2E]">
                      Rejected Rows
                    </p>
                    {validation.rejectedRows > 0 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Download className="h-3.5 w-3.5" />}
                        onClick={handleDownloadErrorReport}
                      >
                        Download error report
                      </Button>
                    )}
                  </div>
                  <p className="text-[24px] font-extrabold text-[#AE2E2E] mt-1 tabular-nums">
                    {validation.rejectedRows}
                  </p>
                </div>
              </div>

              {errorEntries.length > 0 && (
                <div className="border border-[#F5C6C6] rounded-[14px] overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#FFF5F5] border-b border-[#F5C6C6] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[#AE2E2E]">
                      <AlertTriangle className="h-4 w-4" />
                      <span className="text-[13px] font-bold">
                        Row-Level Validation Errors ({errorEntries.length})
                      </span>
                    </div>
                  </div>
                  <div className="max-h-56 overflow-y-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-[#FAFAFA] border-b border-[#ECECEC] sticky top-0">
                        <tr>
                          <th className="px-3.5 py-2 text-[11px] font-bold uppercase text-ink-500">
                            Row
                          </th>
                          <th className="px-3.5 py-2 text-[11px] font-bold uppercase text-ink-500">
                            Field
                          </th>
                          <th className="px-3.5 py-2 text-[11px] font-bold uppercase text-ink-500">
                            Value
                          </th>
                          <th className="px-3.5 py-2 text-[11px] font-bold uppercase text-ink-500">
                            Message
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0F0F2] text-[13px]">
                        {errorEntries.map((err, i) => (
                          <tr key={`${err.rowNumber}-${err.field}-${i}`}>
                            <td className="px-3.5 py-2 font-bold tabular-nums text-ink-900">
                              #{err.rowNumber}
                            </td>
                            <td className="px-3.5 py-2 font-bold text-ink-700">
                              {err.field}
                            </td>
                            <td className="px-3.5 py-2 text-ink-500">
                              {err.value}
                            </td>
                            <td className="px-3.5 py-2 text-[#AE2E2E]">
                              {err.message}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="border border-[#ECECEC] rounded-[14px] overflow-hidden">
                <div className="px-4 py-2.5 bg-[#FAFAFA] border-b border-[#ECECEC] flex items-center justify-between">
                  <span className="text-[13px] font-bold text-ink-900">
                    Parsed Spreadsheet Preview
                  </span>
                  <span className="text-[12px] text-ink-500">
                    {selectedCourse?.courseCode} · {selectedSemester?.semesterName} ·{' '}
                    {selectedDivision?.divisionName}
                  </span>
                </div>
                <div className="max-h-60 overflow-y-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-[#FAFAFA] border-b border-[#ECECEC] sticky top-0">
                      <tr>
                        <th className="px-3.5 py-2 text-[11px] font-bold uppercase text-ink-500">
                          Row
                        </th>
                        <th className="px-3.5 py-2 text-[11px] font-bold uppercase text-ink-500">
                          Admission No
                        </th>
                        <th className="px-3.5 py-2 text-[11px] font-bold uppercase text-ink-500">
                          Full Name
                        </th>
                        <th className="px-3.5 py-2 text-[11px] font-bold uppercase text-ink-500">
                          Roll No
                        </th>
                        <th className="px-3.5 py-2 text-[11px] font-bold uppercase text-ink-500">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F0F2] text-[13px]">
                      {validation.rows.map((r) => (
                        <tr key={r.rowNumber}>
                          <td className="px-3.5 py-2 tabular-nums text-ink-500">
                            #{r.rowNumber}
                          </td>
                          <td className="px-3.5 py-2 font-bold text-ink-900">
                            {r.admissionNumber || '—'}
                          </td>
                          <td className="px-3.5 py-2 text-ink-900">
                            {r.fullName || '—'}
                          </td>
                          <td className="px-3.5 py-2 tabular-nums text-ink-700">
                            {r.rollNumber}
                          </td>
                          <td className="px-3.5 py-2">
                            {r.valid ? (
                              <StatusChip label="Valid" status="active" />
                            ) : (
                              <StatusChip label="Rejected" status="failed" />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {step === 2 && validation && (
            <div className="p-5 rounded-[16px] border border-[#ECECEC] bg-[#FAFAFA] space-y-4">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-[12px] bg-primary-100 text-primary-700 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-[16px] font-extrabold text-ink-900">
                    Ready to Import Valid Students
                  </h3>
                  <p className="text-[13px] text-ink-500 mt-0.5">
                    Only validated rows will be enrolled. Rejected rows will be excluded and recorded in the import batch summary.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px] pt-2">
                <div className="p-3.5 rounded-[12px] bg-white border border-[#ECECEC]">
                  <p className="text-[11px] font-bold uppercase text-ink-500">
                    Source File
                  </p>
                  <p className="font-bold text-ink-900 mt-0.5 truncate">
                    {selectedFile?.name ?? 'student_import.xlsx'}
                  </p>
                </div>
                <div className="p-3.5 rounded-[12px] bg-white border border-[#ECECEC]">
                  <p className="text-[11px] font-bold uppercase text-ink-500">
                    Target Cohort
                  </p>
                  <p className="font-bold text-ink-900 mt-0.5">
                    {academicYearLabel} · {selectedCourse?.courseCode} ·{' '}
                    {selectedSemester?.semesterName} · {selectedDivision?.divisionName}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="inline-flex items-center px-3 py-1 rounded-full text-[12px] font-bold bg-[#E8F7EE] text-[#1D7340]">
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                  {validation.validRows} valid row(s) will be imported
                </span>
                {validation.rejectedRows > 0 && (
                  <StatusChip
                    tone="danger"
                    label={`${validation.rejectedRows} rejected row(s) skipped`}
                  />
                )}
              </div>
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => confirmImportMutation.mutate()}
        title={`Confirm import of ${validation?.validRows ?? 0} students?`}
        description={`Valid records will be enrolled in ${academicYearLabel} (${selectedCourse?.courseCode} ${selectedSemester?.semesterName} ${selectedDivision?.divisionName}). Rejected rows (${validation?.rejectedRows ?? 0}) will not be imported.`}
        confirmLabel="Import valid students"
        variant="primary"
        loading={confirmImportMutation.isPending}
      />
    </>
  );
};
