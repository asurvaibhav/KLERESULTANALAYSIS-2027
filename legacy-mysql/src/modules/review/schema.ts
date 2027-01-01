import { z } from 'zod';

export const reviewDecisionSchema = z.object({
  action: z.enum(['approve', 'return', 'reopen']),
  commentOrReason: z.string().trim().min(1).max(500),
});
