import { z } from 'zod';

export const resultsQuerySchema = z.object({
  academicYearId: z.coerce.number().int().positive().optional(),
  courseId: z.coerce.number().int().positive().optional(),
  semesterId: z.coerce.number().int().positive().optional(),
  semesterTerm: z.enum(['ODD', 'EVEN']).optional(),
});

export type ResultsQuery = z.infer<typeof resultsQuerySchema>;
