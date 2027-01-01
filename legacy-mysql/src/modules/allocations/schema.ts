import { z } from 'zod';

export const saveAllocationSchema = z
  .object({
    id: z.number().int().positive().optional(),
    facultyUserId: z.number().int().positive(),
    offeringId: z.number().int().positive(),
    isFaculty: z.boolean(),
    isSubjectIncharge: z.boolean(),
    validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid Valid From date.'),
    validTo: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid Valid To date.')
      .nullable()
      .optional(),
    isPrimary: z.boolean().default(false),
    isActive: z.boolean().optional(),
  })
  .refine((data) => data.isFaculty || data.isSubjectIncharge, {
    message: 'Select at least one responsibility',
    path: ['isFaculty'],
  })
  .refine(
    (data) => !data.validTo || data.validTo >= data.validFrom,
    {
      message: 'Valid To date must be on or after Valid From date.',
      path: ['validTo'],
    }
  );

export type SaveAllocationInput = z.infer<typeof saveAllocationSchema>;
