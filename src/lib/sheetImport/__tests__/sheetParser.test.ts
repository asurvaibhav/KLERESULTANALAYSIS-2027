import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  MAX_FILE_BYTES,
  MAX_STUDENT_ROWS,
  MAX_SUBJECT_COLUMNS,
  escapeSpreadsheetCell,
  normalizeAliasKey,
  parseSheetGrid,
  readWorkbookBufferToGrid,
  toStageRowPayloads,
  worksheetToFilledGrid,
} from '@/src/lib/sheetImport';

function buildStudentRows(count: number, subjectCount: number, rollPrefix = 'R'): string[][] {
  const rows: string[][] = [];
  for (let i = 1; i <= count; i += 1) {
    const marks = Array.from({ length: subjectCount }, (_, j) => String(20 + ((i + j) % 15)));
    rows.push([String(i), `${rollPrefix}${String(i).padStart(3, '0')}`, `Student ${String(i).padStart(2, '0')}`, ...marks]);
  }
  return rows;
}

describe('sheetImport parser & workbook adapter', () => {
  it('maintains byte-identical parity between src/lib/sheetImport/parser.ts and supabase/functions/_shared/sheetImport/parser.ts', () => {
    const srcCopy = readFileSync(resolve('src/lib/sheetImport/parser.ts'), 'utf8');
    const edgeCopy = readFileSync(
      resolve('supabase/functions/_shared/sheetImport/parser.ts'),
      'utf8'
    );
    expect(edgeCopy).toBe(srcCopy);
  });

  it('parses fixture L1 (title row then header, S. No. & Result)', () => {
    const grid = [
      ['KLE College BBA Internal Assessment Sheet'],
      ['S. No.', 'Roll No.', 'Name of the Student', 'FM (40)', 'BA-I (40)', 'CI -I (40)', 'MP&A (40)', 'Total (160)', '%', 'Result'],
      ['1', 'BBA101', 'Student 01', '30', '28', '32', '24', '114', '71.25', 'PASS'],
      ['2', 'BBA102', 'Student 02', '18', '25', '20', '22', '85', '53.13', 'FAIL'],
    ];
    const res = parseSheetGrid(grid);
    expect(res.errors).toHaveLength(0);
    expect(res.detected.headerRow).toBe(2);
    expect(res.detected.maxMarks).toEqual({ FM: 40, BA: 40, CI: 40, 'MP&A': 40 });
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0].subjects.BA.marks).toBe(28);
    expect(res.rows[0].subjects.CI.marks).toBe(32);
    expect(res.rows[0].sheetResult).toBe('PASS');
    expect(res.rows[1].sheetTotal).toBe(85);
  });

  it('parses fixture L2 (header row 1 with Rank)', () => {
    const grid = [
      ['Rank', 'Roll No', 'Student Name', 'ENG (20)', 'QT (40)', 'Total', '%', 'Result'],
      ['1', 'BBA201', 'Student 01', '18', '36', '54', '90', 'PASS'],
      ['2', 'BBA202', 'Student 02', '12', '20', '32', '53.33', 'PASS'],
    ];
    const res = parseSheetGrid(grid);
    expect(res.errors).toHaveLength(0);
    expect(res.detected.headerRow).toBe(1);
    expect(res.detected.columns.some((c) => c.role === 'rank')).toBe(true);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0].subjects.ENG.marks).toBe(18);
  });

  it('parses fixture L3 (no Result, First Name, Total (160), reordered subjects)', () => {
    const grid = [
      ['Roll\nNo.', 'First Name', 'HRM (40)', 'PIEM (40)', 'QT (20)', 'ENG (20)', 'FM (40)', 'Total (160)'],
      ['BBA301', 'Student 01', '30', '28', '15', '14', '31', '118'],
    ];
    const res = parseSheetGrid(grid);
    expect(res.errors).toHaveLength(0);
    expect(res.detected.totalMaxMarks).toBe(160);
    const subjCodes = res.detected.columns.filter((c) => c.role === 'subject').map((c) => c.code);
    expect(subjCodes).toEqual(['HRM', 'PIEM', 'QT', 'ENG', 'FM']);
    expect(res.rows[0].name).toBe('Student 01');
    expect(res.rows[0].sheetResult).toBeNull();
  });

  it('parses fixture L4 (spaces inside max marks like "HRM (40 )")', () => {
    const grid = [
      ['Roll No', 'Name', 'HRM (40 )', 'PEIM (40 )', 'English (20 )'],
      ['BBA401', 'Student 01', '33', '29', '16'],
    ];
    const res = parseSheetGrid(grid);
    expect(res.errors).toHaveLength(0);
    expect(res.detected.maxMarks).toEqual({ HRM: 40, PIEM: 40, ENG: 20 });
    expect(res.rows[0].subjects.PIEM.marks).toBe(29);
    expect(res.rows[0].subjects.ENG.marks).toBe(16);
  });

  it('parses fixture L5 (blank row 1 and Total (210))', () => {
    const grid = [
      ['', '', '', '', ''],
      ['Roll No', 'Name', 'MPA (40)', 'FM (40)', 'QT (40)', 'Total (210)'],
      ['BBA501', 'Student 01', '26', '30', '35', '91'],
    ];
    const res = parseSheetGrid(grid);
    expect(res.errors).toHaveLength(0);
    expect(res.detected.headerRow).toBe(2);
    expect(res.detected.totalMaxMarks).toBe(210);
    expect(res.rows[0].subjects['MP&A'].marks).toBe(26);
  });

  it('parses fixture L6 (max-marks row under header, merged title rows, repeated headers every 25 rows)', () => {
    const wb = XLSX.utils.book_new();
    const aoa: (string | number)[][] = [
      ['KLE College BBA Semester III', '', '', '', '', ''],
      ['SL', 'Roll No', 'Name', 'FM', 'QT', 'HRM'],
      ['', '', '', 40, 40, 20],
    ];
    for (let i = 1; i <= 52; i += 1) {
      if (i === 26 || i === 51) {
        aoa.push(['SL', 'Roll No', 'Name', 'FM', 'QT', 'HRM']);
      }
      aoa.push([i, `BBA6${String(i).padStart(2, '0')}`, `Student ${String(i).padStart(2, '0')}`, 28, 30, 15]);
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } }];
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const filled = worksheetToFilledGrid(ws);

    const res = parseSheetGrid(filled);
    expect(res.errors).toHaveLength(0);
    expect(res.detected.hasMaxMarksRow).toBe(true);
    expect(res.detected.maxMarks).toEqual({ FM: 40, QT: 40, HRM: 20 });
    expect(res.stats.skippedRepeatedHeaders).toBe(2);
    expect(res.rows).toHaveLength(52);
  });

  it('parses fixture L7 (Sem V with Div, Specialisation, merged names, blank E3, repeated headers, trailing mapping table)', () => {
    const aoa: string[][] = [
      ['KLE College BBA Sem V Official Sheet', '', '', '', '', '', '', ''],
      ['Roll No', 'Div', 'Student Name', 'Specialisation', 'E1 (40)', 'E2 (40)', 'E3 (40)', 'Result'],
      ['BBA501', 'A', 'Student 01', 'Finance', '32', '29', '', 'PASS'],
      ['BBA502', 'A', 'Student 02', 'Marketing', '25', '28', '30', 'PASS'],
      ['Roll No', 'Div', 'Student Name', 'Specialisation', 'E1 (40)', 'E2 (40)', 'E3 (40)', 'Result'],
      ['BBA503', 'B', 'Student 03', 'Finance', '20', '22', '', 'PASS'],
      ['', '', '', '', '', '', '', ''],
      ['Specialisation', 'Elective 1', 'Elective 2', 'Elective 3', '', '', '', ''],
      ['Finance', 'IFM', 'SAPM', '', '', '', '', ''],
      ['Marketing', 'CB', 'IM', 'DM', '', '', '', ''],
    ];
    const res = parseSheetGrid(aoa);
    expect(res.rows).toHaveLength(3);
    expect(res.stats.skippedRepeatedHeaders).toBe(1);
    expect(res.rows[0].division).toBe('A');
    expect(res.rows[0].specialisation).toBe('Finance');
    expect(res.rows[0].subjects.E3.status).toBe('PENDING');
    expect(res.rows[0].subjects.E3.marks).toBeNull();
    expect(res.warnings.some((w) => w.code === 'BLANK_CELL' && w.column === 'E3')).toBe(true);
    expect(res.mappingTable).toEqual([
      { specialisation: 'Finance', electives: ['IFM', 'SAPM'] },
      { specialisation: 'Marketing', electives: ['CB', 'IM', 'DM'] },
    ]);
  });

  it('parses AB/ABSENT/NE/MPC case-insensitively and preserves half marks', () => {
    const grid = [
      ['Roll No', 'Name', 'FM (40)', 'QT (40)', 'HRM (40)', 'ENG (20)'],
      ['R01', 'Student 01', 'ab', 'Ne', 'mpc', '13.5'],
      ['R02', 'Student 02', 'Absent', '36', '20.5', ''],
    ];
    const res = parseSheetGrid(grid);
    expect(res.errors).toHaveLength(0);
    expect(res.rows[0].subjects.FM.status).toBe('ABSENT');
    expect(res.rows[0].subjects.QT.status).toBe('NOT_ELIGIBLE');
    expect(res.rows[0].subjects.HRM.status).toBe('MALPRACTICE');
    expect(res.rows[0].subjects.ENG.marks).toBe(13.5);
    expect(res.rows[1].subjects.FM.status).toBe('ABSENT');
    expect(res.rows[1].subjects.HRM.marks).toBe(20.5);
    expect(res.rows[1].subjects.ENG.status).toBe('PENDING');
    expect(res.rows[1].subjects.ENG.marks).toBeNull();

    const staged = toStageRowPayloads(res);
    expect(staged[0].cells.map((c) => c.value)).toEqual(['AB', 'NE', 'MPC', '13.5']);
  });

  it('emits error naming both values when max marks disagree', () => {
    const grid = [
      ['S. No.', 'Roll No', 'Name', 'FM (40)', 'QT (20)'],
      ['', '', '', '30', '20'],
      ['1', 'R01', 'Student 01', '20', '15'],
    ];
    const res = parseSheetGrid(grid, { existingMaxMarks: { QT: 25 } });
    expect(res.errors.some((e) => e.message.includes('40') && e.message.includes('30'))).toBe(true);
    expect(res.errors.some((e) => e.message.includes('20') && e.message.includes('25'))).toBe(true);
  });

  it('rejects oversized files, >1000 rows, >15 subjects, and unknown cell text', () => {
    const overFile = parseSheetGrid([['S. No.', 'Roll No', 'Name', 'FM']], {
      fileSizeBytes: MAX_FILE_BYTES + 1,
    });
    expect(overFile.errors.some((e) => e.code === 'FILE_TOO_LARGE')).toBe(true);

    const tooManyRowsGrid = [
      ['S. No.', 'Roll No', 'Name', 'FM'],
      ...buildStudentRows(MAX_STUDENT_ROWS + 5, 1),
    ];
    const overRows = parseSheetGrid(tooManyRowsGrid);
    expect(overRows.errors.some((e) => e.code === 'TOO_MANY_ROWS')).toBe(true);

    const subjectHeaders = Array.from({ length: MAX_SUBJECT_COLUMNS + 1 }, (_, i) => `SUB${i + 1}`);
    const overCols = parseSheetGrid([
      ['S. No.', 'Roll No', 'Name', ...subjectHeaders],
      ['1', 'R01', 'Student 01', ...subjectHeaders.map(() => '20')],
    ]);
    expect(overCols.errors.some((e) => e.code === 'TOO_MANY_SUBJECTS')).toBe(true);

    const badCell = parseSheetGrid([
      ['S. No.', 'Roll No', 'Name', 'FM (40)'],
      ['1', 'R01', 'Student 01', 'PASSED'],
    ]);
    expect(
      badCell.errors.some(
        (e) => e.code === 'INVALID_CELL_VALUE' && e.rowNumber === 2 && e.column === 'FM'
      )
    ).toBe(true);
  });

  it('reads workbook buffers with values only and escapes formula-injection cells', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Roll No', 'Name', 'FM (40)'],
      ['R01', 'Student 01', 25],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Marks');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const loaded = readWorkbookBufferToGrid(buf);
    expect(loaded.grid[1][2]).toBe('25');

    expect(escapeSpreadsheetCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(escapeSpreadsheetCell('+123')).toBe("'+123");
    expect(escapeSpreadsheetCell('-123')).toBe("'-123");
    expect(escapeSpreadsheetCell('@cmd')).toBe("'@cmd");
    expect(escapeSpreadsheetCell('Student 01')).toBe('Student 01');
    expect(normalizeAliasKey('CI -I (40 marks)')).toBe('CII');
  });
});
