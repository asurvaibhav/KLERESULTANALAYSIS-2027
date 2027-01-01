import { z } from 'zod';

export const upsertCourseSchema = z.object({
  programmeLevelId: z.number().int().positive(),
  courseCode: z.string().trim().min(2).max(24),
  courseName: z.string().trim().min(3).max(180),
  durationSemesters: z.number().int().min(1).max(12),
});

export const upsertExamTypeSchema = z.object({
  collegeId: z.number().int().positive().default(1),
  examTypeCode: z.string().trim().min(2).max(24),
  examTypeName: z.string().trim().min(2).max(100),
  category: z.enum(['INTERNAL', 'END_SEMESTER', 'MAKEUP']),
  defaultSequence: z.number().int().min(1).max(20).default(1),
  isActive: z.boolean().optional().default(true),
});
