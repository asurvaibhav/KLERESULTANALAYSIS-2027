import { describe, expect, it, vi } from 'vitest';
import type { ClientFactory, DbClientLike, QueryResult } from '../_shared/clients.ts';
import { handleMarksImportCommit } from '../marks-import-commit/handler.ts';
import { handleMarksImportValidate } from '../marks-import-validate/handler.ts';
import { createTestConfig } from './mockSupabase.ts';

interface MockEnrolment {
  enrolmentId: string;
  roll: string;
  name: string;
}

function makeTestConfig() {
  return createTestConfig({
    appPublicUrl: 'https://app.test.local',
    allowedOrigins: ['https://app.test.local'],
  });
}

function createMockDbSuite(options: {
  roles: string[];
  permissions: string[];
  courseIds: string[];
  enrolments: MockEnrolment[];
}) {
  const stagedBatches = new Map<string, Array<Record<string, unknown>>>();

  const evaluateBatch = (batchId: string) => {
    const rows = stagedBatches.get(batchId) ?? [];
    const seen = new Set<string>();
    let validRows = 0;
    let errorRows = 0;
    let appeared = 0;
    let passed = 0;
    let failed = 0;
    const reconciliation: Array<Record<string, unknown>> = [];
    const previewRows: Array<Record<string, unknown>> = [];

    for (const r of rows) {
      const roll = String(r.roll_number ?? '').toUpperCase();
      const name = String(r.student_name ?? '');
      const rowNumber = Number(r.row_number ?? 0);
      const issues: Array<{ level: 'error' | 'warning'; code: string; message: string; field?: string }> = [];

      if (seen.has(roll)) {
        issues.push({
          level: 'error',
          code: 'DUPLICATE_ROLL',
          field: 'roll_number',
          message: `Duplicate roll number "${roll}" in sheet.`,
        });
      } else {
        seen.add(roll);
      }

      const matched = options.enrolments.find((e) => e.roll.toUpperCase() === roll);
      if (!matched) {
        issues.push({
          level: 'error',
          code: 'UNKNOWN_ROLL',
          field: 'roll_number',
          message: `Roll number "${roll}" is not enrolled in this semester.`,
        });
      } else if (matched.name.toLowerCase() !== name.toLowerCase()) {
        issues.push({
          level: 'warning',
          code: 'NAME_MISMATCH',
          field: 'student_name',
          message: 'Name differs slightly from the student register.',
        });
      }

      const cells = Array.isArray(r.cells) ? (r.cells as Array<{ code: string; value: string; max_marks?: number }>) : [];
      let compTotal = 0;
      let compMax = 0;
      let hasFail = false;
      let hasNumeric = false;

      for (const c of cells) {
        const max = c.max_marks ?? 40;
        const pass = max * 0.5;
        const val = String(c.value ?? '').trim().toUpperCase();
        if (val === '' || val === 'AB' || val === 'NE' || val === 'MPC') {
          if (val === '') {
            issues.push({
              level: 'warning',
              code: 'BLANK_CELL',
              field: c.code,
              message: `Blank mark for ${c.code} stored as PENDING.`,
            });
          }
          continue;
        }
        const n = Number(val);
        if (Number.isFinite(n)) {
          hasNumeric = true;
          compTotal += n;
          compMax += max;
          if (n < pass) hasFail = true;
        }
      }

      const compPct = compMax > 0 ? (compTotal / compMax) * 100 : null;
      const compResult = hasNumeric ? (hasFail ? 'FAIL' : 'PASS') : 'INCOMPLETE';
      if (hasNumeric) appeared += 1;
      if (compResult === 'PASS') passed += 1;
      if (compResult === 'FAIL') failed += 1;

      const sheetTotal = typeof r.sheet_total === 'number' ? r.sheet_total : null;
      const sheetRes = typeof r.sheet_result === 'string' ? r.sheet_result.toUpperCase() : null;
      const totalMismatch = sheetTotal !== null && sheetTotal !== compTotal;
      const resultMismatch = sheetRes !== null && sheetRes !== compResult;
      if (totalMismatch || resultMismatch) {
        reconciliation.push({
          row_number: rowNumber,
          roll_number: roll,
          student_name: name,
          sheet_total: sheetTotal,
          computed_total: compTotal,
          sheet_percent: r.sheet_percent ?? null,
          computed_percent: compPct,
          sheet_result: sheetRes,
          computed_result: compResult,
          total_mismatch: totalMismatch,
          percent_mismatch: false,
          result_mismatch: resultMismatch,
        });
      }

      if (issues.some((i) => i.level === 'error')) {
        errorRows += 1;
      } else {
        validRows += 1;
      }

      previewRows.push({
        row_number: rowNumber,
        roll_number: roll,
        student_name: name,
        division_code: r.division_code ?? '',
        specialisation_name: r.specialisation_name ?? '',
        enrolment_id: matched?.enrolmentId ?? null,
        computed_total: compTotal,
        computed_max: compMax,
        computed_percent: compPct,
        computed_result: compResult,
        sheet_total: sheetTotal,
        sheet_percent: r.sheet_percent ?? null,
        sheet_result: sheetRes,
        issues,
      });
    }

    return {
      validRows,
      errorRows,
      totalRows: rows.length,
      appeared,
      passed,
      failed,
      reconciliation,
      previewRows,
    };
  };

  const makeClient = (): DbClientLike =>
    ({
      from: () => {
        throw new Error('Unexpected direct table call in Edge Function');
      },
      rpc: async <T,>(fn: string, params?: Record<string, unknown>): Promise<QueryResult<T>> => {
        if (fn === 'consume_rate_limit') {
          return { data: { allowed: true, remaining: 9, retry_after_seconds: 60 } as T, error: null };
        }
        if (fn === 'get_my_context') {
          return {
            data: {
              user_id: 'user-1',
              college_id: 'college-1',
              username: 'admin',
              email: 'admin@kle.edu',
              full_name: 'Admin User',
              account_status: 'active',
              roles: options.roles,
              permissions: options.permissions,
              course_ids: options.courseIds,
            } as T,
            error: null,
          };
        }
        if (fn === 'create_import_batch') {
          stagedBatches.set('batch-101', []);
          return { data: 'batch-101' as T, error: null };
        }
        if (fn === 'stage_marks_import') {
          const rows = (params?.p_rows as Array<Record<string, unknown>>) ?? [];
          stagedBatches.set(String(params?.p_batch_id), rows);
          const ev = evaluateBatch(String(params?.p_batch_id));
          return {
            data: {
              batch_id: 'batch-101',
              total_rows: ev.totalRows,
              valid_rows: ev.validRows,
              error_rows: ev.errorRows,
              missing_students: 0,
              status: 'validated',
            } as T,
            error: null,
          };
        }
        if (fn === 'preview_marks_import') {
          const ev = evaluateBatch(String(params?.p_batch_id));
          return {
            data: {
              batch_id: 'batch-101',
              status: 'validated',
              expires_at: '2026-12-31T00:00:00.000Z',
              summary: {
                enrolled: ev.totalRows,
                appeared: ev.appeared,
                passed: ev.passed,
                failed: ev.failed,
                incomplete: 0,
                fully_absent: 0,
                fully_not_eligible: 0,
                pass_pct_of_appeared: ev.appeared > 0 ? (ev.passed / ev.appeared) * 100 : null,
                pass_pct_of_enrolled: ev.totalRows > 0 ? (ev.passed / ev.totalRows) * 100 : null,
              },
              reconciliation: ev.reconciliation,
              missing_enrolments: [],
              rows: ev.previewRows,
            } as T,
            error: null,
          };
        }
        if (fn === 'commit_marks_import') {
          return {
            data: {
              batch_id: String(params?.p_batch_id),
              status: 'committed',
              created_students: 0,
              created_configs: 0,
              upserted_marks: 4,
              skipped_marks: 0,
              approved_submissions: params?.p_approve ? 2 : 0,
            } as T,
            error: null,
          };
        }
        return { data: null, error: { message: `Unhandled RPC ${fn}` } };
      },
      auth: {
        getUser: async () => ({
          data: { user: { id: 'user-1', email: 'admin@kle.edu' } },
          error: null,
        }),
      },
    }) as unknown as DbClientLike;

  const client = makeClient();
  const factory: ClientFactory = {
    admin: () => client,
    user: () => client,
    throwaway: () => client,
  };
  return factory;
}

describe('marks-import Edge Functions pipeline', () => {
  it('validates reconciliation differences (system wins), duplicate/unknown rolls, name mismatch, commits cleanly, and logs counts only', async () => {
    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    const clients = createMockDbSuite({
      roles: ['COLLEGE_ADMIN'],
      permissions: ['MARKS_IMPORT', 'MARKS_IMPORT_APPROVE'],
      courseIds: ['course-bba'],
      enrolments: [
        { enrolmentId: 'enr-1', roll: 'BBA01', name: 'Synthetic Alpha' },
        { enrolmentId: 'enr-2', roll: 'BBA02', name: 'Synthetic Beta' },
      ],
    });

    const validateReq = new Request('https://test.supabase.co/functions/v1/marks-import-validate', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        'Content-Type': 'application/json',
        Origin: 'https://app.test.local',
      },
      body: JSON.stringify({
        context: {
          academicYearId: 'yr-1',
          courseId: 'course-bba',
          semesterId: 'sem-1',
          examId: 'exam-1',
          fileName: 'synthetic.xlsx',
        },
        grid: [
          ['Roll No', 'Name', 'FM (40)', 'QT (40)', 'Total (80)', 'Result'],
          ['BBA01', 'Synthetic Alpha', '30', '30', '59', 'PASS'],
          ['BBA02', 'Synthetic Betta', '18', '35', '53', 'PASS'],
          ['BBA01', 'Synthetic Alpha', '30', '30', '60', 'PASS'],
          ['BBA99', 'Synthetic Ghost', '25', '25', '50', 'PASS'],
        ],
      }),
    });

    const valRes = await handleMarksImportValidate(validateReq, {
      config: makeTestConfig(),
      clients,
      logger,
    });
    expect(valRes.status).toBe(200);
    const valJson = (await valRes.json()) as {
      success: boolean;
      data: {
        batchId: string;
        summary: { totalRows: number; validRows: number; errorRows: number };
        reconciliation: Array<{ sheet_total: number; computed_total: number; computed_result: string; roll_number: string }>;
        rows: Array<{ roll_number: string; issues: Array<{ code: string }> }>;
      };
    };

    expect(valJson.success).toBe(true);
    expect(valJson.data.batchId).toBe('batch-101');
    expect(valJson.data.summary.totalRows).toBe(4);
    expect(valJson.data.summary.validRows).toBe(2);
    expect(valJson.data.summary.errorRows).toBe(2);
    expect(valJson.data.reconciliation).toHaveLength(2);
    expect(valJson.data.reconciliation[0].sheet_total).toBe(59);
    expect(valJson.data.reconciliation[0].computed_total).toBe(60);
    expect(valJson.data.reconciliation[1].computed_result).toBe('FAIL');

    expect(valJson.data.rows[1].issues.some((i) => i.code === 'NAME_MISMATCH')).toBe(true);
    expect(valJson.data.rows[2].issues.some((i) => i.code === 'DUPLICATE_ROLL')).toBe(true);
    expect(valJson.data.rows[3].issues.some((i) => i.code === 'UNKNOWN_ROLL')).toBe(true);

    const commitReq = new Request('https://test.supabase.co/functions/v1/marks-import-commit', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        'Content-Type': 'application/json',
        Origin: 'https://app.test.local',
      },
      body: JSON.stringify({
        batchId: 'batch-101',
        options: { overwriteDrafts: true, createMissingStudents: false, approve: true },
      }),
    });

    const commitRes = await handleMarksImportCommit(commitReq, {
      config: makeTestConfig(),
      clients,
      logger,
    });
    expect(commitRes.status).toBe(200);
    const commitJson = (await commitRes.json()) as {
      success: boolean;
      data: { upsertedMarks: number; approvedSubmissions: number };
    };
    expect(commitJson.success).toBe(true);
    expect(commitJson.data.upsertedMarks).toBe(4);
    expect(commitJson.data.approvedSubmissions).toBe(2);

    const serializedLogs = JSON.stringify([
      ...logger.info.mock.calls,
      ...logger.warn.mock.calls,
      ...logger.error.mock.calls,
    ]);
    expect(serializedLogs).not.toContain('Synthetic Alpha');
    expect(serializedLogs).not.toContain('Synthetic Beta');
    expect(serializedLogs).not.toContain('Synthetic Ghost');
    expect(serializedLogs).not.toContain('BBA01');
  });

  it('rejects direct approval by users without MARKS_IMPORT_APPROVE', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const clients = createMockDbSuite({
      roles: ['FACULTY'],
      permissions: ['MARKS_IMPORT'],
      courseIds: ['course-bba'],
      enrolments: [],
    });

    const commitReq = new Request('https://test.supabase.co/functions/v1/marks-import-commit', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token-123',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        batchId: 'batch-101',
        options: { overwriteDrafts: false, createMissingStudents: false, approve: true },
      }),
    });

    const res = await handleMarksImportCommit(commitReq, {
      config: makeTestConfig(),
      clients,
      logger,
    });
    expect(res.status).toBe(403);
  });
});
