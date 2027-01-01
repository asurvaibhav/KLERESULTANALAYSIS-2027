import { z } from 'zod';

export const saveMarksDraftSchema = z.object({
  offeringId: z.number().int().positive(),
  examId: z.number().int().positive(),
  rows: z.array(
    z.object({
      enrolmentId: z.number().int().positive(),
      marksObtained: z.number().min(0).nullable(),
      attendanceStatus: z.enum([
        'present',
        'absent',
        'withheld',
        'exempt',
        'not_applicable',
      ]),
    })
  ),
});

export const submitBatchSchema = z.object({
  offeringId: z.number().int().positive(),
  examId: z.number().int().positive(),
});
