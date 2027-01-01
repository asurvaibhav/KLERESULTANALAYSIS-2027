import * as XLSX from 'xlsx';
import { MAX_FILE_BYTES } from './parser';

export interface WorkbookGridResult {
  sheetName: string;
  sheetNames: string[];
  grid: string[][];
  fileSizeBytes: number;
}

function cellToString(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (cell.t === 'n' && typeof cell.v === 'number') {
    if (!Number.isFinite(cell.v)) return '';
    // Keep clean numeric representation (avoid floating noise like 3.50000000000001)
    const rounded = Number(cell.v.toFixed(6));
    return String(rounded);
  }
  if (cell.t === 'b') {
    return cell.v ? 'TRUE' : 'FALSE';
  }
  if (cell.t === 'e') {
    return '';
  }
  if (cell.v instanceof Date) {
    return cell.v.toISOString();
  }
  return String(cell.v).trim();
}

/**
 * Extracts a rectangular string grid from a SheetJS worksheet using values only
 * (never evaluating formulas) and fills merged cells from their top-left cell.
 */
export function worksheetToFilledGrid(ws: XLSX.WorkSheet): string[][] {
  const ref = ws['!ref'];
  if (!ref) return [];
  const range = XLSX.utils.decode_range(ref);
  const rowCount = range.e.r - range.s.r + 1;
  const colCount = range.e.c - range.s.c + 1;
  if (rowCount <= 0 || colCount <= 0) return [];

  const grid: string[][] = Array.from({ length: rowCount }, () =>
    Array.from({ length: colCount }, () => '')
  );

  for (let r = range.s.r; r <= range.e.r; r += 1) {
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr] as XLSX.CellObject | undefined;
      grid[r - range.s.r][c - range.s.c] = cellToString(cell);
    }
  }

  // Fill merged ranges from top-left cell value
  const merges = ws['!merges'] ?? [];
  for (const merge of merges) {
    const startR = Math.max(merge.s.r, range.s.r);
    const startC = Math.max(merge.s.c, range.s.c);
    const endR = Math.min(merge.e.r, range.e.r);
    const endC = Math.min(merge.e.c, range.e.c);
    const topLeftAddr = XLSX.utils.encode_cell({ r: merge.s.r, c: merge.s.c });
    const topLeftVal = cellToString(ws[topLeftAddr] as XLSX.CellObject | undefined);
    for (let r = startR; r <= endR; r += 1) {
      for (let c = startC; c <= endC; c += 1) {
        grid[r - range.s.r][c - range.s.c] = topLeftVal;
      }
    }
  }

  return grid;
}

export function readWorkbookBufferToGrid(
  buffer: ArrayBuffer | Uint8Array,
  preferredSheetName?: string
): WorkbookGridResult {
  const byteLength =
    buffer instanceof ArrayBuffer ? buffer.byteLength : buffer.byteLength;
  if (byteLength > MAX_FILE_BYTES) {
    throw new Error('File exceeds the maximum allowed size of 5 MB.');
  }

  // Values only — never parse or evaluate formulas
  const wb = XLSX.read(buffer, {
    type: 'array',
    cellFormula: false,
    cellHTML: false,
    cellText: false,
    cellNF: false,
    raw: true,
  });

  const sheetNames = wb.SheetNames ?? [];
  if (sheetNames.length === 0) {
    throw new Error('Workbook contains no sheets.');
  }

  const targetSheetName =
    preferredSheetName && sheetNames.includes(preferredSheetName)
      ? preferredSheetName
      : sheetNames[0];
  const ws = wb.Sheets[targetSheetName];
  if (!ws) {
    throw new Error(`Sheet "${targetSheetName}" could not be read.`);
  }

  return {
    sheetName: targetSheetName,
    sheetNames,
    grid: worksheetToFilledGrid(ws),
    fileSizeBytes: byteLength,
  };
}

export async function readSpreadsheetFileToGrid(
  file: File,
  preferredSheetName?: string
): Promise<WorkbookGridResult> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('File exceeds the maximum allowed size of 5 MB.');
  }
  const buffer = await file.arrayBuffer();
  return readWorkbookBufferToGrid(buffer, preferredSheetName);
}

export async function computeFileSha256Hex(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
