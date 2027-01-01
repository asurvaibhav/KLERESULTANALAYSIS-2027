import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  Button,
  FileDropzone,
  Modal,
  StatusChip,
  Stepper,
  type StepItem,
} from '@/src/components/ui';
import type { MarksRowView } from '@/src/services/types';
import { useUiStore } from '@/src/store/uiStore';
import type {
  AcademicOffering,
  AssessmentConfig,
  AttendanceStatus,
  ExamInstance,
} from '@/src/types';

export interface MarksImportRow {
  rowNumber: number;
  rollNumber: string;
  admissionNumber: string;
  fullName: string;
  marksObtained: number | null;
  attendanceStatus: AttendanceStatus;
  valid: boolean;
  errors: Array<{ field: string; value: string; message: string }>;
}

export interface MarksImportModalProps {
  open: boolean;
  onClose: () => void;
  offering: AcademicOffering | null;
  offeringLabel?: string;
  exam: ExamInstance | null;
  config: AssessmentConfig | null;
  existingRows: MarksRowView[];
  onImportRows: (
    updated: Array<{
      enrolmentId: number;
      marksObtained: number | null;
      attendanceStatus: AttendanceStatus;
    }>
  ) => void;
}

const STEPS: StepItem[] = [
  { id: 0, title: 'Choose file', description: 'Download template & upload' },
  { id: 1, title: 'Validate preview', description: 'Inspect errors & valid marks' },
  { id: 2, title: 'Confirm import', description: 'Apply to marks grid' },
];

export const MarksImportModal: React.FC<MarksImportModalProps> = ({
  open,
  onClose,
  offeringLabel,
  exam,
  config,
  existingRows,
  onImportRows,
}) => {
  const addToast = useUiStore((s) => s.addToast);

  const [step, setStep] = useState(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedRows, setParsedRows] = useState<MarksImportRow[]>([]);

  const resetState = () => {
    setStep(0);
    setSelectedFile(null);
    setParsing(false);
    setParseError(null);
    setParsedRows([]);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleDownloadTemplate = () => {
    if (!config) return;
    const templateData = existingRows.map((r) => ({
      'Roll Number': r.rollNumber,
      'Admission Number': r.admissionNumber,
      'Student Name': r.fullName,
      'Attendance Status':
        r.attendanceStatus.charAt(0).toUpperCase() + r.attendanceStatus.slice(1),
      'Marks Obtained':
        r.marksObtained !== null && r.attendanceStatus === 'present'
          ? r.marksObtained
          : '',
    }));

    const ws = XLSX.utils.json_to_sheet(templateData);
    ws['!cols'] = [
      { wch: 14 },
      { wch: 20 },
      { wch: 28 },
      { wch: 18 },
      { wch: 16 },
    ];

    const instructions = [
      { Parameter: 'Exam', Value: exam?.examName ?? '—' },
      { Parameter: 'Offering', Value: offeringLabel ?? '—' },
      { Parameter: 'Maximum Marks', Value: config.maxMarks },
      { Parameter: 'Passing Marks', Value: config.passingMarks },
      {
        Parameter: 'Decimal Marks Allowed',
        Value: config.allowDecimal ? 'Yes' : 'No (whole integers only)',
      },
      {
        Parameter: 'Attendance Options',
        Value: 'Present, Absent, Withheld, Exempt',
      },
      {
        Parameter: 'Rule: Present Students',
        Value: `Marks must be between 0 and ${config.maxMarks}. Leave blank if not yet entered.`,
      },
      {
        Parameter: 'Rule: Absent / Withheld / Exempt',
        Value: 'Marks column must be blank for non-present students.',
      },
    ];

    const wsGuide = XLSX.utils.json_to_sheet(instructions);
    wsGuide['!cols'] = [{ wch: 26 }, { wch: 48 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Marks');
    XLSX.utils.book_append_sheet(wb, wsGuide, 'Assessment Guidelines');

    const fileName = `KLE_Marks_Template_${exam?.examName.replace(/\s+/g, '_') ?? 'Exam'}.xlsx`;
    XLSX.writeFile(wb, fileName);

    addToast({
      title: 'Marks template downloaded',
      description: `${fileName} with ${existingRows.length} students downloaded.`,
      variant: 'info',
    });
  };

  const handleFileChange = async (file: File | null) => {
    setSelectedFile(file);
    setParseError(null);
    setParsedRows([]);
    if (!file || !config) return;

    setParsing(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        throw new Error('Spreadsheet has no worksheets.');
      }
      const sheet = workbook.Sheets[firstSheetName];
      const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: '',
      });

      if (rawJson.length === 0) {
        throw new Error('Spreadsheet is empty.');
      }

      const rows: MarksImportRow[] = [];
      const enrolledAdmMap = new Map(
        existingRows.map((r) => [r.admissionNumber.trim().toUpperCase(), r])
      );
      const enrolledRollMap = new Map(
        existingRows.map((r) => [r.rollNumber.trim().toUpperCase(), r])
      );

      for (let i = 0; i < rawJson.length; i++) {
        const row = rawJson[i];
        const rowNumber = i + 2; // header is row 1
        const errors: Array<{ field: string; value: string; message: string }> =
          [];

        const rawRoll = String(
          row['Roll Number'] ?? row['Roll No'] ?? row['roll'] ?? ''
        ).trim();
        const rawAdm = String(
          row['Admission Number'] ??
            row['Admission No'] ??
            row['admissionNumber'] ??
            ''
        ).trim();
        const rawName = String(
          row['Student Name'] ?? row['Full Name'] ?? row['Name'] ?? ''
        ).trim();
        const rawAtt = String(
          row['Attendance Status'] ?? row['Attendance'] ?? row['Status'] ?? ''
        ).trim();
        const rawMarks = row['Marks Obtained'] ?? row['Marks'] ?? row['marks'];

        // Find enrolled student
        let matched = enrolledAdmMap.get(rawAdm.toUpperCase());
        if (!matched && rawRoll) {
          matched = enrolledRollMap.get(rawRoll.toUpperCase());
        }

        if (!matched) {
          errors.push({
            field: 'Student',
            value: rawAdm || rawRoll || rawName || `Row ${rowNumber}`,
            message:
              'Student not found in this course, semester, and division cohort.',
          });
        }

        // Attendance validation
        let attendanceStatus: AttendanceStatus = 'present';
        const attLower = rawAtt.toLowerCase();
        if (!rawAtt || attLower === 'present' || attLower === 'p') {
          attendanceStatus = 'present';
        } else if (attLower === 'absent' || attLower === 'a' || attLower === 'ab') {
          attendanceStatus = 'absent';
        } else if (attLower === 'withheld' || attLower === 'w' || attLower === 'wh') {
          attendanceStatus = 'withheld';
        } else if (attLower === 'exempt' || attLower === 'e' || attLower === 'ex') {
          attendanceStatus = 'exempt';
        } else {
          errors.push({
            field: 'Attendance Status',
            value: rawAtt,
            message:
              'Invalid attendance status. Allowed: Present, Absent, Withheld, Exempt.',
          });
        }

        // Marks validation
        let marksObtained: number | null = null;
        const marksStr = String(rawMarks).trim();

        if (attendanceStatus !== 'present') {
          if (marksStr !== '') {
            errors.push({
              field: 'Marks Obtained',
              value: marksStr,
              message: `${attendanceStatus.toUpperCase()} student cannot have marks. Leave marks column blank.`,
            });
          }
          marksObtained = null;
        } else {
          if (marksStr !== '') {
            const num = Number(marksStr);
            if (isNaN(num)) {
              errors.push({
                field: 'Marks Obtained',
                value: marksStr,
                message: 'Marks must be a valid number.',
              });
            } else if (num < 0 || num > config.maxMarks) {
              errors.push({
                field: 'Marks Obtained',
                value: marksStr,
                message: `Marks must be between 0 and ${config.maxMarks}.`,
              });
            } else if (!config.allowDecimal && !Number.isInteger(num)) {
              errors.push({
                field: 'Marks Obtained',
                value: marksStr,
                message:
                  'Decimal marks are not allowed for this assessment config.',
              });
            } else {
              marksObtained = num;
            }
          } else {
            marksObtained = null; // empty stays null
          }
        }

        rows.push({
          rowNumber,
          rollNumber: matched?.rollNumber ?? rawRoll,
          admissionNumber: matched?.admissionNumber ?? rawAdm,
          fullName: matched?.fullName ?? (rawName || 'Unknown Student'),
          marksObtained,
          attendanceStatus,
          valid: errors.length === 0,
          errors,
        });
      }

      setParsedRows(rows);
      setStep(1);
    } catch (err: unknown) {
      setParseError(
        err instanceof Error ? err.message : 'Failed to parse Excel file.'
      );
    } finally {
      setParsing(false);
    }
  };

  const handleDownloadErrorReport = () => {
    const errorRows = parsedRows
      .filter((r) => !r.valid)
      .flatMap((r) =>
        r.errors.map((err) => ({
          'Excel Row': r.rowNumber,
          'Roll Number': r.rollNumber,
          'Admission Number': r.admissionNumber,
          'Student Name': r.fullName,
          Field: err.field,
          'Input Value': err.value,
          'Error Description': err.message,
        }))
      );

    if (errorRows.length === 0) return;

    const ws = XLSX.utils.json_to_sheet(errorRows);
    ws['!cols'] = [
      { wch: 12 },
      { wch: 14 },
      { wch: 20 },
      { wch: 24 },
      { wch: 18 },
      { wch: 18 },
      { wch: 45 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Import Errors');
    XLSX.writeFile(wb, 'KLE_Marks_Import_Errors.xlsx');
    addToast({
      title: 'Error report downloaded',
      description: 'KLE_Marks_Import_Errors.xlsx downloaded.',
      variant: 'info',
    });
  };

  const validRows = parsedRows.filter((r) => r.valid);
  const invalidRows = parsedRows.filter((r) => !r.valid);

  const handleConfirmImport = () => {
    const enrolledAdmMap = new Map(
      existingRows.map((r) => [r.admissionNumber.trim().toUpperCase(), r])
    );
    const enrolledRollMap = new Map(
      existingRows.map((r) => [r.rollNumber.trim().toUpperCase(), r])
    );

    const updates: Array<{
      enrolmentId: number;
      marksObtained: number | null;
      attendanceStatus: AttendanceStatus;
    }> = [];

    for (const r of validRows) {
      const match =
        enrolledAdmMap.get(r.admissionNumber.toUpperCase()) ??
        enrolledRollMap.get(r.rollNumber.toUpperCase());
      if (match) {
        updates.push({
          enrolmentId: match.enrolmentId,
          marksObtained: r.marksObtained,
          attendanceStatus: r.attendanceStatus,
        });
      }
    }

    onImportRows(updates);
    addToast({
      title: 'Marks imported successfully',
      description: `Updated ${updates.length} student marks from spreadsheet.`,
      variant: 'success',
    });
    handleClose();
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Import Marks from Spreadsheet"
      subtitle={
        offeringLabel && exam
          ? `${offeringLabel} • ${exam.examName}`
          : 'Upload Excel spreadsheet containing student marks'
      }
      size="xl"
    >
      <div className="space-y-6">
        <Stepper steps={STEPS} currentStep={step} />

        {/* STEP 0: CHOOSE FILE */}
        {step === 0 && (
          <div className="space-y-5">
            <div className="bg-[#FAF7EE] border border-[#ECE0CA] rounded-[8px] p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-[13px] font-bold text-ink-900 flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-primary-600" />
                  Pre-populated Class Roster Template
                </p>
                <p className="text-[12px] text-ink-600">
                  Includes current cohort student roll numbers, admission
                  numbers, and names with assessment rules.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Download className="h-4 w-4 text-primary-600" />}
                onClick={handleDownloadTemplate}
              >
                Download Template
              </Button>
            </div>

            <div className="space-y-2">
              <label className="block text-[13px] font-bold text-ink-900">
                Upload Completed Spreadsheet (.xlsx, .xls, .csv)
              </label>
              <FileDropzone
                accept=".xlsx,.xls,.csv"
                selectedFile={selectedFile}
                onFileSelect={handleFileChange}
                disabled={parsing}
              />
              {parsing && (
                <p className="text-[12px] text-primary-700 animate-pulse font-medium">
                  Validating spreadsheet rows against assessment parameters...
                </p>
              )}
              {parseError && (
                <div className="bg-[#FDECEC] border border-[#F5C2C2] rounded-[6px] p-3 text-[12px] text-[#AE2E2E] flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{parseError}</span>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-[#ECECEC]">
              <Button type="button" variant="secondary" onClick={handleClose}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {/* STEP 1: VALIDATE PREVIEW */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-white border border-[#ECECEC] rounded-[8px] p-3">
                <p className="text-[11px] font-bold text-ink-500 uppercase tracking-wide">
                  Total Rows
                </p>
                <p className="text-[20px] font-extrabold text-ink-900 mt-1 tabular-nums">
                  {parsedRows.length}
                </p>
              </div>
              <div className="bg-[#E8F7EE] border border-[#C5E8D1] rounded-[8px] p-3">
                <p className="text-[11px] font-bold text-[#1D7340] uppercase tracking-wide">
                  Valid Rows
                </p>
                <p className="text-[20px] font-extrabold text-[#1D7340] mt-1 tabular-nums">
                  {validRows.length}
                </p>
              </div>
              <div className="bg-[#FDECEC] border border-[#F5C2C2] rounded-[8px] p-3">
                <p className="text-[11px] font-bold text-[#AE2E2E] uppercase tracking-wide">
                  Rejected Rows
                </p>
                <p className="text-[20px] font-extrabold text-[#AE2E2E] mt-1 tabular-nums">
                  {invalidRows.length}
                </p>
              </div>
            </div>

            {invalidRows.length > 0 && (
              <div className="flex items-center justify-between bg-[#FDECEC] border border-[#F5C2C2] rounded-[6px] px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-[12px] text-[#AE2E2E]">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    <strong>{invalidRows.length} row(s)</strong> have errors and
                    will be excluded unless corrected.
                  </span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="bg-white text-[#AE2E2E] border-[#F5C2C2] hover:bg-[#FDECEC]"
                  leftIcon={<Download className="h-3.5 w-3.5" />}
                  onClick={handleDownloadErrorReport}
                >
                  Download Error Report
                </Button>
              </div>
            )}

            {/* Preview table */}
            <div className="border border-[#ECECEC] rounded-[8px] overflow-hidden max-h-[320px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead className="bg-[#FAF7EE] text-ink-700 sticky top-0 border-b border-[#ECECEC] font-bold">
                  <tr>
                    <th className="py-2.5 px-3">Row</th>
                    <th className="py-2.5 px-3">Roll No</th>
                    <th className="py-2.5 px-3">Admission No</th>
                    <th className="py-2.5 px-3">Student Name</th>
                    <th className="py-2.5 px-3">Attendance</th>
                    <th className="py-2.5 px-3 text-right">Marks</th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECECEC]">
                  {parsedRows.map((r, idx) => (
                    <tr
                      key={idx}
                      className={
                        r.valid
                          ? 'hover:bg-sand-50/50'
                          : 'bg-[#FDECEC]/30 hover:bg-[#FDECEC]/50'
                      }
                    >
                      <td className="py-2 px-3 font-mono text-ink-500">
                        {r.rowNumber}
                      </td>
                      <td className="py-2 px-3 font-mono font-medium text-ink-900">
                        {r.rollNumber || '—'}
                      </td>
                      <td className="py-2 px-3 font-mono text-ink-700">
                        {r.admissionNumber || '—'}
                      </td>
                      <td className="py-2 px-3 text-ink-900 font-medium">
                        {r.fullName}
                      </td>
                      <td className="py-2 px-3">
                        <StatusChip
                          status={r.attendanceStatus}
                          label={
                            r.attendanceStatus.charAt(0).toUpperCase() +
                            r.attendanceStatus.slice(1)
                          }
                        />
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-ink-900 tabular-nums">
                        {r.attendanceStatus === 'present'
                          ? r.marksObtained !== null
                            ? r.marksObtained
                            : '—'
                          : '—'}
                      </td>
                      <td className="py-2 px-3">
                        {r.valid ? (
                          <StatusChip status="approved" label="Valid" />
                        ) : (
                          <span
                            className="text-[#AE2E2E] text-[11px] font-medium truncate block max-w-[200px]"
                            title={r.errors.map((e) => e.message).join('; ')}
                          >
                            {r.errors[0]?.message}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[#ECECEC]">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setStep(0)}
              >
                Upload Different File
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={validRows.length === 0}
                onClick={() => setStep(2)}
              >
                Proceed to Confirm ({validRows.length} Valid Rows)
              </Button>
            </div>
          </div>
        )}

        {/* STEP 2: CONFIRM IMPORT */}
        {step === 2 && (
          <div className="space-y-5">
            <div className="bg-[#FAF7EE] border border-[#ECE0CA] rounded-[8px] p-5 text-center space-y-3">
              <div className="h-12 w-12 rounded-full bg-success/10 text-success mx-auto flex items-center justify-center">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h4 className="text-[16px] font-bold text-ink-900">
                  Ready to Apply {validRows.length} Student Marks
                </h4>
                <p className="text-[13px] text-ink-600 max-w-md mx-auto mt-1">
                  The valid student marks will populate your editable marks
                  grid. You can make adjustments and must click &quot;Save
                  Draft&quot; or &quot;Submit for Review&quot; to finalize.
                </p>
              </div>

              {invalidRows.length > 0 && (
                <p className="text-[12px] text-[#AE2E2E] font-medium bg-[#FDECEC] border border-[#F5C2C2] rounded-[6px] py-1.5 px-3 inline-block">
                  Note: {invalidRows.length} rejected row(s) will be ignored.
                </p>
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[#ECECEC]">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setStep(1)}
              >
                Back to Preview
              </Button>
              <Button
                type="button"
                variant="primary"
                leftIcon={<Upload className="h-4 w-4" />}
                onClick={handleConfirmImport}
              >
                Apply Marks to Grid
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
