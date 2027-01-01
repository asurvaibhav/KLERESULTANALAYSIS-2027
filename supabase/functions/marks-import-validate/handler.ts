import { z } from 'npm:zod@3.24.2';
import { requireActive, requireUser } from '../_shared/auth.ts';
import { enforceRateLimit } from '../_shared/rateLimit.ts';
import {
  assertMethod,
  EdgeAppError,
  jsonOk,
  parseJsonBody,
} from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';
import {
  MAX_FILE_BYTES,
  MAX_STUDENT_ROWS,
  MAX_SUBJECT_COLUMNS,
  parseSheetGrid,
  parseSubjectCellValue,
  toStageRowPayloads,
  type SheetColumnRole,
  type StageRowPayload,
} from '../_shared/sheetImport/parser.ts';

const VALIDATE_MAX_PER_HOUR = 10;
const RATE_WINDOW_SECONDS = 3600;

const contextSchema = z.object({
  academicYearId: z.string().trim().min(1, 'Academic year is required.'),
  courseId: z.string().trim().min(1, 'Course is required.'),
  semesterId: z.string().trim().min(1, 'Semester is required.'),
  examId: z.string().trim().min(1, 'Exam instance is required.'),
  divisionId: z.string().trim().optional().nullable(),
  fileName: z.string().trim().max(260).optional(),
  fileHash: z.string().trim().min(8).max(128).optional(),
  headerRowOverride: z.number().int().min(1).max(25).optional(),
  aliases: z.record(z.string(), z.string()).optional(),
  existingMaxMarks: z.record(z.string(), z.number().positive()).optional(),
  columnOverrides: z
    .record(
      z.string(),
      z.object({
        role: z
          .enum([
            'serial',
            'rank',
            'roll',
            'name',
            'division',
            'specialisation',
            'total',
            'percentage',
            'result',
            'subject',
          ])
          .optional(),
        code: z.string().trim().max(40).optional(),
        maxMarks: z.number().positive().nullable().optional(),
      })
    )
    .optional(),
});

const rawRowCellSchema = z.object({
  code: z.string().trim().min(1).max(40),
  value: z.union([z.string(), z.number(), z.null()]).optional(),
  maxMarks: z.number().positive().nullable().optional(),
});

const preParsedRowSchema = z.object({
  rowNumber: z.number().int().min(1).optional(),
  roll: z.string().trim().max(60),
  name: z.string().trim().max(160).default(''),
  division: z.string().trim().max(20).default(''),
  specialisation: z.string().trim().max(120).default(''),
  sheetTotal: z.number().nullable().optional(),
  sheetPercent: z.number().nullable().optional(),
  sheetResult: z.string().trim().max(32).nullable().optional(),
  cells: z.array(rawRowCellSchema).max(MAX_SUBJECT_COLUMNS + 2),
});

const validateBodySchema = z
  .object({
    context: contextSchema,
    grid: z.array(z.array(z.string().max(500)).max(60)).max(MAX_STUDENT_ROWS + 80).optional(),
    rows: z.array(preParsedRowSchema).max(MAX_STUDENT_ROWS).optional(),
  })
  .refine((data) => Boolean(data.grid?.length || data.rows?.length), {
    message: 'Either grid or rows must be provided.',
  });

interface PreviewPayload {
  batch_id?: string;
  status?: string;
  expires_at?: string;
  summary?: Record<string, unknown>;
  reconciliation?: unknown[];
  missing_enrolments?: unknown[];
  rows?: unknown[];
}

interface StagePayload {
  batch_id?: string;
  total_rows?: number;
  valid_rows?: number;
  error_rows?: number;
  missing_students?: number;
  status?: string;
}

function normalizeColumnOverrides(
  raw?: Record<string, { role?: SheetColumnRole; code?: string; maxMarks?: number | null }>
): Record<number, { role?: SheetColumnRole; code?: string; maxMarks?: number | null }> | undefined {
  if (!raw) return undefined;
  const out: Record<number, { role?: SheetColumnRole; code?: string; maxMarks?: number | null }> = {};
  for (const [k, v] of Object.entries(raw)) {
    const idx = Number.parseInt(k, 10);
    if (Number.isInteger(idx) && idx >= 0) {
      out[idx] = v;
    }
  }
  return out;
}

function buildStageRowsFromRaw(
  rawRows: z.infer<typeof preParsedRowSchema>[]
): {
  rows: StageRowPayload[];
  parserErrors: Array<{ level: 'error'; code: string; rowNumber: number; column?: string; message: string }>;
  parserWarnings: Array<{ level: 'warning'; code: string; rowNumber: number; column?: string; message: string }>;
} {
  const parserErrors: Array<{ level: 'error'; code: string; rowNumber: number; column?: string; message: string }> = [];
  const parserWarnings: Array<{ level: 'warning'; code: string; rowNumber: number; column?: string; message: string }> = [];
  const seenSubjects = new Set<string>();

  const rows: StageRowPayload[] = rawRows.map((r, idx) => {
    const rowNo = r.rowNumber ?? idx + 1;
    const rawMap: Record<string, string> = {
      roll_number: r.roll,
      student_name: r.name,
      division_code: r.division,
      specialisation_name: r.specialisation,
    };

    const cells = r.cells.map((c) => {
      seenSubjects.add(c.code);
      const rawVal = c.value === null || c.value === undefined ? '' : String(c.value);
      const parsed = parseSubjectCellValue(rawVal);
      if (parsed.status === 'PENDING') {
        parserWarnings.push({
          level: 'warning',
          code: 'BLANK_CELL',
          rowNumber: rowNo,
          column: c.code,
          message: `Row ${rowNo}, column ${c.code}: blank mark cell recorded as PENDING (not 0).`,
        });
      } else if (parsed.status === 'INVALID') {
        parserErrors.push({
          level: 'error',
          code: 'INVALID_CELL_VALUE',
          rowNumber: rowNo,
          column: c.code,
          message: `Row ${rowNo}, column ${c.code}: unrecognised value "${parsed.raw}". Expected a number, AB, NE, or MPC.`,
        });
      } else if (
        parsed.status === 'PRESENT' &&
        parsed.marks !== null &&
        c.maxMarks !== null &&
        c.maxMarks !== undefined &&
        parsed.marks > c.maxMarks
      ) {
        parserErrors.push({
          level: 'error',
          code: 'MARKS_EXCEED_MAX',
          rowNumber: rowNo,
          column: c.code,
          message: `Row ${rowNo}, column ${c.code}: marks ${parsed.marks} exceed maximum ${c.maxMarks}.`,
        });
      }

      rawMap[c.code] = rawVal;
      const value =
        parsed.status === 'PENDING'
          ? ''
          : parsed.status === 'ABSENT'
            ? 'AB'
            : parsed.status === 'NOT_ELIGIBLE'
              ? 'NE'
              : parsed.status === 'MALPRACTICE'
                ? 'MPC'
                : parsed.status === 'PRESENT' && parsed.marks !== null
                  ? String(parsed.marks)
                  : parsed.raw;
      return c.maxMarks !== null && c.maxMarks !== undefined
        ? { code: c.code, value, max_marks: c.maxMarks }
        : { code: c.code, value };
    });

    return {
      row_number: rowNo,
      roll_number: r.roll,
      division_code: r.division,
      student_name: r.name,
      specialisation_name: r.specialisation,
      raw: rawMap,
      sheet_total: r.sheetTotal ?? null,
      sheet_percent: r.sheetPercent ?? null,
      sheet_result: r.sheetResult ?? null,
      cells,
    };
  });

  if (seenSubjects.size > MAX_SUBJECT_COLUMNS) {
    parserErrors.push({
      level: 'error',
      code: 'TOO_MANY_SUBJECTS',
      rowNumber: 0,
      message: `Sheet has ${seenSubjects.size} subject columns, exceeding the maximum allowed limit of ${MAX_SUBJECT_COLUMNS}.`,
    });
  }

  return { rows, parserErrors, parserWarnings };
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const handleMarksImportValidate = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const ctx = await requireUser(req, deps.clients);
    requireActive(ctx);

    const canImport =
      ctx.roles.includes('SUPER_ADMIN') || ctx.permissions.includes('MARKS_IMPORT');
    if (!canImport) {
      throw new EdgeAppError(
        403,
        'FORBIDDEN',
        'Permission MARKS_IMPORT is required to validate marks imports.'
      );
    }

    const admin = deps.clients.admin();
    await enforceRateLimit(
      admin,
      `marks-import-validate:${ctx.userId}`,
      VALIDATE_MAX_PER_HOUR,
      RATE_WINDOW_SECONDS,
      'Too many import validations. Please wait before validating again.'
    );

    const body = await parseJsonBody(req, validateBodySchema, MAX_FILE_BYTES);

    // Course scope check before staging
    if (!ctx.roles.includes('SUPER_ADMIN')) {
      const allowedCourses = new Set(ctx.courseIds.map(String));
      if (allowedCourses.size > 0 && !allowedCourses.has(String(body.context.courseId))) {
        throw new EdgeAppError(
          403,
          'FORBIDDEN_SCOPE',
          'You can only import marks inside your assigned course.'
        );
      }
    }

    let stageRows: StageRowPayload[] = [];
    let parserErrors: Array<{ level: 'error'; code: string; rowNumber: number; column?: string; message: string }> = [];
    let parserWarnings: Array<{ level: 'warning'; code: string; rowNumber: number; column?: string; message: string }> = [];
    let detectedMeta: Record<string, unknown> | null = null;
    let mappingTable: unknown[] = [];

    if (body.grid && body.grid.length > 0) {
      const parsed = parseSheetGrid(body.grid, {
        headerRowOverride: body.context.headerRowOverride,
        aliases: body.context.aliases,
        existingMaxMarks: body.context.existingMaxMarks,
        columnOverrides: normalizeColumnOverrides(body.context.columnOverrides),
      });
      parserErrors = parsed.errors.map((e) => ({
        level: 'error',
        code: e.code,
        rowNumber: e.rowNumber,
        ...(e.column ? { column: e.column } : {}),
        message: e.message,
      }));
      parserWarnings = parsed.warnings.map((w) => ({
        level: 'warning',
        code: w.code,
        rowNumber: w.rowNumber,
        ...(w.column ? { column: w.column } : {}),
        message: w.message,
      }));
      stageRows = toStageRowPayloads(parsed);
      detectedMeta = parsed.detected;
      mappingTable = parsed.mappingTable ?? [];
    } else if (body.rows && body.rows.length > 0) {
      const built = buildStageRowsFromRaw(body.rows);
      stageRows = built.rows;
      parserErrors = built.parserErrors;
      parserWarnings = built.parserWarnings;
    }

    if (stageRows.length > MAX_STUDENT_ROWS) {
      throw new EdgeAppError(
        400,
        'TOO_MANY_ROWS',
        `Sheet exceeds the maximum allowed limit of ${MAX_STUDENT_ROWS} student rows.`
      );
    }

    // Refuse staging if structural sheet parser limits/header failed completely
    const fatalParserError = parserErrors.find(
      (e) =>
        e.code === 'HEADER_NOT_FOUND' ||
        e.code === 'MISSING_ROLL_COLUMN' ||
        e.code === 'MISSING_NAME_COLUMN' ||
        e.code === 'MISSING_SUBJECT_COLUMNS' ||
        e.code === 'TOO_MANY_SUBJECTS' ||
        e.code === 'TOO_MANY_ROWS' ||
        e.code === 'FILE_TOO_LARGE'
    );
    if (fatalParserError) {
      throw new EdgeAppError(400, fatalParserError.code, fatalParserError.message);
    }

    const fileHash =
      body.context.fileHash ??
      (await sha256Hex(
        JSON.stringify({
          courseId: body.context.courseId,
          examId: body.context.examId,
          rowCount: stageRows.length,
        })
      ));

    // Use caller's token (ctx.userClient) so PostgreSQL RLS and permission checks apply
    const { data: batchIdData, error: batchErr } = await ctx.userClient.rpc<string>(
      'create_import_batch',
      {
        p_context: {
          academic_year_id: body.context.academicYearId,
          course_id: body.context.courseId,
          semester_id: body.context.semesterId,
          division_id: body.context.divisionId ?? null,
          exam_id: body.context.examId,
          file_name: body.context.fileName ?? 'marks-import.xlsx',
        },
        p_file_hash: fileHash,
      }
    );

    if (batchErr || !batchIdData) {
      throw new EdgeAppError(
        422,
        'BATCH_CREATE_FAILED',
        batchErr?.message ?? 'Unable to create import batch.'
      );
    }

    const batchId = String(batchIdData);

    const { data: stageData, error: stageErr } = await ctx.userClient.rpc<StagePayload>(
      'stage_marks_import',
      {
        p_batch_id: batchId,
        p_rows: stageRows,
      }
    );

    if (stageErr) {
      throw new EdgeAppError(
        422,
        'STAGE_FAILED',
        stageErr.message ?? 'Unable to stage marks rows for validation.'
      );
    }

    const { data: previewData, error: previewErr } = await ctx.userClient.rpc<PreviewPayload>(
      'preview_marks_import',
      {
        p_batch_id: batchId,
      }
    );

    if (previewErr || !previewData) {
      throw new EdgeAppError(
        422,
        'PREVIEW_FAILED',
        previewErr?.message ?? 'Unable to compute server-side import preview.'
      );
    }

    // Privacy: log counts only — never student names, marks, or row payloads
    deps.logger.info('marks-import-validate completed', {
      batchId,
      totalRows: stageData?.total_rows ?? stageRows.length,
      validRows: stageData?.valid_rows ?? 0,
      errorRows: stageData?.error_rows ?? 0,
      parserErrorCount: parserErrors.length,
      parserWarningCount: parserWarnings.length,
      missingStudents: stageData?.missing_students ?? 0,
    });

    return jsonOk(req, deps.config, {
      batchId,
      status: previewData.status ?? stageData?.status ?? 'validated',
      expiresAt: previewData.expires_at ?? null,
      summary: {
        totalRows: stageData?.total_rows ?? stageRows.length,
        validRows: stageData?.valid_rows ?? 0,
        errorRows: stageData?.error_rows ?? 0,
        missingStudents: stageData?.missing_students ?? 0,
        parserErrorCount: parserErrors.length,
        parserWarningCount: parserWarnings.length,
      },
      classSummary: previewData.summary ?? null,
      reconciliation: Array.isArray(previewData.reconciliation) ? previewData.reconciliation : [],
      missingEnrolments: Array.isArray(previewData.missing_enrolments)
        ? previewData.missing_enrolments
        : [],
      rows: Array.isArray(previewData.rows) ? previewData.rows : [],
      parserErrors,
      parserWarnings,
      detected: detectedMeta,
      mappingTable,
    });
  }
);
