import { z } from 'zod';
import { isValidIndianPhone } from '../../utils/security.js';

const scopeSchema = z.object({
  scopeType: z.enum(['course', 'year', 'semester', 'division', 'subject', 'offering']),
  scopeRecordId: z.coerce.number().int().positive(),
  scopeLabel: z.string().trim().min(1).max(160),
  accessLevel: z.enum(['READ', 'WRITE']),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validTo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  isActive: z.boolean().default(true),
});

export const upsertUserSchema = z.object({
  id: z.number().int().positive().optional(),
  collegeId: z.coerce.number().int().positive().optional(),
  fullName: z.string().trim().min(2, 'Full name is required.').max(160),
  email: z.string().trim().email('Enter a valid email address.').max(160),
  phone: z
    .string()
    .trim()
    .refine(isValidIndianPhone, 'Enter a valid 10-digit Indian mobile number.'),
  username: z.string().trim().min(3).max(80).optional(),
  employeeCode: z.string().trim().max(40).optional().default(''),
  designation: z.string().trim().min(2).max(120).default('Faculty'),
  department: z.string().trim().min(2).max(120).default('Computer Applications'),
  roles: z
    .array(
      z.enum([
        'SUPER_ADMIN',
        'COLLEGE_ADMIN',
        'ACADEMIC_COORDINATOR',
        'SUBJECT_INCHARGE',
        'FACULTY',
      ])
    )
    .min(1, 'Select at least one role.'),
  scopes: z.array(scopeSchema).default([]),
  sendByEmail: z.boolean().default(true),
  sendBySms: z.boolean().default(true),
});

export const resendCredentialsSchema = z.object({
  sendByEmail: z.boolean().default(true),
  sendBySms: z.boolean().default(true),
});

export const toggleStatusSchema = z.object({
  status: z.enum(['invited', 'active', 'inactive', 'locked']),
});

export type UpsertUserInput = z.infer<typeof upsertUserSchema>;
export type ResendCredentialsInput = z.infer<typeof resendCredentialsSchema>;
