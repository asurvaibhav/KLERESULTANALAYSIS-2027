import { z } from 'zod';

export const auditQuerySchema = z.object({
  actionCode: z.string().trim().max(64).optional(),
  entityName: z.string().trim().max(64).optional(),
  courseId: z.coerce.number().int().positive().optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
