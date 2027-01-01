import { z } from 'zod';

export const createYearSchema = z.object({
  yearLabel: z.string().trim().min(4).max(20),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const createOfferingSchema = z.object({
  academicYearId: z.number().int().positive(),
  courseId: z.number().int().positive(),
  semesterId: z.number().int().positive(),
  divisionId: z.number().int().positive(),
  subjectId: z.number().int().positive(),
  sectionLabel: z.string().trim().min(2).max(80),
});
