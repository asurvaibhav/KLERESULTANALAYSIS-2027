import { z } from 'zod';

export const testEmailSchema = z.object({
  to: z.string().trim().email('Enter a valid email address.'),
});

export const testSmsSchema = z.object({
  to: z
    .string()
    .trim()
    .min(10, 'Enter a valid 10-digit Indian mobile or E.164 phone number.'),
});

export const updateSecuritySettingsSchema = z.object({
  requireLoginOtp: z.boolean(),
});

export const listCommunicationLogsSchema = z.object({
  channel: z.enum(['EMAIL', 'SMS', 'IN_APP']).optional(),
  status: z.enum(['QUEUED', 'SENT', 'RETRYING', 'FAILED']).optional(),
  userId: z.coerce.number().int().positive().optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export type TestEmailInput = z.infer<typeof testEmailSchema>;
export type TestSmsInput = z.infer<typeof testSmsSchema>;
export type UpdateSecuritySettingsInput = z.infer<typeof updateSecuritySettingsSchema>;
export type ListCommunicationLogsQuery = z.infer<typeof listCommunicationLogsSchema>;
