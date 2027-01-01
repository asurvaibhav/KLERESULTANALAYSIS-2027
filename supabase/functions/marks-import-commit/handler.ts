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
import { MAX_FILE_BYTES } from '../_shared/sheetImport/parser.ts';

const COMMIT_MAX_PER_HOUR = 5;
const RATE_WINDOW_SECONDS = 3600;

const commitBodySchema = z.object({
  batchId: z.string().trim().min(1, 'Import batch ID is required.'),
  options: z
    .object({
      overwriteDrafts: z.boolean().default(false),
      createMissingStudents: z.boolean().default(false),
      approve: z.boolean().default(false),
    })
    .default({
      overwriteDrafts: false,
      createMissingStudents: false,
      approve: false,
    }),
});

interface CommitResultPayload {
  batch_id?: string;
  status?: string;
  created_students?: number;
  created_configs?: number;
  upserted_marks?: number;
  skipped_marks?: number;
  approved_submissions?: number;
}

export const handleMarksImportCommit = createEdgeHandler(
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
        'Permission MARKS_IMPORT is required to commit marks imports.'
      );
    }

    const body = await parseJsonBody(req, commitBodySchema, MAX_FILE_BYTES);

    if (body.options.approve) {
      const canApprove =
        ctx.roles.includes('SUPER_ADMIN') ||
        ctx.permissions.includes('MARKS_IMPORT_APPROVE');
      if (!canApprove) {
        throw new EdgeAppError(
          403,
          'FORBIDDEN_APPROVE',
          'Only College Admin or Super Admin can import marks directly as approved.'
        );
      }
    }

    const admin = deps.clients.admin();
    await enforceRateLimit(
      admin,
      `marks-import-commit:${ctx.userId}`,
      COMMIT_MAX_PER_HOUR,
      RATE_WINDOW_SECONDS,
      'Too many import commits. Please wait before committing again.'
    );

    // Execute with caller's token so RLS and SQL permission checks remain authoritative
    const { data, error } = await ctx.userClient.rpc<CommitResultPayload>(
      'commit_marks_import',
      {
        p_batch_id: body.batchId,
        p_approve: body.options.approve,
        p_create_students: body.options.createMissingStudents,
        p_overwrite_drafts: body.options.overwriteDrafts,
      }
    );

    if (error || !data) {
      throw new EdgeAppError(
        422,
        'COMMIT_FAILED',
        error?.message ?? 'Unable to commit marks import batch.'
      );
    }

    // Privacy: log counts only — never student names, marks, or rows
    deps.logger.info('marks-import-commit completed', {
      batchId: body.batchId,
      approved: body.options.approve,
      createdStudents: data.created_students ?? 0,
      createdConfigs: data.created_configs ?? 0,
      upsertedMarks: data.upserted_marks ?? 0,
      skippedMarks: data.skipped_marks ?? 0,
      approvedSubmissions: data.approved_submissions ?? 0,
    });

    return jsonOk(req, deps.config, {
      batchId: data.batch_id ?? body.batchId,
      status: data.status ?? 'committed',
      createdStudents: data.created_students ?? 0,
      createdConfigs: data.created_configs ?? 0,
      upsertedMarks: data.upserted_marks ?? 0,
      skippedMarks: data.skipped_marks ?? 0,
      approvedSubmissions: data.approved_submissions ?? 0,
    });
  }
);
