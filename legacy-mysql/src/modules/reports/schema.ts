import { z } from 'zod';

export const exportAuditSchema = z.object({
  reportTitle: z.string().trim().min(2).max(160),
  format: z.enum(['PDF', 'EXCEL', 'PRINT']),
});
