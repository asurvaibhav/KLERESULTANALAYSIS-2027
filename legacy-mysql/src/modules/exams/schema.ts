import { z } from 'zod';

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export const upsertExamSchema = z
  .object({
    id: z.number().int().positive().optional(),
    academicYearId: z.number().int().positive(),
    courseId: z.number().int().positive(),
    semesterTerm: z.enum(['ODD', 'EVEN']),
    examTypeId: z.number().int().positive(),
    examName: z.string().trim().min(2).max(120),
    examSequence: z.number().int().positive(),
    startDate: z.string().regex(isoDate, 'Start date must be YYYY-MM-DD.'),
    endDate: z.string().regex(isoDate, 'End date must be YYYY-MM-DD.'),
    status: z.enum(['SCHEDULED', 'OPEN', 'COMPLETED']).default('SCHEDULED'),
  })
  .refine((d) => d.endDate >= d.startDate, {
    message: 'End date must be on or after the start date.',
    path: ['endDate'],
  });

export const updateExamStatusSchema = z.object({
  status: z.enum(['SCHEDULED', 'OPEN', 'COMPLETED']),
});

export const saveAssessmentConfigSchema = z
  .object({
    id: z.number().int().positive().optional(),
    offeringId: z.number().int().positive(),
    examId: z.number().int().positive(),
    maxMarks: z.number().positive().max(1000),
    passingMarks: z.number().min(0),
    weightage: z.number().min(0).max(100),
    allowDecimal: z.boolean(),
    absentHandling: z.enum(['MARK_ABSENT', 'EXCLUDE_APPEARED']),
    isActive: z.boolean().default(true),
  })
  .refine((d) => d.passingMarks <= d.maxMarks, {
    message: 'Passing marks cannot exceed max marks.',
    path: ['passingMarks'],
  });

export const saveAssessmentConfigsBatchSchema = z.object({
  configs: z
    .array(
      z
        .object({
          id: z.number().int().positive().optional(),
          offeringId: z.number().int().positive(),
          maxMarks: z.number().positive().max(1000),
          passingMarks: z.number().min(0),
          weightage: z.number().min(0).max(100),
          allowDecimal: z.boolean(),
          absentHandling: z.enum(['MARK_ABSENT', 'EXCLUDE_APPEARED']),
          isActive: z.boolean().default(true),
        })
        .refine((d) => d.passingMarks <= d.maxMarks, {
          message: 'Passing marks cannot exceed max marks.',
          path: ['passingMarks'],
        })
    )
    .min(1, 'Provide at least one assessment configuration.'),
});

export type UpsertExamInput = z.infer<typeof upsertExamSchema>;
export type UpdateExamStatusInput = z.infer<typeof updateExamStatusSchema>;
export type SaveAssessmentConfigInput = z.infer<typeof saveAssessmentConfigSchema>;
export type SaveAssessmentConfigsBatchInput = z.infer<typeof saveAssessmentConfigsBatchSchema>;
