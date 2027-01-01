export const MAX_STUDENT_ROWS = 1000;
export const MAX_SUBJECT_COLUMNS = 15;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const HEADER_SCAN_LIMIT = 12;

export type SheetColumnRole =
  | 'serial'
  | 'rank'
  | 'roll'
  | 'name'
  | 'division'
  | 'specialisation'
  | 'total'
  | 'percentage'
  | 'result'
  | 'subject';

export type ParsedCellStatus =
  | 'PRESENT'
  | 'ABSENT'
  | 'NOT_ELIGIBLE'
  | 'MALPRACTICE'
  | 'PENDING'
  | 'INVALID';

export interface ParsedSubjectCell {
  raw: string;
  status: ParsedCellStatus;
  marks: number | null;
  warning: boolean;
}

export interface DetectedSheetColumn {
  index: number;
  headerText: string;
  role: SheetColumnRole;
  code: string;
  canonicalCode: string | null;
  maxMarks: number | null;
  maxMarksSource: 'header' | 'row' | 'config' | null;
}

export interface ParsedSheetRow {
  rowNumber: number;
  roll: string;
  name: string;
  division: string;
  specialisation: string;
  subjects: Record<string, ParsedSubjectCell>;
  sheetTotal: number | null;
  sheetPercent: number | null;
  sheetResult: string | null;
}

export interface SpecialisationMapping {
  specialisation: string;
  electives: string[];
}

export interface SheetParseIssue {
  level: 'error' | 'warning';
  code: string;
  rowNumber: number;
  column?: string;
  message: string;
}

export interface ParseSheetGridStats {
  rawRowCount: number;
  skippedTitleOrBlank: number;
  skippedRepeatedHeaders: number;
  studentRowCount: number;
  subjectColumnCount: number;
}

export interface ParsedSheetResult {
  detected: {
    headerRow: number;
    hasMaxMarksRow: boolean;
    columns: DetectedSheetColumn[];
    maxMarks: Record<string, number>;
    totalMaxMarks: number | null;
  };
  rows: ParsedSheetRow[];
  mappingTable?: SpecialisationMapping[];
  errors: SheetParseIssue[];
  warnings: SheetParseIssue[];
  stats: ParseSheetGridStats;
}

export interface ParseSheetGridOptions {
  /** Override 1-based header row index if user manually picks it. */
  headerRowOverride?: number;
  /** Additional alias mapping: normalised alias -> canonical subject code. */
  aliases?: Record<string, string>;
  /** Existing assessment config max marks keyed by canonical or normalised code. */
  existingMaxMarks?: Record<string, number>;
  /** Explicit column overrides keyed by 0-based column index. */
  columnOverrides?: Record<number, { role?: SheetColumnRole; code?: string; maxMarks?: number | null }>;
  /** Source workbook file size in bytes (validated against MAX_FILE_BYTES). */
  fileSizeBytes?: number;
}

export interface StageRowPayloadCell {
  code: string;
  value: string;
  max_marks?: number;
}

export interface StageRowPayload {
  row_number: number;
  roll_number: string;
  division_code: string;
  student_name: string;
  specialisation_name: string;
  raw: Record<string, string>;
  sheet_total: number | null;
  sheet_percent: number | null;
  sheet_result: string | null;
  cells: StageRowPayloadCell[];
}

export const DEFAULT_SUBJECT_ALIASES: Readonly<Record<string, string>> = {
  BA: 'BA',
  BAI: 'BA',
  'BA1': 'BA',
  CI: 'CI',
  CII: 'CI',
  'CI1': 'CI',
  'MP&A': 'MP&A',
  MPA: 'MP&A',
  ENG: 'ENG',
  ENGLISH: 'ENG',
  PIEM: 'PIEM',
  PEIM: 'PIEM',
};

/**
 * Matches public.normalize_subject_alias(TEXT) in SQL:
 * - Collapse whitespace/newlines to single spaces
 * - Strip trailing "(40)" / "(40 marks)"
 * - Uppercase
 * - Remove spaces and hyphens (ASCII hyphen, en-dash, em-dash); keep '&'
 */
export function normalizeAliasKey(raw: string): string {
  if (!raw) return '';
  let clean = raw.trim().replace(/[\r\n\t]+/g, ' ');
  clean = clean.replace(/\s*\(\s*\d+(?:\.\d+)?\s*(?:marks?)?\s*\)\s*$/i, '');
  clean = clean.toUpperCase();
  clean = clean.replace(/[\s\-\u2013\u2014]+/g, '');
  return clean;
}

/**
 * Escapes leading characters that trigger formula execution in spreadsheet apps.
 */
export function escapeSpreadsheetCell(value: string | number | null | undefined): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function extractMaxMarksFromText(text: string): {
  cleanLabel: string;
  maxMarks: number | null;
} {
  const collapsed = text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!collapsed) {
    return { cleanLabel: '', maxMarks: null };
  }
  const match = collapsed.match(/\(\s*(\d+(?:\.\d+)?)\s*(?:marks?|m)?\s*\)\s*$/i);
  if (!match) {
    return { cleanLabel: collapsed, maxMarks: null };
  }
  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { cleanLabel: collapsed, maxMarks: null };
  }
  const cleanLabel = collapsed.slice(0, match.index).trim();
  return { cleanLabel, maxMarks: parsed };
}

function cleanHeaderToken(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildAliasMap(extra?: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [k, v] of Object.entries(DEFAULT_SUBJECT_ALIASES)) {
    merged[normalizeAliasKey(k)] = v;
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      const normKey = normalizeAliasKey(k);
      if (normKey && v.trim()) {
        merged[normKey] = v.trim();
      }
    }
  }
  return merged;
}

function isSerialHeader(label: string): boolean {
  const compact = label.toLowerCase().replace(/[^a-z]/g, '');
  return (
    compact === 'sno' ||
    compact === 'sl' ||
    compact === 'slno' ||
    compact === 'srno' ||
    compact === 'serial' ||
    compact === 'serialno' ||
    compact === 'sr'
  );
}

function isRankHeader(label: string): boolean {
  const compact = label.toLowerCase().replace(/[^a-z]/g, '');
  return compact === 'rank' || compact === 'ranking' || compact === 'position';
}

function isRollHeader(label: string): boolean {
  const lower = label.toLowerCase();
  const compact = lower.replace(/[^a-z]/g, '');
  return (
    compact === 'roll' ||
    compact === 'rollno' ||
    compact === 'rollnumber' ||
    compact === 'regno' ||
    compact === 'registerno' ||
    compact === 'usn' ||
    /roll\s*no/.test(lower) ||
    /roll\s*number/.test(lower)
  );
}

function isNameHeader(label: string): boolean {
  const lower = label.toLowerCase();
  const compact = lower.replace(/[^a-z]/g, '');
  return (
    compact === 'name' ||
    compact === 'firstname' ||
    compact === 'studentname' ||
    compact === 'nameofthestudent' ||
    compact === 'candidatename' ||
    compact === 'fullname'
  );
}

function isDivisionHeader(label: string): boolean {
  const compact = label.toLowerCase().replace(/[^a-z]/g, '');
  return compact === 'div' || compact === 'division' || compact === 'section' || compact === 'sec';
}

function isSpecialisationHeader(label: string): boolean {
  const compact = label.toLowerCase().replace(/[^a-z]/g, '');
  return (
    compact === 'specialisation' ||
    compact === 'specialization' ||
    compact === 'spec' ||
    compact === 'electivegroup'
  );
}

function isTotalHeader(label: string): boolean {
  const lower = label.toLowerCase();
  const compact = lower.replace(/[^a-z]/g, '');
  return (
    compact === 'total' ||
    compact === 'totalmarks' ||
    compact === 'grandtotal' ||
    compact === 'marksscored' ||
    compact === 'aggregate' ||
    compact === 'sum'
  );
}

function isPercentageHeader(label: string): boolean {
  const trimmed = label.trim();
  const compact = trimmed.toLowerCase().replace(/[^a-z%]/g, '');
  return (
    trimmed === '%' ||
    compact === '%' ||
    compact === 'pct' ||
    compact === 'percent' ||
    compact === 'percentage' ||
    compact === 'per' ||
    compact === 'percent%' ||
    compact === 'percentage%'
  );
}

function isResultHeader(label: string): boolean {
  const compact = label.toLowerCase().replace(/[^a-z]/g, '');
  return (
    compact === 'result' ||
    compact === 'results' ||
    compact === 'status' ||
    compact === 'passfail' ||
    compact === 'outcome'
  );
}

export function classifyColumn(
  headerText: string,
  aliases?: Record<string, string>
): {
  role: SheetColumnRole;
  code: string;
  canonicalCode: string | null;
  maxMarks: number | null;
  recognised: boolean;
} {
  const { cleanLabel, maxMarks } = extractMaxMarksFromText(headerText);
  const label = cleanHeaderToken(cleanLabel);

  if (!label) {
    return { role: 'subject', code: '', canonicalCode: null, maxMarks, recognised: false };
  }
  if (isSerialHeader(label)) {
    return { role: 'serial', code: label, canonicalCode: null, maxMarks: null, recognised: true };
  }
  if (isRankHeader(label)) {
    return { role: 'rank', code: label, canonicalCode: null, maxMarks: null, recognised: true };
  }
  if (isRollHeader(label)) {
    return { role: 'roll', code: label, canonicalCode: null, maxMarks: null, recognised: true };
  }
  if (isNameHeader(label)) {
    return { role: 'name', code: label, canonicalCode: null, maxMarks: null, recognised: true };
  }
  if (isDivisionHeader(label)) {
    return { role: 'division', code: label, canonicalCode: null, maxMarks: null, recognised: true };
  }
  if (isSpecialisationHeader(label)) {
    return { role: 'specialisation', code: label, canonicalCode: null, maxMarks: null, recognised: true };
  }
  if (isTotalHeader(label)) {
    return { role: 'total', code: label, canonicalCode: null, maxMarks, recognised: true };
  }
  if (isPercentageHeader(label)) {
    return { role: 'percentage', code: label, canonicalCode: null, maxMarks: null, recognised: true };
  }
  if (isResultHeader(label)) {
    return { role: 'result', code: label, canonicalCode: null, maxMarks: null, recognised: true };
  }

  const aliasMap = buildAliasMap(aliases);
  const norm = normalizeAliasKey(label);
  const canonical = aliasMap[norm] ?? null;
  return {
    role: 'subject',
    code: canonical ?? label,
    canonicalCode: canonical,
    maxMarks,
    recognised: canonical !== null,
  };
}

function getTrimmedRow(row: string[] | undefined): string[] {
  if (!row) return [];
  return row.map((cell) => String(cell ?? '').trim());
}

function countNonEmptyCells(row: string[]): number {
  let count = 0;
  for (const c of row) {
    if (c.trim().length > 0) count += 1;
  }
  return count;
}

function isMergedSingleTitleRow(row: string[]): boolean {
  const nonEmpty = row.filter((c) => c.trim().length > 0);
  if (nonEmpty.length === 0) return true;
  if (nonEmpty.length === 1) return true;
  const unique = new Set(nonEmpty.map((c) => c.trim().toLowerCase()));
  return unique.size === 1;
}

export function detectHeaderRow(
  grid: string[][],
  maxScanRows = HEADER_SCAN_LIMIT,
  aliases?: Record<string, string>
): number {
  const limit = Math.min(grid.length, maxScanRows);
  for (let r = 0; r < limit; r += 1) {
    const row = getTrimmedRow(grid[r]);
    if (isMergedSingleTitleRow(row)) continue;
    let recognisedCount = 0;
    const seenNonEmpty = new Set<string>();
    for (const cell of row) {
      const cleaned = cleanHeaderToken(cell);
      if (!cleaned) continue;
      if (seenNonEmpty.has(cleaned.toLowerCase())) continue;
      seenNonEmpty.add(cleaned.toLowerCase());
      const cls = classifyColumn(cleaned, aliases);
      if (cls.recognised) {
        recognisedCount += 1;
      }
    }
    if (recognisedCount >= 3) {
      return r + 1;
    }
  }
  return -1;
}

function parseNumericValue(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function isMaxMarksRow(row: string[], columns: DetectedSheetColumn[]): boolean {
  const nameCol = columns.find((c) => c.role === 'name');
  const rollCol = columns.find((c) => c.role === 'roll');
  const subjectCols = columns.filter((c) => c.role === 'subject');
  if (subjectCols.length === 0) return false;

  const nameVal = nameCol ? (row[nameCol.index] ?? '').trim() : '';
  if (nameVal !== '') return false;

  const rollVal = rollCol ? (row[rollCol.index] ?? '').trim() : '';
  if (rollVal !== '') {
    const rollLower = rollVal.toLowerCase().replace(/[^a-z]/g, '');
    const isLabel =
      rollLower === 'max' ||
      rollLower === 'maxmarks' ||
      rollLower === 'maximum' ||
      rollLower === 'outof' ||
      rollLower === 'marks';
    if (!isLabel) return false;
  }

  let numericSubjects = 0;
  let nonEmptyNonNumeric = 0;
  for (const col of subjectCols) {
    const val = (row[col.index] ?? '').trim();
    if (!val) continue;
    const num = parseNumericValue(val);
    if (num !== null && num > 0) {
      numericSubjects += 1;
    } else {
      nonEmptyNonNumeric += 1;
    }
  }
  return numericSubjects > 0 && nonEmptyNonNumeric === 0;
}

function isRepeatedHeaderRow(
  row: string[],
  columns: DetectedSheetColumn[],
  rollColIndex: number,
  serialColIndex: number,
  divisionColIndex: number,
  nameColIndex: number
): boolean {
  const rollVal = rollColIndex >= 0 ? cleanHeaderToken(row[rollColIndex] ?? '') : '';
  const serialVal = serialColIndex >= 0 ? cleanHeaderToken(row[serialColIndex] ?? '') : '';
  const divVal = divisionColIndex >= 0 ? cleanHeaderToken(row[divisionColIndex] ?? '') : '';
  const nameVal = nameColIndex >= 0 ? cleanHeaderToken(row[nameColIndex] ?? '') : '';

  if (
    (rollVal && (isRollHeader(rollVal) || isSerialHeader(rollVal) || isDivisionHeader(rollVal))) ||
    (serialVal && isSerialHeader(serialVal)) ||
    (divVal && isDivisionHeader(divVal)) ||
    (nameVal && isNameHeader(nameVal))
  ) {
    return true;
  }

  let headerMatches = 0;
  for (const col of columns) {
    const cell = cleanHeaderToken(row[col.index] ?? '');
    if (cell && cell.toLowerCase() === cleanHeaderToken(col.headerText).toLowerCase()) {
      headerMatches += 1;
    }
  }
  return headerMatches >= 3;
}

function startsMappingTable(row: string[]): boolean {
  for (const cell of row) {
    const trimmed = cell.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    return (
      lower.startsWith('specialisation') ||
      lower.startsWith('specialization')
    );
  }
  return false;
}

function parseMappingTable(rows: string[][]): SpecialisationMapping[] {
  const mappings: SpecialisationMapping[] = [];
  if (rows.length === 0) return mappings;

  const startRow = rows[0];
  let specColIdx = startRow.findIndex((c) => {
    const lower = c.trim().toLowerCase();
    return lower.startsWith('specialisation') || lower.startsWith('specialization');
  });
  if (specColIdx < 0) specColIdx = 0;

  for (let i = 1; i < rows.length; i += 1) {
    const row = getTrimmedRow(rows[i]);
    if (countNonEmptyCells(row) === 0) continue;
    const specName = (row[specColIdx] ?? '').trim();
    if (!specName) continue;
    const electives: string[] = [];
    for (let c = specColIdx + 1; c < row.length; c += 1) {
      const val = (row[c] ?? '').trim();
      if (!val || val === '-' || val.toUpperCase() === 'NA' || val.toUpperCase() === 'N/A') {
        continue;
      }
      electives.push(val);
    }
    if (electives.length > 0 || specName.length > 0) {
      mappings.push({ specialisation: specName, electives });
    }
  }
  return mappings;
}

export function parseSubjectCellValue(raw: string): ParsedSubjectCell {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { raw: '', status: 'PENDING', marks: null, warning: true };
  }
  const upper = trimmed.toUpperCase();
  if (upper === 'AB' || upper === 'ABSENT') {
    return { raw: trimmed, status: 'ABSENT', marks: null, warning: false };
  }
  if (upper === 'NE') {
    return { raw: trimmed, status: 'NOT_ELIGIBLE', marks: null, warning: false };
  }
  if (upper === 'MPC') {
    return { raw: trimmed, status: 'MALPRACTICE', marks: null, warning: false };
  }
  const num = parseNumericValue(trimmed);
  if (num !== null) {
    return { raw: trimmed, status: 'PRESENT', marks: num, warning: false };
  }
  return { raw: trimmed, status: 'INVALID', marks: null, warning: false };
}

function parsePercentCell(raw: string): number | null {
  const cleaned = raw.trim().replace(/%$/, '').trim();
  return parseNumericValue(cleaned);
}

export function parseSheetGrid(
  rawGrid: string[][],
  options: ParseSheetGridOptions = {}
): ParsedSheetResult {
  const errors: SheetParseIssue[] = [];
  const warnings: SheetParseIssue[] = [];
  const stats: ParseSheetGridStats = {
    rawRowCount: rawGrid.length,
    skippedTitleOrBlank: 0,
    skippedRepeatedHeaders: 0,
    studentRowCount: 0,
    subjectColumnCount: 0,
  };

  if (options.fileSizeBytes !== undefined && options.fileSizeBytes > MAX_FILE_BYTES) {
    errors.push({
      level: 'error',
      code: 'FILE_TOO_LARGE',
      rowNumber: 0,
      message: `File size exceeds the maximum allowed limit of 5 MB.`,
    });
    return {
      detected: { headerRow: -1, hasMaxMarksRow: false, columns: [], maxMarks: {}, totalMaxMarks: null },
      rows: [],
      errors,
      warnings,
      stats,
    };
  }

  const grid = rawGrid.map((row) => getTrimmedRow(row));
  const aliasMap = buildAliasMap(options.aliases);

  const detectedHeaderRow =
    options.headerRowOverride && options.headerRowOverride >= 1
      ? options.headerRowOverride
      : detectHeaderRow(grid, HEADER_SCAN_LIMIT, options.aliases);

  if (detectedHeaderRow < 1 || detectedHeaderRow > grid.length) {
    errors.push({
      level: 'error',
      code: 'HEADER_NOT_FOUND',
      rowNumber: 0,
      message: `Could not detect a valid header row within the first ${HEADER_SCAN_LIMIT} rows.`,
    });
    return {
      detected: { headerRow: -1, hasMaxMarksRow: false, columns: [], maxMarks: {}, totalMaxMarks: null },
      rows: [],
      errors,
      warnings,
      stats,
    };
  }

  const headerIdx = detectedHeaderRow - 1;
  const headerRow = grid[headerIdx] ?? [];
  stats.skippedTitleOrBlank += headerIdx;

  // Determine widest row length from header downwards to avoid dropping columns
  let colCount = headerRow.length;
  for (let r = headerIdx; r < grid.length; r += 1) {
    if ((grid[r]?.length ?? 0) > colCount) {
      colCount = grid[r].length;
    }
  }

  // Classify non-empty header columns (avoid duplicate identical merged headers outside trailing blanks)
  const columns: DetectedSheetColumn[] = [];
  for (let c = 0; c < colCount; c += 1) {
    const rawHeader = headerRow[c] ?? '';
    const cleaned = cleanHeaderToken(rawHeader);
    if (!cleaned) continue;

    const base = classifyColumn(rawHeader, options.aliases);
    const override = options.columnOverrides?.[c];
    const role: SheetColumnRole = override?.role ?? base.role;
    const code = override?.code?.trim() || base.code;
    const canonicalCode =
      role === 'subject'
        ? aliasMap[normalizeAliasKey(code)] ?? (override?.code ? override.code.trim() : base.canonicalCode)
        : null;
    const maxMarks =
      override?.maxMarks !== undefined ? override.maxMarks : base.maxMarks;

    columns.push({
      index: c,
      headerText: cleaned,
      role,
      code,
      canonicalCode,
      maxMarks,
      maxMarksSource: maxMarks !== null ? 'header' : null,
    });
  }

  const subjectCols = columns.filter((c) => c.role === 'subject');
  stats.subjectColumnCount = subjectCols.length;

  if (subjectCols.length > MAX_SUBJECT_COLUMNS) {
    errors.push({
      level: 'error',
      code: 'TOO_MANY_SUBJECTS',
      rowNumber: detectedHeaderRow,
      message: `Sheet has ${subjectCols.length} subject columns, exceeding the maximum allowed limit of ${MAX_SUBJECT_COLUMNS}.`,
    });
  }

  const rollCol = columns.find((c) => c.role === 'roll');
  const nameCol = columns.find((c) => c.role === 'name');
  const serialCol = columns.find((c) => c.role === 'serial');
  const divisionCol = columns.find((c) => c.role === 'division');
  const specCol = columns.find((c) => c.role === 'specialisation');
  const totalCol = columns.find((c) => c.role === 'total');
  const pctCol = columns.find((c) => c.role === 'percentage');
  const resultCol = columns.find((c) => c.role === 'result');

  if (!rollCol) {
    errors.push({
      level: 'error',
      code: 'MISSING_ROLL_COLUMN',
      rowNumber: detectedHeaderRow,
      message: 'Header row must include a Roll No column.',
    });
  }
  if (!nameCol) {
    errors.push({
      level: 'error',
      code: 'MISSING_NAME_COLUMN',
      rowNumber: detectedHeaderRow,
      message: 'Header row must include a Student Name column.',
    });
  }
  if (subjectCols.length === 0) {
    errors.push({
      level: 'error',
      code: 'MISSING_SUBJECT_COLUMNS',
      rowNumber: detectedHeaderRow,
      message: 'Header row must include at least one subject column.',
    });
  }

  // Optional max-marks row directly below header
  let dataStartIdx = headerIdx + 1;
  let hasMaxMarksRow = false;
  if (dataStartIdx < grid.length && isMaxMarksRow(grid[dataStartIdx], columns)) {
    hasMaxMarksRow = true;
    const mmRow = grid[dataStartIdx];
    for (const col of subjectCols) {
      const rowMax = parseNumericValue(mmRow[col.index] ?? '');
      if (rowMax !== null && rowMax > 0) {
        if (col.maxMarks !== null && col.maxMarks !== rowMax) {
          errors.push({
            level: 'error',
            code: 'MAX_MARKS_CONFLICT',
            rowNumber: dataStartIdx + 1,
            column: col.code,
            message: `Max marks mismatch for ${col.code}: header specifies ${col.maxMarks}, max-marks row specifies ${rowMax}.`,
          });
        } else if (col.maxMarks === null) {
          col.maxMarks = rowMax;
          col.maxMarksSource = 'row';
        }
      }
    }
    if (totalCol) {
      const rowTotalMax = parseNumericValue(mmRow[totalCol.index] ?? '');
      if (rowTotalMax !== null && rowTotalMax > 0) {
        if (totalCol.maxMarks !== null && totalCol.maxMarks !== rowTotalMax) {
          errors.push({
            level: 'error',
            code: 'TOTAL_MAX_MARKS_CONFLICT',
            rowNumber: dataStartIdx + 1,
            column: totalCol.code,
            message: `Total max marks mismatch: header specifies ${totalCol.maxMarks}, max-marks row specifies ${rowTotalMax}.`,
          });
        } else if (totalCol.maxMarks === null) {
          totalCol.maxMarks = rowTotalMax;
          totalCol.maxMarksSource = 'row';
        }
      }
    }
    dataStartIdx += 1;
  }

  // Cross-check against existing assessment configs if provided
  const normalizedConfigs: Record<string, number> = {};
  if (options.existingMaxMarks) {
    for (const [k, v] of Object.entries(options.existingMaxMarks)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        normalizedConfigs[normalizeAliasKey(k)] = v;
      }
    }
  }

  const maxMarksMap: Record<string, number> = {};
  for (const col of subjectCols) {
    const keyNorm = normalizeAliasKey(col.canonicalCode ?? col.code);
    const configMax = normalizedConfigs[keyNorm];
    if (configMax !== undefined) {
      if (col.maxMarks !== null && col.maxMarks !== configMax) {
        errors.push({
          level: 'error',
          code: 'MAX_MARKS_CONFIG_CONFLICT',
          rowNumber: detectedHeaderRow,
          column: col.code,
          message: `Max marks mismatch for ${col.code}: sheet specifies ${col.maxMarks}, existing config specifies ${configMax}.`,
        });
      } else if (col.maxMarks === null) {
        col.maxMarks = configMax;
        col.maxMarksSource = 'config';
      }
    }
    if (col.maxMarks !== null) {
      maxMarksMap[col.code] = col.maxMarks;
    }
  }

  // Parse student rows until optional trailing Specialisation mapping table
  const parsedRows: ParsedSheetRow[] = [];
  let mappingTable: SpecialisationMapping[] | undefined;

  for (let r = dataStartIdx; r < grid.length; r += 1) {
    const row = grid[r];
    if (countNonEmptyCells(row) === 0) {
      stats.skippedTitleOrBlank += 1;
      continue;
    }

    if (startsMappingTable(row)) {
      mappingTable = parseMappingTable(grid.slice(r));
      break;
    }

    if (isMergedSingleTitleRow(row)) {
      stats.skippedTitleOrBlank += 1;
      continue;
    }

    if (
      isRepeatedHeaderRow(
        row,
        columns,
        rollCol?.index ?? -1,
        serialCol?.index ?? -1,
        divisionCol?.index ?? -1,
        nameCol?.index ?? -1
      )
    ) {
      stats.skippedRepeatedHeaders += 1;
      continue;
    }

    const roll = rollCol ? (row[rollCol.index] ?? '').trim() : '';
    const name = nameCol ? (row[nameCol.index] ?? '').trim() : '';
    const division = divisionCol ? (row[divisionCol.index] ?? '').trim() : '';
    const specialisation = specCol ? (row[specCol.index] ?? '').trim() : '';

    // Skip footer summary rows (no roll and no name)
    if (!roll && !name) {
      stats.skippedTitleOrBlank += 1;
      continue;
    }

    if (parsedRows.length >= MAX_STUDENT_ROWS) {
      errors.push({
        level: 'error',
        code: 'TOO_MANY_ROWS',
        rowNumber: r + 1,
        message: `Sheet exceeds the maximum allowed limit of ${MAX_STUDENT_ROWS} student rows.`,
      });
      break;
    }

    const subjects: Record<string, ParsedSubjectCell> = {};
    for (const col of subjectCols) {
      const rawVal = row[col.index] ?? '';
      const cell = parseSubjectCellValue(rawVal);
      subjects[col.code] = cell;

      if (cell.status === 'PENDING') {
        warnings.push({
          level: 'warning',
          code: 'BLANK_CELL',
          rowNumber: r + 1,
          column: col.code,
          message: `Row ${r + 1}, column ${col.code}: blank mark cell recorded as PENDING (not 0).`,
        });
      } else if (cell.status === 'INVALID') {
        errors.push({
          level: 'error',
          code: 'INVALID_CELL_VALUE',
          rowNumber: r + 1,
          column: col.code,
          message: `Row ${r + 1}, column ${col.code}: unrecognised value "${cell.raw}". Expected a number, AB, NE, or MPC.`,
        });
      } else if (cell.status === 'PRESENT' && cell.marks !== null && col.maxMarks !== null && cell.marks > col.maxMarks) {
        errors.push({
          level: 'error',
          code: 'MARKS_EXCEED_MAX',
          rowNumber: r + 1,
          column: col.code,
          message: `Row ${r + 1}, column ${col.code}: marks ${cell.marks} exceed maximum ${col.maxMarks}.`,
        });
      } else if (cell.status === 'PRESENT' && cell.marks !== null && cell.marks < 0) {
        errors.push({
          level: 'error',
          code: 'NEGATIVE_MARKS',
          rowNumber: r + 1,
          column: col.code,
          message: `Row ${r + 1}, column ${col.code}: marks cannot be negative (${cell.marks}).`,
        });
      }
    }

    const sheetTotal = totalCol ? parseNumericValue(row[totalCol.index] ?? '') : null;
    const sheetPercent = pctCol ? parsePercentCell(row[pctCol.index] ?? '') : null;
    const rawRes = resultCol ? (row[resultCol.index] ?? '').trim() : '';
    const sheetResult = rawRes ? rawRes.toUpperCase() : null;

    parsedRows.push({
      rowNumber: r + 1,
      roll,
      name,
      division,
      specialisation,
      subjects,
      sheetTotal,
      sheetPercent,
      sheetResult,
    });
  }

  stats.studentRowCount = parsedRows.length;

  return {
    detected: {
      headerRow: detectedHeaderRow,
      hasMaxMarksRow,
      columns,
      maxMarks: maxMarksMap,
      totalMaxMarks: totalCol?.maxMarks ?? null,
    },
    rows: parsedRows,
    ...(mappingTable && mappingTable.length > 0 ? { mappingTable } : {}),
    errors,
    warnings,
    stats,
  };
}

/**
 * Converts parsed rows into the exact JSON payload expected by public.stage_marks_import().
 */
export function toStageRowPayloads(parsed: ParsedSheetResult): StageRowPayload[] {
  const subjectCols = parsed.detected.columns.filter((c) => c.role === 'subject');
  return parsed.rows.map((row) => {
    const rawRecord: Record<string, string> = {
      roll_number: row.roll,
      student_name: row.name,
      division_code: row.division,
      specialisation_name: row.specialisation,
    };

    const cells: StageRowPayloadCell[] = subjectCols.map((col) => {
      const cell = row.subjects[col.code] ?? { raw: '', status: 'PENDING', marks: null, warning: true };
      const value =
        cell.status === 'PENDING'
          ? ''
          : cell.status === 'ABSENT'
            ? 'AB'
            : cell.status === 'NOT_ELIGIBLE'
              ? 'NE'
              : cell.status === 'MALPRACTICE'
                ? 'MPC'
                : cell.status === 'PRESENT' && cell.marks !== null
                  ? String(cell.marks)
                  : cell.raw;
      rawRecord[col.code] = cell.raw;
      const item: StageRowPayloadCell = { code: col.code, value };
      if (col.maxMarks !== null) {
        item.max_marks = col.maxMarks;
      }
      return item;
    });

    return {
      row_number: row.rowNumber,
      roll_number: row.roll,
      division_code: row.division,
      student_name: row.name,
      specialisation_name: row.specialisation,
      raw: rawRecord,
      sheet_total: row.sheetTotal,
      sheet_percent: row.sheetPercent,
      sheet_result: row.sheetResult,
      cells,
    };
  });
}
