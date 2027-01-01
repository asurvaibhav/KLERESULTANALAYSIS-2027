import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  normalizeAliasKey,
  parseSheetGrid,
  type DetectedSheetColumn,
  type ParsedCellStatus,
  type ParsedSheetResult,
  type ParsedSheetRow,
  type SpecialisationMapping,
} from '../src/lib/sheetImport/parser.ts';
import { readWorkbookBufferToGrid } from '../src/lib/sheetImport/workbook.ts';

export interface DryRunCliOptions {
  filePath: string;
  maxMarks: Record<string, number>;
  passPercent: number;
  semester?: string;
  sheetName?: string;
  headerRowOverride?: number;
  debugRow?: number;
  allowAnyPath: boolean;
  showHelp: boolean;
}

export type CalculatedSubjectStatus =
  | 'PASS'
  | 'FAIL'
  | 'ABSENT'
  | 'NOT_ELIGIBLE'
  | 'MALPRACTICE'
  | 'PENDING';

export type CalculatedOverallResult = 'PASS' | 'FAIL' | 'INCOMPLETE';

export interface EvaluatedSubject {
  code: string;
  maxMarks: number | null;
  passingMarks: number | null;
  parseStatus: ParsedCellStatus;
  calcStatus: CalculatedSubjectStatus;
  marks: number | null;
}

export interface EvaluatedRow {
  rowNumber: number;
  division: string;
  specialisation: string;
  subjects: EvaluatedSubject[];
  totalObtained: number;
  totalMax: number;
  percentage: number | null;
  overallResult: CalculatedOverallResult;
  appeared: boolean;
  sheetTotal: number | null;
  sheetResult: string | null;
  totalDiff: number | null;
  resultMismatch: boolean;
}

export interface HistogramBucket {
  label: string;
  count: number;
}

export interface DebugRowSummary {
  rowNumber: number;
  maskedName: '[MASKED]';
  maskedRoll: '[MASKED]';
  division: string;
  specialisation: string;
  subjects: {
    code: string;
    displayValue: string;
    maxMarks: number | null;
    passingMarks: number | null;
    status: CalculatedSubjectStatus;
  }[];
  totalObtained: number;
  totalMax: number;
  percentage: number | null;
  overallResult: CalculatedOverallResult;
  sheetTotal: number | null;
  sheetResult: string | null;
}

export interface DryRunReport {
  sheetName?: string;
  semester?: string;
  passPercent: number;
  headerRow: number;
  hasMaxMarksRow: boolean;
  columns: {
    index: number;
    role: string;
    code: string;
    canonicalCode: string | null;
    maxMarks: number | null;
    maxMarksSource: string | null;
  }[];
  studentRowCount: number;
  skippedRepeatedHeaders: number;
  skippedTitleOrBlank: number;
  subjects: {
    code: string;
    canonicalCode: string | null;
    maxMarks: number | null;
    passingMarks: number | null;
    maxMarksSource: string | null;
  }[];
  missingMaxMarksSubjects: string[];
  cellCounts: {
    present: number;
    absent: number;
    notEligible: number;
    malpractice: number;
    pending: number;
    invalid: number;
  };
  resultCounts: {
    enrolled: number;
    appeared: number;
    pass: number;
    fail: number;
    incomplete: number;
    fullyAbsent: number;
    fullyNotEligible: number;
  };
  passPercentOfAppeared: number | null;
  passPercentOfEnrolled: number | null;
  reconciliation: {
    rowsWithSheetTotal: number;
    totalDiffCount: number;
    maxAbsTotalDiff: number | null;
    totalDiffHistogram: HistogramBucket[];
    rowsWithSheetResult: number;
    resultDiffCount: number;
  };
  issueCountsByCode: {
    errors: Record<string, number>;
    warnings: Record<string, number>;
    totalErrors: number;
    totalWarnings: number;
  };
  isSemVLayout: boolean;
  specialisationCounts: Record<string, number>;
  mappingTable: SpecialisationMapping[];
  debugRowSummary: DebugRowSummary | null;
  debugRowNotFound?: number;
}

const USAGE_TEXT = [
  'Usage:',
  '  npm run import:dry-run -- <file.xlsx> [options]',
  '',
  'Options:',
  '  --max "FM=40,PIEM=40,HRM=40,QT=20,ENG=20"  Expected max marks per subject',
  '  --pass-percent <number>                   Passing percentage per subject (default: 50)',
  '  --semester <label>                        Semester label (e.g., I, III, V)',
  '  --sheet <name>                            Worksheet name (default: first sheet)',
  '  --header-row <n>                          Override 1-based header row index',
  '  --debug-row <n>                           Print one row with name and roll masked',
  '  --allow-any-path                          Allow files outside samples/private/',
  '  --help                                    Show this help text',
].join('\n');

const FLOAT_EPSILON = 1e-6;

/**
 * Matches public.calc_default_passing_marks(NUMERIC, NUMERIC) in SQL:
 * ceil((max_marks * pass_percent / 100) * 2) / 2
 */
export function calcDefaultPassingMarks(
  maxMarks: number | null,
  passPercent: number
): number | null {
  if (maxMarks === null || !Number.isFinite(maxMarks) || maxMarks <= 0) {
    return null;
  }
  const effectivePass = Number.isFinite(passPercent) ? passPercent : 50;
  return Math.ceil(((maxMarks * effectivePass) / 100) * 2) / 2;
}

/**
 * Matches public.calc_overall_result(TEXT[]) in SQL.
 */
export function calcOverallResult(
  statuses: CalculatedSubjectStatus[]
): CalculatedOverallResult {
  if (statuses.length === 0) {
    return 'INCOMPLETE';
  }
  let hasPending = false;
  let hasFail = false;
  let hasPass = false;

  for (const status of statuses) {
    switch (status) {
      case 'PENDING':
        hasPending = true;
        break;
      case 'FAIL':
      case 'ABSENT':
      case 'NOT_ELIGIBLE':
      case 'MALPRACTICE':
        hasFail = true;
        break;
      case 'PASS':
        hasPass = true;
        break;
    }
  }

  if (hasPending) return 'INCOMPLETE';
  if (hasFail) return 'FAIL';
  if (hasPass) return 'PASS';
  return 'INCOMPLETE';
}

export function parseMaxMarksArg(raw: string): Record<string, number> {
  const result: Record<string, number> = {};
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0 || eqIdx === part.length - 1) {
      throw new Error(
        `Invalid --max entry "${part}". Expected format CODE=NUMBER (e.g. FM=40).`
      );
    }
    const code = part.slice(0, eqIdx).trim();
    const numStr = part.slice(eqIdx + 1).trim();
    const val = Number(numStr);
    if (!code || !Number.isFinite(val) || val <= 0) {
      throw new Error(
        `Invalid --max value for "${code}". Expected a positive number.`
      );
    }
    result[code] = val;
  }
  return result;
}

function takeFlagValue(argv: string[], idx: number, flagName: string): {
  value: string;
  nextIdx: number;
} {
  const current = argv[idx];
  const eqIdx = current.indexOf('=');
  if (eqIdx !== -1) {
    const val = current.slice(eqIdx + 1);
    if (!val) {
      throw new Error(`Missing value for ${flagName}.`);
    }
    return { value: val, nextIdx: idx };
  }
  const next = argv[idx + 1];
  if (next === undefined) {
    throw new Error(`Missing value for ${flagName}.`);
  }
  return { value: next, nextIdx: idx + 1 };
}

export function parseCliArgs(argv: string[]): DryRunCliOptions {
  let filePath = '';
  const maxMarks: Record<string, number> = {};
  let passPercent = 50;
  let semester: string | undefined;
  let sheetName: string | undefined;
  let headerRowOverride: number | undefined;
  let debugRow: number | undefined;
  let allowAnyPath = false;
  let showHelp = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      showHelp = true;
      continue;
    }
    if (arg === '--allow-any-path') {
      allowAnyPath = true;
      continue;
    }
    if (arg === '--max' || arg.startsWith('--max=')) {
      const { value, nextIdx } = takeFlagValue(argv, i, '--max');
      Object.assign(maxMarks, parseMaxMarksArg(value));
      i = nextIdx;
      continue;
    }
    if (arg === '--pass-percent' || arg.startsWith('--pass-percent=')) {
      const { value, nextIdx } = takeFlagValue(argv, i, '--pass-percent');
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100) {
        throw new Error('--pass-percent must be a number greater than 0 and at most 100.');
      }
      passPercent = parsed;
      i = nextIdx;
      continue;
    }
    if (arg === '--semester' || arg.startsWith('--semester=')) {
      const { value, nextIdx } = takeFlagValue(argv, i, '--semester');
      semester = value.trim();
      i = nextIdx;
      continue;
    }
    if (arg === '--sheet' || arg.startsWith('--sheet=')) {
      const { value, nextIdx } = takeFlagValue(argv, i, '--sheet');
      sheetName = value;
      i = nextIdx;
      continue;
    }
    if (arg === '--header-row' || arg.startsWith('--header-row=')) {
      const { value, nextIdx } = takeFlagValue(argv, i, '--header-row');
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error('--header-row must be a positive integer.');
      }
      headerRowOverride = parsed;
      i = nextIdx;
      continue;
    }
    if (arg === '--debug-row' || arg.startsWith('--debug-row=')) {
      const { value, nextIdx } = takeFlagValue(argv, i, '--debug-row');
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error('--debug-row must be a positive integer.');
      }
      debugRow = parsed;
      i = nextIdx;
      continue;
    }
    if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    }
    if (!filePath) {
      filePath = arg;
    } else {
      throw new Error(`Unexpected extra positional argument: ${arg}`);
    }
  }

  return {
    filePath,
    maxMarks,
    passPercent,
    semester,
    sheetName,
    headerRowOverride,
    debugRow,
    allowAnyPath,
    showHelp,
  };
}

function isPathInsideDir(targetPath: string, dirPath: string): boolean {
  const rel = path.relative(dirPath, targetPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function isGitTracked(repoRoot: string, targetPath: string): boolean {
  const rel = path.relative(repoRoot, targetPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return false;
  }
  const posixRel = rel.split(path.sep).join('/');
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', '--', posixRel], {
      cwd: repoRoot,
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    return true;
  } catch {
    return false;
  }
}

export function validateInputPath(
  inputPath: string,
  options: { allowAnyPath: boolean; repoRoot?: string }
): { resolvedPath: string; relativeToRepo: string | null } {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const resolvedInput = path.resolve(repoRoot, inputPath);

  if (!existsSync(resolvedInput)) {
    throw new Error('Input file does not exist.');
  }
  const stat = statSync(resolvedInput);
  if (!stat.isFile()) {
    throw new Error('Input path is not a regular file.');
  }

  const realInput = realpathSync(resolvedInput);
  const realRepoRoot = realpathSync(repoRoot);
  const privateDir = path.join(realRepoRoot, 'samples', 'private');

  if (!options.allowAnyPath && !isPathInsideDir(realInput, privateDir)) {
    throw new Error(
      'Refused: file is outside samples/private/. Move it into samples/private/ or pass --allow-any-path.'
    );
  }

  if (isGitTracked(realRepoRoot, realInput) || isGitTracked(realRepoRoot, resolvedInput)) {
    throw new Error(
      'Refused: file is tracked by git. Never run the dry-run tool on tracked files.'
    );
  }

  const relativeToRepo = isPathInsideDir(realInput, realRepoRoot)
    ? path.relative(realRepoRoot, realInput).split(path.sep).join('/')
    : null;

  return { resolvedPath: realInput, relativeToRepo };
}

function roundClean(num: number): number {
  return Number(num.toFixed(6));
}

function buildTotalDiffHistogram(diffs: number[]): HistogramBucket[] {
  const definitions: { label: string; match: (d: number) => boolean }[] = [
    { label: '< -5', match: (d) => d < -5 },
    { label: '-5 to < -1', match: (d) => d >= -5 && d < -1 },
    { label: '-1 to < -0.5', match: (d) => d >= -1 && d < -0.5 },
    { label: '-0.5 to < 0', match: (d) => d >= -0.5 && d < 0 },
    { label: '> 0 to +0.5', match: (d) => d > 0 && d <= 0.5 },
    { label: '> +0.5 to +1', match: (d) => d > 0.5 && d <= 1 },
    { label: '> +1 to +5', match: (d) => d > 1 && d <= 5 },
    { label: '> +5', match: (d) => d > 5 },
  ];

  const buckets: HistogramBucket[] = [];
  for (const def of definitions) {
    let count = 0;
    for (const d of diffs) {
      if (def.match(d)) {
        count += 1;
      }
    }
    if (count > 0) {
      buckets.push({ label: def.label, count });
    }
  }
  return buckets;
}

function resolveSubjectMax(
  col: DetectedSheetColumn,
  maxMarksMap: Record<string, number>
): number | null {
  if (col.maxMarks !== null && Number.isFinite(col.maxMarks) && col.maxMarks > 0) {
    return col.maxMarks;
  }
  const direct = maxMarksMap[col.code];
  if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) {
    return direct;
  }
  const targetNorm = normalizeAliasKey(col.canonicalCode ?? col.code);
  for (const [k, v] of Object.entries(maxMarksMap)) {
    if (normalizeAliasKey(k) === targetNorm && Number.isFinite(v) && v > 0) {
      return v;
    }
  }
  return null;
}

function evaluateRow(
  row: ParsedSheetRow,
  subjectCols: DetectedSheetColumn[],
  maxMarksMap: Record<string, number>,
  passPercent: number
): EvaluatedRow {
  const subjects: EvaluatedSubject[] = [];
  let totalObtained = 0;
  let totalMax = 0;
  let hasAnyNumeric = false;

  for (const col of subjectCols) {
    const cell = row.subjects[col.code] ?? {
      raw: '',
      status: 'PENDING' as ParsedCellStatus,
      marks: null,
      warning: true,
    };
    const maxMarks = resolveSubjectMax(col, maxMarksMap);
    const passingMarks = calcDefaultPassingMarks(maxMarks, passPercent);
    if (maxMarks !== null) {
      totalMax += maxMarks;
    }

    let calcStatus: CalculatedSubjectStatus;
    if (cell.status === 'ABSENT') {
      calcStatus = 'ABSENT';
    } else if (cell.status === 'NOT_ELIGIBLE') {
      calcStatus = 'NOT_ELIGIBLE';
    } else if (cell.status === 'MALPRACTICE') {
      calcStatus = 'MALPRACTICE';
    } else if (cell.status === 'PRESENT' && cell.marks !== null) {
      hasAnyNumeric = true;
      totalObtained += cell.marks;
      if (passingMarks === null) {
        calcStatus = 'PENDING';
      } else {
        calcStatus = cell.marks >= passingMarks ? 'PASS' : 'FAIL';
      }
    } else {
      calcStatus = 'PENDING';
    }

    subjects.push({
      code: col.code,
      maxMarks,
      passingMarks,
      parseStatus: cell.status,
      calcStatus,
      marks: cell.status === 'PRESENT' ? cell.marks : null,
    });
  }

  const roundedTotalObtained = roundClean(totalObtained);
  const roundedTotalMax = roundClean(totalMax);
  const percentage =
    roundedTotalMax > 0 ? (roundedTotalObtained / roundedTotalMax) * 100 : null;
  const overallResult = calcOverallResult(subjects.map((s) => s.calcStatus));

  const totalDiff =
    row.sheetTotal !== null
      ? roundClean(row.sheetTotal - roundedTotalObtained)
      : null;

  const resultMismatch =
    row.sheetResult !== null &&
    row.sheetResult.trim().toUpperCase() !== overallResult;

  return {
    rowNumber: row.rowNumber,
    division: row.division,
    specialisation: row.specialisation,
    subjects,
    totalObtained: roundedTotalObtained,
    totalMax: roundedTotalMax,
    percentage,
    overallResult,
    appeared: hasAnyNumeric,
    sheetTotal: row.sheetTotal,
    sheetResult: row.sheetResult,
    totalDiff,
    resultMismatch,
  };
}

function buildDebugRowSummary(evaluated: EvaluatedRow): DebugRowSummary {
  return {
    rowNumber: evaluated.rowNumber,
    maskedName: '[MASKED]',
    maskedRoll: '[MASKED]',
    division: evaluated.division,
    specialisation: evaluated.specialisation,
    subjects: evaluated.subjects.map((sub) => {
      let displayValue: string;
      if (sub.parseStatus === 'PRESENT' && sub.marks !== null) {
        displayValue = String(sub.marks);
      } else if (sub.parseStatus === 'ABSENT') {
        displayValue = 'AB';
      } else if (sub.parseStatus === 'NOT_ELIGIBLE') {
        displayValue = 'NE';
      } else if (sub.parseStatus === 'MALPRACTICE') {
        displayValue = 'MPC';
      } else if (sub.parseStatus === 'INVALID') {
        displayValue = '[INVALID]';
      } else {
        displayValue = 'PENDING';
      }
      return {
        code: sub.code,
        displayValue,
        maxMarks: sub.maxMarks,
        passingMarks: sub.passingMarks,
        status: sub.calcStatus,
      };
    }),
    totalObtained: evaluated.totalObtained,
    totalMax: evaluated.totalMax,
    percentage: evaluated.percentage,
    overallResult: evaluated.overallResult,
    sheetTotal: evaluated.sheetTotal,
    sheetResult: evaluated.sheetResult,
  };
}

export function buildDryRunReport(
  parsed: ParsedSheetResult,
  options: {
    passPercent: number;
    semester?: string;
    debugRow?: number;
    sheetName?: string;
  }
): DryRunReport {
  const subjectCols = parsed.detected.columns.filter((c) => c.role === 'subject');
  const maxMarksMap = parsed.detected.maxMarks;

  const missingMaxMarksSubjects: string[] = [];
  const subjectsSummary = subjectCols.map((col) => {
    const resolvedMax = resolveSubjectMax(col, maxMarksMap);
    if (resolvedMax === null) {
      missingMaxMarksSubjects.push(col.code);
    }
    return {
      code: col.code,
      canonicalCode: col.canonicalCode,
      maxMarks: resolvedMax,
      passingMarks: calcDefaultPassingMarks(resolvedMax, options.passPercent),
      maxMarksSource: col.maxMarksSource,
    };
  });

  const cellCounts = {
    present: 0,
    absent: 0,
    notEligible: 0,
    malpractice: 0,
    pending: 0,
    invalid: 0,
  };

  const resultCounts = {
    enrolled: 0,
    appeared: 0,
    pass: 0,
    fail: 0,
    incomplete: 0,
    fullyAbsent: 0,
    fullyNotEligible: 0,
  };

  const specialisationCounts: Record<string, number> = {};
  const totalDiffs: number[] = [];
  let rowsWithSheetTotal = 0;
  let rowsWithSheetResult = 0;
  let resultDiffCount = 0;
  let maxAbsTotalDiff: number | null = null;

  const evaluatedRows: EvaluatedRow[] = [];

  for (const row of parsed.rows) {
    const evaluated = evaluateRow(row, subjectCols, maxMarksMap, options.passPercent);
    evaluatedRows.push(evaluated);
    resultCounts.enrolled += 1;
    if (evaluated.appeared) resultCounts.appeared += 1;
    if (evaluated.overallResult === 'PASS') resultCounts.pass += 1;
    else if (evaluated.overallResult === 'FAIL') resultCounts.fail += 1;
    else resultCounts.incomplete += 1;

    let rowAbsent = 0;
    let rowNotEligible = 0;
    for (const sub of evaluated.subjects) {
      if (sub.parseStatus === 'PRESENT') cellCounts.present += 1;
      else if (sub.parseStatus === 'ABSENT') {
        cellCounts.absent += 1;
        rowAbsent += 1;
      } else if (sub.parseStatus === 'NOT_ELIGIBLE') {
        cellCounts.notEligible += 1;
        rowNotEligible += 1;
      } else if (sub.parseStatus === 'MALPRACTICE') cellCounts.malpractice += 1;
      else if (sub.parseStatus === 'INVALID') cellCounts.invalid += 1;
      else cellCounts.pending += 1;
    }

    if (evaluated.subjects.length > 0 && rowAbsent === evaluated.subjects.length) {
      resultCounts.fullyAbsent += 1;
    }
    if (evaluated.subjects.length > 0 && rowNotEligible === evaluated.subjects.length) {
      resultCounts.fullyNotEligible += 1;
    }

    if (evaluated.sheetTotal !== null) {
      rowsWithSheetTotal += 1;
      if (evaluated.totalDiff !== null && Math.abs(evaluated.totalDiff) > FLOAT_EPSILON) {
        totalDiffs.push(evaluated.totalDiff);
        const absDiff = Math.abs(evaluated.totalDiff);
        if (maxAbsTotalDiff === null || absDiff > maxAbsTotalDiff) {
          maxAbsTotalDiff = absDiff;
        }
      }
    }

    if (evaluated.sheetResult !== null) {
      rowsWithSheetResult += 1;
      if (evaluated.resultMismatch) {
        resultDiffCount += 1;
      }
    }

    if (evaluated.specialisation) {
      const key = evaluated.specialisation.trim();
      specialisationCounts[key] = (specialisationCounts[key] ?? 0) + 1;
    }
  }

  const errorCounts: Record<string, number> = {};
  for (const err of parsed.errors) {
    errorCounts[err.code] = (errorCounts[err.code] ?? 0) + 1;
  }
  const warningCounts: Record<string, number> = {};
  for (const warn of parsed.warnings) {
    warningCounts[warn.code] = (warningCounts[warn.code] ?? 0) + 1;
  }

  const semUpper = (options.semester ?? '').trim().toUpperCase();
  const hasSpecColumn = parsed.detected.columns.some((c) => c.role === 'specialisation');
  const mappingTable = parsed.mappingTable ?? [];
  const isSemVLayout =
    semUpper === 'V' ||
    semUpper === '5' ||
    hasSpecColumn ||
    mappingTable.length > 0 ||
    Object.keys(specialisationCounts).length > 0;

  let debugRowSummary: DebugRowSummary | null = null;
  let debugRowNotFound: number | undefined;
  if (options.debugRow !== undefined) {
    const matched =
      evaluatedRows.find((r) => r.rowNumber === options.debugRow) ??
      evaluatedRows[options.debugRow - 1];
    if (matched) {
      debugRowSummary = buildDebugRowSummary(matched);
    } else {
      debugRowNotFound = options.debugRow;
    }
  }

  const passPercentOfAppeared =
    resultCounts.appeared > 0
      ? (resultCounts.pass / resultCounts.appeared) * 100
      : null;
  const passPercentOfEnrolled =
    resultCounts.enrolled > 0
      ? (resultCounts.pass / resultCounts.enrolled) * 100
      : null;

  return {
    sheetName: options.sheetName,
    semester: options.semester,
    passPercent: options.passPercent,
    headerRow: parsed.detected.headerRow,
    hasMaxMarksRow: parsed.detected.hasMaxMarksRow,
    columns: parsed.detected.columns.map((c) => ({
      index: c.index,
      role: c.role,
      code: c.code,
      canonicalCode: c.canonicalCode,
      maxMarks: resolveSubjectMax(c, maxMarksMap),
      maxMarksSource: c.maxMarksSource,
    })),
    studentRowCount: parsed.stats.studentRowCount,
    skippedRepeatedHeaders: parsed.stats.skippedRepeatedHeaders,
    skippedTitleOrBlank: parsed.stats.skippedTitleOrBlank,
    subjects: subjectsSummary,
    missingMaxMarksSubjects,
    cellCounts,
    resultCounts,
    passPercentOfAppeared,
    passPercentOfEnrolled,
    reconciliation: {
      rowsWithSheetTotal,
      totalDiffCount: totalDiffs.length,
      maxAbsTotalDiff: maxAbsTotalDiff !== null ? roundClean(maxAbsTotalDiff) : null,
      totalDiffHistogram: buildTotalDiffHistogram(totalDiffs),
      rowsWithSheetResult,
      resultDiffCount,
    },
    issueCountsByCode: {
      errors: errorCounts,
      warnings: warningCounts,
      totalErrors: parsed.errors.length,
      totalWarnings: parsed.warnings.length,
    },
    isSemVLayout,
    specialisationCounts,
    mappingTable,
    debugRowSummary,
    debugRowNotFound,
  };
}

function formatPercent(val: number | null, decimals = 2): string {
  if (val === null || !Number.isFinite(val)) return 'N/A';
  return `${val.toFixed(decimals)}%`;
}

export function formatDryRunReport(report: DryRunReport): string {
  const lines: string[] = [];
  lines.push('IMPORT DRY-RUN SUMMARY (LOCAL, NO DATABASE, NO NETWORK)');
  lines.push('-------------------------------------------------------');
  if (report.sheetName) {
    lines.push(`Sheet: ${report.sheetName}`);
  }
  if (report.semester) {
    lines.push(`Semester: ${report.semester}`);
  }
  lines.push(`Pass percent rule: ${report.passPercent}% per subject`);
  lines.push(
    `Detected header row: ${report.headerRow >= 1 ? report.headerRow : 'NOT FOUND'}${
      report.hasMaxMarksRow ? ' (max-marks sub-row detected)' : ''
    }`
  );

  lines.push('');
  lines.push('Column mapping:');
  if (report.columns.length === 0) {
    lines.push('  (none)');
  } else {
    for (const col of report.columns) {
      const canonical =
        col.canonicalCode && col.canonicalCode !== col.code
          ? ` -> ${col.canonicalCode}`
          : '';
      const maxPart =
        col.role === 'subject'
          ? ` [max: ${col.maxMarks !== null ? col.maxMarks : 'UNKNOWN'}${
              col.maxMarksSource ? `, source: ${col.maxMarksSource}` : ''
            }]`
          : '';
      lines.push(`  col ${col.index + 1}: ${col.role} (${col.code}${canonical})${maxPart}`);
    }
  }

  lines.push('');
  lines.push('Rows:');
  lines.push(`  Student rows parsed: ${report.studentRowCount}`);
  lines.push(`  Repeated header rows skipped: ${report.skippedRepeatedHeaders}`);
  lines.push(`  Title/blank/footer rows skipped: ${report.skippedTitleOrBlank}`);

  lines.push('');
  lines.push('Subjects found:');
  if (report.subjects.length === 0) {
    lines.push('  (none)');
  } else {
    for (const sub of report.subjects) {
      const maxText = sub.maxMarks !== null ? String(sub.maxMarks) : 'MISSING';
      const passText = sub.passingMarks !== null ? String(sub.passingMarks) : 'MISSING';
      lines.push(`  ${sub.code}: max=${maxText}, pass=${passText}`);
    }
  }
  if (report.missingMaxMarksSubjects.length > 0) {
    lines.push(
      `  Warning: missing max marks for ${report.missingMaxMarksSubjects.join(', ')} (pass/fail computed as INCOMPLETE until provided via --max).`
    );
  }

  lines.push('');
  lines.push('Cell status counts:');
  lines.push(`  Numeric (PRESENT): ${report.cellCounts.present}`);
  lines.push(`  AB (ABSENT): ${report.cellCounts.absent}`);
  lines.push(`  NE (NOT_ELIGIBLE): ${report.cellCounts.notEligible}`);
  lines.push(`  MPC (MALPRACTICE): ${report.cellCounts.malpractice}`);
  lines.push(`  Blank (PENDING): ${report.cellCounts.pending}`);
  lines.push(`  Invalid: ${report.cellCounts.invalid}`);

  lines.push('');
  lines.push('Computed results:');
  lines.push(`  Enrolled: ${report.resultCounts.enrolled}`);
  lines.push(`  Appeared: ${report.resultCounts.appeared}`);
  lines.push(`  PASS: ${report.resultCounts.pass}`);
  lines.push(`  FAIL: ${report.resultCounts.fail}`);
  lines.push(`  INCOMPLETE: ${report.resultCounts.incomplete}`);
  lines.push(`  Fully absent: ${report.resultCounts.fullyAbsent}`);
  lines.push(`  Fully not eligible: ${report.resultCounts.fullyNotEligible}`);
  lines.push(`  Pass % (of appeared): ${formatPercent(report.passPercentOfAppeared)}`);
  lines.push(`  Pass % (of enrolled): ${formatPercent(report.passPercentOfEnrolled)}`);

  lines.push('');
  lines.push('Reconciliation against sheet columns:');
  lines.push(
    `  Total differences: ${report.reconciliation.totalDiffCount} of ${report.reconciliation.rowsWithSheetTotal} rows with sheet Total`
  );
  if (report.reconciliation.totalDiffCount > 0) {
    lines.push(
      `  Max absolute total difference: ${report.reconciliation.maxAbsTotalDiff}`
    );
    lines.push('  Total difference histogram (sheet - recalculated):');
    for (const bucket of report.reconciliation.totalDiffHistogram) {
      lines.push(`    ${bucket.label}: ${bucket.count}`);
    }
  }
  lines.push(
    `  Result differences: ${report.reconciliation.resultDiffCount} of ${report.reconciliation.rowsWithSheetResult} rows with sheet Result`
  );

  lines.push('');
  lines.push('Parser issues (counts only):');
  lines.push(`  Errors: ${report.issueCountsByCode.totalErrors}`);
  for (const [code, count] of Object.entries(report.issueCountsByCode.errors)) {
    lines.push(`    ${code}: ${count}`);
  }
  lines.push(`  Warnings: ${report.issueCountsByCode.totalWarnings}`);
  for (const [code, count] of Object.entries(report.issueCountsByCode.warnings)) {
    lines.push(`    ${code}: ${count}`);
  }

  if (report.isSemVLayout) {
    lines.push('');
    lines.push('Specialisation summary (Semester V layout):');
    const specEntries = Object.entries(report.specialisationCounts).sort((a, b) =>
      a[0].localeCompare(b[0])
    );
    if (specEntries.length === 0) {
      lines.push('  Students per specialisation: (none found)');
    } else {
      lines.push('  Students per specialisation:');
      for (const [spec, count] of specEntries) {
        lines.push(`    ${spec}: ${count}`);
      }
    }
    if (report.mappingTable.length === 0) {
      lines.push('  Parsed specialisation-to-elective table: (none found)');
    } else {
      lines.push('  Parsed specialisation-to-elective table:');
      for (const entry of report.mappingTable) {
        lines.push(`    ${entry.specialisation}: ${entry.electives.join(', ') || '(none)'}`);
      }
    }
  }

  if (report.debugRowSummary) {
    const d = report.debugRowSummary;
    lines.push('');
    lines.push(`Debug row (sheet row ${d.rowNumber}, identity masked):`);
    lines.push(`  Name: ${d.maskedName}`);
    lines.push(`  Roll: ${d.maskedRoll}`);
    if (d.division) lines.push(`  Division: ${d.division}`);
    if (d.specialisation) lines.push(`  Specialisation: ${d.specialisation}`);
    lines.push('  Marks:');
    for (const s of d.subjects) {
      const maxStr = s.maxMarks !== null ? String(s.maxMarks) : '?';
      const passStr = s.passingMarks !== null ? String(s.passingMarks) : '?';
      lines.push(`    ${s.code}: ${s.displayValue} (max=${maxStr}, pass=${passStr}, status=${s.status})`);
    }
    const pctText = d.percentage !== null ? `${roundClean(d.percentage)}%` : 'N/A';
    lines.push(`  Computed: total=${d.totalObtained}/${d.totalMax}, percentage=${pctText}, result=${d.overallResult}`);
    if (d.sheetTotal !== null || d.sheetResult !== null) {
      lines.push(
        `  Sheet written: total=${d.sheetTotal !== null ? d.sheetTotal : 'N/A'}, result=${
          d.sheetResult ?? 'N/A'
        }`
      );
    }
  } else if (report.debugRowNotFound !== undefined) {
    lines.push('');
    lines.push(`Debug row ${report.debugRowNotFound}: not found among parsed student rows.`);
  }

  return lines.join('\n');
}

export function runDryRunOnGrid(
  grid: string[][],
  options: {
    maxMarks?: Record<string, number>;
    passPercent?: number;
    semester?: string;
    headerRowOverride?: number;
    debugRow?: number;
    sheetName?: string;
    fileSizeBytes?: number;
  } = {}
): { report: DryRunReport; output: string; hasHeaderError: boolean } {
  const passPercent = options.passPercent ?? 50;
  const parsed = parseSheetGrid(grid, {
    existingMaxMarks: options.maxMarks,
    headerRowOverride: options.headerRowOverride,
    fileSizeBytes: options.fileSizeBytes,
  });
  const report = buildDryRunReport(parsed, {
    passPercent,
    semester: options.semester,
    debugRow: options.debugRow,
    sheetName: options.sheetName,
  });
  return {
    report,
    output: formatDryRunReport(report),
    hasHeaderError: report.headerRow < 1,
  };
}

function main(): void {
  let options: DryRunCliOptions;
  try {
    options = parseCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    console.error('');
    console.error(USAGE_TEXT);
    process.exit(1);
    return;
  }

  if (options.showHelp) {
    console.log(USAGE_TEXT);
    process.exit(0);
    return;
  }

  if (!options.filePath) {
    console.error('Error: Please provide a workbook path (.xlsx or .xls).');
    console.error('');
    console.error(USAGE_TEXT);
    process.exit(1);
    return;
  }

  let validated: { resolvedPath: string; relativeToRepo: string | null };
  try {
    validated = validateInputPath(options.filePath, {
      allowAnyPath: options.allowAnyPath,
    });
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
    return;
  }

  try {
    const buffer = readFileSync(validated.resolvedPath);
    const workbook = readWorkbookBufferToGrid(
      new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength),
      options.sheetName
    );
    const { output, hasHeaderError } = runDryRunOnGrid(workbook.grid, {
      maxMarks: options.maxMarks,
      passPercent: options.passPercent,
      semester: options.semester,
      headerRowOverride: options.headerRowOverride,
      debugRow: options.debugRow,
      sheetName: workbook.sheetName,
      fileSizeBytes: workbook.fileSizeBytes,
    });
    console.log(output);
    if (hasHeaderError) {
      process.exit(1);
    }
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  main();
}
