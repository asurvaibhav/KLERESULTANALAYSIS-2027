import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpDown, Download, Printer, Search } from 'lucide-react';
import * as XLSX from 'xlsx';
import { Button, Card, Input, Select, StatusChip } from '@/src/components/ui';
import { escapeSpreadsheetCell } from '@/src/lib/sheetImport';
import { exportService } from '@/src/services/exportService';
import {
  resultBackendService,
  type ExamSheetRow,
  type ExamSheetSubjectCell,
} from '@/src/services/resultBackendService';
import type { AuthUser, Course, Division, ExamInstance, Semester } from '@/src/types';

export interface ResultSheetTabProps {
  user: AuthUser | null;
  exams: ExamInstance[];
  courses: Course[];
  semesters: Semester[];
  divisions: Division[];
  defaultCourseId?: number | null;
  defaultSemesterId?: number | null;
  defaultDivisionId?: number | null;
  yearLabel: string;
}

type SortKey = 'roll' | 'name' | 'total' | 'percentage' | 'rank' | 'result';

function renderSubjectCellText(cell: ExamSheetSubjectCell | undefined): string {
  if (!cell) return '—';
  if (cell.status === 'ABSENT') return 'AB';
  if (cell.status === 'NOT_ELIGIBLE') return 'NE';
  if (cell.status === 'MALPRACTICE') return 'MPC';
  if (cell.status === 'EXEMPT' || cell.status === 'NOT_APPLICABLE') return '—';
  if (cell.marks === null || cell.marks === undefined) return 'PENDING';
  return Number.isInteger(cell.marks) ? String(cell.marks) : cell.marks.toFixed(1);
}

function formatPct2(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'N/A';
  return `${value.toFixed(2)}%`;
}

function resultChipStatus(result: string): string {
  const up = result.toUpperCase();
  if (up === 'PASS') return 'approved';
  if (up === 'FAIL') return 'failed';
  if (up === 'ABSENT' || up === 'NOT_ELIGIBLE' || up === 'MALPRACTICE') return 'returned';
  return 'draft';
}

export const ResultSheetTab: React.FC<ResultSheetTabProps> = ({
  user,
  exams,
  courses,
  semesters,
  divisions,
  defaultCourseId = null,
  defaultSemesterId = null,
  defaultDivisionId = null,
  yearLabel,
}) => {
  const [selectedExamId, setSelectedExamId] = useState<number | null>(
    exams[0]?.id ?? null
  );
  const [selectedDivisionId, setSelectedDivisionId] = useState<number | null>(
    defaultDivisionId ?? divisions[0]?.id ?? null
  );
  const [selectedSpecId, setSelectedSpecId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('roll');
  const [sortAsc, setSortAsc] = useState(true);

  const activeExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) ?? exams[0] ?? null,
    [exams, selectedExamId]
  );

  const filteredDivisions = useMemo(() => {
    const courseFilter = activeExam?.courseId ?? defaultCourseId;
    const termFilter = activeExam?.semesterTerm ?? null;
    const allowedSemIds = new Set(
      semesters
        .filter((s) => {
          if (courseFilter && s.courseId !== courseFilter) return false;
          if (defaultSemesterId && s.id !== defaultSemesterId) return false;
          if (termFilter) {
            const semTerm = s.semesterNumber % 2 === 1 ? 'ODD' : 'EVEN';
            return semTerm === termFilter;
          }
          return true;
        })
        .map((s) => s.id)
    );
    return divisions.filter((d) =>
      allowedSemIds.size > 0 ? allowedSemIds.has(d.semesterId) : true
    );
  }, [divisions, semesters, activeExam, defaultCourseId, defaultSemesterId]);

  const effectiveDivisionId = useMemo(() => {
    if (
      selectedDivisionId &&
      filteredDivisions.some((d) => d.id === selectedDivisionId)
    ) {
      return selectedDivisionId;
    }
    return filteredDivisions[0]?.id ?? null;
  }, [filteredDivisions, selectedDivisionId]);

  const activeCourse = useMemo(
    () => courses.find((c) => c.id === activeExam?.courseId) ?? null,
    [courses, activeExam]
  );

  const activeDivision = useMemo(
    () => filteredDivisions.find((d) => d.id === effectiveDivisionId) ?? null,
    [filteredDivisions, effectiveDivisionId]
  );

  const { data: specialisations = [] } = useQuery({
    queryKey: ['specialisations', activeExam?.courseId],
    queryFn: () => resultBackendService.fetchSpecialisations(activeExam?.courseId ?? null),
    enabled: Boolean(activeExam?.courseId),
  });

  const {
    data: sheetRows = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['exam-sheet', activeExam?.id, effectiveDivisionId],
    queryFn: () =>
      activeExam && effectiveDivisionId
        ? resultBackendService.getExamSheet({
            examId: activeExam.id,
            divisionId: effectiveDivisionId,
            includeUnapproved: false,
          })
        : Promise.resolve([]),
    enabled: Boolean(activeExam && effectiveDivisionId),
  });

  const subjectColumns = useMemo(() => {
    const map = new Map<string, { code: string; name: string; max: number; passing: number }>();
    for (const row of sheetRows) {
      for (const s of row.subjects) {
        if (!map.has(s.code)) {
          map.set(s.code, {
            code: s.code,
            name: s.name,
            max: s.max,
            passing: s.passing,
          });
        }
      }
    }
    return Array.from(map.values());
  }, [sheetRows]);

  const filteredAndSortedRows = useMemo<ExamSheetRow[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = sheetRows.filter((row) => {
      if (selectedSpecId !== 'ALL' && row.specialisation_id !== selectedSpecId) {
        return false;
      }
      if (!q) return true;
      return (
        row.roll_number.toLowerCase().includes(q) ||
        row.student_name.toLowerCase().includes(q) ||
        (row.specialisation_name ?? '').toLowerCase().includes(q) ||
        row.overall_result.toLowerCase().includes(q)
      );
    });

    const dir = sortAsc ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return a.student_name.localeCompare(b.student_name) * dir;
        case 'total':
          return ((a.total_obtained ?? -1) - (b.total_obtained ?? -1)) * dir;
        case 'percentage':
          return ((a.percentage ?? -1) - (b.percentage ?? -1)) * dir;
        case 'rank':
          return ((a.rank_in_division ?? 999999) - (b.rank_in_division ?? 999999)) * dir;
        case 'result':
          return a.overall_result.localeCompare(b.overall_result) * dir;
        case 'roll':
        default:
          return a.roll_number.localeCompare(b.roll_number, undefined, { numeric: true }) * dir;
      }
    });
  }, [sheetRows, selectedSpecId, searchQuery, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === 'roll' || key === 'name' || key === 'rank');
    }
  };

  const buildExportMeta = () => {
    const filtersUsed: Array<{ label: string; value: string }> = [
      { label: 'Academic Year', value: yearLabel },
    ];
    if (activeCourse) filtersUsed.push({ label: 'Course', value: activeCourse.courseCode });
    if (activeExam) filtersUsed.push({ label: 'Exam', value: activeExam.examName });
    if (activeDivision) filtersUsed.push({ label: 'Division', value: activeDivision.divisionCode });
    if (selectedSpecId !== 'ALL') {
      const sp = specialisations.find((s) => s.id === selectedSpecId);
      if (sp) filtersUsed.push({ label: 'Specialisation', value: sp.name });
    }
    const title = `${activeCourse?.courseCode ?? 'KLE'} Result Sheet${
      activeExam ? ` — ${activeExam.examName}` : ''
    }`;
    const columns = [
      'Roll No',
      'Student Name',
      ...subjectColumns.map((s) => `${s.code} (${s.max})`),
      'Total',
      'Percentage',
      'Result',
      'Rank',
    ];
    const rows = filteredAndSortedRows.map((row) => {
      const subjMap = new Map(row.subjects.map((s) => [s.code, s]));
      return [
        escapeSpreadsheetCell(row.roll_number),
        escapeSpreadsheetCell(row.student_name),
        ...subjectColumns.map((col) =>
          escapeSpreadsheetCell(renderSubjectCellText(subjMap.get(col.code)))
        ),
        row.total_obtained !== null ? row.total_obtained : 'N/A',
        formatPct2(row.percentage),
        escapeSpreadsheetCell(row.overall_result),
        row.rank_in_division ?? '—',
      ];
    });
    return { title, filtersUsed, columns, rows };
  };

  const handleExportExcel = () => {
    const meta = buildExportMeta();
    const headerRows: (string | number)[][] = [
      ['KLE College, Belagavi'],
      [meta.title],
      [meta.filtersUsed.map((f) => `${f.label}: ${f.value}`).join(' | ')],
      [],
      meta.columns,
      ...meta.rows,
    ];
    const ws = XLSX.utils.aoa_to_sheet(headerRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Result_Sheet');
    const safeFile = meta.title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    XLSX.writeFile(wb, `${safeFile}.xlsx`);
  };

  const handleExportPdf = async () => {
    const meta = buildExportMeta();
    await exportService.exportPdf({
      title: meta.title,
      columns: meta.columns,
      rows: meta.rows.map((r) => r.map((v) => String(v))),
      filtersUsed: meta.filtersUsed,
      user,
    });
  };

  return (
    <Card className="p-5 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
          <Select
            label="Exam"
            value={activeExam ? String(activeExam.id) : ''}
            onChange={(e) => setSelectedExamId(e.target.value ? Number(e.target.value) : null)}
            options={
              exams.length === 0
                ? [{ value: '', label: 'No exams available' }]
                : exams.map((ex) => ({ value: String(ex.id), label: ex.examName }))
            }
          />
          <Select
            label="Division"
            value={effectiveDivisionId ? String(effectiveDivisionId) : ''}
            onChange={(e) =>
              setSelectedDivisionId(e.target.value ? Number(e.target.value) : null)
            }
            options={
              filteredDivisions.length === 0
                ? [{ value: '', label: 'No divisions available' }]
                : filteredDivisions.map((d) => ({
                    value: String(d.id),
                    label: `Division ${d.divisionCode}`,
                  }))
            }
          />
          <Select
            label="Specialisation"
            value={selectedSpecId}
            onChange={(e) => setSelectedSpecId(e.target.value)}
            options={[
              { value: 'ALL', label: 'All specialisations' },
              ...specialisations.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
          <Input
            label="Search Student"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Roll, name or result"
            leftIcon={<Search className="h-4 w-4 text-ink-400" />}
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Download className="h-3.5 w-3.5" />}
            disabled={filteredAndSortedRows.length === 0}
            onClick={handleExportExcel}
          >
            Export Excel
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Printer className="h-3.5 w-3.5" />}
            disabled={filteredAndSortedRows.length === 0}
            onClick={handleExportPdf}
          >
            Export PDF
          </Button>
        </div>
      </div>

      {error ? (
        <p className="text-[13px] font-semibold text-danger py-6 text-center">
          {error instanceof Error ? error.message : 'Unable to load result sheet.'}
        </p>
      ) : isLoading ? (
        <p className="text-[13px] text-ink-500 py-8 text-center">Loading official result sheet...</p>
      ) : filteredAndSortedRows.length === 0 ? (
        <p className="text-[13px] text-ink-500 py-8 text-center">
          No approved student results found for the selected exam and division.
        </p>
      ) : (
        <div className="overflow-x-auto border border-[#ECECEC] rounded-[12px]">
          <table className="w-full text-[13px] border-collapse">
            <thead className="bg-[#FAFAFA]">
              <tr className="border-b border-[#ECECEC] text-left text-ink-700">
                <th className="py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('roll')}
                    className="inline-flex items-center gap-1 font-bold cursor-pointer"
                  >
                    Roll No
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="inline-flex items-center gap-1 font-bold cursor-pointer"
                  >
                    Student Name
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                {subjectColumns.map((col) => (
                  <th key={col.code} className="py-2.5 px-3 text-right whitespace-nowrap" title={col.name}>
                    <div className="font-bold">{col.code}</div>
                    <div className="text-[10px] text-ink-500 font-normal">/{col.max}</div>
                  </th>
                ))}
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('total')}
                    className="inline-flex items-center gap-1 font-bold cursor-pointer"
                  >
                    Total
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('percentage')}
                    className="inline-flex items-center gap-1 font-bold cursor-pointer"
                  >
                    %
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('result')}
                    className="inline-flex items-center gap-1 font-bold cursor-pointer"
                  >
                    Result
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('rank')}
                    className="inline-flex items-center gap-1 font-bold cursor-pointer"
                  >
                    Rank
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredAndSortedRows.map((row) => {
                const subjMap = new Map(row.subjects.map((s) => [s.code, s]));
                return (
                  <tr key={row.enrolment_id} className="border-b border-[#F2F2F2] hover:bg-[#FAFAFA]">
                    <td className="py-2 px-3 font-mono font-semibold text-ink-900 whitespace-nowrap">
                      {row.roll_number}
                    </td>
                    <td className="py-2 px-3 text-ink-900 whitespace-nowrap">
                      <div>{row.student_name}</div>
                      {row.specialisation_name && (
                        <div className="text-[11px] text-ink-500">{row.specialisation_name}</div>
                      )}
                    </td>
                    {subjectColumns.map((col) => {
                      const cell = subjMap.get(col.code);
                      const isFail =
                        cell?.status === 'FAIL' ||
                        (cell?.marks !== null &&
                          cell?.marks !== undefined &&
                          cell.marks < col.passing);
                      const isMarker =
                        cell?.status === 'ABSENT' ||
                        cell?.status === 'NOT_ELIGIBLE' ||
                        cell?.status === 'MALPRACTICE';
                      return (
                        <td
                          key={col.code}
                          className={`py-2 px-3 text-right tabular-nums whitespace-nowrap ${
                            isFail
                              ? 'text-danger font-bold'
                              : isMarker
                                ? 'text-[#A86D00] font-bold'
                                : 'text-ink-900'
                          }`}
                        >
                          {renderSubjectCellText(cell)}
                        </td>
                      );
                    })}
                    <td className="py-2 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                      {row.total_obtained !== null ? (
                        <span>
                          {row.total_obtained}
                          {row.total_max ? (
                            <span className="text-[11px] text-ink-500 font-normal">
                              /{row.total_max}
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        'N/A'
                      )}
                    </td>
                    <td className="py-2 px-3 text-right font-bold tabular-nums whitespace-nowrap">
                      {formatPct2(row.percentage)}
                    </td>
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      <StatusChip
                        status={resultChipStatus(row.overall_result)}
                        label={row.overall_result}
                      />
                    </td>
                    <td className="py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap">
                      {row.rank_in_division ?? '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};
